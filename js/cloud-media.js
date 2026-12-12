// js/cloud-media.js — Google Drive Direct Media Sync, Offline IndexedDB Cache & Auto-Sync
const MEDIA_DB_NAME = 'HaiMIGOSzMediaCacheDB';
const MEDIA_STORE_NAME = 'media_blobs';
const blobUrlRegistry = new Map();
let mediaDbPromise = null;
let autoSyncTimer = null;
let isSyncingNow = false;

function openMediaCacheDb() {
  if (mediaDbPromise) return mediaDbPromise;
  mediaDbPromise = new Promise((resolve, reject) => {
    if (!window.indexedDB) return resolve(null);
    const req = indexedDB.open(MEDIA_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(MEDIA_STORE_NAME)) {
        db.createObjectStore(MEDIA_STORE_NAME, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
  });
  return mediaDbPromise;
}

async function saveMediaBlobToCache(key, blob, meta = {}) {
  if (!key || !blob) return;
  try {
    const db = await openMediaCacheDb();
    if (!db) return;
    await new Promise((resolve) => {
      const tx = db.transaction(MEDIA_STORE_NAME, 'readwrite');
      tx.objectStore(MEDIA_STORE_NAME).put({
        key,
        blob,
        mimeType: blob.type || meta.mimeType || '',
        updatedAt: Date.now(),
        ...meta
      });
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    });
    const objUrl = URL.createObjectURL(blob);
    const prev = blobUrlRegistry.get(key);
    if (prev && prev !== objUrl) URL.revokeObjectURL(prev);
    blobUrlRegistry.set(key, objUrl);
  } catch (e) {
    console.warn('Gagal menyimpan cache media offline:', e);
  }
}

async function getCachedMediaObjectUrl(key) {
  if (!key) return '';
  if (blobUrlRegistry.has(key)) return blobUrlRegistry.get(key);
  try {
    const db = await openMediaCacheDb();
    if (!db) return '';
    const record = await new Promise((resolve) => {
      const tx = db.transaction(MEDIA_STORE_NAME, 'readonly');
      const req = tx.objectStore(MEDIA_STORE_NAME).get(key);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    });
    if (record && record.blob) {
      const objUrl = URL.createObjectURL(record.blob);
      blobUrlRegistry.set(key, objUrl);
      return objUrl;
    }
  } catch (e) {}
  return '';
}

function getDriveFileId(input) {
  const raw = String(input || '').trim();
  if (!raw || raw.startsWith('data:') || raw.startsWith('blob:')) return '';
  if (raw.includes('/folders/')) return '';
  if (raw.includes('drive.google.com') || raw.includes('googleusercontent.com')) {
    return extractGoogleIdFromInput(raw);
  }
  if (/^[a-zA-Z0-9_-]{20,}$/.test(raw)) return raw;
  return '';
}

function isDriveUrl(url) {
  const raw = String(url || '').trim();
  return raw.includes('drive.google.com') || raw.includes('googleusercontent.com') || /^[a-zA-Z0-9_-]{20,}$/.test(raw);
}

function normalizeDriveMediaUrl(url, kind = 'image') {
  const raw = String(url || '').trim();
  if (!raw) return '';
  if (raw.startsWith('data:') || raw.startsWith('blob:')) return raw;
  const id = getDriveFileId(raw);
  if (!id) return '';
  return kind === 'video'
    ? `https://drive.google.com/uc?export=download&id=${id}`
    : `https://lh3.googleusercontent.com/d/${id}`;
}

function getDriveVideoEmbedUrl(url) {
  const id = getDriveFileId(url);
  return id ? `https://drive.google.com/file/d/${id}/preview` : '';
}

async function cacheDriveFileOffline(fileId, kind = 'image', fallbackUrl = '') {
  const id = getDriveFileId(fileId || fallbackUrl);
  const cacheKey = id ? `drive_${id}` : (fallbackUrl ? `url_${fallbackUrl}` : '');
  if (!cacheKey) return '';

  const existing = await getCachedMediaObjectUrl(cacheKey);
  if (existing) return existing;
  if (!navigator.onLine) return '';

  // 1. Try direct fetch (works for public Drive image CDN or CORS-enabled endpoints)
  const candidateUrls = id
    ? (kind === 'video'
        ? [`https://drive.google.com/uc?export=download&id=${id}`]
        : [`https://lh3.googleusercontent.com/d/${id}`, `https://drive.google.com/uc?export=view&id=${id}`])
    : [fallbackUrl];

  for (const u of candidateUrls) {
    if (!u) continue;
    try {
      const resp = await fetch(u, { mode: 'cors' });
      if (resp.ok) {
        const blob = await resp.blob();
        if (blob && blob.size > 0 && !String(blob.type).includes('text/html')) {
          await saveMediaBlobToCache(cacheKey, blob, { fileId: id, kind });
          return blobUrlRegistry.get(cacheKey) || '';
        }
      }
    } catch (_) {}
  }

  // 2. Fallback: fetch base64 binary via Apps Script Web App so private/CORS-restricted Drive files still cache offline
  const webhookUrl = getCleanWebhookUrl();
  if (id && state.cloud.connected && webhookUrl && validateAppsScriptExecUrl(webhookUrl)) {
    try {
      const sep = webhookUrl.includes('?') ? '&' : '?';
      const res = await fetch(`${webhookUrl}${sep}action=get_media_base64&fileId=${encodeURIComponent(id)}`, {
        method: 'GET',
        redirect: 'follow'
      });
      if (res.ok) {
        const json = await res.json();
        if (json && json.ok && json.base64Data) {
          const byteChars = atob(json.base64Data);
          const byteNums = new Array(byteChars.length);
          for (let i = 0; i < byteChars.length; i++) byteNums[i] = byteChars.charCodeAt(i);
          const blob = new Blob([new Uint8Array(byteNums)], { type: json.mimeType || (kind === 'video' ? 'video/mp4' : 'image/jpeg') });
          await saveMediaBlobToCache(cacheKey, blob, { fileId: id, kind });
          return blobUrlRegistry.get(cacheKey) || '';
        }
      }
    } catch (_) {}
  }

  return '';
}

async function resolveMediaDisplaySrc(rawUrl, kind = 'image', fileId = '') {
  const id = getDriveFileId(fileId || rawUrl);
  const cacheKey = id ? `drive_${id}` : (rawUrl ? `url_${rawUrl}` : '');
  if (cacheKey) {
    const cached = await getCachedMediaObjectUrl(cacheKey);
    if (cached) return cached;
  }
  if (!navigator.onLine) {
    return kind === 'image' ? OFFLINE_IMAGE_PLACEHOLDER : '';
  }
  if (id) {
    // Trigger background offline caching without blocking first paint
    cacheDriveFileOffline(id, kind, rawUrl).then((cachedUrl) => {
      if (cachedUrl) {
        document.querySelectorAll(`[data-drive-id="${id}"]`).forEach((el) => {
          if (el.tagName === 'IMG' && el.src !== cachedUrl) el.src = cachedUrl;
        });
      }
    });
    return normalizeDriveMediaUrl(id, kind);
  }
  return kind === 'image' ? OFFLINE_IMAGE_PLACEHOLDER : '';
}

async function preCacheAllDriveMedia() {
  const tasks = [];
  for (const m of state.menus) {
    const id = getDriveFileId(m.driveFileId || m.image);
    if (id) tasks.push(cacheDriveFileOffline(id, 'image', m.image));
  }
  for (const p of state.promos) {
    const id = getDriveFileId(p.driveFileId || p.url);
    if (id) tasks.push(cacheDriveFileOffline(id, 'video', p.url));
  }
  await Promise.allSettled(tasks);
}

function formatSyncClockDot(isoStr) {
  const d = isoStr ? new Date(isoStr) : new Date();
  if (Number.isNaN(d.getTime())) return '00.00.00';
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${hh}.${mm}.${ss}`;
}

function getCurrentInternalActor() {
  if (state.session && (state.session.role === 'admin' || state.session.role === 'staff')) {
    return {
      role: state.session.role,
      roleLabel: state.session.role === 'admin' ? 'Admin' : 'Staf Kasir',
      username: state.session.username || '',
      name: state.session.name || state.session.username || ''
    };
  }
  return null;
}

function recordMediaAudit(kind, targetTitle, fileNameOrUrl = '') {
  const actor = getCurrentInternalActor();
  if (!actor) return;
  const entry = {
    kind: kind === 'video' ? 'video' : 'image',
    targetTitle: String(targetTitle || '').trim(),
    fileNameOrUrl: String(fileNameOrUrl || '').trim(),
    actorName: actor.name,
    actorUsername: actor.username,
    actorRole: actor.role,
    actorRoleLabel: actor.roleLabel,
    timestamp: new Date().toISOString()
  };
  if (!state.mediaAudit || typeof state.mediaAudit !== 'object') {
    state.mediaAudit = { lastImageSetter: null, lastVideoSetter: null, history: [] };
  }
  if (entry.kind === 'video') {
    state.mediaAudit.lastVideoSetter = entry;
  } else {
    state.mediaAudit.lastImageSetter = entry;
  }
  state.mediaAudit.history = [entry, ...(state.mediaAudit.history || [])].slice(0, 50);
  saveJson(STORAGE_KEYS.MEDIA_AUDIT, state.mediaAudit);
  if (typeof renderMediaAuditPanel === 'function') {
    renderMediaAuditPanel();
  }
}

function updateCloudIndicators() {
  const active = Boolean(state.cloud.connected && state.cloud.webhookUrl);
  const online = navigator.onLine;
  const isInternal = Boolean(state.session && (state.session.role === 'admin' || state.session.role === 'staff'));

  const banner = document.getElementById('cloud-status-banner');
  const dot = document.getElementById('cloud-dot');
  const bannerText = document.getElementById('cloud-banner-text');
  const boInd = document.getElementById('bo-cloud-indicator');
  const detailStatus = document.getElementById('cloud-detail-status');

  // Auto-Sync status banner is visible ONLY for Admin & Staf
  if (banner) {
    banner.classList.toggle('hidden', !isInternal);
  }

  if (dot) {
    dot.className = `inline-block w-2.5 h-2.5 rounded-full ${!online ? 'bg-sky-400' : (active ? 'bg-emerald-400' : 'bg-amber-400')}`;
  }
  if (bannerText && isInternal) {
    const syncClock = formatSyncClockDot(state.cloud.lastSync || new Date().toISOString());
    if (!online) {
      bannerText.textContent = `Mode Offline Aktif • Sync: ${syncClock}`;
    } else if (active) {
      bannerText.textContent = `Auto-Sync Google Drive & Spreadsheet Aktif • Sync: ${syncClock}`;
    } else {
      bannerText.textContent = `Auto-Sync Google Drive & Spreadsheet (Belum Terhubung) • Sync: ${syncClock}`;
    }
  }
  if (boInd) {
    const syncClock = formatSyncClockDot(state.cloud.lastSync || new Date().toISOString());
    boInd.innerHTML = active
      ? `<span class="w-2 h-2 rounded-full bg-emerald-400"></span><span>${online ? `Auto-Sync Aktif • ${syncClock}` : `Offline Cache • ${syncClock}`}</span>`
      : `<span class="w-2 h-2 rounded-full bg-amber-400"></span><span>Belum Terhubung Cloud</span>`;
    boInd.className = active
      ? 'hidden md:inline-flex items-center gap-1.5 text-xs px-3 py-1 rounded-full bg-emerald-950 text-emerald-300 border border-emerald-700/50'
      : 'hidden md:inline-flex items-center gap-1.5 text-xs px-3 py-1 rounded-full bg-stone-800 text-amber-300';
  }
  if (detailStatus) {
    detailStatus.textContent = active ? (online ? 'Terhubung & Auto-Sync' : 'Mode Offline (Cache Siap)') : 'Belum Terhubung';
    detailStatus.className = active
      ? 'text-xs font-semibold px-3 py-1 rounded-full bg-emerald-100 text-emerald-800'
      : 'text-xs font-semibold px-3 py-1 rounded-full bg-amber-100 text-amber-800';
  }

  const urlInput = document.getElementById('cloud-webhook-url');
  const gmailInput = document.getElementById('cloud-owner-gmail');
  const sheetInput = document.getElementById('cloud-spreadsheet-id');
  const imgFolderInput = document.getElementById('cloud-image-folder-url');
  const vidFolderInput = document.getElementById('cloud-video-folder-url');

  if (urlInput && !urlInput.value) urlInput.value = state.cloud.webhookUrl || '';
  if (gmailInput && !gmailInput.value) gmailInput.value = state.cloud.ownerGmail || '';
  if (sheetInput && !sheetInput.value) sheetInput.value = state.cloud.spreadsheetUrl || state.cloud.spreadsheetId || '';
  if (imgFolderInput && !imgFolderInput.value) imgFolderInput.value = state.cloud.imageFolderUrl || DEFAULT_CLOUD.imageFolderUrl;
  if (vidFolderInput && !vidFolderInput.value) vidFolderInput.value = state.cloud.videoFolderUrl || DEFAULT_CLOUD.videoFolderUrl;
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

async function uploadMediaToGoogleDrive(file, statusElId, mediaKind = '') {
  const statusEl = document.getElementById(statusElId);
  if (!file) return null;

  const isVideo = mediaKind === 'video' || String(file.type || '').startsWith('video/');
  const imageFolderId = state.cloud.imageFolderId || '1HW4sak081nX1g5jQuxaFRuCPAH_0SG5q';
  const videoFolderId = state.cloud.videoFolderId || '1fVo0HBqdwmsha11u7tJxrPFLxQkEJ2SH';
  const targetFolderId = isVideo ? videoFolderId : imageFolderId;
  const targetFolderLabel = isVideo ? 'Folder Video Promo Google Drive' : 'Folder Image Menu Google Drive';

  const webhookUrl = getCleanWebhookUrl();
  if (!webhookUrl || !validateAppsScriptExecUrl(webhookUrl)) {
    if (statusEl) statusEl.textContent = 'Atur URL Web App (.../exec) di tab Cloud untuk upload ke Google Drive';
    showToast('Atur URL Web App Google Apps Script (.../exec) terlebih dahulu agar file lokal tersimpan langsung ke ' + targetFolderLabel + '.', 'warning');
    return null;
  }

  if (statusEl) statusEl.textContent = `Mengupload ke ${targetFolderLabel}...`;
  try {
    const base64Data = await fileToBase64(file);
    const res = await fetch(webhookUrl, {
      method: 'POST',
      redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        action: 'upload_media',
        mediaKind: isVideo ? 'promo_video' : 'menu_image',
        folderId: targetFolderId,
        imageFolderId,
        videoFolderId,
        fileName: file.name,
        mimeType: file.type,
        base64Data
      })
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    if (!data || data.ok === false || !data.fileId) {
      throw new Error(data?.error || 'Respons upload Google Drive tidak valid');
    }
    const driveId = data.fileId;
    const displayUrl = normalizeDriveMediaUrl(driveId, isVideo ? 'video' : 'image');
    await saveMediaBlobToCache(`drive_${driveId}`, file, { fileId: driveId, kind: isVideo ? 'video' : 'image' });
    state.cloud.lastSync = new Date().toISOString();
    saveJson(STORAGE_KEYS.CLOUD, state.cloud);
    updateCloudIndicators();
    if (statusEl) statusEl.textContent = `Tersimpan di Google Drive (${targetFolderLabel})`;
    showToast(`File "${file.name}" tersimpan ke ${targetFolderLabel}!`, 'success');
    return { fileId: driveId, url: displayUrl, fileName: file.name };
  } catch (err) {
    if (statusEl) statusEl.textContent = 'Gagal upload ke Google Drive';
    showToast('Gagal upload ke Google Drive: ' + err.message, 'error');
    return null;
  }
}

async function handleMenuImageUpload(e) {
  const file = e.target.files?.[0];
  if (!file) return;
  const uploaded = await uploadMediaToGoogleDrive(file, 'menu-upload-status', 'image');
  if (uploaded && uploaded.url) {
    state.pendingUploadedMenuUrl = uploaded.url;
    state.pendingUploadedMenuFileId = uploaded.fileId;
    document.getElementById('menu-img-input').value = uploaded.url;
  }
}

async function handlePromoVideoUpload(e) {
  const file = e.target.files?.[0];
  if (!file) return;
  const uploaded = await uploadMediaToGoogleDrive(file, 'promo-upload-status', 'video');
  if (uploaded && uploaded.url) {
    state.pendingUploadedPromoUrl = uploaded.url;
    state.pendingUploadedPromoFileId = uploaded.fileId;
    document.getElementById('promo-url-input').value = uploaded.url;
  }
}

function mergeDriveFolderMediaIntoState(driveImages = [], driveVideos = []) {
  let updated = false;
  const cleanName = (s) => String(s || '').replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim().toLowerCase();

  // 1. Match Drive images to existing menus by driveFileId or filename, and import new Drive images as menu items
  if (Array.isArray(driveImages) && driveImages.length) {
    const usedImageIds = new Set();
    for (const m of state.menus) {
      const existingId = getDriveFileId(m.driveFileId || m.image);
      if (existingId && driveImages.some(img => img.id === existingId)) {
        m.driveFileId = existingId;
        m.image = normalizeDriveMediaUrl(existingId, 'image');
        usedImageIds.add(existingId);
        updated = true;
        continue;
      }
      const mNorm = cleanName(m.name);
      const matched = driveImages.find(img => !usedImageIds.has(img.id) && (cleanName(img.name).includes(mNorm) || mNorm.includes(cleanName(img.name))));
      if (matched) {
        m.driveFileId = matched.id;
        m.image = normalizeDriveMediaUrl(matched.id, 'image');
        usedImageIds.add(matched.id);
        updated = true;
      } else if (!isDriveUrl(m.image)) {
        // Enforce Drive-only rule: clear non-Drive external links
        m.image = '';
        m.driveFileId = '';
        updated = true;
      }
    }

    // Any remaining images in Menu_Image folder not yet linked to a menu item are auto-added
    for (const img of driveImages) {
      if (usedImageIds.has(img.id)) continue;
      if (state.menus.some(m => getDriveFileId(m.driveFileId || m.image) === img.id)) continue;
      const title = String(img.name || 'Menu Drive').replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
      state.menus.push({
        id: 'm-drv-' + img.id.slice(0, 8),
        name: title || 'Menu Spesial',
        category: 'Makanan Utama',
        price: 25000,
        available: true,
        driveFileId: img.id,
        image: normalizeDriveMediaUrl(img.id, 'image')
      });
      updated = true;
    }
  } else {
    // Strip any non-Drive image URLs so website strictly uses Google Drive
    for (const m of state.menus) {
      const id = getDriveFileId(m.driveFileId || m.image);
      if (id) {
        m.driveFileId = id;
        m.image = normalizeDriveMediaUrl(id, 'image');
      } else if (m.image) {
        m.image = '';
        m.driveFileId = '';
        updated = true;
      }
    }
  }

  // 2. Sync Drive videos from Menu&Promo_Video folder directly into promos
  if (Array.isArray(driveVideos) && driveVideos.length) {
    const validDrivePromos = state.promos.filter(p => Boolean(getDriveFileId(p.driveFileId || p.url)));
    for (const p of validDrivePromos) {
      const id = getDriveFileId(p.driveFileId || p.url);
      p.driveFileId = id;
      p.url = normalizeDriveMediaUrl(id, 'video');
    }
    for (const vid of driveVideos) {
      if (validDrivePromos.some(p => getDriveFileId(p.driveFileId || p.url) === vid.id)) continue;
      const title = String(vid.name || 'Video Promo').replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
      validDrivePromos.unshift({
        id: 'v-drv-' + vid.id.slice(0, 8),
        title: title || 'Video Promo HaiMIGOSz',
        driveFileId: vid.id,
        url: normalizeDriveMediaUrl(vid.id, 'video')
      });
      updated = true;
    }
    if (validDrivePromos.length !== state.promos.length) updated = true;
    state.promos = validDrivePromos;
  } else {
    const onlyDrivePromos = state.promos.filter(p => Boolean(getDriveFileId(p.driveFileId || p.url)));
    if (onlyDrivePromos.length !== state.promos.length) {
      state.promos = onlyDrivePromos;
      updated = true;
    }
  }

  if (updated) {
    saveJson(STORAGE_KEYS.MENUS, state.menus);
    saveJson(STORAGE_KEYS.PROMOS, state.promos);
  }
  return updated;
}

async function saveCloudConfig(e) {
  e.preventDefault();
  if (!isAdminLoggedIn()) return;

  const webhookUrl = document.getElementById('cloud-webhook-url').value.trim();
  const ownerGmail = document.getElementById('cloud-owner-gmail').value.trim();
  const rawSpreadsheet = document.getElementById('cloud-spreadsheet-id').value.trim();
  const rawImageFolder = document.getElementById('cloud-image-folder-url').value.trim() || DEFAULT_CLOUD.imageFolderUrl;
  const rawVideoFolder = document.getElementById('cloud-video-folder-url').value.trim() || DEFAULT_CLOUD.videoFolderUrl;

  const spreadsheetId = extractGoogleIdFromInput(rawSpreadsheet) || DEFAULT_CLOUD.spreadsheetId;
  const imageFolderId = extractGoogleIdFromInput(rawImageFolder) || '1HW4sak081nX1g5jQuxaFRuCPAH_0SG5q';
  const videoFolderId = extractGoogleIdFromInput(rawVideoFolder) || '1fVo0HBqdwmsha11u7tJxrPFLxQkEJ2SH';

  if (!validateAppsScriptExecUrl(webhookUrl)) {
    showToast('Gunakan URL Web App Google Apps Script yang valid (.../exec).', 'warning');
  }

  state.cloud = {
    ...state.cloud,
    connected: true,
    webhookUrl,
    ownerGmail,
    spreadsheetId,
    spreadsheetUrl: rawSpreadsheet.startsWith('http') ? rawSpreadsheet : `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`,
    imageFolderId,
    imageFolderUrl: rawImageFolder.startsWith('http') ? rawImageFolder : `https://drive.google.com/drive/folders/${imageFolderId}?hl=ID`,
    videoFolderId,
    videoFolderUrl: rawVideoFolder.startsWith('http') ? rawVideoFolder : `https://drive.google.com/drive/folders/${videoFolderId}?hl=ID`,
    lastSync: new Date().toISOString()
  };
  saveJson(STORAGE_KEYS.CLOUD, state.cloud);
  updateCloudIndicators();
  await pullFromCloud(true);
  await syncAllToCloud(false);
}

function clearCloudConfig() {
  if (!isAdminLoggedIn()) return;
  state.cloud = structuredClone(DEFAULT_CLOUD);
  saveJson(STORAGE_KEYS.CLOUD, state.cloud);
  ['cloud-webhook-url', 'cloud-owner-gmail', 'cloud-spreadsheet-id', 'cloud-image-folder-url', 'cloud-video-folder-url'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = '';
  });
  updateCloudIndicators();
  showToast('Koneksi cloud diputuskan; kembali ke mode lokal.', 'info');
}

function getCleanWebhookUrl() {
  return String(state.cloud?.webhookUrl || '').trim();
}

function getCleanSpreadsheetId() {
  return String(state.cloud?.spreadsheetId || DEFAULT_CLOUD.spreadsheetId || '').trim();
}

function validateAppsScriptExecUrl(url) {
  return /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/i.test(String(url || '').trim());
}

async function sendOrderToCloud(order) {
  const webhookUrl = getCleanWebhookUrl();
  if (!state.cloud.connected || !webhookUrl || !navigator.onLine) return false;
  try {
    order.localUpdatedAt = order.localUpdatedAt || new Date().toISOString();
    const res = await fetch(webhookUrl, {
      method: 'POST',
      redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        action: 'upsert_order',
        spreadsheetId: getCleanSpreadsheetId() || undefined,
        order
      })
    });
    if (!res.ok) return false;
    const text = await res.text();
    try {
      const json = JSON.parse(text);
      return json && json.ok !== false;
    } catch (_) {
      return true;
    }
  } catch (err) {
    console.warn('Gagal mengirim order ke cloud:', err);
    return false;
  }
}

async function syncAllToCloud(notify = true) {
  const webhookUrl = getCleanWebhookUrl();
  if (!state.cloud.connected || !webhookUrl || !navigator.onLine) {
    if (notify) showToast('Isi dan simpan Webhook URL terlebih dahulu (pastikan online).', 'warning');
    return false;
  }
  if (!validateAppsScriptExecUrl(webhookUrl)) {
    if (notify) showToast('URL harus berakhiran /exec dari Deploy Web App Google Apps Script.', 'error');
    return false;
  }
  try {
    const res = await fetch(webhookUrl, {
      method: 'POST',
      redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        action: 'sync_all',
        spreadsheetId: getCleanSpreadsheetId() || undefined,
        ownerGmail: String(state.cloud?.ownerGmail || '').trim() || undefined,
        imageFolderId: state.cloud?.imageFolderId || DEFAULT_CLOUD.imageFolderId,
        videoFolderId: state.cloud?.videoFolderId || DEFAULT_CLOUD.videoFolderId,
        orders: state.orders,
        menus: state.menus,
        promos: state.promos,
        customers: state.customers,
        mediaAudit: state.mediaAudit
      })
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const rawText = await res.text();
    const parsed = JSON.parse(rawText);
    if (parsed && parsed.ok === false) {
      throw new Error(parsed.error || 'Web App mengembalikan status gagal');
    }
    state.orders.forEach(o => { o.syncedToCloud = true; });
    saveJson(STORAGE_KEYS.ORDERS, state.orders);
    state.cloud.lastSync = new Date().toISOString();
    saveJson(STORAGE_KEYS.CLOUD, state.cloud);
    updateCloudIndicators();
    if (state.session) renderBoOrders();
    if (notify) showToast('Semua data & referensi Drive tersinkron ke Google Spreadsheet!', 'success');
    return true;
  } catch (err) {
    if (notify) showToast('Gagal push ke cloud: ' + err.message, 'error');
    return false;
  }
}

async function pullFromCloud(notify = true) {
  const webhookUrl = getCleanWebhookUrl();
  if (!state.cloud.connected || !webhookUrl) {
    if (notify) showToast('Webhook cloud belum dikonfigurasi.', 'warning');
    return false;
  }
  if (!navigator.onLine) {
    updateCloudIndicators();
    if (notify) showToast('Sedang offline — menggunakan data & media cache lokal.', 'info');
    return false;
  }
  if (!validateAppsScriptExecUrl(webhookUrl)) {
    if (notify) showToast('URL Webhook harus berakhiran /exec dari Web App Google Apps Script.', 'error');
    return false;
  }
  if (isSyncingNow) return false;
  isSyncingNow = true;

  try {
    const sep = webhookUrl.includes('?') ? '&' : '?';
    const sid = getCleanSpreadsheetId();
    const imgFid = state.cloud?.imageFolderId || '1HW4sak081nX1g5jQuxaFRuCPAH_0SG5q';
    const vidFid = state.cloud?.videoFolderId || '1fVo0HBqdwmsha11u7tJxrPFLxQkEJ2SH';
    const query = `action=pull_all&spreadsheetId=${encodeURIComponent(sid)}&imageFolderId=${encodeURIComponent(imgFid)}&videoFolderId=${encodeURIComponent(vidFid)}`;
    const res = await fetch(`${webhookUrl}${sep}${query}`, {
      method: 'GET',
      redirect: 'follow'
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const rawText = await res.text();
    const data = JSON.parse(rawText);
    if (data && data.ok === false) {
      throw new Error(data.error || 'Load fail dari Apps Script');
    }

    const prevOrdersSnapshot = structuredClone(state.orders);
    const prevMenusSig = JSON.stringify(state.menus);
    const prevPromosSig = JSON.stringify(state.promos);
    const prevCustomersSig = JSON.stringify(state.customers);
    const prevStaffSig = JSON.stringify(state.settings.staffAccounts || []);
    const prevConfigSig = JSON.stringify({
      storeName: state.settings.storeName,
      staffWhatsapp: state.settings.staffWhatsapp,
      adminUser: state.settings.adminUser,
      adminPass: state.settings.adminPass
    });

    if (Array.isArray(data.menus) && data.menus.length) {
      state.menus = data.menus;
    }
    if (Array.isArray(data.promos) && data.promos.length) {
      state.promos = data.promos;
    }

    // Auto-import & normalize all images and videos directly from Google Drive folders
    const driveSynced = mergeDriveFolderMediaIntoState(data.driveImages || [], data.driveVideos || []);
    const menusChanged = JSON.stringify(state.menus) !== prevMenusSig;
    const promosChanged = JSON.stringify(state.promos) !== prevPromosSig;
    if (menusChanged) saveJson(STORAGE_KEYS.MENUS, state.menus);
    if (promosChanged) saveJson(STORAGE_KEYS.PROMOS, state.promos);

    if (Array.isArray(data.orders)) {
      const localMap = new Map(state.orders.map(o => [o.id, o]));
      const mergedMap = new Map();
      for (const cOrd of data.orders) {
        const lOrd = localMap.get(cOrd.id);
        const cObj = { ...cOrd, syncedToCloud: true };
        if (lOrd && !lOrd.syncedToCloud) {
          const lTime = new Date(lOrd.localUpdatedAt || lOrd.createdAt || 0).getTime();
          const cTime = new Date(cOrd.syncedAt || cOrd.createdAt || 0).getTime();
          mergedMap.set(cOrd.id, lTime >= cTime ? { ...cObj, ...lOrd, syncedToCloud: false } : cObj);
        } else {
          mergedMap.set(cOrd.id, cObj);
        }
      }
      for (const [id, lOrd] of localMap.entries()) {
        if (!mergedMap.has(id) && !lOrd.syncedToCloud) {
          mergedMap.set(id, lOrd);
        }
      }
      state.orders = Array.from(mergedMap.values()).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    }

    let customersChanged = false;
    if (Array.isArray(data.customers) && data.customers.length) {
      customersChanged = JSON.stringify(data.customers) !== prevCustomersSig;
      if (customersChanged) {
        state.customers = data.customers;
        saveJson(STORAGE_KEYS.CUSTOMERS, state.customers);
      }
    }

    let staffChanged = false;
    if (Array.isArray(data.staffAccounts) && data.staffAccounts.length) {
      staffChanged = JSON.stringify(data.staffAccounts) !== prevStaffSig;
      if (staffChanged) {
        state.settings.staffAccounts = data.staffAccounts;
        saveJson(STORAGE_KEYS.SETTINGS, state.settings);
      }
    }

    let configChanged = false;
    if (data.storeConfig && typeof data.storeConfig === 'object') {
      const nextSettings = {
        ...state.settings,
        storeName: data.storeConfig.storeName || state.settings.storeName,
        staffWhatsapp: data.storeConfig.whatsapp || state.settings.staffWhatsapp,
        adminUser: data.storeConfig.adminUser || state.settings.adminUser,
        adminPass: data.storeConfig.adminPass || state.settings.adminPass
      };
      const nextConfigSig = JSON.stringify({
        storeName: nextSettings.storeName,
        staffWhatsapp: nextSettings.staffWhatsapp,
        adminUser: nextSettings.adminUser,
        adminPass: nextSettings.adminPass
      });
      configChanged = nextConfigSig !== prevConfigSig;
      if (configChanged) {
        state.settings = nextSettings;
        saveJson(STORAGE_KEYS.SETTINGS, state.settings);
        applySettingsToUi();
      }
    }
    if (data.ownerGmail && !state.cloud.ownerGmail) {
      state.cloud.ownerGmail = String(data.ownerGmail).trim();
    }
    if (data.mediaAudit && typeof data.mediaAudit === 'object') {
      const nextAudit = {
        lastImageSetter: data.mediaAudit.lastImageSetter || state.mediaAudit?.lastImageSetter || null,
        lastVideoSetter: data.mediaAudit.lastVideoSetter || state.mediaAudit?.lastVideoSetter || null,
        history: Array.isArray(data.mediaAudit.history) ? data.mediaAudit.history : (state.mediaAudit?.history || [])
      };
      if (JSON.stringify(nextAudit) !== JSON.stringify(state.mediaAudit)) {
        state.mediaAudit = nextAudit;
        saveJson(STORAGE_KEYS.MEDIA_AUDIT, state.mediaAudit);
        if (typeof renderMediaAuditPanel === 'function') renderMediaAuditPanel();
      }
    }

    const ordersChanged = notifyAndRefreshOnDataDiff(prevOrdersSnapshot, state.orders, {
      menusChanged,
      promosChanged,
      customersChanged,
      staffChanged,
      configChanged,
      silentToast: notify === true
    });

    if (ordersChanged) {
      saveJson(STORAGE_KEYS.ORDERS, state.orders);
    }

    // Cache all Google Drive images and videos into IndexedDB for instant offline playback
    preCacheAllDriveMedia();

    // If new Drive folder files were auto-imported, push updated menu/promo list back to Spreadsheet
    if (driveSynced && isAdminLoggedIn()) {
      syncAllToCloud(false);
    }

    state.cloud.lastSync = new Date().toISOString();
    saveJson(STORAGE_KEYS.CLOUD, state.cloud);
    updateCloudIndicators();
    if (notify) showToast('Gambar, video & data berhasil disinkronkan dari Google Drive!', 'success');
    return true;
  } catch (err) {
    if (notify) showToast('Gagal menarik data cloud: ' + err.message, 'error');
    return false;
  } finally {
    isSyncingNow = false;
  }
}

async function runFullAutoSyncCycle() {
  if (!state.cloud.connected || !getCleanWebhookUrl() || !navigator.onLine) return;
  // 1. Push any unsynced local orders first
  const unsynced = state.orders.filter(o => !o.syncedToCloud);
  for (const ord of unsynced) {
    const ok = await sendOrderToCloud(ord);
    if (ok) ord.syncedToCloud = true;
  }
  if (unsynced.length) saveJson(STORAGE_KEYS.ORDERS, state.orders);
  // 2. Pull latest Spreadsheet + Google Drive folder images/videos & cache offline
  await pullFromCloud(false);
}


function buildOrderDataSignature(list = []) {
  return (list || [])
    .map(o => `${o.id}|${o.status}|${o.paymentStatus || 'Belum Dibayar'}|${o.total}|${o.cancelReason || ''}|${(o.items || []).length}`)
    .join(';;');
}

function notifyAndRefreshOnDataDiff(prevOrders = [], nextOrders = [], flags = {}) {
  const prevSig = buildOrderDataSignature(prevOrders);
  const nextSig = buildOrderDataSignature(nextOrders);
  const ordersChanged = prevSig !== nextSig;

  const {
    menusChanged = false,
    promosChanged = false,
    customersChanged = false,
    staffChanged = false,
    configChanged = false,
    silentToast = false
  } = flags;

  const anyDataChanged = ordersChanged || menusChanged || promosChanged || customersChanged || staffChanged || configChanged;

  // Keep Admin/Staff inside active dashboard without exiting or resetting tabs/filters
  if (state.session) {
    const ws = document.getElementById('backoffice-workspace');
    if (ws && ws.classList.contains('hidden')) {
      ws.classList.remove('hidden');
    }
  }

  const liveLabel = document.getElementById('bo-live-sync-label');
  if (liveLabel) {
    liveLabel.textContent = anyDataChanged
      ? `Data Diperbarui • ${formatSyncClockDot(new Date().toISOString())}`
      : 'Auto-Refresh: Siaga Perubahan';
  }

  // Only re-render UI components when actual data changes or new records are detected
  if (!anyDataChanged) {
    return false;
  }

  if (ordersChanged) {
    if (state.session) {
      renderBoOrders();
    }
    if (!document.getElementById('customer-history-modal')?.classList.contains('hidden')) {
      renderCustomerHistory();
    }

    if (!silentToast && state.session) {
      const prevMap = new Map(prevOrders.map(o => [o.id, o]));
      const newlyAdded = nextOrders.filter(o => !prevMap.has(o.id));
      const changedOrders = nextOrders.filter(o => {
        const old = prevMap.get(o.id);
        if (!old) return false;
        return old.status !== o.status || (old.paymentStatus || 'Belum Dibayar') !== (o.paymentStatus || 'Belum Dibayar');
      });

      if (newlyAdded.length > 0) {
        const latest = newlyAdded[0];
        showToast(`Order baru masuk (${latest.id}) dari ${latest.customerName || 'Pelanggan'}!`, 'success');
      } else if (changedOrders.length > 0) {
        const changed = changedOrders[0];
        const old = prevMap.get(changed.id);
        if (changed.status === 'Dibatalkan' && old.status !== 'Dibatalkan') {
          showToast(`Pesanan ${changed.id} dibatalkan.`, 'warning');
        } else if ((changed.paymentStatus || 'Belum Dibayar') !== (old.paymentStatus || 'Belum Dibayar')) {
          showToast(`Pembayaran ${changed.id}: ${changed.paymentStatus || 'Belum Dibayar'}`, 'info');
        } else {
          showToast(`Status pesanan ${changed.id}: ${changed.status}`, 'info');
        }
      }
    }
  }

  if (menusChanged) {
    renderMenus();
    if (state.session) {
      if (typeof renderBoMenus === 'function') renderBoMenus();
      populatePosMenuSelect();
    }
  }

  if (promosChanged) {
    renderPromos();
    if (isAdminLoggedIn() && typeof renderBoPromos === 'function') {
      renderBoPromos();
    }
  }

  if ((customersChanged || staffChanged) && isAdminLoggedIn() && typeof renderAdminUsersTable === 'function') {
    renderAdminUsersTable();
  }

  return ordersChanged;
}

function startAutoSyncEngine() {
  if (autoSyncTimer) clearInterval(autoSyncTimer);
  autoSyncTimer = setInterval(() => {
    const intervalMs = state.session ? 5000 : 20000;
    const now = Date.now();
    const lastRun = Number(window.__haimigoszLastAutoSync || 0);
    if (now - lastRun >= intervalMs) {
      window.__haimigoszLastAutoSync = now;
      runFullAutoSyncCycle();
    }
  }, 2500);

  window.addEventListener('online', () => {
    updateCloudIndicators();
    showToast('Koneksi internet kembali aktif — menjalankan auto-sync...', 'info');
    runFullAutoSyncCycle();
  });

  window.addEventListener('offline', () => {
    updateCloudIndicators();
    showToast('Koneksi terputus — beralih ke mode offline (gambar & video dari cache).', 'warning');
  });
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

function getAppsScriptEditorUrl() {
  const sid = (state.cloud?.spreadsheetId || DEFAULT_CLOUD.spreadsheetId || '').trim();
  if (sid) {
    return `https://docs.google.com/spreadsheets/d/${encodeURIComponent(sid)}/edit#gid=1512455868`;
  }
  return 'https://script.google.com/home';
}

function openAppsScriptEditor() {
  const url = getAppsScriptEditorUrl();
  window.open(url, '_blank', 'noopener,noreferrer');
  showToast('Tab Spreadsheet/Apps Script dibuka. Pilih Extensions > Apps Script.', 'info');
}

function setDeployChecklistProgress(activeStep, statusText) {
  const statusEl = document.getElementById('deploy-flow-status');
  if (statusEl && statusText) statusEl.textContent = statusText;
  const items = document.querySelectorAll('#deploy-flow-steps li[data-step]');
  items.forEach((li) => {
    const stepNum = Number(li.getAttribute('data-step') || 0);
    li.classList.remove('text-emerald-300', 'font-semibold', 'line-through', 'text-stone-500');
    if (stepNum < activeStep) li.classList.add('text-emerald-300');
    else if (stepNum === activeStep) li.classList.add('text-amber-300', 'font-semibold');
    else li.classList.add('text-stone-300');
  });
}

async function runAutoAppsScriptDeployFlow() {
  if (!isAdminLoggedIn()) return;
  setDeployChecklistProgress(1, 'Langkah 1/5: Menyalin Code.gs...');
  await copyAppsScriptTemplate();
  setDeployChecklistProgress(2, 'Langkah 2/5: Membuka Apps Script...');
  openAppsScriptEditor();
  setTimeout(() => setDeployChecklistProgress(3, 'Langkah 3/5: Deploy > Manage deployments'), 600);
  setTimeout(() => setDeployChecklistProgress(4, 'Langkah 4/5: Edit deployment aktif'), 1300);
  setTimeout(() => {
    setDeployChecklistProgress(5, 'Langkah 5/5: Pilih New version > Deploy');
    showToast('Ikuti panduan di layar: Deploy > Manage deployments > Edit > New version > Deploy.', 'success');
  }, 2000);
}
