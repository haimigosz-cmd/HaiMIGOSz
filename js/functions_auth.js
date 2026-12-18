// netlify/functions/auth.js
// Autentikasi server-side: tidak ada password/PIN admin yang di-hardcode di kode frontend.
// Set Environment Variables di Netlify:
//   AUTH_JWT_SECRET (wajib)
//   ADMIN_EMAIL (default: hai.migosz@gmail.com)
//   ADMIN_PIN_HASH (SHA-256 hex dari PIN admin, opsional saat bootstrap pertama)

const crypto = require('crypto');

const memoryDb = globalThis.__HMZ_DB__ || (globalThis.__HMZ_DB__ = {
  users: [],
  menus: [
    { id: 'MN-101', name: 'Ayam Bakar Madu', category: 'Makanan', price: 25000, available: true, image: '', deleted: false },
    { id: 'MN-102', name: 'Nasi Goreng HaiMIGOSz', category: 'Makanan', price: 22000, available: true, image: '', deleted: false }
  ],
  orders: [],
  settings: { storeOpen: true, announcement: '', cashierWhatsapp: '', storeAddress: '', qrisEnabled: true, transferEnabled: true }
});

function sha256(str) {
  return crypto.createHash('sha256').update(String(str)).digest('hex');
}

function signToken(payload) {
  const secret = process.env.AUTH_JWT_SECRET || 'dev-secret-change-in-netlify';
  const data = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(data).digest('base64url');
  return `${data}.${sig}`;
}

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return { statusCode: 405, body: JSON.stringify({ error: 'Method not allowed' }) };
  const body = JSON.parse(event.body || '{}');
  const action = body.action;
  const adminEmail = (process.env.ADMIN_EMAIL || 'hai.migosz@gmail.com').toLowerCase();

  if (action === 'register_phone') {
    const phone = String(body.phone || '').replace(/\D/g, '');
    const pin = String(body.pin || '');
    if (!phone || pin.length < 6) return { statusCode: 400, body: JSON.stringify({ error: 'Nomor HP dan PIN min. 6 karakter wajib.' }) };
    if (memoryDb.users.some((u) => u.phone === phone)) return { statusCode: 409, body: JSON.stringify({ error: 'Nomor HP sudah terdaftar.' }) };
    const user = { id: 'USR-' + crypto.randomUUID(), name: String(body.name || 'Pelanggan'), phone, email: '', role: 'customer', pinHash: sha256(pin) };
    memoryDb.users.push(user);
    return { statusCode: 200, body: JSON.stringify({ token: signToken({ sub: user.id, role: user.role }), user: { id: user.id, name: user.name, phone: user.phone, role: user.role } }) };
  }

  if (action === 'register_email') {
    const email = String(body.email || '').trim().toLowerCase();
    const pin = String(body.pin || '');
    if (!email || pin.length < 6) return { statusCode: 400, body: JSON.stringify({ error: 'Email dan PIN min. 6 karakter wajib.' }) };
    const role = email === adminEmail ? 'admin' : 'customer';
    const user = { id: 'USR-' + crypto.randomUUID(), name: String(body.name || 'Staff'), phone: '', email, role, pinHash: sha256(pin) };
    memoryDb.users.push(user);
    return { statusCode: 200, body: JSON.stringify({ token: signToken({ sub: user.id, role: user.role }), user: { id: user.id, name: user.name, email: user.email, role: user.role } }) };
  }

  if (action === 'login') {
    const identifier = String(body.identifier || '').trim().toLowerCase();
    const pinHash = sha256(String(body.pin || ''));
    const user = memoryDb.users.find((u) => (u.email === identifier || u.phone === identifier.replace(/\D/g, '')) && u.pinHash === pinHash);
    if (!user) return { statusCode: 401, body: JSON.stringify({ error: 'Akun atau PIN tidak cocok.' }) };
    return { statusCode: 200, body: JSON.stringify({ token: signToken({ sub: user.id, role: user.role }), user: { id: user.id, name: user.name, phone: user.phone, email: user.email, role: user.role } }) };
  }

  return { statusCode: 400, body: JSON.stringify({ error: 'Aksi tidak dikenal.' }) };
};
