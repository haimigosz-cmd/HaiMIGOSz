// js/order-config.js
// Konfigurasi utama dan logika bisnis pemesanan HaiMIGOSz

export const ORDER_CONFIG = {
  brandTitle: 'HaiMIGOSz',
  defaultOrderType: 'Takeaway',
  allowDelivery: false,
  defaultPaymentMethod: 'Tunai',
  qrisEnabledDefault: false,
  unpaidTimeoutMs: 5 * 60 * 1000 // Otomatis batal jika belum dibayar dalam 5 menit
};

export function normalizePhoneDigits(phone = '') {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.startsWith('0')) return '62' + digits.slice(1);
  return digits;
}

export function normalizeStoreSettings(rawSettings = {}) {
  const qrisEnabled =
    typeof rawSettings.qrisEnabled === 'boolean'
      ? rawSettings.qrisEnabled
      : Boolean(ORDER_CONFIG.qrisEnabledDefault);

  return {
    ...rawSettings,
    storeName: ORDER_CONFIG.brandTitle,
    qrisEnabled,
    defaultOrderType: ORDER_CONFIG.defaultOrderType,
    allowDelivery: false
  };
}

export function getAvailablePaymentMethods(storeSettings = {}) {
  const settings = normalizeStoreSettings(storeSettings);
  const methods = [
    {
      id: 'Tunai',
      label: 'Tunai',
      description: 'Bayar langsung di kasir saat pengambilan Takeaway',
      enabled: true
    }
  ];

  if (settings.qrisEnabled && settings.qrisImage) {
    methods.push({
      id: 'QRIS',
      label: 'QRIS',
      description: 'Pembayaran QRIS aktif sesuai pengaturan Admin',
      enabled: true,
      qrisImage: settings.qrisImage
    });
  }

  return methods;
}

export function createOrderFromCart(cartItems = [], customer = {}, storeSettings = {}) {
  const now = Date.now();
  const settings = normalizeStoreSettings(storeSettings);
  const availableMethods = getAvailablePaymentMethods(settings);
  const allowedIds = new Set(availableMethods.map((m) => m.id));

  const requestedMethod = customer.paymentMethod || ORDER_CONFIG.defaultPaymentMethod;
  const paymentMethod = allowedIds.has(requestedMethod)
    ? requestedMethod
    : ORDER_CONFIG.defaultPaymentMethod;

  const normalizedItems = (Array.isArray(cartItems) ? cartItems : []).map((item) => ({
    menuId: item.menuId || item.id || '',
    name: item.name || 'Menu',
    price: Number(item.price || 0),
    qty: Math.max(1, Number(item.qty || 1))
  }));

  const total = normalizedItems.reduce(
    (sum, item) => sum + item.price * item.qty,
    0
  );

  const normalizedPhone = normalizePhoneDigits(customer.phone || '');

  return {
    id: 'ORD-' + now.toString().slice(-6),
    createdAt: new Date(now).toISOString(),
    checkoutExpiresAt: new Date(now + ORDER_CONFIG.unpaidTimeoutMs).toISOString(),
    lockedAfterCheckout: true,
    customerName: customer.name || 'Pelanggan',
    customerPhone: customer.phone || '',
    customerPhoneNormalized: normalizedPhone,
    orderType: ORDER_CONFIG.defaultOrderType,
    address: '',
    paymentMethod,
    paymentStatus: 'Belum Dibayar',
    notes: customer.notes || '',
    items: normalizedItems,
    total,
    status: 'Menunggu Pembayaran',
    cancelReason: '',
    cancelNoticeShownToCustomer: false,
    syncedToCloud: false
  };
}

export function isOrderOwnedByActiveCustomer(order, activeCustomer = {}) {
  if (!order || !activeCustomer) return false;

  // Jika pesanan ditandai sebagai milik sesi customer saat ini
  if (order.ownedByCurrentSession === true) {
    return true;
  }

  const activePhone = normalizePhoneDigits(activeCustomer.phone || '');
  const orderPhone = normalizePhoneDigits(
    order.customerPhoneNormalized || order.customerPhone || ''
  );

  if (activePhone && orderPhone) {
    return activePhone === orderPhone;
  }

  const activeName = String(activeCustomer.name || '').trim().toLowerCase();
  const orderName = String(order.customerName || '').trim().toLowerCase();

  if (activeName && orderName) {
    return activeName === orderName;
  }

  return false;
}

export function evaluateExpiredUnpaidOrders(orders = [], nowMs = Date.now(), activeCustomer = null) {
  let changed = false;
  const newlyExpiredOwnedOrders = [];

  const updatedOrders = (Array.isArray(orders) ? orders : []).map((order) => {
    const isUnpaid = order.paymentStatus !== 'Lunas';
    const isNotFinal = !['Dibatalkan', 'Selesai'].includes(order.status);
    const baseTime = order.createdAt ? new Date(order.createdAt).getTime() : nowMs;
    const expiresAtMs = order.checkoutExpiresAt
      ? new Date(order.checkoutExpiresAt).getTime()
      : baseTime + ORDER_CONFIG.unpaidTimeoutMs;

    if (isUnpaid && isNotFinal && nowMs >= expiresAtMs) {
      changed = true;
      const reason = 'Otomatis dibatalkan karena melewati batas pembayaran 5 menit';
      const updatedOrder = {
        ...order,
        status: 'Dibatalkan',
        cancelReason: reason,
        orderType: ORDER_CONFIG.defaultOrderType
      };

      // Notice pembatalan hanya dikumpulkan jika pesanan milik customer yang sedang aktif memesan
      if (isOrderOwnedByActiveCustomer(updatedOrder, activeCustomer) && !order.cancelNoticeShownToCustomer) {
        newlyExpiredOwnedOrders.push({
          ...updatedOrder,
          noticeMessage: `Pesanan ${updatedOrder.id} otomatis dibatalkan karena melewati batas pembayaran 5 menit`
        });
      }

      return updatedOrder;
    }

    return {
      ...order,
      orderType: ORDER_CONFIG.defaultOrderType
    };
  });

  return { orders: updatedOrders, changed, newlyExpiredOwnedOrders };
}
