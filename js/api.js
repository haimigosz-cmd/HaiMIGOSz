// js/api.js
// Klien API terpusat untuk Netlify Functions (server-backed) dengan fallback lokal hanya untuk pratinjau offline.

const TOKEN_KEY = 'haimigosz_v3_token';
const LOCAL_FALLBACK_KEY = 'haimigosz_v3_local_fallback';

export function getAuthToken() {
  return localStorage.getItem(TOKEN_KEY) || '';
}

export function setAuthToken(token) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

export function normalizePhone(phone = '') {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('0')) return '62' + digits.slice(1);
  if (digits.startsWith('62')) return digits;
  return digits;
}

function loadFallback() {
  try {
    const raw = localStorage.getItem(LOCAL_FALLBACK_KEY);
    if (raw) return JSON.parse(raw);
  } catch {}
  return {
    settings: { storeOpen: true, announcement: '', cashierWhatsapp: '', storeAddress: '', qrisEnabled: true, transferEnabled: true },
    menus: [
      { id: 'MN-101', name: 'Ayam Bakar Madu', category: 'Makanan', price: 25000, available: true, image: '', deleted: false },
      { id: 'MN-102', name: 'Nasi Goreng HaiMIGOSz', category: 'Makanan', price: 22000, available: true, image: '', deleted: false },
      { id: 'MN-103', name: 'Mie Goreng Spesial', category: 'Makanan', price: 20000, available: true, image: '', deleted: false },
      { id: 'MN-104', name: 'Es Kopi Susu Gula Aren', category: 'Minuman', price: 15000, available: true, image: '', deleted: false }
    ],
    orders: [],
    users: []
  };
}

function saveFallback(data) {
  try { localStorage.setItem(LOCAL_FALLBACK_KEY, JSON.stringify(data)); } catch {}
}

export async function apiRequest(path, { method = 'GET', body = null } = {}) {
  const token = getAuthToken();
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;

  try {
    const res = await fetch(`/.netlify/functions/${path}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined
    });

    if (res.status === 404 || res.status === 501) {
      return { offlineFallback: true, data: null };
    }

    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(json.error || `HTTP ${res.status}`);
    }
    return { offlineFallback: false, data: json };
  } catch (err) {
    if (err && err.message && !err.message.includes('Failed to fetch') && !err.message.includes('NetworkError')) {
      throw err;
    }
    return { offlineFallback: true, data: null, fallbackStore: loadFallback(), saveFallback };
  }
}
