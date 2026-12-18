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
