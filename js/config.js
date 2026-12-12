// js/config.js — Shared State, Storage Keys & Core Utilities
const STORAGE_KEYS = {
  MENUS: 'haimigosz_menus_v5',
  ORDERS: 'haimigosz_orders_v5',
  PROMOS: 'haimigosz_promos_v5',
  SETTINGS: 'haimigosz_settings_v5',
  CLOUD: 'haimigosz_cloud_v5',
  CART: 'haimigosz_cart_v5',
  CUSTOMERS: 'haimigosz_customers_v5',
  CUSTOMER_SESSION: 'haimigosz_customer_session_v5',
  INTERNAL_SESSION: 'haimigosz_internal_session_v12',
  MEDIA_AUDIT: 'haimigosz_media_audit_v8'
};

const OFFLINE_IMAGE_PLACEHOLDER = "data:image/svg+xml;utf8," + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="500" viewBox="0 0 800 500">' +
  '<rect width="800" height="500" fill="#f5f5f4"/>' +
  '<rect x="24" y="24" width="752" height="452" rx="24" fill="#fff7ed" stroke="#fed7aa" stroke-width="3"/>' +
  '<text x="400" y="235" text-anchor="middle" font-family="sans-serif" font-size="26" font-weight="bold" fill="#c2410c">HaiMIGOSz Menu</text>' +
  '<text x="400" y="275" text-anchor="middle" font-family="sans-serif" font-size="16" fill="#78716c">Menunggu Gambar dari Google Drive</text>' +
  '</svg>'
);

const DEFAULT_MENUS = [
  { id: 'm-1', name: 'Nasi Goreng Rempah HaiMIGOSz', category: 'Makanan Utama', price: 28000, available: true, image: '', driveFileId: '' },
  { id: 'm-2', name: 'Ayam Bakar Madu Pedas Manis', category: 'Makanan Utama', price: 35000, available: true, image: '', driveFileId: '' },
  { id: 'm-3', name: 'Tahu Crispy Lada Garam', category: 'Camilan', price: 16000, available: true, image: '', driveFileId: '' },
  { id: 'm-4', name: 'Es Teh Tarik Gula Aren', category: 'Minuman', price: 14000, available: true, image: '', driveFileId: '' }
];

const DEFAULT_PROMOS = [];

const DEFAULT_SETTINGS = {
  storeName: 'HaiMIGOSz Culinary',
  regularOrderOpen: true,
  footerInfo: 'Jl. Kuliner Nusantara No. 88 • Layanan Dine-In, Takeaway & Delivery',
  announcement: 'Pilih menu favorit, pantau status pesanan secara real-time, dan nikmati layanan kasir serta manajemen cloud yang rapi.',
  staffWhatsapp: '6281234567890',
  waWebhookUrl: '',
  waAutoSend: true,
  adminUser: 'admin',
  adminPass: 'admin123',
  staffAccounts: [
    { username: 'kasir1', name: 'Kasir Utama', password: '123' }
  ]
};

const DEFAULT_CUSTOMERS = [
  { name: 'Budi Santoso', phone: '081234567890', address: 'Jl. Melati No. 10', pin: '1234', registeredAt: '2026-01-10T08:00:00.000Z' }
];

const DEFAULT_CLOUD = {
  connected: true,
  webhookUrl: '',
  ownerGmail: '',
  spreadsheetId: '1a5JBfI6iQ6wznYbworEinVN9TmSzuiEQEgmHaPhAmho',
  spreadsheetUrl: 'https://docs.google.com/spreadsheets/d/1a5JBfI6iQ6wznYbworEinVN9TmSzuiEQEgmHaPhAmho/edit',
  folderId: '1HW4sak081nX1g5jQuxaFRuCPAH_0SG5q',
  imageFolderId: '1HW4sak081nX1g5jQuxaFRuCPAH_0SG5q',
  imageFolderUrl: 'https://drive.google.com/drive/folders/1HW4sak081nX1g5jQuxaFRuCPAH_0SG5q?hl=ID',
  videoFolderId: '1fVo0HBqdwmsha11u7tJxrPFLxQkEJ2SH',
  videoFolderUrl: 'https://drive.google.com/drive/folders/1fVo0HBqdwmsha11u7tJxrPFLxQkEJ2SH?hl=ID',
  lastSync: null
};

function extractGoogleIdFromInput(input) {
  const val = String(input || '').trim();
  if (!val) return '';
  const folderMatch = val.match(/\/folders\/([a-zA-Z0-9_-]+)/);
  if (folderMatch) return folderMatch[1];
  const fileMatch = val.match(/\/d\/([a-zA-Z0-9_-]+)/);
  if (fileMatch) return fileMatch[1];
  const idParamMatch = val.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  if (idParamMatch) return idParamMatch[1];
  return val;
}

const ORDER_FLOW_STEPS = [
  'Menunggu Konfirmasi',
  'Diproses',
  'Siap Diambil / Diantar',
  'Selesai'
];

const CHECKOUT_TIMEOUT_MS = 2 * 60 * 1000;

const state = {
  menus: [],
  orders: [],
  promos: [],
  customers: [],
  customerSession: null,
  settings: structuredClone(DEFAULT_SETTINGS),
  cloud: structuredClone(DEFAULT_CLOUD),
  cart: [],
  session: null,
  activeBoTab: 'orders',
  mediaAudit: {
    lastImageSetter: null,
    lastVideoSetter: null,
    history: []
  },
  pendingUploadedMenuUrl: '',
  pendingUploadedMenuFileId: '',
  pendingUploadedPromoUrl: '',
  pendingUploadedPromoFileId: ''
};

function loadJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : structuredClone(fallback);
  } catch (e) {
    return structuredClone(fallback);
  }
}

function saveJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (e) {
    console.warn('Gagal menyimpan ke localStorage:', e);
  }
}

function formatRupiah(num) {
  return 'Rp ' + Number(num || 0).toLocaleString('id-ID');
}

function escapeHtml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function normalizePhone(phone) {
  return String(phone || '').replace(/[^0-9]/g, '');
}

function showToast(message, type = 'info') {
  const container = document.getElementById('toast-container');
  if (!container) return;
  const el = document.createElement('div');
  const colorMap = {
    info: 'bg-stone-900 text-white',
    success: 'bg-emerald-700 text-white',
    error: 'bg-rose-700 text-white',
    warning: 'bg-amber-600 text-white'
  };
  el.className = `px-4 py-3 rounded-xl shadow-lg text-xs font-medium pointer-events-auto transition ${colorMap[type] || colorMap.info}`;
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    setTimeout(() => el.remove(), 250);
  }, 3200);
}

function isAdminLoggedIn() {
  return Boolean(state.session && state.session.role === 'admin');
}

function isStaffLoggedIn() {
  return Boolean(state.session && state.session.role === 'staff');
}

function isCustomerRegisteredLoggedIn() {
  return Boolean(state.customerSession && state.customerSession.phone);
}
