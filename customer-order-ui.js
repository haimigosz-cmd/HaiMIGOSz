// js/customer-order-ui.js
// Antarmuka halaman customer HaiMIGOSz:
// - Judul hanya "HaiMIGOSz" dan pembersihan teks lama
// - Pembayaran default Tunai; QRIS non-aktif default hingga diaktifkan Admin
// - Status order langsung tampil setelah klik Tambah Keranjang
// - Hanya Takeaway (tanpa pengiriman)
// - Pembatalan otomatis jika belum dibayar dalam 5 menit
// - Notice pembatalan otomatis hanya tampil untuk customer yang melakukan pemesanan

import {
  ORDER_CONFIG,
  normalizePhoneDigits,
  normalizeStoreSettings,
  getAvailablePaymentMethods,
  createOrderFromCart,
  isOrderOwnedByActiveCustomer,
  evaluateExpiredUnpaidOrders
} from './order-config.js';

export function applyCustomerPageTitle() {
  document.title = ORDER_CONFIG.brandTitle;

  const brandTargets = document.querySelectorAll('[data-brand-title], .brand-title, #store-title, #app-title');
  brandTargets.forEach((el) => {
    el.textContent = ORDER_CONFIG.brandTitle;
  });

  document.querySelectorAll('*').forEach((el) => {
    if (
      el.children.length === 0 &&
      typeof el.textContent === 'string' &&
      (/Pemesanan\s*&\s*Manajemen\s*Kuliner\s*Terintegrasi/i.test(el.textContent) ||
        /\(v\d+\)/i.test(el.textContent))
    ) {
      el.remove();
    }
  });
}

export function formatRupiah(amount = 0) {
  return 'Rp' + Number(amount || 0).toLocaleString('id-ID');
}

export function getRemainingSeconds(order, nowMs = Date.now()) {
  if (order.paymentStatus === 'Lunas' || ['Dibatalkan', 'Selesai'].includes(order.status)) {
    return 0;
  }
  const baseTime = order.createdAt ? new Date(order.createdAt).getTime() : nowMs;
  const expiresAtMs = order.checkoutExpiresAt
    ? new Date(order.checkoutExpiresAt).getTime()
    : baseTime + ORDER_CONFIG.unpaidTimeoutMs;
  return Math.max(0, Math.floor((expiresAtMs - nowMs) / 1000));
}

export function formatCountdown(seconds = 0) {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function showCustomerCancelNotice(container, message, onDismiss = null) {
  if (!container) return;

  if (!message) {
    container.innerHTML = '';
    return;
  }

  container.innerHTML = `
    <div class="gf-cancel-toast" role="alert">
      <span class="gf-cancel-toast-text">${message}</span>
      <button type="button" class="gf-cancel-toast-close" aria-label="Tutup notifikasi">&times;</button>
    </div>
  `;

  const closeBtn = container.querySelector('.gf-cancel-toast-close');
  if (closeBtn) {
    closeBtn.addEventListener('click', () => {
      container.innerHTML = '';
      if (typeof onDismiss === 'function') onDismiss();
    });
  }
}

export function renderMenuCatalog(container, menus = [], onAddToCart = null) {
  if (!container) return;

  if (!Array.isArray(menus) || menus.length === 0) {
    container.innerHTML = '<p class="gf-muted">Menu belum tersedia.</p>';
    return;
  }

  container.innerHTML = menus
    .map(
      (menu) => `
      <div class="gf-menu-card" data-menu-id="${menu.id}">
        <div class="gf-menu-info">
          <div class="gf-menu-name">${menu.name}</div>
          <div class="gf-menu-cat">${menu.category || 'Menu'} • ${ORDER_CONFIG.defaultOrderType}</div>
          <div class="gf-menu-price">${formatRupiah(menu.price)}</div>
        </div>
        <button type="button" class="gf-btn-add" data-add-id="${menu.id}">
          Tambah Keranjang
        </button>
      </div>
    `
    )
    .join('');

  container.querySelectorAll('[data-add-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-add-id');
      const found = menus.find((m) => String(m.id) === String(id));
      if (found && typeof onAddToCart === 'function') {
        onAddToCart(found, 1);
      }
    });
  });
}

export function renderPaymentMethodSelector(
  container,
  storeSettings = {},
  selectedMethod = ORDER_CONFIG.defaultPaymentMethod,
  onSelect = null
) {
  if (!container) return;
  const methods = getAvailablePaymentMethods(storeSettings);
  const currentSelected = methods.some((m) => m.id === selectedMethod)
    ? selectedMethod
    : ORDER_CONFIG.defaultPaymentMethod;

  const activeQris =
    currentSelected === 'QRIS' && storeSettings.qrisEnabled && storeSettings.qrisImage
      ? `<div class="gf-qris-box">
           <img src="${storeSettings.qrisImage}" alt="QRIS ${ORDER_CONFIG.brandTitle}" class="gf-qris-img" />
           <div class="gf-muted">Scan QRIS sebelum batas waktu 5 menit berakhir.</div>
         </div>`
      : '';

  container.innerHTML = `
    <div class="gf-payment-box">
      <div class="gf-section-label">Metode Pembayaran</div>
      ${methods
        .map(
          (m) => `
          <label class="gf-pay-option ${m.id === currentSelected ? 'is-selected' : ''}">
            <div class="gf-pay-row">
              <input
                type="radio"
                name="gfPaymentMethod"
                value="${m.id}"
                ${m.id === currentSelected ? 'checked' : ''}
              />
              <span class="gf-pay-title">${m.label}</span>
            </div>
            <span class="gf-pay-desc">${m.description}</span>
          </label>
        `
        )
        .join('')}
      ${activeQris}
    </div>
  `;

  container.querySelectorAll('input[name="gfPaymentMethod"]').forEach((input) => {
    input.addEventListener('change', (e) => {
      if (typeof onSelect === 'function') {
        onSelect(e.target.value);
      }
    });
  });
}

export function renderOrderStatusBanner(container, cart = [], ownedLatestOrder = null, nowMs = Date.now()) {
  if (!container) return;

  const totalQty = (Array.isArray(cart) ? cart : []).reduce(
    (sum, item) => sum + Number(item.qty || 1),
    0
  );
  const totalAmount = (Array.isArray(cart) ? cart : []).reduce(
    (sum, item) => sum + Number(item.price || 0) * Number(item.qty || 1),
    0
  );

  if (totalQty > 0) {
    const itemSummary = cart.map((it) => `${Number(it.qty || 1)}x ${it.name}`).join(', ');
    container.innerHTML = `
      <div class="gf-status-card gf-status-active">
        <div class="gf-status-top">
          <span class="gf-badge gf-badge-takeaway">${ORDER_CONFIG.defaultOrderType}</span>
          <span class="gf-badge gf-badge-draft">Keranjang Aktif</span>
        </div>
        <div class="gf-status-main">
          <strong>Status Order: Siap Checkout (${totalQty} item)</strong>
          <span>${formatRupiah(totalAmount)}</span>
        </div>
        <div class="gf-status-items">${itemSummary}</div>
        <p class="gf-status-sub">Tipe: ${ORDER_CONFIG.defaultOrderType} • Batas bayar setelah checkout: 5 menit</p>
      </div>
    `;
    return;
  }

  if (ownedLatestOrder) {
    const remainingSec = getRemainingSeconds(ownedLatestOrder, nowMs);
    const isUnpaidActive =
      ownedLatestOrder.paymentStatus !== 'Lunas' && !['Dibatalkan', 'Selesai'].includes(ownedLatestOrder.status);

    container.innerHTML = `
      <div class="gf-status-card">
        <div class="gf-status-top">
          <span class="gf-badge gf-badge-takeaway">${ORDER_CONFIG.defaultOrderType}</span>
          <span class="gf-badge">${ownedLatestOrder.status}</span>
        </div>
        <div class="gf-status-main">
          <strong>Order ${ownedLatestOrder.id} • ${ownedLatestOrder.paymentMethod}</strong>
          <span>${ownedLatestOrder.paymentStatus}</span>
        </div>
        ${
          isUnpaidActive
            ? `<p class="gf-status-sub">Otomatis batal jika belum dibayar dalam: <strong>${formatCountdown(remainingSec)}</strong> (5 menit)</p>`
            : `<p class="gf-status-sub">Tipe: ${ORDER_CONFIG.defaultOrderType} • Pembayaran: ${ownedLatestOrder.paymentMethod}</p>`
        }
      </div>
    `;
    return;
  }

  container.innerHTML = `
    <div class="gf-status-card gf-status-empty">
      <div class="gf-status-top">
        <span class="gf-badge gf-badge-takeaway">${ORDER_CONFIG.defaultOrderType}</span>
        <span class="gf-badge">Belum Ada Order</span>
      </div>
      <p class="gf-status-sub">Klik <strong>Tambah Keranjang</strong> pada menu untuk menampilkan status order secara langsung.</p>
    </div>
  `;
}

export function renderGoFoodOrderHistory(container, orders = [], nowMs = Date.now(), activeCustomer = null) {
  if (!container) return;

  const allOrders = Array.isArray(orders) ? orders : [];
  const filteredOrders = activeCustomer
    ? allOrders.filter((ord) => isOrderOwnedByActiveCustomer(ord, activeCustomer))
    : allOrders;

  if (filteredOrders.length === 0) {
    container.innerHTML = `
      <section class="gf-history-section" aria-label="Riwayat Pemesanan">
        <div class="gf-history-title-row">
          <h3>Riwayat Pemesanan</h3>
          <span class="gf-badge gf-badge-takeaway">${ORDER_CONFIG.defaultOrderType}</span>
        </div>
        <div class="gf-empty-history">
          <p>Belum ada pesanan ${ORDER_CONFIG.defaultOrderType} untuk pelanggan ini.</p>
        </div>
      </section>
    `;
    return;
  }

  const cardsHtml = filteredOrders
    .slice()
    .reverse()
    .map((order) => {
      const remainingSec = getRemainingSeconds(order, nowMs);
      const itemsSummary = (order.items || [])
        .map((it) => `${Number(it.qty || 1)}x ${it.name}`)
        .join(', ');
      const isUnpaidActive =
        order.paymentStatus !== 'Lunas' && !['Dibatalkan', 'Selesai'].includes(order.status);

      let statusPillClass = 'gf-pill-pending';
      if (order.status === 'Dibatalkan') statusPillClass = 'gf-pill-cancelled';
      else if (order.paymentStatus === 'Lunas' || order.status === 'Selesai') {
        statusPillClass = 'gf-pill-paid';
      }

      return `
        <article class="gf-history-card">
          <div class="gf-history-header">
            <div>
              <div class="gf-store-tag">${ORDER_CONFIG.brandTitle} • ${ORDER_CONFIG.defaultOrderType}</div>
              <div class="gf-order-id">${order.id}</div>
            </div>
            <span class="gf-pill ${statusPillClass}">${order.status}</span>
          </div>

          <div class="gf-history-items">${itemsSummary || '-'}</div>

          <div class="gf-history-divider"></div>

          <div class="gf-history-meta">
            <span>Bayar: <strong>${order.paymentMethod || ORDER_CONFIG.defaultPaymentMethod}</strong> (${order.paymentStatus || 'Belum Dibayar'})</span>
            <span class="gf-history-total">${formatRupiah(order.total)}</span>
          </div>

          ${
            isUnpaidActive
              ? `<div class="gf-history-timer">Batas waktu pembayaran: <strong>${formatCountdown(remainingSec)}</strong> (otomatis batal setelah 5 menit)</div>`
              : ''
          }
          ${
            order.cancelReason
              ? `<div class="gf-history-cancel">${order.cancelReason}</div>`
              : ''
          }
        </article>
      `;
    })
    .join('');

  container.innerHTML = `
    <section class="gf-history-section" aria-label="Riwayat Pemesanan">
      <div class="gf-history-title-row">
        <h3>Riwayat Pemesanan</h3>
        <span class="gf-badge gf-badge-takeaway">${ORDER_CONFIG.defaultOrderType}</span>
      </div>
      <div class="gf-history-list">${cardsHtml}</div>
    </section>
  `;
}

export function initCustomerOrderController({
  state,
  menus = [],
  onStateChange,
  menuContainerId = 'menu-catalog',
  statusContainerId = 'order-status-banner',
  paymentContainerId = 'payment-method-selector',
  historyContainerId = 'gofood-order-history',
  noticeContainerId = 'customer-cancel-notice',
  checkoutBtnId = 'btn-checkout-order'
}) {
  applyCustomerPageTitle();

  const menuContainer = document.getElementById(menuContainerId);
  const statusContainer = document.getElementById(statusContainerId);
  const paymentContainer = document.getElementById(paymentContainerId);
  const historyContainer = document.getElementById(historyContainerId);
  const noticeContainer = document.getElementById(noticeContainerId);
  const checkoutBtn = document.getElementById(checkoutBtnId);

  state.settings = normalizeStoreSettings(state.settings || {});
  state.cart = Array.isArray(state.cart) ? state.cart : [];
  state.orders = Array.isArray(state.orders) ? state.orders : [];
  state.currentCustomer = state.currentCustomer || { name: '', phone: '' };
  state.selectedPaymentMethod = state.selectedPaymentMethod || ORDER_CONFIG.defaultPaymentMethod;

  function getActiveCustomer() {
    const nameInput = document.getElementById('customer-name-input');
    const phoneInput = document.getElementById('customer-phone-input');

    const name =
      (nameInput && nameInput.value.trim()) ||
      (state.currentCustomer && state.currentCustomer.name) ||
      '';
    const phone =
      (phoneInput && phoneInput.value.trim()) ||
      (state.currentCustomer && state.currentCustomer.phone) ||
      '';

    return {
      name,
      phone,
      phoneNormalized: normalizePhoneDigits(phone)
    };
  }

  function syncUI() {
    const nowMs = Date.now();
    const activeCustomer = getActiveCustomer();
    const evaluated = evaluateExpiredUnpaidOrders(state.orders, nowMs, activeCustomer);

    if (evaluated.changed) {
      state.orders = evaluated.orders;
    }

    if (evaluated.newlyExpiredOwnedOrders.length > 0) {
      const latestExpired =
        evaluated.newlyExpiredOwnedOrders[evaluated.newlyExpiredOwnedOrders.length - 1];
      state.orders = state.orders.map((ord) =>
        ord.id === latestExpired.id ? { ...ord, cancelNoticeShownToCustomer: true } : ord
      );
      showCustomerCancelNotice(noticeContainer, latestExpired.noticeMessage);
    }

    applyCustomerPageTitle();
    renderPaymentMethodSelector(
      paymentContainer,
      state.settings,
      state.selectedPaymentMethod,
      (method) => {
        state.selectedPaymentMethod = method;
        syncUI();
        if (typeof onStateChange === 'function') onStateChange(state);
      }
    );

    const ownedOrders = state.orders.filter((ord) =>
      isOrderOwnedByActiveCustomer(ord, activeCustomer)
    );
    const ownedLatestOrder =
      ownedOrders.length > 0 ? ownedOrders[ownedOrders.length - 1] : null;

    renderOrderStatusBanner(statusContainer, state.cart, ownedLatestOrder, nowMs);
    renderGoFoodOrderHistory(historyContainer, state.orders, nowMs, activeCustomer);

    if (checkoutBtn) {
      checkoutBtn.disabled = state.cart.length === 0;
    }
  }

  function addToCart(menuItem, qty = 1) {
    const existing = state.cart.find(
      (item) => String(item.id) === String(menuItem.id) || String(item.menuId) === String(menuItem.id)
    );
    if (existing) {
      existing.qty = Number(existing.qty || 1) + Math.max(1, Number(qty || 1));
    } else {
      state.cart.push({
        id: menuItem.id,
        menuId: menuItem.id,
        name: menuItem.name,
        price: Number(menuItem.price || 0),
        qty: Math.max(1, Number(qty || 1))
      });
    }

    syncUI();
    if (typeof onStateChange === 'function') onStateChange(state);
  }

  function checkoutCart(customerInfo = {}) {
    if (!state.cart.length) return null;
    const activeCustomer = getActiveCustomer();
    const customerPayload = {
      name: (customerInfo.name || activeCustomer.name || 'Pelanggan').trim(),
      phone: (customerInfo.phone || activeCustomer.phone || '').trim()
    };

    state.currentCustomer = {
      ...state.currentCustomer,
      name: customerPayload.name,
      phone: customerPayload.phone
    };

    const newOrder = createOrderFromCart(
      state.cart,
      {
        ...customerPayload,
        paymentMethod: state.selectedPaymentMethod || ORDER_CONFIG.defaultPaymentMethod
      },
      state.settings
    );

    // Tandai pesanan dibuat pada sesi customer saat ini
    newOrder.ownedByCurrentSession = true;

    state.orders.push(newOrder);
    state.cart = [];
    syncUI();
    if (typeof onStateChange === 'function') onStateChange(state);
    return newOrder;
  }

  function setAdminQrisEnabled(enabled, qrisImage = '') {
    state.settings = normalizeStoreSettings({
      ...state.settings,
      qrisEnabled: Boolean(enabled),
      qrisImage: qrisImage || state.settings.qrisImage || ''
    });
    if (!state.settings.qrisEnabled && state.selectedPaymentMethod === 'QRIS') {
      state.selectedPaymentMethod = ORDER_CONFIG.defaultPaymentMethod;
    }
    syncUI();
    if (typeof onStateChange === 'function') onStateChange(state);
  }

  if (menuContainer) {
    renderMenuCatalog(menuContainer, menus, addToCart);
  }

  if (checkoutBtn) {
    checkoutBtn.addEventListener('click', () => {
      const nameInput = document.getElementById('customer-name-input');
      const phoneInput = document.getElementById('customer-phone-input');
      checkoutCart({
        name: nameInput ? nameInput.value.trim() : 'Pelanggan',
        phone: phoneInput ? phoneInput.value.trim() : ''
      });
    });
  }

  syncUI();
  const intervalId = setInterval(syncUI, 1000);

  return {
    addToCart,
    checkoutCart,
    setAdminQrisEnabled,
    refresh: syncUI,
    destroy: () => clearInterval(intervalId)
  };
}
