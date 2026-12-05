// js/notifications.js — WhatsApp Automated Notification & 2-Minute Unpaid Expiry
function formatWaNumber(phone) {
  let digits = String(phone || '').replace(/[^0-9]/g, '');
  if (digits.startsWith('0')) digits = '62' + digits.slice(1);
  return digits;
}

function buildOrderSummaryText(order) {
  const itemsText = (order.items || []).map(i => `- ${i.name} x${i.qty} (${formatRupiah(i.price * i.qty)})`).join('\n');
  return [
    `*${state.settings.storeName || 'HaiMIGOSz Culinary'}*`,
    `ID Pesanan: *${order.id}*`,
    `Pelanggan: ${order.customerName} (${order.customerPhone})`,
    `Tipe: ${order.orderType}${order.address ? ' - ' + order.address : ''}`,
    `Pembayaran: ${order.paymentMethod} [${order.paymentStatus || 'Belum Dibayar'}]`,
    `Status: *${order.status}*`,
    `Item:\n${itemsText}`,
    `Total: *${formatRupiah(order.total)}*`
  ].join('\n');
}

async function dispatchWhatsAppNotification(targetPhone, message, eventType = 'order_info') {
  const cleanTarget = formatWaNumber(targetPhone);
  if (!cleanTarget || !message) return;

  if (state.settings.waWebhookUrl) {
    try {
      await fetch(state.settings.waWebhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({
          action: 'send_whatsapp',
          eventType,
          phone: cleanTarget,
          message
        })
      });
    } catch (err) {
      console.warn('WA webhook gagal:', err);
    }
  }

  if (state.settings.waAutoSend) {
    const waUrl = `https://wa.me/${cleanTarget}?text=${encodeURIComponent(message)}`;
    console.info('[WhatsApp Notification]', cleanTarget, waUrl);
  }
}

function openWhatsAppDirect(targetPhone, message) {
  const cleanTarget = formatWaNumber(targetPhone);
  if (!cleanTarget) {
    showToast('Nomor WhatsApp tujuan belum diatur.', 'warning');
    return;
  }
  const waUrl = `https://wa.me/${cleanTarget}?text=${encodeURIComponent(message)}`;
  window.open(waUrl, '_blank', 'noopener,noreferrer');
}

async function enforceTwoMinuteCheckoutExpiry() {
  let changed = false;
  const now = Date.now();
  for (const order of state.orders) {
    if (!order.id || !order.id.startsWith('ORD-')) continue;
    if (order.status === 'Dibatalkan' || order.status === 'Selesai') continue;
    if (order.paymentStatus === 'Lunas') continue;
    const createdMs = new Date(order.createdAt).getTime();
    const expiresMs = order.checkoutExpiresAt ? new Date(order.checkoutExpiresAt).getTime() : (createdMs + CHECKOUT_TIMEOUT_MS);
    if (now >= expiresMs) {
      order.status = 'Dibatalkan';
      order.paymentStatus = 'Belum Dibayar';
      order.cancelReason = 'Otomatis cancel: melewati batas waktu 2 menit dari checkout tanpa pembayaran';
      changed = true;
      const expiryMsg = `ORDER OTOMATIS DIBATALKAN (>2 MENIT BELUM DIBAYAR)\n${buildOrderSummaryText(order)}\nAlasan: ${order.cancelReason}`;
      await dispatchWhatsAppNotification(state.settings.staffWhatsapp, expiryMsg, 'order_expired_staff');
      await dispatchWhatsAppNotification(order.customerPhone, expiryMsg, 'order_expired_customer');
      showToast(`Pesanan ${order.id} otomatis dibatalkan karena melewati 2 menit & belum dibayar.`, 'error');
    }
  }
  if (changed) {
    saveJson(STORAGE_KEYS.ORDERS, state.orders);
    renderCustomerHistory();
    if (state.session) renderBoOrders();
  }
}
