// js/backoffice-pos.js — Internal Auth, Cashier POS, Admin CRUD & User Password Registry
function openInternalModal(preferredRole = 'admin') {
  const select = document.getElementById('login-role-select');
  if (select && preferredRole) select.value = preferredRole;
  document.getElementById('login-error-msg').classList.add('hidden');
  document.getElementById('internal-login-modal').classList.remove('hidden');
}

function closeInternalModal() {
  document.getElementById('internal-login-modal').classList.add('hidden');
}

function handleInternalLogin(e) {
  e.preventDefault();
  const role = document.getElementById('login-role-select').value;
  const username = document.getElementById('login-username').value.trim();
  const password = document.getElementById('login-password').value;
  const errEl = document.getElementById('login-error-msg');

  if (role === 'admin') {
    if (username === state.settings.adminUser && password === state.settings.adminPass) {
      state.session = { role: 'admin', username, name: 'Administrator' };
    } else {
      errEl.textContent = 'Username atau password Admin tidak sesuai.';
      errEl.classList.remove('hidden');
      return;
    }
  } else {
    const staffUser = (state.settings.staffAccounts || []).find(
      s => s.username === username && s.password === password
    );
    if (!staffUser) {
      errEl.textContent = 'Username atau password Staf Kasir tidak sesuai.';
      errEl.classList.remove('hidden');
      return;
    }
    state.session = { role: 'staff', username: staffUser.username, name: staffUser.name || staffUser.username };
  }

  closeInternalModal();
  document.getElementById('login-username').value = '';
  document.getElementById('login-password').value = '';
  enterBackoffice();
  showToast(`Berhasil masuk sebagai ${role === 'admin' ? 'Admin' : 'Staf Kasir'} (${state.session.name})`, 'success');
}

function logoutInternal() {
  state.session = null;
  document.getElementById('backoffice-workspace').classList.add('hidden');
  showToast('Anda telah keluar dari portal internal.', 'info');
}

function exitBackofficeToStore() {
  document.getElementById('backoffice-workspace').classList.add('hidden');
}

function enterBackoffice() {
  if (!state.session) return;
  const isAdmin = isAdminLoggedIn();
  document.getElementById('backoffice-workspace').classList.remove('hidden');
  document.getElementById('bo-header-title').textContent = isAdmin ? 'HaiMIGOSz Backoffice & POS' : 'HaiMIGOSz Kasir POS';
  document.getElementById('bo-session-badge').textContent = isAdmin ? `ADMIN • ${state.session.username}` : `KASIR • ${state.session.name}`;
  document.getElementById('pos-shift-label').textContent = isAdmin ? 'Mode Admin' : `Kasir Bertugas: ${state.session.name}`;

  document.querySelectorAll('.admin-only-nav, .admin-only-control').forEach(el => {
    el.classList.toggle('hidden', !isAdmin);
  });

  switchBoTab(isAdmin ? state.activeBoTab : 'orders');
  populatePosMenuSelect();
  renderBoOrders();
  if (isAdmin) {
    renderBoMenus();
    renderBoPromos();
    loadSettingsForm();
    renderAdminUsersTable();
    updateCloudIndicators();
  }
}

function toggleBoSidebar(forceOpen) {
  const sidebar = document.getElementById('bo-sidebar');
  const backdrop = document.getElementById('bo-sidebar-backdrop');
  if (!sidebar || !backdrop) return;
  const isClosed = sidebar.classList.contains('-translate-x-full');
  const shouldOpen = typeof forceOpen === 'boolean' ? forceOpen : isClosed;
  sidebar.classList.toggle('-translate-x-full', !shouldOpen);
  backdrop.classList.toggle('hidden', !shouldOpen);
}

function switchBoTab(tabName) {
  if (tabName !== 'orders' && !isAdminLoggedIn()) {
    showToast('Akses tab ini khusus Admin.', 'warning');
    tabName = 'orders';
  }
  state.activeBoTab = tabName;

  document.querySelectorAll('.bo-tab-panel').forEach(panel => {
    panel.classList.toggle('hidden', panel.id !== `bo-tab-${tabName}`);
  });

  document.querySelectorAll('.bo-nav-btn').forEach(btn => {
    const active = btn.dataset.boTab === tabName;
    btn.className = active
      ? 'bo-nav-btn w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-left bg-brand-50 text-brand-700 font-semibold'
      : 'bo-nav-btn w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-left text-stone-700 hover:bg-stone-100';
  });

  toggleBoSidebar(false);
}

function populatePosMenuSelect() {
  const sel = document.getElementById('pos-menu-select');
  if (!sel) return;
  const availableMenus = state.menus.filter(m => m.available !== false);
  sel.innerHTML = availableMenus.map(m => `<option value="${escapeHtml(m.id)}">${escapeHtml(m.name)} (${formatRupiah(m.price)})</option>`).join('');
}

async function createPosOrder(e) {
  e.preventDefault();
  const menuId = document.getElementById('pos-menu-select').value;
  const qty = Math.max(1, Number(document.getElementById('pos-qty').value || 1));
  const menu = state.menus.find(m => m.id === menuId);
  if (!menu) return;

  const order = {
    id: 'POS-' + Date.now().toString().slice(-6),
    createdAt: new Date().toISOString(),
    customerName: document.getElementById('pos-cust-name').value.trim(),
    customerPhone: document.getElementById('pos-cust-phone').value.trim() || '-',
    orderType: 'Kasir POS',
    address: '',
    paymentMethod: 'Kasir POS',
    paymentStatus: 'Lunas',
    notes: `Kasir: ${state.session?.name || state.session?.username || 'staff'}`,
    items: [{ menuId: menu.id, name: menu.name, price: menu.price, qty }],
    total: menu.price * qty,
    status: 'Diproses',
    syncedToCloud: false
  };

  state.orders.unshift(order);
  saveJson(STORAGE_KEYS.ORDERS, state.orders);
  if (state.cloud.connected && state.cloud.webhookUrl) {
    order.syncedToCloud = await sendOrderToCloud(order);
    saveJson(STORAGE_KEYS.ORDERS, state.orders);
  }
  e.target.reset();
  document.getElementById('pos-qty').value = '1';
  renderBoOrders();
  showToast(`Order kasir ${order.id} dibuat`, 'success');
}

async function updateOrderStatus(orderId, newStatus) {
  const order = state.orders.find(o => o.id === orderId);
  if (!order) return;
  order.status = newStatus;
  saveJson(STORAGE_KEYS.ORDERS, state.orders);
  if (state.cloud.connected && state.cloud.webhookUrl) {
    order.syncedToCloud = await sendOrderToCloud(order);
    saveJson(STORAGE_KEYS.ORDERS, state.orders);
  }
  renderBoOrders();
  showToast(`Status ${orderId} diubah menjadi ${newStatus}`, 'info');
}

async function markOrderPaid(orderId, isPaid = true) {
  const order = state.orders.find(o => o.id === orderId);
  if (!order || order.status === 'Dibatalkan') return;
  order.paymentStatus = isPaid ? 'Lunas' : 'Belum Dibayar';
  if (isPaid && order.status === 'Menunggu Konfirmasi') {
    order.status = 'Diproses';
  }
  saveJson(STORAGE_KEYS.ORDERS, state.orders);
  if (state.cloud.connected && state.cloud.webhookUrl) {
    order.syncedToCloud = await sendOrderToCloud(order);
    saveJson(STORAGE_KEYS.ORDERS, state.orders);
  }
  const paidMsg = `PEMBAYARAN ${order.paymentStatus.toUpperCase()}\n${buildOrderSummaryText(order)}`;
  await dispatchWhatsAppNotification(state.settings.staffWhatsapp, paidMsg, 'order_paid_staff');
  await dispatchWhatsAppNotification(order.customerPhone, paidMsg, 'order_paid_customer');
  renderBoOrders();
  renderCustomerHistory();
  showToast(`Status pembayaran ${orderId}: ${order.paymentStatus}`, 'success');
}

function renderBoOrders() {
  const statusFilter = document.getElementById('bo-order-status-filter')?.value || 'ALL';
  const tbody = document.getElementById('bo-orders-tbody');
  if (!tbody) return;

  const totalOrders = state.orders.length;
  const activeOrders = state.orders.filter(o =>
    o.status === 'Menunggu Konfirmasi' || o.status === 'Diproses' || o.status === 'Siap Diambil / Diantar'
  ).length;
  const revenue = state.orders
    .filter(o => o.status !== 'Dibatalkan')
    .reduce((sum, o) => sum + Number(o.total || 0), 0);

  document.getElementById('kpi-total-orders').textContent = String(totalOrders);
  document.getElementById('kpi-active-orders').textContent = String(activeOrders);
  document.getElementById('kpi-revenue').textContent = formatRupiah(revenue);
  document.getElementById('bo-pending-count').textContent = String(activeOrders);

  const list = state.orders.filter(o => statusFilter === 'ALL' || o.status === statusFilter);
  if (!list.length) {
    tbody.innerHTML = `<tr><td colspan="7" class="py-8 px-4 text-center text-stone-400">Belum ada data pesanan.</td></tr>`;
    return;
  }

  const statuses = ['Menunggu Konfirmasi', 'Diproses', 'Siap Diambil / Diantar', 'Selesai', 'Dibatalkan'];
  tbody.innerHTML = list.map(o => `
    <tr class="hover:bg-stone-50">
      <td class="py-3 px-4">
        <div class="font-semibold text-stone-900">${escapeHtml(o.id)}</div>
        <div class="text-xs text-stone-400">${new Date(o.createdAt).toLocaleTimeString('id-ID')}</div>
      </td>
      <td class="py-3 px-4">
        <div class="font-medium text-stone-800">${escapeHtml(o.customerName)}</div>
        <div class="text-xs text-stone-500">${escapeHtml(o.orderType)} • ${escapeHtml(o.customerPhone)}</div>
      </td>
      <td class="py-3 px-4 text-xs text-stone-600">
        ${(o.items || []).map(i => `${escapeHtml(i.name)} x${i.qty}`).join(', ')}
      </td>
      <td class="py-3 px-4 font-semibold text-stone-900">${formatRupiah(o.total)}</td>
      <td class="py-3 px-4">
        <span class="text-xs px-2 py-0.5 rounded-full ${o.syncedToCloud ? 'bg-emerald-100 text-emerald-800' : 'bg-stone-100 text-stone-600'}">
          ${o.syncedToCloud ? 'Synced' : 'Lokal'}
        </span>
      </td>
      <td class="py-3 px-4">
        <div class="space-y-1">
          <select onchange="updateOrderStatus('${escapeHtml(o.id)}', this.value)" class="px-2.5 py-1 rounded-lg border border-stone-300 text-xs bg-white font-medium">
            ${statuses.map(st => `<option value="${st}" ${o.status === st ? 'selected' : ''}>${st}</option>`).join('')}
          </select>
          <div>
            <button type="button" onclick="markOrderPaid('${escapeHtml(o.id)}', ${o.paymentStatus !== 'Lunas'})" class="text-[11px] px-2 py-0.5 rounded font-semibold ${o.paymentStatus === 'Lunas' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}">
              ${o.paymentStatus === 'Lunas' ? 'Lunas' : 'Belum Bayar'}
            </button>
          </div>
        </div>
      </td>
      <td class="py-3 px-4 text-right space-y-1">
        <div class="flex justify-end gap-1">
          <button type="button" onclick="openReceiptModal('${escapeHtml(o.id)}')" class="text-xs px-2.5 py-1 rounded-lg bg-stone-200 hover:bg-stone-300 text-stone-800 font-medium">Struk</button>
          <button type="button" onclick="openWhatsAppDirect('${escapeHtml(o.customerPhone)}', 'Update Pesanan ' + '${escapeHtml(o.id)}' + ': Status ' + '${escapeHtml(o.status)}' + ' (' + '${escapeHtml(o.paymentStatus || 'Belum Dibayar')}' + ')')" class="text-xs px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-medium">WA</button>
        </div>
        <div class="text-[10px] text-stone-400">Item terkunci</div>
      </td>
    </tr>
  `).join('');
}

function saveMenuItem(e) {
  e.preventDefault();
  if (!isAdminLoggedIn()) return showToast('Hanya Admin yang dapat mengubah menu.', 'error');

  const editId = document.getElementById('menu-edit-id').value;
  const name = document.getElementById('menu-name-input').value.trim();
  const category = document.getElementById('menu-cat-input').value;
  const price = Number(document.getElementById('menu-price-input').value);
  const image = document.getElementById('menu-img-input').value.trim() || state.pendingUploadedMenuUrl;

  if (editId) {
    const item = state.menus.find(m => m.id === editId);
    if (item) {
      item.name = name;
      item.category = category;
      item.price = price;
      if (image) item.image = image;
    }
  } else {
    state.menus.push({
      id: 'm-' + Date.now().toString().slice(-6),
      name,
      category,
      price,
      available: true,
      image: image || 'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?auto=format&fit=crop&w=800&q=80'
    });
  }

  saveJson(STORAGE_KEYS.MENUS, state.menus);
  resetMenuForm();
  renderMenus();
  renderBoMenus();
  populatePosMenuSelect();
  showToast('Menu berhasil disimpan', 'success');
}

function editMenuItem(id) {
  const item = state.menus.find(m => m.id === id);
  if (!item) return;
  document.getElementById('menu-edit-id').value = item.id;
  document.getElementById('menu-name-input').value = item.name;
  document.getElementById('menu-cat-input').value = item.category;
  document.getElementById('menu-price-input').value = item.price;
  document.getElementById('menu-img-input').value = item.image || '';
}

function toggleMenuAvailability(id) {
  const item = state.menus.find(m => m.id === id);
  if (!item) return;
  item.available = item.available === false ? true : false;
  saveJson(STORAGE_KEYS.MENUS, state.menus);
  renderMenus();
  renderBoMenus();
  populatePosMenuSelect();
}

function deleteMenuItem(id) {
  if (!isAdminLoggedIn()) return;
  state.menus = state.menus.filter(m => m.id !== id);
  saveJson(STORAGE_KEYS.MENUS, state.menus);
  renderMenus();
  renderBoMenus();
  populatePosMenuSelect();
  showToast('Menu dihapus', 'info');
}

function resetMenuForm() {
  state.pendingUploadedMenuUrl = '';
  document.getElementById('menu-edit-id').value = '';
  document.getElementById('menu-name-input').value = '';
  document.getElementById('menu-price-input').value = '';
  document.getElementById('menu-img-input').value = '';
  const fileEl = document.getElementById('menu-img-file');
  if (fileEl) fileEl.value = '';
  const statusEl = document.getElementById('menu-upload-status');
  if (statusEl) statusEl.textContent = '';
}

function renderBoMenus() {
  const list = document.getElementById('bo-menu-list');
  if (!list) return;
  list.innerHTML = state.menus.map(m => `
    <div class="bg-white p-4 rounded-2xl border border-stone-200 flex items-center justify-between gap-3">
      <div>
        <p class="font-bold text-sm text-stone-900">${escapeHtml(m.name)}</p>
        <p class="text-xs text-stone-500">${escapeHtml(m.category)} • ${formatRupiah(m.price)}</p>
      </div>
      <div class="flex items-center gap-1.5">
        <button type="button" onclick="toggleMenuAvailability('${escapeHtml(m.id)}')" class="text-xs px-2.5 py-1 rounded-lg font-medium ${m.available !== false ? 'bg-emerald-100 text-emerald-800' : 'bg-stone-200 text-stone-600'}">
          ${m.available !== false ? 'Tersedia' : 'Habis'}
        </button>
        <button type="button" onclick="editMenuItem('${escapeHtml(m.id)}')" class="text-xs px-2.5 py-1 rounded-lg bg-stone-100 hover:bg-stone-200">Edit</button>
        <button type="button" onclick="deleteMenuItem('${escapeHtml(m.id)}')" class="text-xs px-2.5 py-1 rounded-lg bg-rose-100 hover:bg-rose-200 text-rose-700">Hapus</button>
      </div>
    </div>
  `).join('');
}

function addPromoVideo(e) {
  e.preventDefault();
  if (!isAdminLoggedIn()) return;
  const title = document.getElementById('promo-title-input').value.trim();
  const url = document.getElementById('promo-url-input').value.trim() || state.pendingUploadedPromoUrl;
  state.promos.unshift({ id: 'v-' + Date.now().toString().slice(-6), title, url });
  saveJson(STORAGE_KEYS.PROMOS, state.promos);
  state.pendingUploadedPromoUrl = '';
  e.target.reset();
  const st = document.getElementById('promo-upload-status');
  if (st) st.textContent = '';
  renderPromos();
  renderBoPromos();
  showToast('Video promo ditambahkan', 'success');
}

function deletePromoVideo(id) {
  if (!isAdminLoggedIn()) return;
  state.promos = state.promos.filter(p => p.id !== id);
  saveJson(STORAGE_KEYS.PROMOS, state.promos);
  renderPromos();
  renderBoPromos();
}

function renderBoPromos() {
  const list = document.getElementById('bo-promo-list');
  if (!list) return;
  list.innerHTML = state.promos.map(p => `
    <div class="bg-white p-4 rounded-2xl border border-stone-200 flex items-center justify-between gap-3">
      <div class="truncate">
        <p class="font-bold text-sm text-stone-900 truncate">${escapeHtml(p.title)}</p>
        <p class="text-xs text-stone-500 truncate">${escapeHtml(p.url)}</p>
      </div>
      <button type="button" onclick="deletePromoVideo('${escapeHtml(p.id)}')" class="text-xs px-3 py-1.5 rounded-lg bg-rose-100 hover:bg-rose-200 text-rose-700 shrink-0">Hapus</button>
    </div>
  `).join('');
}

function toggleRegularOrderByAdmin() {
  if (!isAdminLoggedIn()) return showToast('Hanya Admin yang dapat mengubah status Order Biasa.', 'error');
  state.settings.regularOrderOpen = !state.settings.regularOrderOpen;
  saveJson(STORAGE_KEYS.SETTINGS, state.settings);
  applySettingsToUi();
  showToast(`Order Biasa sekarang ${state.settings.regularOrderOpen ? 'DIBUKA' : 'DITUTUP'}`, 'info');
}

function loadSettingsForm() {
  const isAdmin = isAdminLoggedIn();
  document.getElementById('setting-store-name').value = state.settings.storeName || DEFAULT_SETTINGS.storeName;
  document.getElementById('setting-footer-info').value = state.settings.footerInfo || '';
  document.getElementById('setting-announcement').value = state.settings.announcement || '';
  document.getElementById('setting-gmail-address').value = state.settings.gmailAddress || '';
  document.getElementById('setting-gdrive-url').value = state.settings.googleDriveUrl || '';
  document.getElementById('setting-bank-name').value = state.settings.bankName || '';
  document.getElementById('setting-bank-account-number').value = state.settings.bankAccountNumber || '';
  document.getElementById('setting-bank-account-holder').value = state.settings.bankAccountHolder || '';
  document.getElementById('setting-qris-id').value = state.settings.qrisId || '';
  document.getElementById('setting-qris-image-url').value = state.settings.qrisImageUrl || '';
  document.getElementById('setting-show-qris-checkout').checked = state.settings.showQrisAtCheckout !== false;
  document.getElementById('setting-staff-wa').value = state.settings.staffWhatsapp || DEFAULT_SETTINGS.staffWhatsapp;
  document.getElementById('setting-wa-webhook').value = state.settings.waWebhookUrl || '';
  document.getElementById('setting-wa-auto').checked = state.settings.waAutoSend !== false;

  const notice = document.getElementById('admin-settings-lock-notice');
  if (notice) notice.classList.toggle('hidden', isAdmin);

  document.querySelectorAll('.admin-setting-input').forEach(el => {
    el.disabled = !isAdmin;
    if (el.tagName === 'INPUT' || el.tagName === 'SELECT') {
      el.classList.toggle('bg-stone-100', !isAdmin);
      el.classList.toggle('cursor-not-allowed', !isAdmin);
    } else if (el.tagName === 'BUTTON') {
      el.classList.toggle('opacity-50', !isAdmin);
      el.classList.toggle('cursor-not-allowed', !isAdmin);
    }
  });
}

function saveStoreSettings(e) {
  e.preventDefault();
  if (!isAdminLoggedIn()) {
    return showToast('Hanya Admin yang dapat mengubah pengaturan ini.', 'error');
  }
  state.settings.storeName = document.getElementById('setting-store-name').value.trim() || DEFAULT_SETTINGS.storeName;
  state.settings.footerInfo = document.getElementById('setting-footer-info').value.trim();
  state.settings.announcement = document.getElementById('setting-announcement').value.trim();
  state.settings.gmailAddress = document.getElementById('setting-gmail-address').value.trim();
  state.settings.googleDriveUrl = document.getElementById('setting-gdrive-url').value.trim();
  state.settings.bankName = document.getElementById('setting-bank-name').value.trim();
  state.settings.bankAccountNumber = document.getElementById('setting-bank-account-number').value.trim();
  state.settings.bankAccountHolder = document.getElementById('setting-bank-account-holder').value.trim();
  state.settings.qrisId = document.getElementById('setting-qris-id').value.trim();
  state.settings.qrisImageUrl = document.getElementById('setting-qris-image-url').value.trim();
  state.settings.showQrisAtCheckout = Boolean(document.getElementById('setting-show-qris-checkout').checked);
  state.settings.staffWhatsapp = document.getElementById('setting-staff-wa').value.trim() || DEFAULT_SETTINGS.staffWhatsapp;
  state.settings.waWebhookUrl = document.getElementById('setting-wa-webhook').value.trim();
  state.settings.waAutoSend = Boolean(document.getElementById('setting-wa-auto').checked);

  saveJson(STORAGE_KEYS.SETTINGS, state.settings);
  applySettingsToUi();
  if (typeof renderCheckoutPaymentInfo === 'function') renderCheckoutPaymentInfo();
  showToast('Pengaturan Gmail, Drive, pembayaran & toko disimpan', 'success');
}

function saveStaffAccount(e) {
  e.preventDefault();
  if (!isAdminLoggedIn()) return showToast('Hanya Admin yang dapat mengelola akun staf.', 'error');
  const username = document.getElementById('new-staff-username').value.trim();
  const name = document.getElementById('new-staff-name').value.trim();
  const password = document.getElementById('new-staff-password').value;

  if (!Array.isArray(state.settings.staffAccounts)) state.settings.staffAccounts = [];
  const idx = state.settings.staffAccounts.findIndex(s => s.username === username);
  if (idx >= 0) state.settings.staffAccounts[idx] = { username, name, password };
  else state.settings.staffAccounts.push({ username, name, password });

  saveJson(STORAGE_KEYS.SETTINGS, state.settings);
  e.target.reset();
  renderAdminUsersTable();
  showToast(`Akun kasir ${username} tersimpan`, 'success');
}

function updateUserPasswordByAdmin(role, identifier, newPassword) {
  if (!isAdminLoggedIn() || !newPassword || newPassword.length < 4) return;
  if (role === 'admin') {
    state.settings.adminPass = newPassword;
    saveJson(STORAGE_KEYS.SETTINGS, state.settings);
  } else if (role === 'staff') {
    const s = (state.settings.staffAccounts || []).find(acc => acc.username === identifier);
    if (s) s.password = newPassword;
    saveJson(STORAGE_KEYS.SETTINGS, state.settings);
  } else if (role === 'customer') {
    const c = state.customers.find(cust => cust.phone === identifier);
    if (c) c.pin = newPassword;
    saveJson(STORAGE_KEYS.CUSTOMERS, state.customers);
  }
  renderAdminUsersTable();
  showToast('Password user diperbarui oleh Admin', 'success');
}

function deleteStaffAccount(username) {
  if (!isAdminLoggedIn()) return;
  if ((state.settings.staffAccounts || []).length <= 1) {
    return showToast('Minimal harus ada 1 akun staf kasir aktif.', 'warning');
  }
  state.settings.staffAccounts = state.settings.staffAccounts.filter(s => s.username !== username);
  saveJson(STORAGE_KEYS.SETTINGS, state.settings);
  renderAdminUsersTable();
  showToast(`Akun kasir ${username} dihapus`, 'info');
}

function renderAdminUsersTable() {
  if (!isAdminLoggedIn()) return;
  const tbody = document.getElementById('admin-users-tbody');
  if (!tbody) return;

  const rows = [];
  rows.push(`
    <tr class="bg-amber-50/40">
      <td class="py-2.5 px-3 font-semibold text-amber-900">Admin</td>
      <td class="py-2.5 px-3 font-mono">${escapeHtml(state.settings.adminUser)}</td>
      <td class="py-2.5 px-3">Administrator</td>
      <td class="py-2.5 px-3 font-mono text-stone-800">${escapeHtml(state.settings.adminPass)}</td>
      <td class="py-2.5 px-3 text-right">
        <button type="button" onclick="promptPasswordChange('admin', '${escapeHtml(state.settings.adminUser)}')" class="px-2.5 py-1 rounded bg-stone-200 hover:bg-stone-300 font-medium">Ubah Pass</button>
      </td>
    </tr>
  `);

  (state.settings.staffAccounts || []).forEach(s => {
    rows.push(`
      <tr>
        <td class="py-2.5 px-3 font-semibold text-brand-700">Staf Kasir</td>
        <td class="py-2.5 px-3 font-mono">${escapeHtml(s.username)}</td>
        <td class="py-2.5 px-3">${escapeHtml(s.name)}</td>
        <td class="py-2.5 px-3 font-mono text-stone-800">${escapeHtml(s.password)}</td>
        <td class="py-2.5 px-3 text-right space-x-1">
          <button type="button" onclick="promptPasswordChange('staff', '${escapeHtml(s.username)}')" class="px-2.5 py-1 rounded bg-stone-200 hover:bg-stone-300 font-medium">Ubah Pass</button>
          <button type="button" onclick="deleteStaffAccount('${escapeHtml(s.username)}')" class="px-2.5 py-1 rounded bg-rose-100 hover:bg-rose-200 text-rose-700 font-medium">Hapus</button>
        </td>
      </tr>
    `);
  });

  state.customers.forEach(c => {
    rows.push(`
      <tr>
        <td class="py-2.5 px-3 font-semibold text-emerald-700">Pelanggan</td>
        <td class="py-2.5 px-3 font-mono">${escapeHtml(c.phone)}</td>
        <td class="py-2.5 px-3">${escapeHtml(c.name)}</td>
        <td class="py-2.5 px-3 font-mono text-stone-800">${escapeHtml(c.pin)}</td>
        <td class="py-2.5 px-3 text-right">
          <button type="button" onclick="promptPasswordChange('customer', '${escapeHtml(c.phone)}')" class="px-2.5 py-1 rounded bg-stone-200 hover:bg-stone-300 font-medium">Ubah PIN</button>
        </td>
      </tr>
    `);
  });

  tbody.innerHTML = rows.join('');
}

function promptPasswordChange(role, identifier) {
  if (!isAdminLoggedIn()) return;
  const nextPass = window.prompt(`Masukkan password/PIN baru (min. 4 karakter) untuk ${role} (${identifier}):`);
  if (!nextPass) return;
  if (nextPass.trim().length < 4) return showToast('Password minimal 4 karakter.', 'warning');
  updateUserPasswordByAdmin(role, identifier, nextPass.trim());
}