// js/cloud-media.js — Google Spreadsheet Sync & Google Drive Media Upload
function updateCloudIndicators() {
  const active = Boolean(state.cloud.connected && state.cloud.webhookUrl);
  const dot = document.getElementById('cloud-dot');
  const bannerText = document.getElementById('cloud-banner-text');
  const boInd = document.getElementById('bo-cloud-indicator');
  const detailStatus = document.getElementById('cloud-detail-status');

  if (dot) {
    dot.className = `inline-block w-2.5 h-2.5 rounded-full ${active ? 'bg-emerald-400' : 'bg-amber-400'}`;
  }
  if (bannerText) {
    bannerText.textContent = active
      ? `Cloud Spreadsheet & Drive Terhubung${state.cloud.lastSync ? ' • Sync: ' + new Date(state.cloud.lastSync).toLocaleTimeString('id-ID') : ''}`
      : 'Mode Lokal Aktif — Hubungkan Google Apps Script Webhook untuk sinkronisasi cloud lintas perangkat.';
  }
  if (boInd) {
    boInd.innerHTML = active
      ? `<span class="w-2 h-2 rounded-full bg-emerald-400"></span><span>Cloud Aktif</span>`
      : `<span class="w-2 h-2 rounded-full bg-amber-400"></span><span>Belum Terhubung Cloud</span>`;
    boInd.className = active
      ? 'hidden md:inline-flex items-center gap-1.5 text-xs px-3 py-1 rounded-full bg-emerald-950 text-emerald-300 border border-emerald-700/50'
      : 'hidden md:inline-flex items-center gap-1.5 text-xs px-3 py-1 rounded-full bg-stone-800 text-amber-300';
  }
  if (detailStatus) {
    detailStatus.textContent = active ? 'Terhubung Aktif' : 'Belum Terhubung';
    detailStatus.className = active
      ? 'text-xs font-semibold px-3 py-1 rounded-full bg-emerald-100 text-emerald-800'
      : 'text-xs font-semibold px-3 py-1 rounded-full bg-amber-100 text-amber-800';
  }

  const urlInput = document.getElementById('cloud-webhook-url');
  const sheetInput = document.getElementById('cloud-spreadsheet-id');
  const folderInput = document.getElementById('cloud-folder-id');
  if (urlInput && !urlInput.value) urlInput.value = state.cloud.webhookUrl || '';
  if (sheetInput && !sheetInput.value) sheetInput.value = state.cloud.spreadsheetId || '';
  if (folderInput && !folderInput.value) folderInput.value = state.cloud.folderId || '';
}

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const base64 = result.includes(',') ? result.split(',')[1] : result;
      resolve(base64);
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

async function uploadMediaToGoogleDrive(file, statusElId) {
  const statusEl = document.getElementById(statusElId);
  if (!file) return '';

  if (state.cloud.connected && state.cloud.webhookUrl) {
    if (statusEl) statusEl.textContent = 'Mengupload ke Google Drive...';
    try {
      const base64Data = await fileToBase64(file);
      const res = await fetch(state.cloud.webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({
          action: 'upload_media',
          folderId: state.cloud.folderId || undefined,
          fileName: file.name,
          mimeType: file.type,
          base64Data
        })
      });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json();
      const mediaUrl = data.viewUrl || data.previewUrl || '';
      if (mediaUrl) {
        if (statusEl) statusEl.textContent = 'Tersimpan di Google Drive';
        showToast(`File ${file.name} berhasil diupload ke Google Drive`, 'success');
        return mediaUrl;
      }
    } catch (err) {
      if (statusEl) statusEl.textContent = 'Gagal Drive, pakai pratinjau lokal';
      showToast('Upload Drive gagal, menggunakan pratinjau lokal: ' + err.message, 'warning');
    }
  } else {
    if (statusEl) statusEl.textContent = 'Pratinjau lokal (hubungkan Cloud untuk Drive)';
  }

  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.readAsDataURL(file);
  });
}

async function handleMenuImageUpload(e) {
  const file = e.target.files?.[0];
  if (!file) return;
  const url = await uploadMediaToGoogleDrive(file, 'menu-upload-status');
  if (url) {
    state.pendingUploadedMenuUrl = url;
    document.getElementById('menu-img-input').value = url;
  }
}

async function handlePromoVideoUpload(e) {
  const file = e.target.files?.[0];
  if (!file) return;
  const url = await uploadMediaToGoogleDrive(file, 'promo-upload-status');
  if (url) {
    state.pendingUploadedPromoUrl = url;
    document.getElementById('promo-url-input').value = url;
  }
}

async function saveCloudConfig(e) {
  e.preventDefault();
  if (!isAdminLoggedIn()) return;

  const webhookUrl = document.getElementById('cloud-webhook-url').value.trim();
  const spreadsheetId = document.getElementById('cloud-spreadsheet-id').value.trim();
  const folderId = document.getElementById('cloud-folder-id').value.trim();

  if (!/^https:\/\/script\.google\.com\/macros\/s\/.+\/exec$/i.test(webhookUrl)) {
    showToast('Gunakan URL Web App Google Apps Script yang valid (.../exec).', 'warning');
  }

  state.cloud = {
    connected: true,
    webhookUrl,
    spreadsheetId,
    folderId,
    lastSync: new Date().toISOString()
  };
  saveJson(STORAGE_KEYS.CLOUD, state.cloud);
  updateCloudIndicators();
  await pullFromCloud(true);
}

function clearCloudConfig() {
  if (!isAdminLoggedIn()) return;
  state.cloud = structuredClone(DEFAULT_CLOUD);
  saveJson(STORAGE_KEYS.CLOUD, state.cloud);
  document.getElementById('cloud-webhook-url').value = '';
  document.getElementById('cloud-spreadsheet-id').value = '';
  document.getElementById('cloud-folder-id').value = '';
  updateCloudIndicators();
  showToast('Koneksi cloud diputuskan; kembali ke mode lokal.', 'info');
}

async function sendOrderToCloud(order) {
  if (!state.cloud.connected || !state.cloud.webhookUrl) return false;
  try {
    const res = await fetch(state.cloud.webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        action: 'upsert_order',
        spreadsheetId: state.cloud.spreadsheetId || undefined,
        order
      })
    });
    return res.ok;
  } catch (err) {
    console.warn('Gagal mengirim order ke cloud:', err);
    return false;
  }
}

async function syncAllToCloud() {
  if (!isAdminLoggedIn()) return;
  if (!state.cloud.connected || !state.cloud.webhookUrl) {
    return showToast('Isi dan simpan Webhook URL terlebih dahulu.', 'warning');
  }
  try {
    const res = await fetch(state.cloud.webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        action: 'sync_all',
        spreadsheetId: state.cloud.spreadsheetId || undefined,
        orders: state.orders,
        menus: state.menus,
        promos: state.promos,
        customers: state.customers
      })
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    state.orders.forEach(o => { o.syncedToCloud = true; });
    saveJson(STORAGE_KEYS.ORDERS, state.orders);
    state.cloud.lastSync = new Date().toISOString();
    saveJson(STORAGE_KEYS.CLOUD, state.cloud);
    updateCloudIndicators();
    renderBoOrders();
    showToast('Semua data berhasil dikirim ke Google Spreadsheet!', 'success');
  } catch (err) {
    showToast('Gagal push ke cloud: ' + err.message, 'error');
  }
}

async function pullFromCloud(notify = true) {
  if (!state.cloud.connected || !state.cloud.webhookUrl) {
    if (notify) showToast('Webhook cloud belum dikonfigurasi.', 'warning');
    return;
  }
  try {
    const sep = state.cloud.webhookUrl.includes('?') ? '&' : '?';
    const sidParam = state.cloud.spreadsheetId ? `&spreadsheetId=${encodeURIComponent(state.cloud.spreadsheetId)}` : '';
    const res = await fetch(`${state.cloud.webhookUrl}${sep}action=pull_all${sidParam}`);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();

    if (Array.isArray(data.menus) && data.menus.length) {
      state.menus = data.menus;
      saveJson(STORAGE_KEYS.MENUS, state.menus);
      renderMenus();
      if (isAdminLoggedIn()) renderBoMenus();
      populatePosMenuSelect();
    }
    if (Array.isArray(data.orders)) {
      state.orders = data.orders.map(o => ({ ...o, syncedToCloud: true }));
      saveJson(STORAGE_KEYS.ORDERS, state.orders);
      if (state.session) renderBoOrders();
    }
    if (Array.isArray(data.promos) && data.promos.length) {
      state.promos = data.promos;
      saveJson(STORAGE_KEYS.PROMOS, state.promos);
      renderPromos();
      if (isAdminLoggedIn()) renderBoPromos();
    }
    if (Array.isArray(data.customers) && data.customers.length) {
      state.customers = data.customers;
      saveJson(STORAGE_KEYS.CUSTOMERS, state.customers);
      if (isAdminLoggedIn()) renderAdminUsersTable();
    }
    if (Array.isArray(data.staffAccounts) && data.staffAccounts.length) {
      state.settings.staffAccounts = data.staffAccounts;
      saveJson(STORAGE_KEYS.SETTINGS, state.settings);
      if (isAdminLoggedIn()) renderAdminUsersTable();
    }
    if (data.storeConfig && typeof data.storeConfig === 'object') {
      state.settings = {
        ...state.settings,
        storeName: data.storeConfig.storeName || state.settings.storeName,
        staffWhatsapp: data.storeConfig.whatsapp || state.settings.staffWhatsapp,
        adminUser: data.storeConfig.adminUser || state.settings.adminUser,
        adminPass: data.storeConfig.adminPass || state.settings.adminPass
      };
      saveJson(STORAGE_KEYS.SETTINGS, state.settings);
      applySettingsToUi();
    }

    state.cloud.lastSync = new Date().toISOString();
    saveJson(STORAGE_KEYS.CLOUD, state.cloud);
    updateCloudIndicators();
    if (notify) showToast('Data berhasil disinkronkan dari Cloud!', 'success');
  } catch (err) {
    if (notify) showToast('Gagal menarik data cloud: ' + err.message, 'error');
  }
}

async function copyAppsScriptTemplate() {
  try {
    const res = await fetch('apps_script/Code.gs');
    const code = res.ok ? await res.text() : '';
    if (code) {
      await navigator.clipboard?.writeText(code);
      showToast('Kode apps_script/Code.gs disalin ke clipboard.', 'success');
      return;
    }
  } catch (e) {}
  showToast('Buka langsung file apps_script/Code.gs di folder proyek.', 'info');
}
