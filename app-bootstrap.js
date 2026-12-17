// js/app-bootstrap.js — Application Initialization & Lifecycle Loop
function initApp() {
  state.menus = loadJson(STORAGE_KEYS.MENUS, DEFAULT_MENUS);
  state.orders = loadJson(STORAGE_KEYS.ORDERS, []);
  state.promos = loadJson(STORAGE_KEYS.PROMOS, DEFAULT_PROMOS);
  state.customers = loadJson(STORAGE_KEYS.CUSTOMERS, DEFAULT_CUSTOMERS);
  state.customerSession = loadJson(STORAGE_KEYS.CUSTOMER_SESSION, null);
  state.settings = { ...structuredClone(DEFAULT_SETTINGS), ...loadJson(STORAGE_KEYS.SETTINGS, DEFAULT_SETTINGS) };
  if (!Array.isArray(state.settings.staffAccounts) || !state.settings.staffAccounts.length) {
    state.settings.staffAccounts = structuredClone(DEFAULT_SETTINGS.staffAccounts);
  }

  const savedCloud = loadJson(STORAGE_KEYS.CLOUD, DEFAULT_CLOUD);
  state.cloud = {
    ...structuredClone(DEFAULT_CLOUD),
    ...savedCloud,
    // Pastikan selalu memakai URL & ID dari DEFAULT_CLOUD jika memori lokal kosong
    webhookUrl: savedCloud?.webhookUrl || DEFAULT_CLOUD.webhookUrl,
    spreadsheetId: savedCloud?.spreadsheetId || DEFAULT_CLOUD.spreadsheetId,
    folderId: savedCloud?.folderId || DEFAULT_CLOUD.folderId,
    connected: Boolean(savedCloud?.webhookUrl || DEFAULT_CLOUD.webhookUrl)
  };
  saveJson(STORAGE_KEYS.CLOUD, state.cloud);

  state.cart = loadJson(STORAGE_KEYS.CART, []);

  applySettingsToUi();
  updateCustomerAuthUi();
  updateCloudIndicators();
  renderMenus();
  renderPromos();
  updateCartBadge();
  toggleCustAddressField();

  if (state.cloud.connected && state.cloud.webhookUrl) {
    pullFromCloud(false);
  }
}

window.addEventListener('DOMContentLoaded', () => {
  initApp();
  if (typeof enforceTwoMinuteCheckoutExpiry === 'function') {
    enforceTwoMinuteCheckoutExpiry();
  }
  setInterval(() => {
    if (typeof enforceTwoMinuteCheckoutExpiry === 'function') {
      enforceTwoMinuteCheckoutExpiry();
    }
    if (!document.getElementById('customer-history-modal')?.classList.contains('hidden')) {
      renderCustomerHistory(); document.title = 'HaiMIGOSz';
  document.querySelectorAll('*').forEach((el) => {
    if (el.children.length === 0 && el.textContent) {
      if (/Pemesanan\s*&\s*Manajemen\s*Kuliner\s*Terintegrasi|\(v13\)/i.test(el.textContent)) {
        el.textContent = el.textContent
          .replace(/\s*[—–-]?\s*Pemesanan\s*&\s*Manajemen\s*Kuliner\s*Terintegrasi\s*(\(v\d+\))?/gi, '')
          .replace(/\s*\(v13\)/gi, '')
          .trim();
      }
    }
  });
    }
  }, 1000);
});
