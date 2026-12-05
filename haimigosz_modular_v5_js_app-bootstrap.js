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
  state.cloud = { ...structuredClone(DEFAULT_CLOUD), ...loadJson(STORAGE_KEYS.CLOUD, DEFAULT_CLOUD) };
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
  enforceTwoMinuteCheckoutExpiry();
  setInterval(() => {
    enforceTwoMinuteCheckoutExpiry();
    if (!document.getElementById('customer-history-modal')?.classList.contains('hidden')) {
      renderCustomerHistory();
    }
  }, 1000);
});
