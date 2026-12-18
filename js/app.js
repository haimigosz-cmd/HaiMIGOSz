// js/app.js
import {
  ADMIN_EMAIL,
  PAYMENT_TIMEOUT_MS,
  normalizePhone,
  hashPin,
  loadDb,
  saveDb,
  subscribeDbUpdates,
  loadSession,
  saveSession,
  generateUniqueOrderId,
  getActiveMenus,
  getActiveVideos,
  calculateOrderFromMenus,
  evaluateExpiredOrders,
  getPaidRevenue,
  getStatusBadge,
  formatRupiah,
  formatCountdown
} from './store.js';

let db = loadDb();
let session = loadSession(); // { userId }
let cart = []; // [{ menuId, qty }]
let currentView = 'customer'; // 'customer' | 'auth' | 'history' | 'cashier' | 'admin'
let cashierTab = 'orders'; // 'orders' | 'pos' | 'settings'
let adminTab = 'store'; // 'store' | 'menus' | 'videos' | 'accounts'
let authMode = 'login'; // 'login' | 'register_phone' | 'register_email'
let posCart = [];
let pendingMenuImageData = ''; // Direset setiap kali form menu disubmit / baru dibuka

function getCurrentUser() {
  if (!session || !session.userId) return null;
  return (db.users || []).find((u) => u.id === session.userId) || null;
}

function showToast(message, type = 'info') {
  const container = document.getElementById('toast-container');
  if (!container) return;
  const el = document.createElement('div');
  el.className = `toast ${type === 'success' ? 'toast-success' : type === 'danger' ? 'toast-danger' : type === 'warn' ? 'toast-warn' : ''}`;
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => el.remove(), 4200);
}

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Gagal membaca file'));
    reader.readAsDataURL(file);
  });
}

function escapeHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildWaLink(phone, text) {
  const clean = normalizePhone(phone);
  if (!clean) return '#';
  return `https://wa.me/${clean}?text=${encodeURIComponent(text)}`;
}

function buildOrderSummaryText(order) {
  const itemsText = order.items.map((i) => `- ${i.qty}x ${i.name} (${formatRupiah(i.subtotal)})`).join('\n');
  return [
    `Pesanan Baru HaiMIGOSz`,
    `No. Order: ${order.id}`,
    `Pelanggan: ${order.customerName} (${order.customerPhone || '-'})`,
    `Layanan: ${order.serviceType}`,
    order.serviceType === 'Delivery' ? `Alamat: ${order.address}` : '',
    `Pembayaran: ${order.paymentMethod} (${order.paymentStatus})`,
    `Item:\n${itemsText}`,
    `Total: ${formatRupiah(order.total)}`
  ]
    .filter(Boolean)
    .join('\n');
}

function renderTopbar() {
  const actions = document.getElementById('topbar-actions');
  const user = getCurrentUser();
  const cartQty = cart.reduce((s, c) => s + c.qty, 0);

  let html = '';
  if (user) {
    html += `<button class="btn btn-outline" data-nav="customer">Menu</button>`;
    html += `<button class="btn btn-outline" data-nav="history">Riwayat</button>`;
    if (user.role === 'cashier' || user.role === 'admin') {
      html += `<button class="btn btn-outline" data-nav="cashier">Kasir</button>`;
    }
    if (user.role === 'admin') {
      html += `<button class="btn btn-outline" data-nav="admin">Admin</button>`;
    }
    html += `<button class="btn btn-primary" id="btn-open-cart">Keranjang${cartQty > 0 ? ` (${cartQty})` : ''}</button>`;
    html += `<button class="btn btn-outline" id="btn-logout">Keluar</button>`;
  } else {
    html += `<button class="btn btn-primary" id="btn-open-cart">Keranjang${cartQty > 0 ? ` (${cartQty})` : ''}</button>`;
    html += `<button class="btn btn-outline" data-nav="auth">Masuk</button>`;
  }

  actions.innerHTML = html;

  actions.querySelectorAll('[data-nav]').forEach((btn) => {
    btn.addEventListener('click', () => {
      currentView = btn.getAttribute('data-nav');
      render();
    });
  });

  const cartBtn = document.getElementById('btn-open-cart');
  if (cartBtn) cartBtn.addEventListener('click', openCartModal);

  const logoutBtn = document.getElementById('btn-logout');
  if (logoutBtn) {
    logoutBtn.addEventListener('click', () => {
      session = null;
      saveSession(null);
      cart = [];
      currentView = 'customer';
      showToast('Berhasil keluar.', 'info');
      render();
    });
  }
}

function renderAnnouncement() {
  const bar = document.getElementById('announcement-bar');
  const text = (db.settings.announcement || '').trim();
  const isClosed = !db.settings.storeOpen;
  const parts = [];
  if (isClosed) parts.push('Toko sedang TUTUP sementara untuk pemesanan online.');
  if (text) parts.push(text);

  if (parts.length > 0) {
    bar.textContent = parts.join(' • ');
    bar.classList.remove('hidden');
  } else {
    bar.classList.add('hidden');
  }
}

function renderCustomerView(root) {
  const user = getCurrentUser();
  const menus = getActiveMenus(db);
  const videos = getActiveVideos(db);

  let html = '';

  // Video Promo: tidak menampilkan petunjuk admin kepada pelanggan
  if (videos.length > 0) {
    html += `
      <section class="panel">
        <h2>Video Promo</h2>
        <div class="promo-grid">
          ${videos
            .map(
              (v) => `
              <div class="promo-card">
                <video src="${v.dataUrl}" controls playsinline></video>
                <div class="promo-caption">${escapeHtml(v.title || 'Promo HaiMIGOSz')}</div>
              </div>
            `
            )
            .join('')}
        </div>
      </section>
    `;
  }

  html += `
    <section class="panel">
      <div class="row-between" style="margin-bottom:10px;">
        <h2 style="margin:0;">Daftar Menu</h2>
        <span class="badge ${db.settings.storeOpen ? 'badge-green' : 'badge-red'}">
          ${db.settings.storeOpen ? 'Buka' : 'Tutup'}
        </span>
      </div>
      <div class="menu-grid">
        ${menus
          .map(
            (m) => `
            <article class="menu-card">
              <img class="menu-thumb" src="${m.image || ''}" alt="${escapeHtml(m.name)}" />
              <div class="menu-body">
                <div class="row-between">
                  <div class="menu-title">${escapeHtml(m.name)}</div>
                  <span class="badge ${m.available ? 'badge-green' : 'badge-red'}">
                    ${m.available ? 'Tersedia' : 'Habis'}
                  </span>
                </div>
                <div class="muted">${escapeHtml(m.category || 'Menu')}</div>
                <div class="menu-price">${formatRupiah(m.price)}</div>
                <button
                  type="button"
                  class="btn btn-primary"
                  data-add-cart="${m.id}"
                  ${!m.available || !db.settings.storeOpen ? 'disabled' : ''}
                >
                  ${!db.settings.storeOpen ? 'Toko Tutup' : m.available ? 'Tambah ke Keranjang' : 'Habis'}
                </button>
              </div>
            </article>
          `
          )
          .join('')}
      </div>
    </section>
  `;

  if (!user) {
    html += `
      <section class="panel">
        <div class="row-between">
          <div>
            <strong>Sudah punya akun?</strong>
            <div class="muted">Masuk atau daftar dengan nomor HP dan PIN untuk memesan dan melihat riwayat pesanan Anda.</div>
          </div>
          <button class="btn btn-primary" id="btn-go-auth">Masuk / Daftar</button>
        </div>
      </section>
    `;
  }

  root.innerHTML = html;

  root.querySelectorAll('[data-add-cart]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-add-cart');
      const existing = cart.find((c) => c.menuId === id);
      if (existing) existing.qty += 1;
      else cart.push({ menuId: id, qty: 1 });
      renderTopbar();
      showToast('Ditambahkan ke keranjang.', 'success');
    });
  });

  const goAuth = document.getElementById('btn-go-auth');
  if (goAuth) {
    goAuth.addEventListener('click', () => {
      currentView = 'auth';
      render();
    });
  }
}

function renderAuthView(root) {
  root.innerHTML = `
    <section class="panel" style="max-width:440px;margin:0 auto;">
      <div class="tabs" style="margin-bottom:12px;">
        <button class="tab-btn ${authMode === 'login' ? 'active' : ''}" data-auth-mode="login">Masuk</button>
        <button class="tab-btn ${authMode === 'register_phone' ? 'active' : ''}" data-auth-mode="register_phone">Daftar Baru</button>
      </div>

      ${
        authMode === 'login'
          ? `
          <form id="form-login" class="form-grid">
            <div class="field">
              <label>Nomor HP atau Email Admin</label>
              <input class="input" name="identifier" required placeholder="0812xxxx atau email admin" />
            </div>
            <div class="field">
              <label>PIN (minimal 6 karakter)</label>
              <input class="input" name="pin" type="password" minlength="6" required placeholder="••••••" />
            </div>
            <button type="submit" class="btn btn-primary">Masuk</button>
          </form>
        `
          : authMode === 'register_phone'
          ? `
          <form id="form-register-phone" class="form-grid">
            <div class="field">
              <label>Nama Lengkap</label>
              <input class="input" name="name" required placeholder="Nama Anda" />
            </div>
            <div class="field">
              <label>Nomor HP</label>
              <input class="input" name="phone" type="tel" required placeholder="081234567890" />
            </div>
            <div class="field">
              <label>PIN (minimal 6 karakter)</label>
              <input class="input" name="pin" type="password" minlength="6" required placeholder="Minimal 6 karakter" />
            </div>
            <button type="submit" class="btn btn-primary">Daftar sebagai Pelanggan</button>
            <button type="button" class="btn btn-outline" id="btn-switch-email-reg">
              Admin / kasir? Daftar dengan email
            </button>
          </form>
        `
          : `
          <form id="form-register-email" class="form-grid">
            <div class="field">
              <label>Nama Lengkap</label>
              <input class="input" name="name" required placeholder="Nama Admin / Kasir" />
            </div>
            <div class="field">
              <label>Email</label>
              <input class="input" name="email" type="email" required placeholder="hai.migosz@gmail.com" />
            </div>
            <div class="field">
              <label>Nomor HP (opsional)</label>
              <input class="input" name="phone" type="tel" placeholder="0812xxxx" />
            </div>
            <div class="field">
              <label>PIN (minimal 6 karakter)</label>
              <input class="input" name="pin" type="password" minlength="6" required placeholder="Minimal 6 karakter" />
            </div>
            <button type="submit" class="btn btn-primary">Daftar dengan Email</button>
            <div class="muted">
              Catatan: Akun <strong>${ADMIN_EMAIL}</strong> otomatis menjadi Admin (konfirmasi email perlu backend auth/SMTP saat produksi).
            </div>
          </form>
        `
      }
    </section>
  `;

  root.querySelectorAll('[data-auth-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      authMode = btn.getAttribute('data-auth-mode');
      render();
    });
  });

  const switchEmailBtn = document.getElementById('btn-switch-email-reg');
  if (switchEmailBtn) {
    switchEmailBtn.addEventListener('click', () => {
      authMode = 'register_email';
      render();
    });
  }

  const loginForm = document.getElementById('form-login');
  if (loginForm) {
    loginForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(loginForm);
      const identifier = String(fd.get('identifier') || '').trim();
      const pin = String(fd.get('pin') || '');
      const pinHash = await hashPin(pin);
      const normPhone = normalizePhone(identifier);

      const user = db.users.find((u) => {
        const matchEmail = u.email && u.email.toLowerCase() === identifier.toLowerCase();
        const matchPhone = normPhone && u.phoneNormalized === normPhone;
        return (matchEmail || matchPhone) && u.pinHash === pinHash;
      });

      if (!user) {
        showToast('Nomor HP/Email atau PIN tidak cocok.', 'danger');
        return;
      }

      session = { userId: user.id };
      saveSession(session);
      currentView = user.role === 'admin' ? 'admin' : user.role === 'cashier' ? 'cashier' : 'customer';
      showToast(`Selamat datang, ${user.name}!`, 'success');
      render();
    });
  }

  const regPhoneForm = document.getElementById('form-register-phone');
  if (regPhoneForm) {
    regPhoneForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(regPhoneForm);
      const name = String(fd.get('name') || '').trim();
      const phone = String(fd.get('phone') || '').trim();
      const pin = String(fd.get('pin') || '');
      const phoneNormalized = normalizePhone(phone);

      if (pin.length < 6) {
        showToast('PIN minimal 6 karakter.', 'danger');
        return;
      }
      if (!phoneNormalized) {
        showToast('Nomor HP tidak valid.', 'danger');
        return;
      }
      if (db.users.some((u) => u.phoneNormalized === phoneNormalized)) {
        showToast('Nomor HP sudah terdaftar.', 'danger');
        return;
      }

      const newUser = {
        id: 'USR-' + Date.now() + '-' + Math.random().toString(16).slice(2, 5),
        name,
        phone,
        phoneNormalized,
        email: '',
        pinHash: await hashPin(pin),
        role: 'customer',
        createdAt: new Date().toISOString()
      };
      db.users.push(newUser);
      saveDb(db);

      session = { userId: newUser.id };
      saveSession(session);
      currentView = 'customer';
      showToast('Pendaftaran berhasil! Anda sudah masuk.', 'success');
      render();
    });
  }

  const regEmailForm = document.getElementById('form-register-email');
  if (regEmailForm) {
    regEmailForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(regEmailForm);
      const name = String(fd.get('name') || '').trim();
      const email = String(fd.get('email') || '').trim().toLowerCase();
      const phone = String(fd.get('phone') || '').trim();
      const pin = String(fd.get('pin') || '');

      if (pin.length < 6) {
        showToast('PIN minimal 6 karakter.', 'danger');
        return;
      }
      if (db.users.some((u) => u.email && u.email.toLowerCase() === email)) {
        showToast('Email sudah terdaftar.', 'danger');
        return;
      }

      const isAdminEmail = email === ADMIN_EMAIL.toLowerCase();
      const newUser = {
        id: 'USR-' + Date.now() + '-' + Math.random().toString(16).slice(2, 5),
        name,
        phone,
        phoneNormalized: normalizePhone(phone),
        email,
        pinHash: await hashPin(pin),
        role: isAdminEmail ? 'admin' : 'customer',
        createdAt: new Date().toISOString()
      };
      db.users.push(newUser);
      saveDb(db);

      session = { userId: newUser.id };
      saveSession(session);
      currentView = isAdminEmail ? 'admin' : 'customer';
      showToast(
        isAdminEmail ? 'Akun Admin aktif.' : 'Akun berhasil dibuat. Hubungi Admin untuk akses Kasir.',
        'success'
      );
      render();
    });
  }
}

function openCartModal() {
  const modal = document.getElementById('cart-modal');
  const body = document.getElementById('cart-modal-body');
  const user = getCurrentUser();
  const calc = calculateOrderFromMenus(db, cart);

  if (calc.items.length === 0) {
    body.innerHTML = `<div class="muted">Keranjang masih kosong. Tambahkan menu terlebih dahulu.</div>`;
    modal.classList.remove('hidden');
    return;
  }

  body.innerHTML = `
    <div class="order-list">
      ${calc.items
        .map(
          (item) => `
          <div class="row-between" style="border-bottom:1px solid #f1f5f9;padding-bottom:6px;">
            <div>
              <strong>${escapeHtml(item.name)}</strong>
              <div class="muted">${formatRupiah(item.price)} x ${item.qty}</div>
            </div>
            <div class="row-gap">
              <button class="btn btn-outline btn-sm" data-qty-dec="${item.menuId}">-</button>
              <span>${item.qty}</span>
              <button class="btn btn-outline btn-sm" data-qty-inc="${item.menuId}">+</button>
            </div>
          </div>
        `
        )
        .join('')}
    </div>

    <div class="row-between" style="font-size:15px;font-weight:800;">
      <span>Total</span>
      <span>${formatRupiah(calc.total)}</span>
    </div>

    ${
      !user
        ? `
        <div class="muted">Silakan masuk atau daftar terlebih dahulu untuk checkout.</div>
        <button class="btn btn-primary" id="btn-cart-go-auth">Masuk / Daftar</button>
      `
        : `
        <form id="form-checkout" class="form-grid">
          <div class="field">
            <label>Jenis Layanan</label>
            <select class="select" name="serviceType" id="checkout-service-type">
              <option value="Takeaway">Takeaway</option>
              <option value="Dine-In">Dine-In</option>
              <option value="Delivery">Delivery</option>
            </select>
          </div>
          <div class="field hidden" id="checkout-address-wrap">
            <label>Alamat Pengantaran</label>
            <textarea class="textarea" name="address" rows="2" placeholder="Alamat lengkap pengiriman"></textarea>
          </div>
          <div class="field">
            <label>Metode Pembayaran</label>
            <select class="select" name="paymentMethod" id="checkout-payment-method">
              <option value="Tunai di Kasir">Tunai di Kasir</option>
              ${db.settings.qrisEnabled ? '<option value="QRIS">QRIS (batas bayar 2 menit)</option>' : ''}
              ${db.settings.transferEnabled ? '<option value="Transfer">Transfer (batas bayar 2 menit)</option>' : ''}
            </select>
            <div class="muted" id="payment-rule-hint" style="margin-top:4px;"></div>
          </div>
          <div class="field">
            <label>Catatan (opsional)</label>
            <input class="input" name="notes" placeholder="Tanpa pedas, dll." />
          </div>
          <button type="submit" class="btn btn-primary" ${!db.settings.storeOpen ? 'disabled' : ''}>
            ${db.settings.storeOpen ? 'Pesan Sekarang' : 'Toko Sedang Tutup'}
          </button>
        </form>
      `
    }
  `;

  body.querySelectorAll('[data-qty-dec]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-qty-dec');
      const idx = cart.findIndex((c) => c.menuId === id);
      if (idx >= 0) {
        cart[idx].qty -= 1;
        if (cart[idx].qty <= 0) cart.splice(idx, 1);
      }
      renderTopbar();
      openCartModal();
    });
  });

  body.querySelectorAll('[data-qty-inc]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-qty-inc');
      const item = cart.find((c) => c.menuId === id);
      if (item) item.qty += 1;
      renderTopbar();
      openCartModal();
    });
  });

  const goAuth = document.getElementById('btn-cart-go-auth');
  if (goAuth) {
    goAuth.addEventListener('click', () => {
      modal.classList.add('hidden');
      currentView = 'auth';
      render();
    });
  }

  const serviceSelect = document.getElementById('checkout-service-type');
  const paymentSelect = document.getElementById('checkout-payment-method');
  const addrWrap = document.getElementById('checkout-address-wrap');
  const ruleHint = document.getElementById('payment-rule-hint');

  function syncPaymentOptions() {
    if (!serviceSelect || !paymentSelect) return;
    const isDelivery = serviceSelect.value === 'Delivery';
    addrWrap.classList.toggle('hidden', !isDelivery);

    const existingCod = paymentSelect.querySelector('option[value="COD"]');
    if (isDelivery && !existingCod) {
      const opt = document.createElement('option');
      opt.value = 'COD';
      opt.textContent = 'COD (Bayar di Tempat)';
      paymentSelect.appendChild(opt);
    } else if (!isDelivery && existingCod) {
      if (paymentSelect.value === 'COD') paymentSelect.value = 'Tunai di Kasir';
      existingCod.remove();
    }

    const isDigital = paymentSelect.value === 'QRIS' || paymentSelect.value === 'Transfer';
    ruleHint.textContent = isDigital
      ? 'Batas pembayaran 2 menit hanya berlaku untuk QRIS / Transfer yang menunggu konfirmasi.'
      : 'Pesanan Tunai di Kasir / COD tidak dibatalkan otomatis.';
  }

  if (serviceSelect && paymentSelect) {
    serviceSelect.addEventListener('change', syncPaymentOptions);
    paymentSelect.addEventListener('change', syncPaymentOptions);
    syncPaymentOptions();
  }

  const checkoutForm = document.getElementById('form-checkout');
  if (checkoutForm) {
    checkoutForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const fd = new FormData(checkoutForm);
      const serviceType = String(fd.get('serviceType') || 'Takeaway');
      const paymentMethod = String(fd.get('paymentMethod') || 'Tunai di Kasir');
      const address = String(fd.get('address') || '').trim();
      const notes = String(fd.get('notes') || '').trim();

      if (paymentMethod === 'COD' && serviceType !== 'Delivery') {
        showToast('COD hanya tersedia untuk layanan Delivery.', 'danger');
        return;
      }
      if (serviceType === 'Delivery' && !address) {
        showToast('Isi alamat pengantaran untuk Delivery.', 'danger');
        return;
      }

      const freshCalc = calculateOrderFromMenus(db, cart);
      if (freshCalc.items.length === 0) {
        showToast('Menu yang dipilih sudah habis atau dihapus.', 'danger');
        return;
      }

      const isDigital = paymentMethod === 'QRIS' || paymentMethod === 'Transfer';
      const now = Date.now();
      const newOrder = {
        id: generateUniqueOrderId(db),
        customerId: user.id,
        customerName: user.name,
        customerPhone: user.phone || '',
        serviceType,
        address,
        paymentMethod,
        paymentStatus: 'Belum Dibayar',
        status: isDigital ? 'Menunggu Konfirmasi' : 'Menunggu Diproses',
        notes,
        items: freshCalc.items,
        total: freshCalc.total,
        createdAt: new Date(now).toISOString(),
        checkoutExpiresAt: isDigital ? new Date(now + PAYMENT_TIMEOUT_MS).toISOString() : null,
        cancelReason: '',
        cancelNoticeShown: false,
        source: 'customer'
      };

      db.orders.push(newOrder);
      saveDb(db, { kind: 'new_order', orderId: newOrder.id });

      cart = [];
      modal.classList.add('hidden');
      currentView = 'history';
      showToast(`Pesanan ${newOrder.id} berhasil dibuat!`, 'success');
      render();
    });
  }

  modal.classList.remove('hidden');
}

function renderHistoryView(root) {
  const user = getCurrentUser();
  if (!user) {
    root.innerHTML = `<section class="panel"><div class="muted">Silakan masuk untuk melihat riwayat pesanan Anda sendiri.</div></section>`;
    return;
  }

  // Pelanggan hanya melihat pesanannya sendiri
  const myOrders = db.orders
    .filter((o) => o.customerId === user.id)
    .slice()
    .reverse();

  root.innerHTML = `
    <section class="panel">
      <h2>Riwayat Pesanan Saya</h2>
      ${
        myOrders.length === 0
          ? `<div class="muted">Belum ada pesanan.</div>`
          : `<div class="order-list">
              ${myOrders
                .map((o) => {
                  const badge = getStatusBadge(o);
                  const isDigitalWaiting =
                    (o.paymentMethod === 'QRIS' || o.paymentMethod === 'Transfer') &&
                    o.status === 'Menunggu Konfirmasi' &&
                    o.paymentStatus !== 'Lunas' &&
                    o.checkoutExpiresAt;
                  const msLeft = isDigitalWaiting
                    ? new Date(o.checkoutExpiresAt).getTime() - Date.now()
                    : 0;
                  const canCancel =
                    o.customerId === user.id &&
                    o.paymentStatus !== 'Lunas' &&
                    !['Dibatalkan', 'Ditolak', 'Dikerjakan', 'Selesai'].includes(o.status);

                  return `
                    <article class="order-card">
                      <div class="row-between">
                        <div>
                          <strong>${o.id}</strong>
                          <div class="muted">${o.serviceType} • ${o.paymentMethod} (${o.paymentStatus})</div>
                        </div>
                        <span class="badge ${badge.cls}">${badge.text}</span>
                      </div>
                      <div class="order-items">
                        ${o.items.map((i) => `${i.qty}x ${escapeHtml(i.name)}`).join(', ')}
                      </div>
                      <div class="row-between">
                        <strong>${formatRupiah(o.total)}</strong>
                        <div class="row-gap">
                          ${
                            db.settings.cashierWhatsapp
                              ? `<a class="btn btn-outline btn-sm" target="_blank" rel="noopener" href="${buildWaLink(
                                  db.settings.cashierWhatsapp,
                                  buildOrderSummaryText(o)
                                )}">Kirim ke WA Kasir</a>`
                              : ''
                          }
                          ${
                            canCancel
                              ? `<button class="btn btn-danger btn-sm" data-cancel-own="${o.id}">Batalkan</button>`
                              : ''
                          }
                        </div>
                      </div>
                      ${
                        isDigitalWaiting && msLeft > 0
                          ? `<div class="order-timer">Batas bayar ${o.paymentMethod}: <span data-countdown="${o.id}">${formatCountdown(msLeft)}</span></div>`
                          : ''
                      }
                      ${o.cancelReason ? `<div class="muted" style="color:#b91c1c;">${escapeHtml(o.cancelReason)}</div>` : ''}
                    </article>
                  `;
                })
                .join('')}
            </div>`
      }
    </section>
  `;

  root.querySelectorAll('[data-cancel-own]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-cancel-own');
      const order = db.orders.find((o) => o.id === id && o.customerId === user.id);
      if (!order) return;
      order.status = 'Dibatalkan';
      order.cancelReason = 'Dibatalkan oleh pelanggan';
      saveDb(db);
      showToast(`Pesanan ${order.id} dibatalkan.`, 'info');
      render();
    });
  });
}

function openReceiptModal(order) {
  const modal = document.getElementById('receipt-modal');
  const body = document.getElementById('receipt-modal-body');
  const lines = [
    db.settings.storeName || 'HaiMIGOSz',
    db.settings.storeAddress || '(Alamat toko belum diisi)',
    '--------------------------------',
    `Order   : ${order.id}`,
    `Pelanggan: ${order.customerName}`,
    `Layanan : ${order.serviceType}`,
    `Bayar   : ${order.paymentMethod} (${order.paymentStatus})`,
    '--------------------------------',
    ...order.items.map(
      (i) => `${i.qty}x ${i.name}
   ${formatRupiah(i.price)} -> ${formatRupiah(i.subtotal)}`
    ),
    '--------------------------------',
    `TOTAL   : ${formatRupiah(order.total)}`,
    'Terima kasih telah memesan!'
  ];
  body.innerHTML = `<div class="receipt">${escapeHtml(lines.join('
'))}</div>`;
  modal.classList.remove('hidden');
}

function renderCashierView(root) {
  const user = getCurrentUser();
  if (!user || (user.role !== 'cashier' && user.role !== 'admin')) {
    root.innerHTML = `<section class="panel"><div class="muted">Akses khusus Kasir / Admin.</div></section>`;
    return;
  }

  const paidRevenue = getPaidRevenue(db);
  const paidCount = db.orders.filter((o) => o.paymentStatus === 'Lunas').length;

  let bodyHtml = '';
  if (cashierTab === 'orders') {
    const orders = db.orders.slice().reverse();
    bodyHtml = `
      <div class="stats-grid" style="margin-bottom:12px;">
        <div class="stat-card">
          <div class="stat-label">Omzet Selesai / Dibayar (Lunas)</div>
          <div class="stat-value">${formatRupiah(paidRevenue)}</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">Pesanan Lunas</div>
          <div class="stat-value">${paidCount}</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">Total Pesanan</div>
          <div class="stat-value">${db.orders.length}</div>
        </div>
      </div>

      <div class="order-list">
        ${
          orders.length === 0
            ? `<div class="muted">Belum ada pesanan masuk.</div>`
            : orders
                .map((o) => {
                  const badge = getStatusBadge(o);
                  const isFinal = ['Dibatalkan', 'Ditolak', 'Selesai'].includes(o.status);
                  return `
                    <article class="order-card">
                      <div class="row-between">
                        <div>
                          <strong>${o.id} • ${escapeHtml(o.customerName)}</strong>
                          <div class="muted">${o.serviceType} • ${o.paymentMethod} • ${o.paymentStatus}</div>
                        </div>
                        <span class="badge ${badge.cls}">${badge.text}</span>
                      </div>
                      <div class="order-items">${o.items.map((i) => `${i.qty}x ${escapeHtml(i.name)}`).join(', ')}</div>
                      <div class="row-between">
                        <strong>${formatRupiah(o.total)}</strong>
                        <div class="row-gap">
                          ${
                            !isFinal && o.status !== 'Dikerjakan'
                              ? `<button class="btn btn-primary btn-sm" data-cashier-work="${o.id}">Kerjakan</button>`
                              : ''
                          }
                          ${
                            o.paymentStatus !== 'Lunas' && !['Dibatalkan', 'Ditolak'].includes(o.status)
                              ? `<button class="btn btn-warn btn-sm" data-cashier-paid="${o.id}">Tandai Lunas</button>`
                              : ''
                          }
                          ${
                            !isFinal
                              ? `<button class="btn btn-danger btn-sm" data-cashier-reject="${o.id}">Tolak</button>`
                              : ''
                          }
                          <button class="btn btn-outline btn-sm" data-cashier-receipt="${o.id}">Struk</button>
                        </div>
                      </div>
                    </article>
                  `;
                })
                .join('')
        }
      </div>
    `;
  } else if (cashierTab === 'pos') {
    const menus = getActiveMenus(db).filter((m) => m.available);
    const calc = calculateOrderFromMenus(db, posCart);
    bodyHtml = `
      <h3>Order Kasir Cepat (POS)</h3>
      <div class="menu-grid" style="margin-bottom:12px;">
        ${menus
          .map(
            (m) => `
            <div class="menu-card" style="padding:10px;">
              <strong>${escapeHtml(m.name)}</strong>
              <div class="menu-price">${formatRupiah(m.price)}</div>
              <button class="btn btn-primary btn-sm" data-pos-add="${m.id}">+ Tambah</button>
            </div>
          `
          )
          .join('')}
      </div>
      <form id="form-pos-checkout" class="form-grid">
        <div class="muted">
          Item POS: ${calc.items.length ? calc.items.map((i) => `${i.qty}x ${i.name}`).join(', ') : 'Belum ada'}
        </div>
        <strong>Total: ${formatRupiah(calc.total)}</strong>
        <div class="row-gap">
          <input class="input" name="customerName" placeholder="Nama Pelanggan (opsional)" style="flex:1;" />
          <select class="select" name="serviceType" style="width:140px;">
            <option value="Takeaway">Takeaway</option>
            <option value="Dine-In">Dine-In</option>
          </select>
        </div>
        <button type="submit" class="btn btn-primary" ${calc.items.length === 0 ? 'disabled' : ''}>
          Buat Order &amp; Tandai Lunas (Tunai)
        </button>
      </form>
    `;
  } else {
    bodyHtml = `
      <form id="form-cashier-settings" class="form-grid">
        <div class="field">
          <label>Nomor WhatsApp Kasir</label>
          <input class="input" name="cashierWhatsapp" value="${escapeHtml(db.settings.cashierWhatsapp || '')}" placeholder="0812xxxx" />
        </div>
        <div class="field">
          <label>Alamat Toko</label>
          <textarea class="textarea" name="storeAddress" rows="2" placeholder="Alamat lengkap toko">${escapeHtml(db.settings.storeAddress || '')}</textarea>
        </div>
        <button type="submit" class="btn btn-primary">Simpan Info Toko</button>
      </form>
    `;
  }

  root.innerHTML = `
    <section class="panel">
      <div class="tabs" style="margin-bottom:12px;">
        <button class="tab-btn ${cashierTab === 'orders' ? 'active' : ''}" data-cashier-tab="orders">Pesanan Masuk</button>
        <button class="tab-btn ${cashierTab === 'pos' ? 'active' : ''}" data-cashier-tab="pos">POS Kasir</button>
        <button class="tab-btn ${cashierTab === 'settings' ? 'active' : ''}" data-cashier-tab="settings">Pengaturan Kasir</button>
      </div>
      ${bodyHtml}
    </section>
  `;

  root.querySelectorAll('[data-cashier-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      cashierTab = btn.getAttribute('data-cashier-tab');
      render();
    });
  });

  root.querySelectorAll('[data-cashier-work]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const o = db.orders.find((x) => x.id === btn.getAttribute('data-cashier-work'));
      if (o) {
        o.status = 'Dikerjakan';
        saveDb(db);
        render();
      }
    });
  });

  root.querySelectorAll('[data-cashier-paid]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const o = db.orders.find((x) => x.id === btn.getAttribute('data-cashier-paid'));
      if (o) {
        o.paymentStatus = 'Lunas';
        o.status = 'Selesai';
        saveDb(db);
        showToast(`Order ${o.id} ditandai Lunas.`, 'success');
        render();
      }
    });
  });

  root.querySelectorAll('[data-cashier-reject]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const o = db.orders.find((x) => x.id === btn.getAttribute('data-cashier-reject'));
      if (o) {
        o.status = 'Ditolak';
        o.cancelReason = 'Ditolak oleh kasir';
        saveDb(db);
        render();
      }
    });
  });

  root.querySelectorAll('[data-cashier-receipt]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const o = db.orders.find((x) => x.id === btn.getAttribute('data-cashier-receipt'));
      if (o) openReceiptModal(o);
    });
  });

  root.querySelectorAll('[data-pos-add]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-pos-add');
      const ex = posCart.find((c) => c.menuId === id);
      if (ex) ex.qty += 1;
      else posCart.push({ menuId: id, qty: 1 });
      render();
    });
  });

  const posForm = document.getElementById('form-pos-checkout');
  if (posForm) {
    posForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const fd = new FormData(posForm);
      const calc = calculateOrderFromMenus(db, posCart);
      if (!calc.items.length) return;
      const newOrder = {
        id: generateUniqueOrderId(db),
        customerId: user.id,
        customerName: String(fd.get('customerName') || '').trim() || 'Pelanggan POS',
        customerPhone: '',
        serviceType: String(fd.get('serviceType') || 'Takeaway'),
        address: '',
        paymentMethod: 'Tunai di Kasir',
        paymentStatus: 'Lunas',
        status: 'Selesai',
        notes: 'POS Kasir',
        items: calc.items,
        total: calc.total,
        createdAt: new Date().toISOString(),
        checkoutExpiresAt: null,
        cancelReason: '',
        cancelNoticeShown: true,
        source: 'pos'
      };
      db.orders.push(newOrder);
      posCart = [];
      saveDb(db);
      showToast(`Order POS ${newOrder.id} selesai.`, 'success');
      openReceiptModal(newOrder);
      render();
    });
  }

  const csForm = document.getElementById('form-cashier-settings');
  if (csForm) {
    csForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const fd = new FormData(csForm);
      db.settings.cashierWhatsapp = String(fd.get('cashierWhatsapp') || '').trim();
      db.settings.storeAddress = String(fd.get('storeAddress') || '').trim();
      saveDb(db);
      showToast('Info toko berhasil disimpan.', 'success');
    });
  }
}

function renderAdminView(root) {
  const user = getCurrentUser();
  if (!user || user.role !== 'admin') {
    root.innerHTML = `<section class="panel"><div class="muted">Akses khusus Admin.</div></section>`;
    return;
  }

  let bodyHtml = '';
  if (adminTab === 'store') {
    bodyHtml = `
      <form id="form-admin-store" class="form-grid">
        <div class="field">
          <label>Status Toko</label>
          <select class="select" name="storeOpen">
            <option value="true" ${db.settings.storeOpen ? 'selected' : ''}>Buka</option>
            <option value="false" ${!db.settings.storeOpen ? 'selected' : ''}>Tutup</option>
          </select>
        </div>
        <div class="field">
          <label>Pengumuman (tampil di semua perangkat)</label>
          <input class="input" name="announcement" value="${escapeHtml(db.settings.announcement || '')}" placeholder="Promo hari ini / info jam buka" />
        </div>
        <div class="field">
          <label>QRIS Aktif</label>
          <select class="select" name="qrisEnabled">
            <option value="true" ${db.settings.qrisEnabled ? 'selected' : ''}>Aktif</option>
            <option value="false" ${!db.settings.qrisEnabled ? 'selected' : ''}>Non-aktif</option>
          </select>
        </div>
        <div class="field">
          <label>Transfer Bank Aktif</label>
          <select class="select" name="transferEnabled">
            <option value="true" ${db.settings.transferEnabled ? 'selected' : ''}>Aktif</option>
            <option value="false" ${!db.settings.transferEnabled ? 'selected' : ''}>Non-aktif</option>
          </select>
        </div>
        <button type="submit" class="btn btn-primary">Simpan Pengaturan Toko</button>
      </form>
    `;
  } else if (adminTab === 'menus') {
    const menus = getActiveMenus(db);
    bodyHtml = `
      <form id="form-add-menu" class="form-grid" style="margin-bottom:14px;">
        <h3>Tambah Menu Baru</h3>
        <input class="input" name="name" required placeholder="Nama Menu" />
        <div class="row-gap">
          <input class="input" name="category" placeholder="Kategori (Makanan/Minuman)" style="flex:1;" />
          <input class="input" name="price" type="number" min="0" required placeholder="Harga" style="width:140px;" />
        </div>
        <div class="field">
          <label>Upload Foto Menu (langsung dari perangkat)</label>
          <input class="input" id="menu-photo-input" type="file" accept="image/*" />
        </div>
        <button type="submit" class="btn btn-primary">Tambah Menu</button>
      </form>

      <div class="order-list">
        ${menus
          .map(
            (m) => `
            <div class="order-card">
              <div class="row-between">
                <div class="row-gap">
                  <img src="${m.image || ''}" alt="" style="width:48px;height:48px;object-fit:cover;border-radius:8px;background:#e5e7eb;" />
                  <div>
                    <strong>${escapeHtml(m.name)}</strong>
                    <div class="muted">${formatRupiah(m.price)} • ${m.available ? 'Tersedia' : 'Habis'}</div>
                  </div>
                </div>
                <div class="row-gap">
                  <button class="btn btn-outline btn-sm" data-toggle-menu="${m.id}">
                    ${m.available ? 'Set Habis' : 'Set Tersedia'}
                  </button>
                  <button class="btn btn-danger btn-sm" data-delete-menu="${m.id}">Hapus</button>
                </div>
              </div>
            </div>
          `
          )
          .join('')}
      </div>
    `;
  } else if (adminTab === 'videos') {
    const videos = getActiveVideos(db);
    bodyHtml = `
      <form id="form-add-video" class="form-grid" style="margin-bottom:14px;">
        <h3>Upload Video Promo</h3>
        <input class="input" name="title" placeholder="Judul Promo" required />
        <input class="input" id="promo-video-input" type="file" accept="video/*" required />
        <button type="submit" class="btn btn-primary">Upload Video</button>
      </form>
      <div class="order-list">
        ${videos
          .map(
            (v) => `
            <div class="order-card row-between">
              <strong>${escapeHtml(v.title)}</strong>
              <button class="btn btn-danger btn-sm" data-delete-video="${v.id}">Hapus</button>
            </div>
          `
          )
          .join('')}
      </div>
    `;
  } else {
    bodyHtml = `
      <h3>Akun &amp; Kasir (PIN tidak pernah ditampilkan)</h3>
      <div class="order-list">
        ${db.users
          .map(
            (u) => `
            <div class="order-card">
              <div class="row-between">
                <div>
                  <strong>${escapeHtml(u.name)}</strong>
                  <div class="muted">${escapeHtml(u.phone || u.email || '-')} • Peran: <strong>${u.role}</strong></div>
                </div>
                <div class="row-gap">
                  ${
                    u.role !== 'admin'
                      ? `<button class="btn btn-outline btn-sm" data-toggle-role="${u.id}">
                          ${u.role === 'cashier' ? 'Ubah ke Pelanggan' : 'Jadikan Kasir'}
                        </button>`
                      : `<span class="badge badge-green">Admin</span>`
                  }
                  <button class="btn btn-warn btn-sm" data-reset-pin="${u.id}">Reset PIN</button>
                </div>
              </div>
            </div>
          `
          )
          .join('')}
      </div>
    `;
  }

  root.innerHTML = `
    <section class="panel">
      <div class="tabs" style="margin-bottom:12px;">
        <button class="tab-btn ${adminTab === 'store' ? 'active' : ''}" data-admin-tab="store">Toko</button>
        <button class="tab-btn ${adminTab === 'menus' ? 'active' : ''}" data-admin-tab="menus">Menu</button>
        <button class="tab-btn ${adminTab === 'videos' ? 'active' : ''}" data-admin-tab="videos">Video Promo</button>
        <button class="tab-btn ${adminTab === 'accounts' ? 'active' : ''}" data-admin-tab="accounts">Akun &amp; Kasir</button>
      </div>
      ${bodyHtml}
    </section>
  `;

  root.querySelectorAll('[data-admin-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      adminTab = btn.getAttribute('data-admin-tab');
      pendingMenuImageData = '';
      render();
    });
  });

  const storeForm = document.getElementById('form-admin-store');
  if (storeForm) {
    storeForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const fd = new FormData(storeForm);
      db.settings.storeOpen = fd.get('storeOpen') === 'true';
      db.settings.announcement = String(fd.get('announcement') || '').trim();
      db.settings.qrisEnabled = fd.get('qrisEnabled') === 'true';
      db.settings.transferEnabled = fd.get('transferEnabled') === 'true';
      saveDb(db);
      showToast('Pengaturan toko disimpan & aktif di semua tab/perangkat.', 'success');
      render();
    });
  }

  const menuPhotoInput = document.getElementById('menu-photo-input');
  if (menuPhotoInput) {
    pendingMenuImageData = '';
    menuPhotoInput.addEventListener('change', async () => {
      const f = menuPhotoInput.files && menuPhotoInput.files[0];
      pendingMenuImageData = f ? await fileToDataUrl(f) : '';
    });
  }

  const addMenuForm = document.getElementById('form-add-menu');
  if (addMenuForm) {
    addMenuForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const fd = new FormData(addMenuForm);
      const imageForThisMenu = pendingMenuImageData || '';
      db.menus.push({
        id: 'MN-' + Date.now() + '-' + Math.random().toString(16).slice(2, 5),
        name: String(fd.get('name') || '').trim(),
        category: String(fd.get('category') || 'Menu').trim(),
        price: Math.max(0, Number(fd.get('price') || 0)),
        available: true,
        image: imageForThisMenu,
        deleted: false
      });
      pendingMenuImageData = '';
      saveDb(db);
      showToast('Menu baru ditambahkan.', 'success');
      render();
    });
  }

  root.querySelectorAll('[data-toggle-menu]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const m = db.menus.find((x) => x.id === btn.getAttribute('data-toggle-menu'));
      if (m) {
        m.available = !m.available;
        saveDb(db);
        render();
      }
    });
  });

  root.querySelectorAll('[data-delete-menu]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const m = db.menus.find((x) => x.id === btn.getAttribute('data-delete-menu'));
      if (m) {
        m.deleted = true;
        saveDb(db);
        render();
      }
    });
  });

  const addVideoForm = document.getElementById('form-add-video');
  if (addVideoForm) {
    addVideoForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(addVideoForm);
      const fileInput = document.getElementById('promo-video-input');
      const file = fileInput && fileInput.files ? fileInput.files[0] : null;
      if (!file) return;
      try {
        const dataUrl = await fileToDataUrl(file);
        db.videos.push({
          id: 'VID-' + Date.now(),
          title: String(fd.get('title') || 'Promo').trim(),
          dataUrl,
          deleted: false
        });
        saveDb(db);
        showToast('Video promo berhasil diunggah.', 'success');
        render();
      } catch {
        showToast('Ukuran video terlalu besar untuk penyimpanan lokal browser.', 'danger');
      }
    });
  }

  root.querySelectorAll('[data-delete-video]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const v = db.videos.find((x) => x.id === btn.getAttribute('data-delete-video'));
      if (v) {
        v.deleted = true;
        saveDb(db);
        render();
      }
    });
  });

  root.querySelectorAll('[data-toggle-role]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const u = db.users.find((x) => x.id === btn.getAttribute('data-toggle-role'));
      if (u && u.role !== 'admin') {
        u.role = u.role === 'cashier' ? 'customer' : 'cashier';
        saveDb(db);
        showToast(`Peran ${u.name} diubah menjadi ${u.role}.`, 'success');
        render();
      }
    });
  });

  root.querySelectorAll('[data-reset-pin]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const u = db.users.find((x) => x.id === btn.getAttribute('data-reset-pin'));
      if (!u) return;
      const newPin = window.prompt(`Masukkan PIN baru untuk ${u.name} (minimal 6 karakter):`);
      if (!newPin || newPin.length < 6) {
        showToast('PIN minimal 6 karakter.', 'warn');
        return;
      }
      u.pinHash = await hashPin(newPin);
      saveDb(db);
      showToast(`PIN ${u.name} berhasil diganti.`, 'success');
    });
  });
}

function render() {
  db = loadDb();
  renderAnnouncement();
  renderTopbar();

  const root = document.getElementById('app-root');
  if (currentView === 'auth') renderAuthView(root);
  else if (currentView === 'history') renderHistoryView(root);
  else if (currentView === 'cashier') renderCashierView(root);
  else if (currentView === 'admin') renderAdminView(root);
  else renderCustomerView(root);
}

// Tutup modal
document.querySelectorAll('[data-close]').forEach((el) => {
  el.addEventListener('click', () => {
    const id = el.getAttribute('data-close');
    const modal = document.getElementById(id);
    if (modal) modal.classList.add('hidden');
  });
});

// Klik logo untuk kembali ke beranda
document.getElementById('brand-logo-trigger').addEventListener('click', () => {
  currentView = 'customer';
  render();
});

// Sinkronisasi real-time antar tab
subscribeDbUpdates((meta) => {
  const user = getCurrentUser();
  if (meta && meta.kind === 'new_order' && user && (user.role === 'cashier' || user.role === 'admin')) {
    showToast(`Pesanan baru masuk: ${meta.orderId}!`, 'success');
  }
  render();
});

// Interval evaluasi 2 menit khusus QRIS/Transfer & hitung mundur
setInterval(() => {
  const user = getCurrentUser();
  const expired = evaluateExpiredOrders(db, user, Date.now());
  if (expired.length > 0) {
    expired.forEach((o) => {
      showToast(`Pesanan ${o.id} otomatis dibatalkan (lewat 2 menit).`, 'danger');
    });
    render();
    return;
  }

  document.querySelectorAll('[data-countdown]').forEach((el) => {
    const id = el.getAttribute('data-countdown');
    const o = db.orders.find((x) => x.id === id);
    if (o && o.checkoutExpiresAt) {
      el.textContent = formatCountdown(new Date(o.checkoutExpiresAt).getTime() - Date.now());
    }
  });
}, 1000);

render();
