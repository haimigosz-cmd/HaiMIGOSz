// netlify/functions/orders.js
// Pembuatan pesanan & validasi harga/COD di server.

const crypto = require('crypto');
const PAYMENT_TIMEOUT_MS = 2 * 60 * 1000;

const memoryDb = globalThis.__HMZ_DB__ || (globalThis.__HMZ_DB__ = { users: [], menus: [], orders: [], settings: {} });

function verifyToken(authHeader = '') {
  const token = authHeader.replace(/^Bearer\s+/i, '');
  if (!token || !token.includes('.')) return null;
  const [data, sig] = token.split('.');
  const secret = process.env.AUTH_JWT_SECRET || 'dev-secret-change-in-netlify';
  const expected = crypto.createHmac('sha256', secret).update(data).digest('base64url');
  if (sig !== expected) return null;
  try { return JSON.parse(Buffer.from(data, 'base64url').toString('utf8')); } catch { return null; }
}

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return { statusCode: 405, body: JSON.stringify({ error: 'Method not allowed' }) };
  const claims = verifyToken(event.headers.authorization || event.headers.Authorization || '');
  const user = claims ? memoryDb.users.find((u) => u.id === claims.sub) || null : null;
  if (!user) return { statusCode: 401, body: JSON.stringify({ error: 'Harus masuk.' }) };

  const body = JSON.parse(event.body || '{}');
  if (body.action === 'create') {
    const serviceType = String(body.serviceType || 'Takeaway');
    const paymentMethod = String(body.paymentMethod || 'Tunai di Kasir');
    if (paymentMethod === 'COD' && serviceType !== 'Delivery') {
      return { statusCode: 400, body: JSON.stringify({ error: 'COD hanya untuk Delivery.' }) };
    }
    const menuMap = new Map(memoryDb.menus.filter((m) => !m.deleted && m.available).map((m) => [m.id, m]));
    const items = [];
    let total = 0;
    for (const req of body.items || []) {
      const m = menuMap.get(req.menuId);
      if (!m) continue;
      const qty = Math.max(1, Number(req.qty || 1));
      const subtotal = m.price * qty;
      items.push({ menuId: m.id, name: m.name, price: m.price, qty, subtotal });
      total += subtotal;
    }
    if (!items.length) return { statusCode: 400, body: JSON.stringify({ error: 'Menu tidak valid.' }) };
    const isDigital = paymentMethod === 'QRIS' || paymentMethod === 'Transfer';
    const now = Date.now();
    const order = {
      id: `HMZ-${now}-${Math.random().toString(16).slice(2, 5).toUpperCase()}`,
      customerId: user.id,
      customerName: user.name,
      serviceType,
      address: String(body.address || ''),
      paymentMethod,
      paymentStatus: 'Belum Dibayar',
      status: isDigital ? 'Menunggu Konfirmasi' : 'Menunggu Diproses',
      items,
      total,
      createdAt: new Date(now).toISOString(),
      checkoutExpiresAt: isDigital ? new Date(now + PAYMENT_TIMEOUT_MS).toISOString() : null
    };
    memoryDb.orders.push(order);
    return { statusCode: 200, body: JSON.stringify({ order }) };
  }

  const order = memoryDb.orders.find((o) => o.id === body.orderId);
  if (!order) return { statusCode: 404, body: JSON.stringify({ error: 'Pesanan tidak ditemukan.' }) };

  if (body.action === 'cancel_own') {
    if (order.customerId !== user.id) return { statusCode: 403, body: JSON.stringify({ error: 'Bukan pesanan Anda.' }) };
    order.status = 'Dibatalkan';
    return { statusCode: 200, body: JSON.stringify({ order }) };
  }

  if (!['cashier', 'admin'].includes(user.role)) return { statusCode: 403, body: JSON.stringify({ error: 'Khusus Kasir/Admin.' }) };
  if (body.action === 'work') order.status = 'Dikerjakan';
  else if (body.action === 'paid') { order.paymentStatus = 'Lunas'; order.status = 'Selesai'; }
  else if (body.action === 'reject') order.status = 'Ditolak';
  return { statusCode: 200, body: JSON.stringify({ order }) };
};
```[cite: 20]

---

### 2. `js/app.js`
```javascript
// js/app.js
import { apiRequest, getAuthToken, setAuthToken, normalizePhone } from './api.js';

const PAYMENT_TIMEOUT_MS = 2 * 60 * 1000;

let state = {
  user: null,
  settings: { storeOpen: true, announcement: '', cashierWhatsapp: '', storeAddress: '', qrisEnabled: true, transferEnabled: true },
  menus: [],
  orders: [], // Hanya pesanan milik user (jika customer) atau semua pesanan (jika cashier/admin)
  users: [],  // Hanya terisi jika admin
  backendConnected: false
};

let cart = [];
let posCart = [];
let currentView = 'customer'; // 'customer' | 'auth' | 'history' | 'cashier' | 'admin'
let authMode = 'login'; // 'login' | 'register_phone' | 'register_email'
let cashierTab = 'orders'; // 'orders' | 'pos' | 'settings'
let adminTab = 'store'; // 'store' | 'menus' | 'accounts'
let pendingMenuImageData = '';
let lastOrderIds = new Set();
let pollTimer = null;

function escapeHtml(str = '') {
  return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function formatRupiah(num = 0) {
  return 'Rp' + Number(num || 0).toLocaleString('id-ID');
}

function formatCountdown(msLeft) {
  const sec = Math.max(0, Math.floor(msLeft / 1000));
  return `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;
}

function showToast(msg, type = 'info') {
  const box = document.getElementById('toast-container');
  const el = document.createElement('div');
  el.className = `toast ${type === 'success' ? 'toast-success' : type === 'danger' ? 'toast-danger' : type === 'warn' ? 'toast-warn' : ''}`;
  el.textContent = msg;
  box.appendChild(el);
  setTimeout(() => el.remove(), 4000);
}

// Aturan batas 2 menit: HANYA QRIS / Transfer yang menunggu konfirmasi
function applyClientExpiryView(orders) {
  const now = Date.now();
  return (orders || []).map((o) => {
    const isDigital = o.paymentMethod === 'QRIS' || o.paymentMethod === 'Transfer';
    const isWaiting = o.status === 'Menunggu Konfirmasi' && o.paymentStatus !== 'Lunas';
    const exp = o.checkoutExpiresAt ? new Date(o.checkoutExpiresAt).getTime() : null;
    if (isDigital && isWaiting && exp && now >= exp) {
      return { ...o, status: 'Dibatalkan', cancelReason: 'Otomatis dibatalkan (lewat 2 menit)' };
    }
    return o;
  });
}

function getStatusBadge(order) {
  if (order.status === 'Dibatalkan' || order.status === 'Ditolak') return { text: order.status, cls: 'badge-red' };
  if (order.paymentStatus === 'Lunas' && order.status === 'Selesai') return { text: 'Selesai • Lunas', cls: 'badge-green' };
  if (order.status === 'Dikerjakan') return { text: 'Dikerjakan', cls: 'badge-blue' };
  if (order.status === 'Menunggu Konfirmasi') return { text: 'Perlu Konfirmasi', cls: 'badge-amber' };
  return { text: order.status, cls: 'badge-amber' };
}

function getPaidRevenue(orders) {
  return (orders || [])
    .filter((o) => o.paymentStatus === 'Lunas')
    .reduce((sum, o) => sum + (Number(o.total) || 0), 0);
}

async function syncFromServer(notifyNewOrder = false) {
  const res = await apiRequest('store');
  if (res.offlineFallback) {
    state.backendConnected = false;
    const fb = res.fallbackStore;
    state.settings = fb.settings;
    state.menus = (fb.menus || []).filter((m) => !m.deleted);
    state.orders = applyClientExpiryView(fb.orders || []);
    return;
  }

  state.backendConnected = true;
  const d = res.data || {};
  state.settings = d.settings || state.settings;
  state.menus = (d.menus || []).filter((m) => !m.deleted);
  state.user = d.user || null;

  const nextOrders = applyClientExpiryView(d.orders || []);
  if (notifyNewOrder && state.user && (state.user.role === 'cashier' || state.user.role === 'admin')) {
    for (const o of nextOrders) {
      if (!lastOrderIds.has(o.id)) {
        showToast(`Pesanan baru masuk: ${o.id} (${o.customerName})`, 'success');
      }
    }
  }
  lastOrderIds = new Set(nextOrders.map((o) => o.id));
  state.orders = nextOrders;

  if (state.user && state.user.role === 'admin') {
    const accRes = await apiRequest('admin-users');
    if (!accRes.offlineFallback && accRes.data && Array.isArray(accRes.data.users)) {
      state.users = accRes.data.users;
    }
  } else {
    state.users = [];
  }
}

function renderTopbar() {
  const nav = document.getElementById('topbar-actions');
  const qty = cart.reduce((s, c) => s + c.qty, 0);
  let html = '';

  if (state.user) {
    html += `<button class="btn btn-outline" data-nav="customer">Menu</button>`;
    if (state.user.role === 'customer') {
      html += `<button class="btn btn-outline" data-nav="history">Riwayat Pesanan</button>`;
    }
    if (state.user.role === 'cashier' || state.user.role === 'admin') {
      html += `<button class="btn btn-outline" data-nav="cashier">Kasir</button>`;
    }
    if (state.user.role === 'admin') {
      html += `<button class="btn btn-outline" data-nav="admin">Admin</button>`;
    }
    html += `<button class="btn btn-primary" id="btn-open-cart">Keranjang${qty > 0 ? ` (${qty})` : ''}</button>`;
    html += `<button class="btn btn-outline" id="btn-logout">Keluar</button>`;
  } else {
    html += `<button class="btn btn-primary" id="btn-open-cart">Keranjang${qty > 0 ? ` (${qty})` : ''}</button>`;
    html += `<button class="btn btn-outline" data-nav="auth">Masuk</button>`;
  }

  nav.innerHTML = html;
  nav.querySelectorAll('[data-nav]').forEach((b) =>
    b.addEventListener('click', () => { currentView = b.getAttribute('data-nav'); render(); })
  );
  document.getElementById('btn-open-cart')?.addEventListener('click', openCartModal);
  document.getElementById('btn-logout')?.addEventListener('click', () => {
    setAuthToken('');
    state.user = null;
    state.orders = [];
    state.users = [];
    cart = [];
    currentView = 'customer';
    showToast('Berhasil keluar.', 'info');
    render();
  });
}

function renderAnnouncement() {
  const bar = document.getElementById('announcement-bar');
  const parts = [];
  if (!state.settings.storeOpen) parts.push('Toko sedang TUTUP.');
  if (state.settings.announcement) parts.push(state.settings.announcement);
  bar.textContent = parts.join(' • ');
  bar.classList.toggle('hidden', parts.length === 0);
}

function renderCustomer(root) {
  root.innerHTML = `
    <section class="panel">
      <div class="row-between" style="margin-bottom:10px;">
        <h2 style="margin:0;">Daftar Menu</h2>
        <span class="badge ${state.settings.storeOpen ? 'badge-green' : 'badge-red'}">${state.settings.storeOpen ? 'Buka' : 'Tutup'}</span>
      </div>
      <div class="menu-grid">
        ${state.menus.map((m) => `
          <article class="menu-card">
            <img class="menu-thumb" src="${m.image || ''}" alt="${escapeHtml(m.name)}" />
            <div class="menu-body">
              <div class="row-between">
                <div class="menu-title">${escapeHtml(m.name)}</div>
                <span class="badge ${m.available ? 'badge-green' : 'badge-red'}">${m.available ? 'Tersedia' : 'Habis'}</span>
              </div>
              <div class="menu-price">${formatRupiah(m.price)}</div>
              <button class="btn btn-primary" data-add="${m.id}" ${!m.available || !state.settings.storeOpen ? 'disabled' : ''}>
                ${!state.settings.storeOpen ? 'Toko Tutup' : m.available ? 'Tambah ke Keranjang' : 'Habis'}
              </button>
            </div>
          </article>
        `).join('')}
      </div>
    </section>
  `;
  root.querySelectorAll('[data-add]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-add');
      const ex = cart.find((c) => c.menuId === id);
      if (ex) ex.qty += 1;
      else cart.push({ menuId: id, qty: 1 });
      renderTopbar();
      showToast('Ditambahkan ke keranjang.', 'success');
    })
  );
}

function renderAuth(root) {
  root.innerHTML = `
    <section class="panel" style="max-width:440px;margin:0 auto;">
      <div class="tabs" style="margin-bottom:12px;">
        <button class="tab-btn ${authMode === 'login' ? 'active' : ''}" data-mode="login">Masuk</button>
        <button class="tab-btn ${authMode === 'register_phone' ? 'active' : ''}" data-mode="register_phone">Daftar Baru</button>
      </div>
      ${authMode === 'login' ? `
        <form id="f-login" class="form-grid">
          <div class="field"><label>Nomor HP atau Email Admin</label><input class="input" name="identifier" required /></div>
          <div class="field"><label>PIN (min. 6 karakter)</label><input class="input" name="pin" type="password" minlength="6" required /></div>
          <button class="btn btn-primary" type="submit">Masuk</button>
        </form>
      ` : authMode === 'register_phone' ? `
        <form id="f-reg-phone" class="form-grid">
          <div class="field"><label>Nama Lengkap</label><input class="input" name="name" required /></div>
          <div class="field"><label>Nomor HP</label><input class="input" name="phone" type="tel" required /></div>
          <div class="field"><label>PIN (min. 6 karakter)</label><input class="input" name="pin" type="password" minlength="6" required /></div>
          <button class="btn btn-primary" type="submit">Daftar Pelanggan</button>
          <button class="btn btn-outline" type="button" id="btn-email-mode">Admin / kasir? Daftar dengan email</button>
        </form>
      ` : `
        <form id="f-reg-email" class="form-grid">
          <div class="field"><label>Nama Lengkap</label><input class="input" name="name" required /></div>
          <div class="field"><label>Email</label><input class="input" name="email" type="email" required placeholder="hai.migosz@gmail.com" /></div>
          <div class="field"><label>PIN (min. 6 karakter)</label><input class="input" name="pin" type="password" minlength="6" required /></div>
          <button class="btn btn-primary" type="submit">Daftar dengan Email</button>
        </form>
      `}
    </section>
  `;
  root.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => { authMode = b.getAttribute('data-mode'); render(); }));
  document.getElementById('btn-email-mode')?.addEventListener('click', () => { authMode = 'register_email'; render(); });

  document.getElementById('f-login')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      const res = await apiRequest('auth', {
        method: 'POST',
        body: { action: 'login', identifier: String(fd.get('identifier')).trim(), pin: String(fd.get('pin')) }
      });
      if (res.offlineFallback) { showToast('Server Netlify Functions belum aktif.', 'warn'); return; }
      setAuthToken(res.data.token);
      state.user = res.data.user;
      currentView = state.user.role === 'admin' ? 'admin' : state.user.role === 'cashier' ? 'cashier' : 'customer';
      await syncFromServer();
      showToast(`Selamat datang, ${state.user.name}!`, 'success');
      render();
    } catch (err) { showToast(err.message, 'danger'); }
  });

  document.getElementById('f-reg-phone')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      const res = await apiRequest('auth', {
        method: 'POST',
        body: {
          action: 'register_phone',
          name: String(fd.get('name')).trim(),
          phone: normalizePhone(String(fd.get('phone'))),
          pin: String(fd.get('pin'))
        }
      });
      if (res.offlineFallback) { showToast('Server Netlify Functions belum aktif.', 'warn'); return; }
      setAuthToken(res.data.token);
      state.user = res.data.user;
      currentView = 'customer';
      await syncFromServer();
      showToast('Pendaftaran berhasil!', 'success');
      render();
    } catch (err) { showToast(err.message, 'danger'); }
  });

  document.getElementById('f-reg-email')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      const res = await apiRequest('auth', {
        method: 'POST',
        body: {
          action: 'register_email',
          name: String(fd.get('name')).trim(),
          email: String(fd.get('email')).trim().toLowerCase(),
          pin: String(fd.get('pin'))
        }
      });
      if (res.offlineFallback) { showToast('Server Netlify Functions belum aktif.', 'warn'); return; }
      setAuthToken(res.data.token);
      state.user = res.data.user;
      currentView = state.user.role === 'admin' ? 'admin' : 'customer';
      await syncFromServer();
      showToast('Akun terdaftar!', 'success');
      render();
    } catch (err) { showToast(err.message, 'danger'); }
  });
}

function openCartModal() {
  const modal = document.getElementById('cart-modal');
  const body = document.getElementById('cart-modal-body');
  const items = cart.map((c) => {
    const m = state.menus.find((x) => x.id === c.menuId && x.available);
    return m ? { menuId: m.id, name: m.name, price: m.price, qty: c.qty, subtotal: m.price * c.qty } : null;
  }).filter(Boolean);

  if (!items.length) {
    body.innerHTML = `<div class="muted">Keranjang kosong.</div>`;
    modal.classList.remove('hidden');
    return;
  }
  const total = items.reduce((s, i) => s + i.subtotal, 0);

  body.innerHTML = `
    ${items.map((i) => `<div class="row-between"><span>${escapeHtml(i.name)} x${i.qty}</span><strong>${formatRupiah(i.subtotal)}</strong></div>`).join('')}
    <div class="row-between" style="font-weight:800;"><span>Total</span><span>${formatRupiah(total)}</span></div>
    ${!state.user ? `<button class="btn btn-primary" id="btn-go-login">Masuk untuk Checkout</button>` : `
      <form id="f-checkout" class="form-grid">
        <div class="field">
          <label>Layanan</label>
          <select class="select" name="serviceType" id="co-service">
            <option value="Takeaway">Takeaway</option>
            <option value="Dine-In">Dine-In</option>
            <option value="Delivery">Delivery</option>
          </select>
        </div>
        <div class="field hidden" id="co-addr-wrap">
          <label>Alamat Pengantaran</label>
          <textarea class="textarea" name="address" rows="2"></textarea>
        </div>
        <div class="field">
          <label>Pembayaran</label>
          <select class="select" name="paymentMethod" id="co-payment">
            <option value="Tunai di Kasir">Tunai di Kasir</option>
            ${state.settings.qrisEnabled ? '<option value="QRIS">QRIS (batas 2 menit)</option>' : ''}
            ${state.settings.transferEnabled ? '<option value="Transfer">Transfer (batas 2 menit)</option>' : ''}
          </select>
        </div>
        <button class="btn btn-primary" type="submit">Pesan Sekarang</button>
      </form>
    `}
  `;

  document.getElementById('btn-go-login')?.addEventListener('click', () => { modal.classList.add('hidden'); currentView = 'auth'; render(); });

  const srv = document.getElementById('co-service');
  const pay = document.getElementById('co-payment');
  const addr = document.getElementById('co-addr-wrap');
  const syncCod = () => {
    if (!srv || !pay) return;
    const isDelivery = srv.value === 'Delivery';
    addr.classList.toggle('hidden', !isDelivery);
    const codOpt = pay.querySelector('option[value="COD"]');
    if (isDelivery && !codOpt) {
      const o = document.createElement('option');
      o.value = 'COD';
      o.textContent = 'COD';
      pay.appendChild(o);
    } else if (!isDelivery && codOpt) {
      if (pay.value === 'COD') pay.value = 'Tunai di Kasir';
      codOpt.remove();
    }
  };
  srv?.addEventListener('change', syncCod);
  syncCod();

  document.getElementById('f-checkout')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const serviceType = String(fd.get('serviceType'));
    const paymentMethod = String(fd.get('paymentMethod'));
    const address = String(fd.get('address') || '').trim();
    if (paymentMethod === 'COD' && serviceType !== 'Delivery') { showToast('COD hanya untuk Delivery.', 'danger'); return; }
    try {
      const res = await apiRequest('orders', {
        method: 'POST',
        body: { action: 'create', items: cart, serviceType, paymentMethod, address }
      });
      if (res.offlineFallback) { showToast('Server belum terhubung.', 'warn'); return; }
      cart = [];
      modal.classList.add('hidden');
      currentView = 'history';
      await syncFromServer();
      showToast(`Pesanan ${res.data.order.id} terkirim ke kasir!`, 'success');
      render();
    } catch (err) { showToast(err.message, 'danger'); }
  });

  modal.classList.remove('hidden');
}

function renderHistory(root) {
  if (!state.user || state.user.role !== 'customer') {
    root.innerHTML = `
      <section class="panel">
        <h2>Riwayat &amp; Alur Proses Pesanan</h2>
        <div class="muted">Halaman ini khusus akun customer yang sedang masuk. Pengunjung publik tidak dapat melihat riwayat atau alur proses pesanan.</div>
      </section>
    `;
    return;
  }
  const mine = state.orders.filter((o) => o.customerId === state.user.id).slice().reverse();
  root.innerHTML = `
    <section class="panel">
      <h2>Riwayat Pesanan Saya</h2>
      <div class="order-list">
        ${mine.length === 0 ? `<div class="muted">Belum ada pesanan.</div>` : mine.map((o) => {
          const badge = getStatusBadge(o);
          const isDigitalWait = (o.paymentMethod === 'QRIS' || o.paymentMethod === 'Transfer') && o.status === 'Menunggu Konfirmasi' && o.paymentStatus !== 'Lunas' && o.checkoutExpiresAt;
          const left = isDigitalWait ? new Date(o.checkoutExpiresAt).getTime() - Date.now() : 0;
          const canCancel = o.paymentStatus !== 'Lunas' && !['Dibatalkan', 'Ditolak', 'Dikerjakan', 'Selesai'].includes(o.status);
          return `
            <article class="order-card">
              <div class="row-between"><strong>${o.id}</strong><span class="badge ${badge.cls}">${badge.text}</span></div>
              <div class="muted">Alur: ${o.paymentMethod === 'QRIS' || o.paymentMethod === 'Transfer' ? 'Menunggu Konfirmasi' : 'Masuk'} → ${o.status === 'Dikerjakan' ? 'Sedang Dikerjakan' : o.status}</div>
              <div class="muted">${o.serviceType} • ${o.paymentMethod} • ${o.paymentStatus}</div>
              <div>${(o.items || []).map((i) => `${i.qty}x ${escapeHtml(i.name)}`).join(', ')}</div>
              <div class="row-between">
                <strong>${formatRupiah(o.total)}</strong>
                ${canCancel ? `<button class="btn btn-danger btn-sm" data-cancel="${o.id}">Batalkan</button>` : ''}
              </div>
              ${isDigitalWait && left > 0 ? `<div class="order-timer">Batas bayar: <span data-cd="${o.id}">${formatCountdown(left)}</span></div>` : ''}
            </article>
          `;
        }).join('')}
      </div>
    </section>
  `;
  root.querySelectorAll('[data-cancel]').forEach((b) => b.addEventListener('click', async () => {
    await apiRequest('orders', { method: 'POST', body: { action: 'cancel_own', orderId: b.getAttribute('data-cancel') } });
    await syncFromServer();
    render();
  }));
}

function renderCashier(root) {
  if (!state.user || !['cashier', 'admin'].includes(state.user.role)) {
    root.innerHTML = `<section class="panel"><div class="muted">Akses khusus Kasir / Admin.</div></section>`;
    return;
  }
  const paidRev = getPaidRevenue(state.orders);
  const orders = state.orders.slice().reverse();

  root.innerHTML = `
    <section class="panel">
      <div class="stats-grid" style="margin-bottom:12px;">
        <div class="stat-card"><div class="stat-label">Omzet Selesai / Dibayar (Lunas)</div><div class="stat-value">${formatRupiah(paidRev)}</div></div>
        <div class="stat-card"><div class="stat-label">Total Pesanan</div><div class="stat-value">${state.orders.length}</div></div>
      </div>
      <div class="order-list">
        ${orders.map((o) => {
          const badge = getStatusBadge(o);
          const isFinal = ['Dibatalkan', 'Ditolak', 'Selesai'].includes(o.status);
          return `
            <article class="order-card">
              <div class="row-between"><strong>${o.id} • ${escapeHtml(o.customerName)}</strong><span class="badge ${badge.cls}">${badge.text}</span></div>
              <div class="muted">${o.serviceType} • ${o.paymentMethod} • ${o.paymentStatus}</div>
              <div>${(o.items || []).map((i) => `${i.qty}x ${escapeHtml(i.name)}`).join(', ')}</div>
              <div class="row-between">
                <strong>${formatRupiah(o.total)}</strong>
                <div class="row-gap">
                  ${!isFinal && o.status !== 'Dikerjakan' ? `<button class="btn btn-primary btn-sm" data-act="work" data-id="${o.id}">Kerjakan</button>` : ''}
                  ${o.paymentStatus !== 'Lunas' && !['Dibatalkan', 'Ditolak'].includes(o.status) ? `<button class="btn btn-warn btn-sm" data-act="paid" data-id="${o.id}">Tandai Lunas</button>` : ''}
                  ${!isFinal ? `<button class="btn btn-danger btn-sm" data-act="reject" data-id="${o.id}">Tolak</button>` : ''}
                </div>
              </div>
            </article>
          `;
        }).join('')}
      </div>
    </section>
  `;
  root.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', async () => {
    await apiRequest('orders', { method: 'POST', body: { action: b.getAttribute('data-act'), orderId: b.getAttribute('data-id') } });
    await syncFromServer();
    render();
  }));
}

function renderAdmin(root) {
  if (!state.user || state.user.role !== 'admin') {
    root.innerHTML = `<section class="panel"><div class="muted">Akses khusus Admin.</div></section>`;
    return;
  }
  root.innerHTML = `
    <section class="panel">
      <div class="tabs" style="margin-bottom:12px;">
        <button class="tab-btn ${adminTab === 'store' ? 'active' : ''}" data-at="store">Toko</button>
        <button class="tab-btn ${adminTab === 'menus' ? 'active' : ''}" data-at="menus">Menu</button>
        <button class="tab-btn ${adminTab === 'accounts' ? 'active' : ''}" data-at="accounts">Akun &amp; Kasir</button>
      </div>
      ${adminTab === 'store' ? `
        <form id="f-store" class="form-grid">
          <div class="field"><label>Status Toko</label><select class="select" name="storeOpen"><option value="true" ${state.settings.storeOpen ? 'selected' : ''}>Buka</option><option value="false" ${!state.settings.storeOpen ? 'selected' : ''}>Tutup</option></select></div>
          <div class="field"><label>Pengumuman</label><input class="input" name="announcement" value="${escapeHtml(state.settings.announcement || '')}" /></div>
          <button class="btn btn-primary" type="submit">Simpan</button>
        </form>
      ` : adminTab === 'menus' ? `
        <form id="f-menu" class="form-grid" style="margin-bottom:12px;">
          <input class="input" name="name" required placeholder="Nama Menu" />
          <input class="input" name="price" type="number" required placeholder="Harga" />
          <input class="input" id="m-photo" type="file" accept="image/*" />
          <button class="btn btn-primary" type="submit">Tambah Menu</button>
        </form>
        <div class="order-list">
          ${state.menus.map((m) => `<div class="order-card row-between"><strong>${escapeHtml(m.name)} (${formatRupiah(m.price)})</strong><button class="btn btn-danger btn-sm" data-del-m="${m.id}">Hapus</button></div>`).join('')}
        </div>
      ` : `
        <div class="order-list">
          ${state.users.map((u) => `
            <div class="order-card row-between">
              <div><strong>${escapeHtml(u.name)}</strong><div class="muted">${escapeHtml(u.phone || u.email || '-')} • ${u.role}</div></div>
              ${u.role !== 'admin' ? `<button class="btn btn-outline btn-sm" data-role-u="${u.id}" data-next="${u.role === 'cashier' ? 'customer' : 'cashier'}">${u.role === 'cashier' ? 'Jadikan Pelanggan' : 'Jadikan Kasir'}</button>` : '<span class="badge badge-green">Admin</span>'}
            </div>
          `).join('')}
        </div>
      `}
    </section>
  `;
  root.querySelectorAll('[data-at]').forEach((b) => b.addEventListener('click', () => { adminTab = b.getAttribute('data-at'); pendingMenuImageData = ''; render(); }));

  document.getElementById('f-store')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    await apiRequest('store', { method: 'POST', body: { action: 'settings', storeOpen: fd.get('storeOpen') === 'true', announcement: String(fd.get('announcement') || '').trim() } });
    await syncFromServer();
    showToast('Pengaturan disimpan.', 'success');
    render();
  });

  document.getElementById('m-photo')?.addEventListener('change', (e) => {
    const f = e.target.files?.[0];
    if (!f) { pendingMenuImageData = ''; return; }
    const r = new FileReader();
    r.onload = () => { pendingMenuImageData = String(r.result || ''); };
    r.readAsDataURL(f);
  });

  document.getElementById('f-menu')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    await apiRequest('store', { method: 'POST', body: { action: 'add_menu', name: String(fd.get('name')).trim(), price: Number(fd.get('price')), image: pendingMenuImageData } });
    pendingMenuImageData = '';
    await syncFromServer();
    showToast('Menu ditambahkan.', 'success');
    render();
  });

  root.querySelectorAll('[data-del-m]').forEach((b) => b.addEventListener('click', async () => {
    await apiRequest('store', { method: 'POST', body: { action: 'delete_menu', menuId: b.getAttribute('data-del-m') } });
    await syncFromServer();
    render();
  }));

  root.querySelectorAll('[data-role-u]').forEach((b) => b.addEventListener('click', async () => {
    await apiRequest('admin-users', { method: 'POST', body: { action: 'set_role', userId: b.getAttribute('data-role-u'), role: b.getAttribute('data-next') } });
    await syncFromServer();
    render();
  }));
}

function render() {
  renderAnnouncement();
  renderTopbar();
  const root = document.getElementById('app-root');
  if (currentView === 'auth') renderAuth(root);
  else if (currentView === 'history') {
    if (!state.user || state.user.role !== 'customer') {
      currentView = 'customer';
      renderCustomer(root);
    } else {
      renderHistory(root);
    }
  }
  else if (currentView === 'cashier') renderCashier(root);
  else if (currentView === 'admin') renderAdmin(root);
  else renderCustomer(root);
}

document.querySelectorAll('[data-close]').forEach((el) => el.addEventListener('click', () => document.getElementById(el.getAttribute('data-close'))?.classList.add('hidden')));
document.getElementById('brand-logo-trigger')?.addEventListener('click', () => { currentView = 'customer'; render(); });

(async () => {
  await syncFromServer(false);
  render();
  pollTimer = setInterval(async () => {
    await syncFromServer(true);
    render();
  }, 4000);
})();
```[cite: 24]

Jika butuh berkas lain (`auth.js`, `store.js`, `admin-users.js`, `api.js`, `index.html`, atau `css/app.css`), sebutkan saja nama berkasnya.
