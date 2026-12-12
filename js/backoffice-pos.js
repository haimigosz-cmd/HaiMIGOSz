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

  saveJson(STORAGE_KEYS.INTERNAL_SESSION, state.session);
  closeInternalModal();
  document.getElementById('login-username').value = '';
  document.getElementById('login-password').value = '';
  enterBackoffice();
  showToast(`Berhasil masuk sebagai ${role === 'admin' ? 'Admin' : 'Staf Kasir'} (${state.session.name})`, 'success');
}

function logoutInternal() {
  state.session = null;
  try { localStorage.removeItem(STORAGE_KEYS.INTERNAL_SESSION); } catch (e) {}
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

  const canManageMenuImages = isAdmin || isStaffLoggedIn();
  document.querySelectorAll('.admin-only-nav, .admin-only-control').forEach(el => {
    el.classList.toggle('hidden', !isAdmin);
  });

  const allowedTab = (!isAdmin && state.activeBoTab !== 'orders' && state.activeBoTab !== 'menus')
    ? 'orders'
    : (state.activeBoTab || 'orders');
  switchBoTab(allowedTab);
  populatePosMenuSelect();
  renderBoOrders();
  if (canManageMenuImages) {
    renderBoMenus();
    renderMediaAuditPanel();
  }
  if (isAdmin) {
    renderBoPromos();
    loadSettingsForm();
    renderAdminUsersTable();
  }
  updateCloudIndicators();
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
  const canAccessMenus = isAdminLoggedIn() || isStaffLoggedIn();
  if (tabName === 'menus' && !canAccessMenus) {
    showToast('Akses pengaturan gambar menu khusus Admin & Staf Kasir.', 'warning');
    tabName = 'orders';
  } else if (tabName !== 'orders' && tabName !== 'menus' && !isAdminLoggedIn()) {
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
  order.localUpdatedAt = new Date().toISOString();
  order.syncedToCloud = false;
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
  order.localUpdatedAt = new Date().toISOString();
  order.syncedToCloud = false;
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


async function confirmWorkOnOrder(orderId, autoPrintAndWa = true) {
  if (!isAdminLoggedIn() && !isStaffLoggedIn()) return;
  const order = state.orders.find(o => o.id === orderId);
  if (!order) return;

  order.status = 'Diproses';
  order.decisionState = 'Dikerjakan';
  order.decidedBy = state.session?.name || state.session?.username || 'staff';
  order.decidedAt = new Date().toISOString();
  order.localUpdatedAt = new Date().toISOString();
  order.syncedToCloud = false;

  saveJson(STORAGE_KEYS.ORDERS, state.orders);
  if (state.cloud.connected && state.cloud.webhookUrl) {
    order.syncedToCloud = await sendOrderToCloud(order);
    saveJson(STORAGE_KEYS.ORDERS, state.orders);
  }

  renderBoOrders();
  renderCustomerHistory();
  showToast(`Pesanan ${order.id} dikonfirmasi untuk DIKERJAKAN.`, 'success');

  if (autoPrintAndWa) {
    openReceiptModal(order.id);
    const receiptMsg = `PESANAN DIKERJAKAN & STRUK
${buildOrderSummaryText(order)}`;
    await dispatchWhatsAppNotification(order.customerPhone, receiptMsg, 'order_accepted_receipt');
    const cleanPhone = formatWaNumber(order.customerPhone);
    if (cleanPhone && state.settings.waAutoSend) {
      window.open(`https://wa.me/${cleanPhone}?text=${encodeURIComponent(receiptMsg)}`, '_blank', 'noopener,noreferrer');
    }
    const waStatus = document.getElementById('receipt-wa-status');
    if (waStatus && cleanPhone) {
      waStatus.textContent = `Order dikonfirmasi Dikerjakan & struk diteruskan ke WA pemesan (${order.customerPhone}). Pop-up tetap terbuka.`;
      waStatus.classList.remove('hidden');
    }
    setTimeout(() => {
      if (document.getElementById('receipt-modal') && !document.getElementById('receipt-modal').classList.contains('hidden')) {
        window.print();
        document.getElementById('receipt-modal').classList.remove('hidden');
      }
    }, 250);
  }
}

async function confirmRejectOrder(orderId) {
  if (!isAdminLoggedIn() && !isStaffLoggedIn()) return;
  const order = state.orders.find(o => o.id === orderId);
  if (!order) return;

  const reason = window.prompt(`Alasan menolak pesanan ${order.id} (opsional):`, 'Ditolak oleh Admin/Kasir');
  if (reason === null) return;

  order.status = 'Dibatalkan';
  order.decisionState = 'Ditolak';
  order.cancelReason = reason.trim() || 'Ditolak oleh Admin/Kasir';
  order.decidedBy = state.session?.name || state.session?.username || 'staff';
  order.decidedAt = new Date().toISOString();
  order.localUpdatedAt = new Date().toISOString();
  order.syncedToCloud = false;

  saveJson(STORAGE_KEYS.ORDERS, state.orders);
  if (state.cloud.connected && state.cloud.webhookUrl) {
    order.syncedToCloud = await sendOrderToCloud(order);
    saveJson(STORAGE_KEYS.ORDERS, state.orders);
  }

  const rejectMsg = `PESANAN DITOLAK / DIBATALKAN
${buildOrderSummaryText(order)}
Alasan: ${order.cancelReason}`;
  await dispatchWhatsAppNotification(order.customerPhone, rejectMsg, 'order_rejected_customer');
  await dispatchWhatsAppNotification(state.settings.staffWhatsapp, rejectMsg, 'order_rejected_staff');

  renderBoOrders();
  renderCustomerHistory();
  showToast(`Pesanan ${order.id} ditolak & dibatalkan.`, 'warning');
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
  tbody.innerHTML = list.map(o => {
    const needsDecision = o.status === 'Menunggu Konfirmasi' || (o.status === 'Dibatalkan' && !o.decisionState);
    const isCancelled = o.status === 'Dibatalkan';
    return `
    <tr class="hover:bg-stone-50">
      <td class="py-3 px-4">
        <div class="font-semibold text-stone-900">${escapeHtml(o.id)}</div>
        <div class="text-xs text-stone-400">${new Date(o.createdAt).toLocaleTimeString('id-ID')}</div>
        ${needsDecision ? `<span class="inline-block mt-1 text-[10px] font-bold px-2 py-0.5 rounded bg-amber-100 text-amber-800">Perlu Konfirmasi</span>` : ''}
      </td>
      <td class="py-3 px-4">
        <div class="font-medium text-stone-800">${escapeHtml(o.customerName)}</div>
        <div class="text-xs text-stone-500">${escapeHtml(o.orderType)} • ${escapeHtml(o.customerPhone)}</div>
        ${o.cancelReason ? `<div class="text-[11px] text-rose-600 mt-0.5">${escapeHtml(o.cancelReason)}</div>` : ''}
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
      <td class="py-3 px-4 text-right space-y-1.5">
        <div class="flex justify-end flex-wrap gap-1">
          ${!isCancelled ? `<button type="button" onclick="confirmWorkOnOrder('${escapeHtml(o.id)}', true)" class="text-xs px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold">Kerjakan</button>` : ''}
          ${!isCancelled ? `<button type="button" onclick="confirmRejectOrder('${escapeHtml(o.id)}')" class="text-xs px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-semibold">Tolak</button>` : ''}
          <button type="button" onclick="openReceiptModal('${escapeHtml(o.id)}')" class="text-xs px-2.5 py-1 rounded-lg bg-stone-200 hover:bg-stone-300 text-stone-800 font-medium">Struk</button>
        </div>
        <div class="text-[10px] text-stone-400">Item terkunci</div>
      </td>
    </tr>
  `;
  }).join('');
}

async function saveMenuItem(e) {
  e.preventDefault();
  const isAdm = isAdminLoggedIn();
  const isStf = isStaffLoggedIn();
  if (!isAdm && !isStf) {
    return showToast('Hanya Admin & Staf Kasir yang dapat mengatur gambar menu.', 'error');
  }

  const editId = document.getElementById('menu-edit-id').value;
  const name = document.getElementById('menu-name-input').value.trim();
  const category = document.getElementById('menu-cat-input').value;
  const price = Number(document.getElementById('menu-price-input').value);
  const rawImg = document.getElementById('menu-img-input').value.trim() || state.pendingUploadedMenuUrl;
  const driveId = getDriveFileId(state.pendingUploadedMenuFileId || rawImg);

  if (!isAdm && !editId) {
    return showToast('Staf Kasir dapat mengatur gambar pada menu yang tersedia (klik Edit pada menu).', 'warning');
  }

  if (rawImg && !driveId) {
    return showToast('Gambar menu wajib berasal dari Google Drive (upload file atau tempel link Google Drive).', 'warning');
  }

  const normalizedImg = driveId ? normalizeDriveMediaUrl(driveId, 'image') : '';

  if (editId) {
    const item = state.menus.find(m => m.id === editId);
    if (item) {
      if (isAdm) {
        item.name = name;
        item.category = category;
        item.price = price;
      }
      if (driveId) {
        item.driveFileId = driveId;
        item.image = normalizedImg;
        recordMediaAudit('image', item.name || name, normalizedImg);
      }
    }
  } else {
    state.menus.push({
      id: 'm-' + Date.now().toString().slice(-6),
      name,
      category,
      price,
      available: true,
      driveFileId: driveId || '',
      image: normalizedImg
    });
    if (driveId) {
      recordMediaAudit('image', name, normalizedImg);
    }
  }

  saveJson(STORAGE_KEYS.MENUS, state.menus);
  resetMenuForm();
  renderMenus();
  renderBoMenus();
  populatePosMenuSelect();
  if (driveId) cacheDriveFileOffline(driveId, 'image', normalizedImg);
  await syncAllToCloud(false);
  showToast('Gambar & data menu berhasil disimpan & dicatat di riwayat!', 'success');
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

async function addPromoVideo(e) {
  e.preventDefault();
  if (!isAdminLoggedIn()) return;
  const title = document.getElementById('promo-title-input').value.trim();
  const rawUrl = document.getElementById('promo-url-input').value.trim() || state.pendingUploadedPromoUrl;
  const driveId = getDriveFileId(state.pendingUploadedPromoFileId || rawUrl);
  if (!driveId) {
    return showToast('Video promo wajib berasal dari Google Drive (upload video atau tempel link file Google Drive).', 'warning');
  }
  const normalizedUrl = normalizeDriveMediaUrl(driveId, 'video');
  state.promos.unshift({
    id: 'v-' + Date.now().toString().slice(-6),
    title,
    driveFileId: driveId,
    url: normalizedUrl
  });
  recordMediaAudit('video', title, normalizedUrl);
  saveJson(STORAGE_KEYS.PROMOS, state.promos);
  state.pendingUploadedPromoUrl = '';
  state.pendingUploadedPromoFileId = '';
  e.target.reset();
  const st = document.getElementById('promo-upload-status');
  if (st) st.textContent = '';
  renderPromos();
  renderBoPromos();
  cacheDriveFileOffline(driveId, 'video', normalizedUrl);
  await syncAllToCloud(false);
  showToast('Video promo Google Drive ditambahkan & disinkronkan!', 'success');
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
  document.getElementById('setting-store-name').value = state.settings.storeName || DEFAULT_SETTINGS.storeName;
  document.getElementById('setting-footer-info').value = state.settings.footerInfo || '';
  document.getElementById('setting-announcement').value = state.settings.announcement || '';
  document.getElementById('setting-staff-wa').value = state.settings.staffWhatsapp || DEFAULT_SETTINGS.staffWhatsapp;
  document.getElementById('setting-wa-webhook').value = state.settings.waWebhookUrl || '';
  document.getElementById('setting-wa-auto').checked = state.settings.waAutoSend !== false;
}

function saveStoreSettings(e) {
  e.preventDefault();
  if (!isAdminLoggedIn()) return;
  state.settings.storeName = document.getElementById('setting-store-name').value.trim() || DEFAULT_SETTINGS.storeName;
  state.settings.footerInfo = document.getElementById('setting-footer-info').value.trim();
  state.settings.announcement = document.getElementById('setting-announcement').value.trim();
  state.settings.staffWhatsapp = document.getElementById('setting-staff-wa').value.trim() || DEFAULT_SETTINGS.staffWhatsapp;
  state.settings.waWebhookUrl = document.getElementById('setting-wa-webhook').value.trim();
  state.settings.waAutoSend = Boolean(document.getElementById('setting-wa-auto').checked);

  saveJson(STORAGE_KEYS.SETTINGS, state.settings);
  applySettingsToUi();
  showToast('Pengaturan toko & WhatsApp disimpan', 'success');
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


function renderMediaAuditPanel() {
  const summaryEl = document.getElementById('media-audit-summary');
  const historyEl = document.getElementById('media-audit-history');
  if (!summaryEl || !historyEl) return;

  const audit = state.mediaAudit || { lastImageSetter: null, lastVideoSetter: null, history: [] };
  const imgActor = audit.lastImageSetter;
  const vidActor = audit.lastVideoSetter;

  const renderCard = (label, item, badgeClass) => {
    if (!item) {
      return `
        <div class="p-3.5 rounded-xl border border-stone-200 bg-stone-50">
          <div class="flex items-center justify-between">
            <span class="text-xs font-bold text-stone-700">${label}</span>
            <span class="text-[10px] px-2 py-0.5 rounded-full bg-stone-200 text-stone-600">Belum Tercatat</span>
          </div>
          <p class="text-xs text-stone-400 mt-1.5">Belum ada perubahan ${label.toLowerCase()} yang tercatat.</p>
        </div>
      `;
    }
    const timeText = `${new Date(item.timestamp).toLocaleDateString('id-ID')} • ${formatSyncClockDot(item.timestamp)}`;
    return `
      <div class="p-3.5 rounded-xl border border-stone-200 bg-stone-50 space-y-1">
        <div class="flex items-center justify-between gap-2">
          <span class="text-xs font-bold text-stone-900">${label}</span>
          <span class="text-[10px] font-semibold px-2 py-0.5 rounded-full ${badgeClass}">${escapeHtml(item.actorRoleLabel)}</span>
        </div>
        <p class="text-xs text-stone-800">Diatur oleh: <strong>${escapeHtml(item.actorName)}</strong> (${escapeHtml(item.actorUsername)})</p>
        <p class="text-[11px] text-stone-600 truncate">Item: <strong>${escapeHtml(item.targetTitle || '-')}</strong></p>
        <p class="text-[11px] text-stone-500 font-mono">Waktu: ${escapeHtml(timeText)}</p>
      </div>
    `;
  };

  summaryEl.innerHTML =
    renderCard('Pengatur Terakhir Image Menu', imgActor, 'bg-brand-100 text-brand-800') +
    renderCard('Pengatur Terakhir Video Promo', vidActor, 'bg-emerald-100 text-emerald-800');

  const items = Array.isArray(audit.history) ? audit.history.slice(0, 10) : [];
  if (!items.length) {
    historyEl.innerHTML = `<p class="py-3 text-stone-400">Belum ada log aktivitas pengaturan image atau video.</p>`;
    return;
  }

  historyEl.innerHTML = items.map(h => {
    const kindLabel = h.kind === 'video' ? 'VIDEO' : 'IMAGE';
    const kindBadge = h.kind === 'video' ? 'bg-emerald-100 text-emerald-800' : 'bg-brand-100 text-brand-800';
    const clock = formatSyncClockDot(h.timestamp);
    return `
      <div class="py-2 flex flex-wrap items-center justify-between gap-2">
        <div class="flex items-center gap-2">
          <span class="text-[10px] font-bold px-2 py-0.5 rounded ${kindBadge}">${kindLabel}</span>
          <span class="font-semibold text-stone-800">${escapeHtml(h.targetTitle || '-')}</span>
          <span class="text-stone-500">oleh <strong>${escapeHtml(h.actorName)}</strong> (${escapeHtml(h.actorRoleLabel)})</span>
        </div>
        <span class="font-mono text-[11px] text-stone-500">${escapeHtml(clock)}</span>
      </div>
    `;
  }).join('');
}
