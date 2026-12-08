// js/app-bootstrap.js — Application Initialization, Auto-Sync & Offline Media Cache Loop
function initApp() {
  state.menus = loadJson(STORAGE_KEYS.MENUS, DEFAULT_MENUS);
  state.orders = loadJson(STORAGE_KEYS.ORDERS, []);
  state.promos = loadJson(STORAGE_KEYS.PROMOS, DEFAULT_PROMOS);
  state.customers = loadJson(STORAGE_KEYS.CUSTOMERS, DEFAULT_CUSTOMERS);
  state.customerSession = loadJson(STORAGE_KEYS.CUSTOMER_SESSION, null);
  state.mediaAudit = loadJson(STORAGE_KEYS.MEDIA_AUDIT, {
    lastImageSetter: null,
    lastVideoSetter: null,
    history: []
  });
  state.settings = { ...structuredClone(DEFAULT_SETTINGS), ...loadJson(STORAGE_KEYS.SETTINGS, DEFAULT_SETTINGS) };
  if (!Array.isArray(state.settings.staffAccounts) || !state.settings.staffAccounts.length) {
    state.settings.staffAccounts = structuredClone(DEFAULT_SETTINGS.staffAccounts);
  }
  const savedCloud = loadJson(STORAGE_KEYS.CLOUD, {});
  state.cloud = {
    ...structuredClone(DEFAULT_CLOUD),
    ...savedCloud,
    ownerGmail: savedCloud.ownerGmail || DEFAULT_CLOUD.ownerGmail,
    spreadsheetId: savedCloud.spreadsheetId || DEFAULT_CLOUD.spreadsheetId,
    spreadsheetUrl: savedCloud.spreadsheetUrl || DEFAULT_CLOUD.spreadsheetUrl,
    folderId: savedCloud.folderId || DEFAULT_CLOUD.folderId,
    imageFolderId: savedCloud.imageFolderId || DEFAULT_CLOUD.imageFolderId,
    imageFolderUrl: savedCloud.imageFolderUrl || DEFAULT_CLOUD.imageFolderUrl,
    videoFolderId: savedCloud.videoFolderId || DEFAULT_CLOUD.videoFolderId,
    videoFolderUrl: savedCloud.videoFolderUrl || DEFAULT_CLOUD.videoFolderUrl
  };
  state.cart = loadJson(STORAGE_KEYS.CART, []);

  // Purge any legacy non-Drive URLs immediately on startup
  mergeDriveFolderMediaIntoState([], []);

  applySettingsToUi();
  updateCustomerAuthUi();
  updateCloudIndicators();
  renderMenus();
  renderPromos();
  updateCartBadge();
  toggleCustAddressField();
  startAutoSyncEngine();

  if (state.cloud.connected && state.cloud.webhookUrl) {
    runFullAutoSyncCycle();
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
