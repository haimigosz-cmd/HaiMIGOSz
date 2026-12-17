// js/config.js — Shared State, Storage Keys & Core Utilities
const STORAGE_KEYS = {
  MENUS: 'haimigosz_menus_v5',
  ORDERS: 'haimigosz_orders_v5',
  PROMOS: 'haimigosz_promos_v5',
  SETTINGS: 'haimigosz_settings_v5',
  CLOUD: 'haimigosz_cloud_v5',
  CART: 'haimigosz_cart_v5',
  CUSTOMERS: 'haimigosz_customers_v5',
  CUSTOMER_SESSION: 'haimigosz_customer_session_v5'
};

const DEFAULT_MENUS = [
  { id: 'm-1', name: 'Nasi Goreng Rempah HaiMIGOSz', category: 'Makanan Utama', price: 28000, available: true, image: 'https://images.unsplash.com/photo-1603133872878-684f208fb84b?auto=format&fit=crop&w=800&q=80' },
  { id: 'm-2', name: 'Ayam Bakar Madu Pedas Manis', category: 'Makanan Utama', price: 35000, available: true, image: 'https://images.unsplash.com/photo-1598515214211-89d3c73ae83b?auto=format&fit=crop&w=800&q=80' },
  { id: 'm-3', name: 'Tahu Crispy Lada Garam', category: 'Camilan', price: 16000, available: true, image: 'https://images.unsplash.com/photo-1626082927389-6cd097cdc6ec?auto=format&fit=crop&w=800&q=80' },
  { id: 'm-4', name: 'Es Teh Tarik Gula Aren', category: 'Minuman', price: 14000, available: true, image: 'https://images.unsplash.com/photo-1556679343-c7306c1976bc?auto=format&fit=crop&w=800&q=80' }
];

const DEFAULT_PROMOS = [
  { id: 'v-1', title: 'Racikan Bumbu Rahasia Dapur HaiMIGOSz', url: 'https://www.youtube.com/embed/dQw4w9WgXcQ' }
];

const DEFAULT_SETTINGS = {
  storeName: 'HaiMIGOSz',
  regularOrderOpen: true,
  footerInfo: 'Jl. Kuliner Nusantara No. 88 • Layanan Takeaway',
  announcement: 'Pilih menu favorit, pantau status pesanan secara real-time, dan nikmati kemudahan pesan makanan langsung dari genggamanmu.',
  gmailAddress: 'haimigosz@gmail.com',
  googleDriveUrl: '',
  bankName: 'BCA',
  bankAccountNumber: '',
  bankAccountHolder: '',
  qrisId: '',
  qrisImageUrl: '',
  showQrisAtCheckout: false,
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
  webhookUrl: 'https://script.google.com/macros/s/AKfycbx69XfVT_mhI4saG2xUL3c6l4sdTcJdszFaR1vw7gkGpcfvZ_0HdsVbvvEaLO3xYMV6dA/exec',
  spreadsheetId: '1a5JBfI6iQ6wznYbworEinVN9TmSzuiEQEgmHaPhAmho',
  folderId: '1fVo0HBqdwmsha11u7tJxrPFLxQkEJ2SH',
  lastSync: null
};

const ORDER_FLOW_STEPS = [
  'Menunggu Konfirmasi',
  'Diproses',
  'Siap Diambil / Diantar',
  'Selesai'
];

// Batas waktu pembayaran otomatis batal: 5 menit
const CHECKOUT_TIMEOUT_MS = 5 * 60 * 1000;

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
  pendingUploadedMenuUrl: '',
  pendingUploadedPromoUrl: ''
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
