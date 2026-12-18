// js/store.js
// Penyimpanan lokal + sinkronisasi real-time antar tab (BroadcastChannel / storage event)
// PIN di-hash SHA-256 dan tidak pernah ditampilkan kembali ke layar.

const DB_KEY = 'haimigosz_v2_db';
const SESSION_KEY = 'haimigosz_v2_session';
export const ADMIN_EMAIL = 'hai.migosz@gmail.com';
export const PAYMENT_TIMEOUT_MS = 2 * 60 * 1000; // 2 menit khusus QRIS / Transfer yang menunggu konfirmasi

const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('haimigosz_sync') : null;

export function normalizePhone(phone = '') {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('0')) return '62' + digits.slice(1);
  if (digits.startsWith('62')) return digits;
  return digits;
}

export async function hashPin(pin) {
  const raw = 'HMZ:' + String(pin || '');
  if (window.crypto && window.crypto.subtle) {
    const enc = new TextEncoder().encode(raw);
    const buf = await window.crypto.subtle.digest('SHA-256', enc);
    return Array.from(new Uint8Array(buf))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Fallback deterministik sederhana jika konteks non-HTTPS
  let h = 2166136261;
  for (let i = 0; i < raw.length; i++) {
    h ^= raw.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return 'fnv_' + (h >>> 0).toString(16);
}

function makePlaceholderSvg(title, bg1, bg2) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="300" viewBox="0 0 480 300">
    <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${bg1}"/><stop offset="100%" stop-color="${bg2}"/>
    </linearGradient></defs>
    <rect width="480" height="300" fill="url(#g)"/>
    <text x="50%" y="50%" dominant-baseline="middle" text-anchor="middle"
      font-family="Arial,sans-serif" font-size="26" font-weight="700" fill="#ffffff">${title}</text>
  </svg>`;
  return 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent(svg);
}

function createInitialDb() {
  return {
    settings: {
      storeName: 'HaiMIGOSz',
      storeOpen: true,
      announcement: '',
      cashierWhatsapp: '',
      storeAddress: '',
      qrisEnabled: true,
      transferEnabled: true,
      bankInfo: '',
      qrisImage: ''
    },
    users: [],
    menus: [
      {
        id: 'MN-101',
        name: 'Ayam Bakar Madu',
        category: 'Makanan',
        price: 25000,
        available: true,
        image: makePlaceholderSvg('Ayam Bakar Madu', '#15803d', '#0f766e'),
        deleted: false
      },
      {
        id: 'MN-102',
        name: 'Nasi Goreng HaiMIGOSz',
        category: 'Makanan',
        price: 22000,
        available: true,
        image: makePlaceholderSvg('Nasi Goreng', '#c2410c', '#ea580c'),
        deleted: false
      },
      {
        id: 'MN-103',
        name: 'Mie Goreng Spesial',
        category: 'Makanan',
        price: 20000,
        available: true,
        image: makePlaceholderSvg('Mie Goreng Spesial', '#a16207', '#d97706'),
        deleted: false
      },
      {
        id: 'MN-104',
        name: 'Es Kopi Susu Gula Aren',
        category: 'Minuman',
        price: 15000,
        available: true,
        image: makePlaceholderSvg('Es Kopi Susu', '#57534e', '#78350f'),
        deleted: false
      }
    ],
    videos: [],
    orders: [],
    orderSeq: 1,
    lastUpdated: Date.now()
  };
}

export function loadDb() {
  try {
    const raw = localStorage.getItem(DB_KEY);
    if (!raw) {
      const init = createInitialDb();
      localStorage.setItem(DB_KEY, JSON.stringify(init));
      return init;
    }
    const parsed = JSON.parse(raw);
    if (!parsed.settings) parsed.settings = createInitialDb().settings;
    if (!Array.isArray(parsed.users)) parsed.users = [];
    if (!Array.isArray(parsed.menus)) parsed.menus = [];
    if (!Array.isArray(parsed.videos)) parsed.videos = [];
    if (!Array.isArray(parsed.orders)) parsed.orders = [];
    if (typeof parsed.orderSeq !== 'number') parsed.orderSeq = parsed.orders.length + 1;
    return parsed;
  } catch {
    const init = createInitialDb();
    localStorage.setItem(DB_KEY, JSON.stringify(init));
    return init;
  }
}

export function saveDb(db, eventMeta = null) {
  db.lastUpdated = Date.now();
  localStorage.setItem(DB_KEY, JSON.stringify(db));
  if (channel) {
    channel.postMessage({ type: 'db_updated', at: db.lastUpdated, meta: eventMeta });
  }
}

export function subscribeDbUpdates(callback) {
  const onStorage = (e) => {
    if (e.key === DB_KEY) callback({ type: 'storage' });
  };
  window.addEventListener('storage', onStorage);

  const onMessage = (e) => {
    if (e.data && e.data.type === 'db_updated') {
      callback(e.data.meta || { type: 'broadcast' });
    }
  };
  if (channel) channel.addEventListener('message', onMessage);

  return () => {
    window.removeEventListener('storage', onStorage);
    if (channel) channel.removeEventListener('message', onMessage);
  };
}

export function loadSession() {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function saveSession(session) {
  if (!session) {
    localStorage.removeItem(SESSION_KEY);
  } else {
    localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  }
}

// Nomor pesanan unik anti-kembar (tahun-bulan-hari + urutan + acak 3 hex)
export function generateUniqueOrderId(db) {
  const d = new Date();
  const ymd =
    String(d.getFullYear()).slice(-2) +
    String(d.getMonth() + 1).padStart(2, '0') +
    String(d.getDate()).padStart(2, '0');
  const seq = String((db.orderSeq || 1)).padStart(4, '0');
  db.orderSeq = (db.orderSeq || 1) + 1;
  const rand = Math.random().toString(16).slice(2, 5).toUpperCase();
  return `HMZ-${ymd}-${seq}-${rand}`;
}

export function getActiveMenus(db) {
  return (db.menus || []).filter((m) => !m.deleted);
}

export function getActiveVideos(db) {
  return (db.videos || []).filter((v) => !v.deleted);
}

// Harga selalu dihitung ulang dari database menu (bukan dari HP/client)
export function calculateOrderFromMenus(db, requestedItems = []) {
  const menuMap = new Map(getActiveMenus(db).map((m) => [String(m.id), m]));
  const items = [];
  let total = 0;

  for (const req of requestedItems) {
    const menu = menuMap.get(String(req.menuId));
    if (!menu || !menu.available) continue;
    const qty = Math.max(1, Math.floor(Number(req.qty) || 1));
    const price = Number(menu.price) || 0;
    const subtotal = price * qty;
    items.push({ menuId: menu.id, name: menu.name, price, qty, subtotal });
    total += subtotal;
  }

  return { items, total };
}

// Aturan batas bayar 2 menit:
// HANYA berlaku untuk QRIS / Transfer yang masih menunggu konfirmasi dan belum dikerjakan kasir.
export function evaluateExpiredOrders(db, currentUser = null, nowMs = Date.now()) {
  let changed = false;
  const expiredForCurrentUser = [];

  for (const order of db.orders) {
    const isDigital = order.paymentMethod === 'QRIS' || order.paymentMethod === 'Transfer';
    const isWaitingConfirm = order.status === 'Menunggu Konfirmasi' && order.paymentStatus !== 'Lunas';
    const expiresMs = order.checkoutExpiresAt ? new Date(order.checkoutExpiresAt).getTime() : null;

    if (isDigital && isWaitingConfirm && expiresMs && nowMs >= expiresMs) {
      order.status = 'Dibatalkan';
      order.cancelReason = 'Otomatis dibatalkan karena melewati batas pembayaran 2 menit';
      order.updatedAt = new Date(nowMs).toISOString();
      changed = true;

      if (currentUser && order.customerId === currentUser.id && !order.cancelNoticeShown) {
        expiredForCurrentUser.push(order);
        order.cancelNoticeShown = true;
      }
    }
  }

  if (changed) saveDb(db);
  return expiredForCurrentUser;
}

export function getPaidRevenue(db) {
  // Omzet Selesai / Dibayar HANYA menghitung pesanan yang sudah Lunas
  return (db.orders || [])
    .filter((o) => o.paymentStatus === 'Lunas')
    .reduce((sum, o) => sum + (Number(o.total) || 0), 0);
}

export function getStatusBadge(order) {
  if (order.status === 'Dibatalkan' || order.status === 'Ditolak') {
    return { text: order.status, cls: 'badge-red' };
  }
  if (order.paymentStatus === 'Lunas' && order.status === 'Selesai') {
    return { text: 'Selesai • Lunas', cls: 'badge-green' };
  }
  if (order.status === 'Dikerjakan') {
    return { text: 'Dikerjakan', cls: 'badge-blue' };
  }
  if (order.status === 'Menunggu Konfirmasi') {
    return { text: 'Perlu Konfirmasi', cls: 'badge-amber' };
  }
  return { text: order.status, cls: 'badge-amber' };
}

export function formatRupiah(num = 0) {
  return 'Rp' + Number(num || 0).toLocaleString('id-ID');
}

export function formatCountdown(msLeft) {
  const sec = Math.max(0, Math.floor(msLeft / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}
