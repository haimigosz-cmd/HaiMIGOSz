// netlify/functions/store.js
// Mengembalikan data sesuai peran pengguna:
// - Publik: hanya settings & menus aktif (TIDAK ada orders, users, atau role).
// - Customer: ditambah orders miliknya sendiri.
// - Cashier / Admin: ditambah semua orders.

const crypto = require('crypto');

const memoryDb = globalThis.__HMZ_DB__ || (globalThis.__HMZ_DB__ = {
  users: [],
  menus: [],
  orders: [],
  settings: { storeOpen: true, announcement: '', cashierWhatsapp: '', storeAddress: '', qrisEnabled: true, transferEnabled: true }
});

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
  const claims = verifyToken(event.headers.authorization || event.headers.Authorization || '');
  const user = claims ? memoryDb.users.find((u) => u.id === claims.sub) || null : null;

  if (event.httpMethod === 'GET') {
    let orders = [];
    if (user && (user.role === 'cashier' || user.role === 'admin')) {
      orders = memoryDb.orders;
    } else if (user) {
      orders = memoryDb.orders.filter((o) => o.customerId === user.id);
    }
    return {
      statusCode: 200,
      body: JSON.stringify({
        user: user ? { id: user.id, name: user.name, role: user.role } : null,
        settings: memoryDb.settings,
        menus: memoryDb.menus,
        orders
      })
    };
  }

  if (event.httpMethod === 'POST') {
    if (!user || user.role !== 'admin') return { statusCode: 403, body: JSON.stringify({ error: 'Khusus Admin.' }) };
    const body = JSON.parse(event.body || '{}');
    if (body.action === 'settings') {
      memoryDb.settings = { ...memoryDb.settings, storeOpen: Boolean(body.storeOpen), announcement: String(body.announcement || '') };
    } else if (body.action === 'add_menu') {
      memoryDb.menus.push({ id: 'MN-' + Date.now(), name: String(body.name || ''), category: 'Menu', price: Number(body.price || 0), available: true, image: String(body.image || ''), deleted: false });
    } else if (body.action === 'delete_menu') {
      const m = memoryDb.menus.find((x) => x.id === body.menuId);
      if (m) m.deleted = true;
    }
    return { statusCode: 200, body: JSON.stringify({ ok: true }) };
  }

  return { statusCode: 405, body: JSON.stringify({ error: 'Method not allowed' }) };
};
