// js/customer-store.js — Customer Auth, Menu, Cart, Checkout & Receipt
function applySettingsToUi() {
  const open = Boolean(state.settings.regularOrderOpen);
  const badge = document.getElementById('regular-order-badge');
  const closedAlert = document.getElementById('order-closed-alert');
  const adminToggleBtn = document.getElementById('admin-toggle-order-btn');

  if (badge) {
    badge.textContent = open ? 'Order Biasa: Buka' : 'Order Biasa: Tutup';
    badge.className = open
      ? 'hidden xl:inline-flex items-center px-2.5 py-1 rounded-full text-xs font-medium bg-emerald-100 text-emerald-800'
      : 'hidden xl:inline-flex items-center px-2.5 py-1 rounded-full text-xs font-medium bg-rose-100 text-rose-800';
  }
  if (closedAlert) closedAlert.classList.toggle('hidden', open);
  updateCheckoutGateUi();

  if (adminToggleBtn) {
    adminToggleBtn.textContent = open ? 'Aktif' : 'Tutup';
    adminToggleBtn.className = open
      ? 'admin-only-control px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-emerald-600 text-white'
      : 'admin-only-control px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-rose-600 text-white';
  }

  const footerEl = document.getElementById('footer-store-info');
  const annEl = document.getElementById('store-announcement');
  if (footerEl) footerEl.textContent = state.settings.footerInfo || DEFAULT_SETTINGS.footerInfo;
  if (annEl) annEl.textContent = state.settings.announcement || DEFAULT_SETTINGS.announcement;
}

function updateCustomerAuthUi() {
  const authBtn = document.getElementById('customer-auth-btn');
  const logoutBtn = document.getElementById('customer-logout-btn');
  if (isCustomerRegisteredLoggedIn()) {
    if (authBtn) authBtn.textContent = `${state.customerSession.name} (${state.customerSession.phone})`;
    if (logoutBtn) logoutBtn.classList.remove('hidden');
  } else {
    if (authBtn) authBtn.textContent = 'Masuk / Daftar';
    if (logoutBtn) logoutBtn.classList.add('hidden');
  }
  updateCheckoutGateUi();
}

function updateCheckoutGateUi() {
  const gate = document.getElementById('guest-checkout-gate');
  const memberBanner = document.getElementById('registered-member-banner');
  const memberInfo = document.getElementById('member-banner-info');
  const fieldsGroup = document.getElementById('checkout-fields-group');
  const submitBtn = document.getElementById('checkout-submit-btn');
  const isReg = isCustomerRegisteredLoggedIn();
  const isOpen = Boolean(state.settings.regularOrderOpen);

  if (gate) gate.classList.toggle('hidden', isReg);
  if (memberBanner) memberBanner.classList.toggle('hidden', !isReg);
  if (fieldsGroup) fieldsGroup.classList.toggle('opacity-50', !isReg);

  if (isReg) {
    if (memberInfo) memberInfo.textContent = `${state.customerSession.name} • ${state.customerSession.phone}`;
    const nameInput = document.getElementById('cust-name');
    const phoneInput = document.getElementById('cust-phone');
    const addrInput = document.getElementById('cust-address');
    if (nameInput && !nameInput.value) nameInput.value = state.customerSession.name || '';
    if (phoneInput) phoneInput.value = state.customerSession.phone || '';
    if (addrInput && !addrInput.value && document.getElementById('cust-type')?.value === 'Delivery') {
      addrInput.value = state.customerSession.address || '';
    }
  }

  if (submitBtn) {
    submitBtn.disabled = !isOpen || !isReg;
    if (!isOpen) {
      submitBtn.textContent = 'Order Biasa Ditutup';
    } else if (!isReg) {
      submitBtn.textContent = 'Daftar / Masuk untuk Checkout';
    } else {
      submitBtn.textContent = 'Kirim Pesanan & Lanjut Proses';
    }
  }
}

function openCustomerAuthModal(mode = 'login') {
  switchCustomerAuthTab(mode);
  document.getElementById('cust-auth-error')?.classList.add('hidden');
  document.getElementById('cust-reg-error')?.classList.add('hidden');
  document.getElementById('customer-auth-modal').classList.remove('hidden');
}

function closeCustomerAuthModal() {
  document.getElementById('customer-auth-modal').classList.add('hidden');
}

function switchCustomerAuthTab(mode) {
  const isLogin = mode === 'login';
  document.getElementById('cust-auth-title').textContent = isLogin ? 'Masuk Akun Pelanggan' : 'Daftar Akun Pelanggan Baru';
  document.getElementById('cust-login-form').classList.toggle('hidden', !isLogin);
  document.getElementById('cust-register-form').classList.toggle('hidden', isLogin);
  document.getElementById('tab-cust-login').className = isLogin
    ? 'py-2 rounded-lg bg-white text-stone-900 shadow-sm'
    : 'py-2 rounded-lg text-stone-600 hover:text-stone-900';
  document.getElementById('tab-cust-register').className = !isLogin
    ? 'py-2 rounded-lg bg-white text-stone-900 shadow-sm'
    : 'py-2 rounded-lg text-stone-600 hover:text-stone-900';
}

async function handleCustomerRegister(e) {
  e.preventDefault();
  const name = document.getElementById('cust-reg-name').value.trim();
  const phone = normalizePhone(document.getElementById('cust-reg-phone').value.trim());
  const address = document.getElementById('cust-reg-address').value.trim();
  const pin = document.getElementById('cust-reg-pin').value;
  const errEl = document.getElementById('cust-reg-error');

  if (phone.length < 8) {
    errEl.textContent = 'Masukkan nomor HP / WhatsApp yang valid (minimal 8 digit).';
    errEl.classList.remove('hidden');
    return;
  }
  if (state.customers.some(c => normalizePhone(c.phone) === phone)) {
    errEl.textContent = 'Nomor HP ini sudah terdaftar. Silakan masuk di tab Masuk.';
    errEl.classList.remove('hidden');
    return;
  }

  const newCustomer = { name, phone, address, pin, registeredAt: new Date().toISOString() };
  state.customers.push(newCustomer);
  saveJson(STORAGE_KEYS.CUSTOMERS, state.customers);
  state.customerSession = { name: newCustomer.name, phone: newCustomer.phone, address: newCustomer.address };
  saveJson(STORAGE_KEYS.CUSTOMER_SESSION, state.customerSession);

  if (state.cloud.connected && state.cloud.webhookUrl) {
    try {
      await fetch(state.cloud.webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ action: 'upsert_customer', customer: newCustomer })
      });
    } catch (err) {}
  }

  updateCustomerAuthUi();
  closeCustomerAuthModal();
  if (isAdminLoggedIn()) renderAdminUsersTable();
  showToast(`Selamat datang, ${name}! Akun Anda sudah terdaftar dan siap checkout.`, 'success');
}

function handleCustomerLogin(e) {
  e.preventDefault();
  const phone = normalizePhone(document.getElementById('cust-login-phone').value.trim());
  const pin = document.getElementById('cust-login-pin').value;
  const errEl = document.getElementById('cust-auth-error');

  const found = state.customers.find(c => normalizePhone(c.phone) === phone && c.pin === pin);
  if (!found) {
    errEl.textContent = 'Nomor HP belum terdaftar atau PIN salah. Silakan daftar baru jika belum memiliki akun.';
    errEl.classList.remove('hidden');
    return;
  }

  state.customerSession = { name: found.name, phone: found.phone, address: found.address || '' };
  saveJson(STORAGE_KEYS.CUSTOMER_SESSION, state.customerSession);
  updateCustomerAuthUi();
  closeCustomerAuthModal();
  showToast(`Berhasil masuk sebagai ${found.name}`, 'success');
}

function logoutCustomer() {
  state.customerSession = null;
  saveJson(STORAGE_KEYS.CUSTOMER_SESSION, null);
  updateCustomerAuthUi();
  showToast('Akun pelanggan telah keluar.', 'info');
}

async function hydrateOfflineMenuImages() {
  const imgs = document.querySelectorAll('img[data-drive-id]');
  for (const img of imgs) {
    const id = img.getAttribute('data-drive-id');
    if (!id) continue;
    const cached = await getCachedMediaObjectUrl(`drive_${id}`);
    if (cached && img.src !== cached) {
      img.src = cached;
    } else if (navigator.onLine) {
      cacheDriveFileOffline(id, 'image').then((url) => {
        if (url && img.src !== url) img.src = url;
      });
    }
  }
}

async function hydrateOfflinePromoVideos() {
  const vids = document.querySelectorAll('video[data-drive-id]');
  for (const vid of vids) {
    const id = vid.getAttribute('data-drive-id');
    if (!id) continue;
    const cached = await getCachedMediaObjectUrl(`drive_${id}`);
    if (cached) {
      vid.src = cached;
      vid.classList.remove('hidden');
      const wrap = vid.closest('[data-promo-media-wrap]');
      const iframe = wrap?.querySelector('iframe');
      if (iframe) iframe.classList.add('hidden');
    } else if (navigator.onLine) {
      cacheDriveFileOffline(id, 'video').then((url) => {
        if (url) {
          vid.src = url;
          vid.classList.remove('hidden');
          const wrap = vid.closest('[data-promo-media-wrap]');
          const iframe = wrap?.querySelector('iframe');
          if (iframe) iframe.classList.add('hidden');
        }
      });
    }
  }
}

function renderMenus() {
  const grid = document.getElementById('menu-grid');
  if (!grid) return;
  const q = (document.getElementById('menu-search')?.value || '').trim().toLowerCase();
  const cat = document.getElementById('menu-category-filter')?.value || 'ALL';

  const filtered = state.menus.filter(m => {
    const matchCat = cat === 'ALL' || m.category === cat;
    const matchQ = !q || m.name.toLowerCase().includes(q) || m.category.toLowerCase().includes(q);
    return matchCat && matchQ;
  });

  if (!filtered.length) {
    grid.innerHTML = `<div class="col-span-full bg-white rounded-2xl border border-stone-200 p-8 text-center text-sm text-stone-500">Menu tidak ditemukan.</div>`;
    return;
  }

  grid.innerHTML = filtered.map(m => {
    const available = m.available !== false;
    const driveId = getDriveFileId(m.driveFileId || m.image);
    const cachedSrc = driveId ? (blobUrlRegistry.get(`drive_${driveId}`) || '') : '';
    const initialSrc = cachedSrc || (driveId && navigator.onLine ? normalizeDriveMediaUrl(driveId, 'image') : OFFLINE_IMAGE_PLACEHOLDER);

    return `
      <article class="bg-white rounded-2xl border border-stone-200 overflow-hidden shadow-sm flex flex-col justify-between">
        <div>
          <div class="h-44 bg-stone-200 relative overflow-hidden">
            <img
              src="${escapeHtml(initialSrc)}"
              data-drive-id="${escapeHtml(driveId)}"
              onerror="this.onerror=null;this.src=OFFLINE_IMAGE_PLACEHOLDER;"
              alt="${escapeHtml(m.name)}"
              class="w-full h-full object-cover ${available ? '' : 'grayscale opacity-60'}"
            />
            <span class="absolute top-3 left-3 bg-white/95 text-stone-700 text-[11px] font-semibold px-2.5 py-1 rounded-full shadow-sm">${escapeHtml(m.category)}</span>
            ${driveId ? `<span class="absolute bottom-2.5 right-2.5 bg-stone-900/75 text-white text-[10px] px-2 py-0.5 rounded-full">Google Drive</span>` : ''}
            ${!available ? `<span class="absolute top-3 right-3 bg-rose-600 text-white text-[11px] font-semibold px-2.5 py-1 rounded-full">Habis</span>` : ''}
          </div>
          <div class="p-4">
            <h3 class="font-bold text-base text-stone-900">${escapeHtml(m.name)}</h3>
            <p class="text-brand-600 font-bold text-base mt-1">${formatRupiah(m.price)}</p>
          </div>
        </div>
        <div class="px-4 pb-4">
          <button type="button" ${available ? `onclick="addToCart('${escapeHtml(m.id)}')"` : 'disabled'} class="w-full py-2.5 rounded-xl text-sm font-semibold transition ${available ? 'bg-brand-600 hover:bg-brand-700 text-white' : 'bg-stone-200 text-stone-400 cursor-not-allowed'}">
            ${available ? '+ Tambah ke Keranjang' : 'Stok Habis'}
          </button>
        </div>
      </article>
    `;
  }).join('');

  hydrateOfflineMenuImages();
}

function renderPromos() {
  const grid = document.getElementById('promo-grid');
  if (!grid) return;
  const drivePromos = state.promos.filter(p => Boolean(getDriveFileId(p.driveFileId || p.url)));

  if (!drivePromos.length) {
    grid.innerHTML = `<div class="col-span-full bg-white rounded-2xl border border-stone-200 p-6 text-sm text-stone-500">Belum ada video di folder Google Drive (Menu&amp;Promo_Video). Upload video dari panel Admin atau langsung ke folder Google Drive lalu klik Sinkronkan Data.</div>`;
    return;
  }

  grid.innerHTML = drivePromos.map(p => {
    const driveId = getDriveFileId(p.driveFileId || p.url);
    const cachedVideo = driveId ? (blobUrlRegistry.get(`drive_${driveId}`) || '') : '';
    const embedUrl = getDriveVideoEmbedUrl(driveId);

    return `
      <div class="bg-white rounded-2xl border border-stone-200 overflow-hidden shadow-sm">
        <div data-promo-media-wrap class="relative w-full h-60 bg-black">
          <video
            data-drive-id="${escapeHtml(driveId)}"
            src="${escapeHtml(cachedVideo)}"
            controls
            playsinline
            preload="metadata"
            class="w-full h-60 object-cover bg-black ${cachedVideo ? '' : 'hidden'}"
          ></video>
          ${(!cachedVideo && navigator.onLine && embedUrl) ? `<iframe src="${escapeHtml(embedUrl)}" class="w-full h-60 bg-black" allow="autoplay; fullscreen" allowfullscreen loading="lazy"></iframe>` : ''}
          ${(!cachedVideo && !navigator.onLine) ? `<div class="w-full h-60 flex items-center justify-center text-xs text-stone-300 px-4 text-center">Video Google Drive (${escapeHtml(p.title)}) akan otomatis diputar offline setelah sekali disinkronkan saat online.</div>` : ''}
        </div>
        <div class="p-4 flex items-center justify-between gap-2">
          <h3 class="font-semibold text-sm text-stone-900">${escapeHtml(p.title)}</h3>
          <span class="text-[11px] px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 shrink-0">Google Drive</span>
        </div>
      </div>
    `;
  }).join('');

  hydrateOfflinePromoVideos();
}

function addToCart(menuId) {
  if (!state.settings.regularOrderOpen) {
    showToast('Pemesanan reguler sedang ditutup oleh Admin.', 'warning');
    return;
  }
  const menu = state.menus.find(m => m.id === menuId);
  if (!menu || menu.available === false) return;

  const existing = state.cart.find(item => item.menuId === menuId);
  if (existing) existing.qty += 1;
  else state.cart.push({ menuId: menu.id, name: menu.name, price: menu.price, qty: 1 });

  saveJson(STORAGE_KEYS.CART, state.cart);
  updateCartBadge();
  renderCartItems();
  showToast(`${menu.name} ditambahkan ke keranjang`, 'success');
}

function updateCartQty(menuId, delta) {
  const idx = state.cart.findIndex(item => item.menuId === menuId);
  if (idx === -1) return;
  state.cart[idx].qty += delta;
  if (state.cart[idx].qty <= 0) state.cart.splice(idx, 1);
  saveJson(STORAGE_KEYS.CART, state.cart);
  updateCartBadge();
  renderCartItems();
}

function updateCartBadge() {
  const totalQty = state.cart.reduce((sum, i) => sum + i.qty, 0);
  const badge = document.getElementById('cart-count-badge');
  if (badge) badge.textContent = String(totalQty);
}

function openCartDrawer() {
  renderCartItems();
  updateCheckoutGateUi();
  document.getElementById('cart-drawer').classList.remove('hidden');
}

function closeCartDrawer() {
  document.getElementById('cart-drawer').classList.add('hidden');
}

function toggleCustAddressField() {
  const type = document.getElementById('cust-type')?.value;
  const addrInput = document.getElementById('cust-address');
  if (!addrInput) return;
  if (type === 'Dine-In') {
    addrInput.placeholder = 'Nomor Meja (contoh: Meja 04)';
    addrInput.required = true;
  } else if (type === 'Delivery') {
    addrInput.placeholder = 'Alamat Lengkap Pengiriman';
    addrInput.required = true;
    if (isCustomerRegisteredLoggedIn() && !addrInput.value) {
      addrInput.value = state.customerSession.address || '';
    }
  } else {
    addrInput.placeholder = 'Catatan Takeaway (opsional)';
    addrInput.required = false;
  }
}

function renderCartItems() {
  const container = document.getElementById('cart-items-container');
  const totalEl = document.getElementById('cart-total-display');
  const total = state.cart.reduce((sum, i) => sum + i.price * i.qty, 0);
  if (totalEl) totalEl.textContent = formatRupiah(total);
  if (!container) return;

  if (!state.cart.length) {
    container.innerHTML = `<p class="text-center text-sm text-stone-400 py-10">Keranjang masih kosong.</p>`;
    return;
  }

  container.innerHTML = state.cart.map(item => `
    <div class="flex items-center justify-between gap-3 p-3 rounded-xl border border-stone-200 bg-stone-50">
      <div>
        <p class="font-semibold text-sm text-stone-900">${escapeHtml(item.name)}</p>
        <p class="text-xs text-stone-500">${formatRupiah(item.price)} x ${item.qty}</p>
      </div>
      <div class="flex items-center gap-2">
        <button type="button" onclick="updateCartQty('${escapeHtml(item.menuId)}', -1)" class="w-7 h-7 rounded-lg bg-stone-200 hover:bg-stone-300 font-bold text-sm">-</button>
        <span class="text-sm font-semibold w-5 text-center">${item.qty}</span>
        <button type="button" onclick="updateCartQty('${escapeHtml(item.menuId)}', 1)" class="w-7 h-7 rounded-lg bg-stone-200 hover:bg-stone-300 font-bold text-sm">+</button>
      </div>
    </div>
  `).join('');
}

async function processCheckout(e) {
  e.preventDefault();
  if (!isCustomerRegisteredLoggedIn()) {
    showToast('Hanya pelanggan terdaftar yang dapat melakukan checkout.', 'warning');
    openCustomerAuthModal('login');
    return;
  }
  if (!state.settings.regularOrderOpen) {
    showToast('Pemesanan reguler sedang ditutup.', 'error');
    return;
  }
  if (!state.cart.length) {
    showToast('Pilih minimal 1 menu sebelum checkout.', 'warning');
    return;
  }

  const nowIso = new Date().toISOString();
  const order = {
    id: 'ORD-' + Date.now().toString().slice(-6),
    createdAt: nowIso,
    checkoutExpiresAt: new Date(Date.now() + CHECKOUT_TIMEOUT_MS).toISOString(),
    lockedAfterCheckout: true,
    customerName: document.getElementById('cust-name').value.trim() || state.customerSession.name,
    customerPhone: state.customerSession.phone,
    orderType: document.getElementById('cust-type').value,
    address: document.getElementById('cust-address').value.trim(),
    paymentMethod: document.getElementById('cust-payment').value,
    paymentStatus: 'Belum Dibayar',
    notes: document.getElementById('cust-notes').value.trim(),
    items: structuredClone(state.cart),
    total: state.cart.reduce((sum, i) => sum + i.price * i.qty, 0),
    status: 'Menunggu Konfirmasi',
    localUpdatedAt: nowIso,
    syncedToCloud: false
  };

  state.orders.unshift(order);
  saveJson(STORAGE_KEYS.ORDERS, state.orders);

  if (state.cloud.connected && state.cloud.webhookUrl) {
    order.syncedToCloud = await sendOrderToCloud(order);
    saveJson(STORAGE_KEYS.ORDERS, state.orders);
  }

  const staffMsg = `PESANAN BARU MASUK!\n${buildOrderSummaryText(order)}\nBatas bayar: maksimal 2 menit dari checkout.`;
  const custMsg = `Pesanan *${order.id}* telah dicatat.\n• Pesanan sudah checkout dan *tidak dapat diubah*.\n• Pembatalan hanya bisa dilakukan jika *belum dibayar*.\n• Ditunggu maksimal *2 menit* dari checkout; jika lewat/belum bayar maka order otomatis dibatalkan.\n\n${buildOrderSummaryText(order)}`;

  await dispatchWhatsAppNotification(state.settings.staffWhatsapp, staffMsg, 'new_order_staff');
  await dispatchWhatsAppNotification(order.customerPhone, custMsg, 'order_created_customer');

  state.cart = [];
  saveJson(STORAGE_KEYS.CART, state.cart);
  updateCartBadge();
  renderCartItems();
  document.getElementById('checkout-form').reset();
  updateCheckoutGateUi();
  toggleCustAddressField();
  closeCartDrawer();

  showToast(`Pesanan ${order.id} terkunci setelah checkout. Batas bayar maks. 2 menit sebelum otomatis cancel.`, 'warning');
  openCustomerHistoryModal(order.id);
}

async function cancelOrderByCustomer(orderId) {
  const order = state.orders.find(o => o.id === orderId);
  if (!order) return;
  if (order.status === 'Dibatalkan' || order.status === 'Selesai') {
    return showToast('Pesanan tidak dapat dibatalkan lagi.', 'warning');
  }
  if (order.paymentStatus === 'Lunas') {
    return showToast('Pesanan sudah dibayar (Lunas) sehingga tidak dapat dibatalkan.', 'error');
  }

  order.status = 'Dibatalkan';
  order.cancelReason = 'Dibatalkan pelanggan (belum dibayar)';
  order.localUpdatedAt = new Date().toISOString();
  order.syncedToCloud = false;
  saveJson(STORAGE_KEYS.ORDERS, state.orders);
  if (state.cloud.connected && state.cloud.webhookUrl) {
    order.syncedToCloud = await sendOrderToCloud(order);
    saveJson(STORAGE_KEYS.ORDERS, state.orders);
  }
  const cancelMsg = `PESANAN DIBATALKAN (BELUM DIBAYAR)\n${buildOrderSummaryText(order)}`;
  await dispatchWhatsAppNotification(state.settings.staffWhatsapp, cancelMsg, 'order_cancelled_staff');
  await dispatchWhatsAppNotification(order.customerPhone, cancelMsg, 'order_cancelled_customer');
  renderCustomerHistory();
  if (state.session) renderBoOrders();
  showToast(`Pesanan ${orderId} berhasil dibatalkan.`, 'info');
}

function openCustomerHistoryModal(prefillFilter = '') {
  const input = document.getElementById('history-filter-input');
  if (input && prefillFilter) input.value = prefillFilter;
  else if (input && !input.value && isCustomerRegisteredLoggedIn()) input.value = state.customerSession.phone;
  renderCustomerHistory();
  document.getElementById('customer-history-modal').classList.remove('hidden');
}

function closeCustomerHistoryModal() {
  document.getElementById('customer-history-modal').classList.add('hidden');
}

function renderOrderStepProgress(status) {
  if (status === 'Dibatalkan') {
    return `<div class="text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 px-3 py-1.5 rounded-lg">Pesanan Dibatalkan</div>`;
  }
  const currentIdx = ORDER_FLOW_STEPS.indexOf(status);
  return `
    <div class="grid grid-cols-2 sm:grid-cols-4 gap-1.5 pt-1">
      ${ORDER_FLOW_STEPS.map((step, idx) => {
        const done = currentIdx >= idx;
        return `<div class="px-2 py-1.5 rounded-lg border text-[11px] font-medium ${done ? 'bg-emerald-50 border-emerald-300 text-emerald-800' : 'bg-white border-stone-200 text-stone-400'}">${idx + 1}. ${escapeHtml(step)}</div>`;
      }).join('')}
    </div>
  `;
}

function renderCustomerHistory() {
  const list = document.getElementById('customer-history-list');
  if (!list) return;
  const filter = (document.getElementById('history-filter-input')?.value || '').trim().toLowerCase();

  const matches = state.orders.filter(o => {
    if (!filter) return true;
    return (o.customerPhone || '').toLowerCase().includes(filter) ||
           (o.customerName || '').toLowerCase().includes(filter) ||
           (o.id || '').toLowerCase().includes(filter);
  });

  if (!matches.length) {
    list.innerHTML = `<p class="text-center text-sm text-stone-400 py-8">Belum ada riwayat pesanan yang cocok.</p>`;
    return;
  }

  const nowMs = Date.now();
  list.innerHTML = matches.map(o => {
    const isPaid = o.paymentStatus === 'Lunas';
    const isTerminal = o.status === 'Dibatalkan' || o.status === 'Selesai';
    const canCancel = !isPaid && !isTerminal;
    const createdMs = new Date(o.createdAt).getTime();
    const expiresMs = o.checkoutExpiresAt ? new Date(o.checkoutExpiresAt).getTime() : (createdMs + CHECKOUT_TIMEOUT_MS);
    const remSec = Math.max(0, Math.floor((expiresMs - nowMs) / 1000));
    const mm = String(Math.floor(remSec / 60)).padStart(2, '0');
    const ss = String(remSec % 60).padStart(2, '0');

    const orderStatusLabel = o.status || 'Menunggu Konfirmasi';
    const statusBadgeClass = o.status === 'Dibatalkan'
      ? 'bg-rose-100 text-rose-800 border-rose-200'
      : (o.status === 'Selesai'
        ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
        : 'bg-brand-50 text-brand-800 border-brand-200');
    return `
      <div class="p-4 rounded-xl border border-stone-200 bg-stone-50 space-y-2.5">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <span class="font-bold text-sm text-stone-900">${escapeHtml(o.id)}</span>
            <span class="text-xs text-stone-500 ml-2">${new Date(o.createdAt).toLocaleString('id-ID')}</span>
          </div>
          <div class="flex flex-wrap items-center gap-1.5">
            <span class="text-xs font-bold px-3 py-1 rounded-full border ${statusBadgeClass}">Status Order: ${escapeHtml(orderStatusLabel)}</span>
            ${canCancel ? `<button type="button" onclick="cancelOrderByCustomer('${escapeHtml(o.id)}')" class="text-xs px-3 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-semibold">Batalkan Pesanan</button>` : ''}
          </div>
        </div>
        ${renderOrderStepProgress(orderStatusLabel)}
        ${(!isPaid && !isTerminal) ? `<div class="text-[11px] text-amber-800">Batas waktu pembayaran: maksimal 2 menit dari checkout (sisa: <span class="font-mono font-bold">${mm}:${ss}</span>).</div>` : ''}
        ${o.cancelReason ? `<div class="text-rose-700 font-semibold text-xs">Catatan: ${escapeHtml(o.cancelReason)}</div>` : ''}
        <ul class="text-xs text-stone-600 list-disc list-inside">
          ${(o.items || []).map(i => `<li>${escapeHtml(i.name)} x${i.qty} (${formatRupiah(i.price * i.qty)})</li>`).join('')}
        </ul>
        <div class="pt-1 flex items-center justify-between text-xs font-bold text-stone-900 border-t border-stone-200/70">
          <span>Total</span>
          <span>${formatRupiah(o.total)}</span>
        </div>
      </div>
    `;
  }).join('');
}

let activeReceiptOrderId = null;

function openReceiptModal(orderId) {
  if (!state.session || (!isAdminLoggedIn() && !isStaffLoggedIn())) {
    showToast('Cetak struk hanya tersedia untuk Admin dan Staf Kasir.', 'warning');
    return;
  }
  const order = state.orders.find(o => o.id === orderId);
  const area = document.getElementById('receipt-print-area');
  if (!order || !area) return;

  activeReceiptOrderId = order.id;
  const waStatus = document.getElementById('receipt-wa-status');
  if (waStatus) {
    waStatus.classList.add('hidden');
    waStatus.textContent = '';
  }

  const itemsHtml = (order.items || []).map(i => `
    <div class="flex justify-between gap-2">
      <span>${escapeHtml(i.name)} x${i.qty}</span>
      <span>${formatRupiah(i.price * i.qty)}</span>
    </div>
  `).join('');

  area.innerHTML = `
    <div class="text-center border-b border-dashed border-stone-400 pb-2">
      <div class="font-bold text-sm">${escapeHtml(state.settings.storeName || 'HaiMIGOSz Culinary')}</div>
      <div class="text-[10px]">${escapeHtml(state.settings.footerInfo || '')}</div>
    </div>
    <div class="space-y-0.5 text-[11px] border-b border-dashed border-stone-400 pb-2">
      <div>No. Order : <strong>${escapeHtml(order.id)}</strong></div>
      <div>Tanggal   : ${escapeHtml(new Date(order.createdAt).toLocaleString('id-ID'))}</div>
      <div>Pelanggan : ${escapeHtml(order.customerName)} (${escapeHtml(order.customerPhone || '-')})</div>
      <div>Tipe      : ${escapeHtml(order.orderType)} ${order.address ? '(' + escapeHtml(order.address) + ')' : ''}</div>
      <div>Bayar     : ${escapeHtml(order.paymentMethod || 'Kasir')} [${escapeHtml(order.paymentStatus || 'Belum Dibayar')}]</div>
      <div>Status    : ${escapeHtml(order.status)}</div>
    </div>
    <div class="space-y-1 border-b border-dashed border-stone-400 pb-2">
      ${itemsHtml}
    </div>
    <div class="flex justify-between font-bold text-xs pt-1">
      <span>TOTAL</span>
      <span>${formatRupiah(order.total)}</span>
    </div>
    ${order.notes ? `<div class="text-[10px] italic pt-1">Catatan: ${escapeHtml(order.notes)}</div>` : ''}
    <div class="text-center text-[10px] pt-2 border-t border-dashed border-stone-400">
      Terima kasih telah berkunjung!
    </div>
  `;

  document.getElementById('receipt-modal').classList.remove('hidden');
}

function printReceiptAndKeepOpen() {
  if (!state.session || (!isAdminLoggedIn() && !isStaffLoggedIn())) return;
  const modal = document.getElementById('receipt-modal');
  if (modal && modal.classList.contains('hidden') && activeReceiptOrderId) {
    modal.classList.remove('hidden');
  }
  window.print();
  // Ensure pop-up cetak struk stays open after print dialog
  if (modal && activeReceiptOrderId) {
    modal.classList.remove('hidden');
  }
}

async function sendReceiptToCustomerWhatsApp() {
  if (!state.session || (!isAdminLoggedIn() && !isStaffLoggedIn())) return;
  const order = state.orders.find(o => o.id === activeReceiptOrderId);
  if (!order) return;
  const cleanPhone = formatWaNumber(order.customerPhone);
  if (!cleanPhone) {
    showToast('Nomor WhatsApp pemesan tidak tersedia.', 'warning');
    return;
  }
  const msg = `STRUK PESANAN DIKERJAKAN
${buildOrderSummaryText(order)}`;
  await dispatchWhatsAppNotification(order.customerPhone, msg, 'receipt_sent_customer');
  window.open(`https://wa.me/${cleanPhone}?text=${encodeURIComponent(msg)}`, '_blank', 'noopener,noreferrer');

  // Keep pop-up cetak struk open and record status
  const modal = document.getElementById('receipt-modal');
  if (modal) modal.classList.remove('hidden');
  const waStatus = document.getElementById('receipt-wa-status');
  if (waStatus) {
    waStatus.textContent = `Struk dikirim ke WA pemesan (${order.customerPhone}). Pop-up cetak struk tetap terbuka.`;
    waStatus.classList.remove('hidden');
  }
  showToast(`Struk ${order.id} dikirim ke WA pemesan (${order.customerPhone})`, 'success');
}

function closeReceiptModal() {
  activeReceiptOrderId = null;
  document.getElementById('receipt-modal').classList.add('hidden');
}
