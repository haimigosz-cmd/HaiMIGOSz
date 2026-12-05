/**
 * HaiMIGOSz — Google Apps Script Backend (Spreadsheet DB + Google Drive Media Sync)
 */

const CONFIG_PROP_KEY = 'HAIMIGOSZ_CLOUD_CONFIG';

const SCHEMAS = {
  Orders: [
    'invoice_id', 'date', 'customer_name', 'customer_phone', 'delivery_method',
    'address', 'order_type', 'po_schedule', 'payment_method', 'payment_status',
    'order_status', 'note', 'items_json', 'total', 'cashier', 'synced_at'
  ],
  Menus: [
    'menu_id', 'name', 'category', 'price', 'status',
    'visible', 'image_drive_id', 'image_url', 'desc', 'updated_at'
  ],
  Promo_Videos: [
    'video_id', 'title', 'subtitle', 'video_drive_id',
    'video_url', 'active', 'order_index', 'updated_at'
  ],
  Media_Assets: [
    'asset_id', 'kind', 'ref_id', 'title', 'drive_file_id',
    'drive_url', 'website_url', 'mime_type', 'sync_status', 'updated_at'
  ],
  Staff_Settings: [
    'record_type', 'key_or_id', 'name', 'username',
    'password', 'active', 'value_json', 'updated_at'
  ]
};

function doGet(e) {
  return handleRequest(e, 'GET');
}

function doPost(e) {
  return handleRequest(e, 'POST');
}

function handleRequest(e, method) {
  try {
    let payload = {};
    if (method === 'POST' && e && e.postData && e.postData.contents) {
      payload = JSON.parse(e.postData.contents);
    } else if (e && e.parameter) {
      payload = e.parameter;
    }

    const action = payload.action || 'status';

    switch (action) {
      case 'status':
        return jsonResponse(getConnectionStatus());
      case 'init_setup':
        return jsonResponse(initializeWorkspace(payload));
      case 'sync_all':
        return jsonResponse(syncAllData(payload));
      case 'pull_all':
        return jsonResponse(pullAllData());
      case 'upsert_order':
        return jsonResponse(upsertRow('Orders', 'invoice_id', payload.order));
      case 'upsert_menu':
        return jsonResponse(upsertMenuWithDrive(payload.menu, payload.fileData));
      case 'upsert_video':
        return jsonResponse(upsertVideoWithDrive(payload.video, payload.fileData));
      case 'upload_media':
        return jsonResponse(uploadMediaToDrive(payload));
      case 'sync_staff_settings':
        return jsonResponse(syncStaffAndSettings(payload.staff, payload.settings));
      default:
        return jsonResponse({ ok: false, error: 'Action tidak dikenal: ' + action });
    }
  } catch (err) {
    return jsonResponse({ ok: false, error: err.toString() });
  }
}

function jsonResponse(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function getStoredConfig() {
  const raw = PropertiesService.getScriptProperties().getProperty(CONFIG_PROP_KEY);
  return raw ? JSON.parse(raw) : null;
}

function saveStoredConfig(cfg) {
  PropertiesService.getScriptProperties().setProperty(CONFIG_PROP_KEY, JSON.stringify(cfg));
}

function getConnectionStatus() {
  const cfg = getStoredConfig();
  if (!cfg || !cfg.spreadsheetId) {
    return { ok: true, connected: false };
  }
  try {
    const ss = SpreadsheetApp.openById(cfg.spreadsheetId);
    return {
      ok: true,
      connected: true,
      config: cfg,
      spreadsheetUrl: ss.getUrl()
    };
  } catch (e) {
    return { ok: true, connected: false, reason: 'Spreadsheet tidak ditemukan atau terhapus.' };
  }
}

function getOrCreateFolder(parentFolder, folderName) {
  const iter = parentFolder
    ? parentFolder.getFoldersByName(folderName)
    : DriveApp.getFoldersByName(folderName);
  if (iter.hasNext()) return iter.next();
  return parentFolder ? parentFolder.createFolder(folderName) : DriveApp.createFolder(folderName);
}

function ensureSheetWithHeaders(ss, sheetName, headers) {
  let sheet = ss.getSheetByName(sheetName);
  if (!sheet) {
    sheet = ss.insertSheet(sheetName);
  }
  const lastCol = sheet.getLastColumn();
  if (lastCol === 0) {
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    sheet.getRange(1, 1, 1, headers.length)
      .setFontWeight('bold')
      .setBackground('#0f172a')
      .setFontColor('#ffffff');
    sheet.setFrozenRows(1);
  } else {
    const existingHeaders = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
    headers.forEach((h) => {
      if (existingHeaders.indexOf(h) === -1) {
        const newCol = sheet.getLastColumn() + 1;
        sheet.getRange(1, newCol).setValue(h).setFontWeight('bold').setBackground('#0f172a').setFontColor('#ffffff');
      }
    });
  }
  return sheet;
}

function initializeWorkspace(payload) {
  const rootName = payload.folderName || 'HaiMIGOSz_Database';
  const rootFolder = getOrCreateFolder(null, rootName);
  const imgFolder = getOrCreateFolder(rootFolder, 'Menu_Images');
  const vidFolder = getOrCreateFolder(rootFolder, 'Promo_Videos');

  let cfg = getStoredConfig() || {};
  let ss;

  if (cfg.spreadsheetId) {
    try {
      ss = SpreadsheetApp.openById(cfg.spreadsheetId);
    } catch (e) {
      ss = null;
    }
  }

  if (!ss) {
    const existingFiles = rootFolder.getFilesByName('HaiMIGOSz_Master_DB');
    if (existingFiles.hasNext()) {
      ss = SpreadsheetApp.openById(existingFiles.next().getId());
    } else {
      ss = SpreadsheetApp.create('HaiMIGOSz_Master_DB');
      const ssFile = DriveApp.getFileById(ss.getId());
      ssFile.moveTo(rootFolder);
    }
  }

  // Buat semua sheet & pastikan seluruh kolom tersedia tanpa terlewat
  Object.keys(SCHEMAS).forEach((name) => {
    ensureSheetWithHeaders(ss, name, SCHEMAS[name]);
  });

  // Hapus Sheet1 bawaan jika kosong dan tidak dipakai
  const defaultSheet = ss.getSheetByName('Sheet1');
  if (defaultSheet && ss.getSheets().length > 1) {
    ss.deleteSheet(defaultSheet);
  }

  cfg = {
    ownerEmail: payload.email || Session.getActiveUser().getEmail() || 'owner@haimigosz.com',
    rootFolderId: rootFolder.getId(),
    rootFolderName: rootName,
    rootFolderUrl: rootFolder.getUrl(),
    imgFolderId: imgFolder.getId(),
    imgFolderUrl: imgFolder.getUrl(),
    vidFolderId: vidFolder.getId(),
    vidFolderUrl: vidFolder.getUrl(),
    spreadsheetId: ss.getId(),
    spreadsheetUrl: ss.getUrl(),
    updatedAt: new Date().toISOString()
  };

  saveStoredConfig(cfg);

  // Jika aplikasi mengirim data awal (menus, videos, orders, staff, settings), sinkronkan sekaligus
  if (payload.initialData) {
    syncAllData(payload.initialData);
  }

  return {
    ok: true,
    connected: true,
    config: cfg,
    sheetsCreated: Object.keys(SCHEMAS)
  };
}

function uploadBase64OrUrlToDrive(folder, fileName, fileData, fallbackUrl) {
  let file = null;
  if (fileData && fileData.base64) {
    const parts = fileData.base64.split(',');
    const meta = parts[0] || '';
    const b64 = parts.length > 1 ? parts[1] : parts[0];
    const mimeMatch = meta.match(/data:(.*?);base64/);
    const mimeType = (fileData.mimeType || (mimeMatch ? mimeMatch[1] : 'application/octet-stream'));
    const bytes = Utilities.base64Decode(b64);
    const blob = Utilities.newBlob(bytes, mimeType, fileName);
    file = folder.createFile(blob);
  } else if (fallbackUrl && fallbackUrl.indexOf('http') === 0 && fallbackUrl.indexOf('drive.google.com') === -1) {
    try {
      const resp = UrlFetchApp.fetch(fallbackUrl, { muteHttpExceptions: true });
      if (resp.getResponseCode() === 200) {
        const blob = resp.getBlob().setName(fileName);
        file = folder.createFile(blob);
      }
    } catch (e) {
      // Abaikan jika URL eksternal memblokir hotlink fetch
    }
  }

  if (file) {
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    const id = file.getId();
    const isVideo = file.getMimeType().indexOf('video/') === 0;
    const directUrl = isVideo
      ? 'https://drive.google.com/uc?export=download&id=' + id
      : 'https://lh3.googleusercontent.com/d/' + id;
    return {
      driveFileId: id,
      driveUrl: file.getUrl(),
      websiteUrl: directUrl,
      mimeType: file.getMimeType()
    };
  }
  return null;
}

function upsertRow(sheetName, keyField, rowObj) {
  const cfg = getStoredConfig();
  if (!cfg || !cfg.spreadsheetId) throw new Error('Database Spreadsheet belum diinisialisasi.');
  const ss = SpreadsheetApp.openById(cfg.spreadsheetId);
  const headers = SCHEMAS[sheetName];
  const sheet = ensureSheetWithHeaders(ss, sheetName, headers);

  const data = sheet.getDataRange().getValues();
  const keyIdx = headers.indexOf(keyField);
  let targetRow = -1;

  for (let i = 1; i < data.length; i++) {
    if (String(data[i][keyIdx]) === String(rowObj[keyField])) {
      targetRow = i + 1;
      break;
    }
  }

  const rowValues = headers.map((h) => {
    const val = rowObj[h];
    if (val === undefined || val === null) return '';
    return typeof val === 'object' ? JSON.stringify(val) : val;
  });

  if (targetRow > 0) {
    sheet.getRange(targetRow, 1, 1, headers.length).setValues([rowValues]);
  } else {
    sheet.appendRow(rowValues);
  }

  return { ok: true, sheet: sheetName, key: rowObj[keyField] };
}

function upsertMenuWithDrive(menu, fileData) {
  const cfg = getStoredConfig();
  const imgFolder = DriveApp.getFolderById(cfg.imgFolderId);
  const now = new Date().toISOString();

  if (fileData || (menu.image_url && menu.image_url.indexOf('drive.google.com') === -1 && menu.image_url.indexOf('googleusercontent.com') === -1)) {
    const safeName = (menu.menu_id || 'MENU') + '_' + (menu.name || 'item').replace(/[^a-zA-Z0-9_-]/g, '_') + '.jpg';
    const uploaded = uploadBase64OrUrlToDrive(imgFolder, safeName, fileData, menu.image_url);
    if (uploaded) {
      menu.image_drive_id = uploaded.driveFileId;
      menu.image_url = uploaded.websiteUrl;
      upsertRow('Media_Assets', 'asset_id', {
        asset_id: 'ASSET_' + menu.menu_id,
        kind: 'menu_image',
        ref_id: menu.menu_id,
        title: menu.name,
        drive_file_id: uploaded.driveFileId,
        drive_url: uploaded.driveUrl,
        website_url: uploaded.websiteUrl,
        mime_type: uploaded.mimeType,
        sync_status: 'SYNCED',
        updated_at: now
      });
    }
  }

  menu.updated_at = now;
  upsertRow('Menus', 'menu_id', menu);
  return { ok: true, menu: menu };
}

function upsertVideoWithDrive(video, fileData) {
  const cfg = getStoredConfig();
  const vidFolder = DriveApp.getFolderById(cfg.vidFolderId);
  const now = new Date().toISOString();

  if (fileData || (video.video_url && video.video_url.indexOf('drive.google.com') === -1)) {
    const safeName = (video.video_id || 'VID') + '_' + (video.title || 'promo').replace(/[^a-zA-Z0-9_-]/g, '_') + '.mp4';
    const uploaded = uploadBase64OrUrlToDrive(vidFolder, safeName, fileData, video.video_url);
    if (uploaded) {
      video.video_drive_id = uploaded.driveFileId;
      video.video_url = uploaded.websiteUrl;
      upsertRow('Media_Assets', 'asset_id', {
        asset_id: 'ASSET_' + video.video_id,
        kind: 'promo_video',
        ref_id: video.video_id,
        title: video.title,
        drive_file_id: uploaded.driveFileId,
        drive_url: uploaded.driveUrl,
        website_url: uploaded.websiteUrl,
        mime_type: uploaded.mimeType,
        sync_status: 'SYNCED',
        updated_at: now
      });
    }
  }

  video.updated_at = now;
  upsertRow('Promo_Videos', 'video_id', video);
  return { ok: true, video: video };
}

function uploadMediaToDrive(payload) {
  if (payload.kind === 'promo_video') {
    return upsertVideoWithDrive(payload.meta, payload.fileData);
  }
  return upsertMenuWithDrive(payload.meta, payload.fileData);
}

function syncStaffAndSettings(staffList, settingsObj) {
  const now = new Date().toISOString();
  if (Array.isArray(staffList)) {
    staffList.forEach((st) => {
      upsertRow('Staff_Settings', 'key_or_id', {
        record_type: 'STAFF',
        key_or_id: st.id,
        name: st.name,
        username: st.username,
        password: st.password,
        active: st.active ? 'TRUE' : 'FALSE',
        value_json: JSON.stringify(st),
        updated_at: now
      });
    });
  }
  if (settingsObj) {
    upsertRow('Staff_Settings', 'key_or_id', {
      record_type: 'SETTINGS',
      key_or_id: 'STORE_CONFIG',
      name: 'Konfigurasi Toko',
      username: '',
      password: '',
      active: 'TRUE',
      value_json: JSON.stringify(settingsObj),
      updated_at: now
    });
  }
  return { ok: true };
}

function syncAllData(data) {
  const now = new Date().toISOString();
  if (Array.isArray(data.menus)) {
    data.menus.forEach((m) => {
      upsertMenuWithDrive({
        menu_id: m.id,
        name: m.name,
        category: m.category,
        price: m.price,
        status: m.status,
        visible: m.visible !== false ? 'TRUE' : 'FALSE',
        image_drive_id: m.imageDriveId || '',
        image_url: m.image || '',
        desc: m.desc || '',
        updated_at: now
      }, null);
    });
  }
  if (Array.isArray(data.promoVideos)) {
    data.promoVideos.forEach((v, idx) => {
      upsertVideoWithDrive({
        video_id: v.id,
        title: v.title,
        subtitle: v.subtitle || '',
        video_drive_id: v.videoDriveId || '',
        video_url: v.url || '',
        active: 'TRUE',
        order_index: idx + 1,
        updated_at: now
      }, null);
    });
  }
  if (Array.isArray(data.orders)) {
    data.orders.forEach((o) => {
      upsertRow('Orders', 'invoice_id', {
        invoice_id: o.invoiceId,
        date: o.date,
        customer_name: o.customerName,
        customer_phone: o.customerPhone,
        delivery_method: o.deliveryMethod,
        address: o.address || '',
        order_type: o.orderType,
        po_schedule: o.poSchedule || '',
        payment_method: o.paymentMethod,
        payment_status: o.paymentStatus,
        order_status: o.orderStatus,
        note: o.note || '',
        items_json: JSON.stringify(o.items || []),
        total: o.total,
        cashier: o.cashier || 'Customer Web',
        synced_at: now
      });
    });
  }
  syncStaffAndSettings(data.staff, data.settings);
  return { ok: true, syncedAt: now };
}

function readSheetObjects(ss, sheetName) {
  const sheet = ss.getSheetByName(sheetName);
  if (!sheet || sheet.getLastRow() < 2) return [];
  const values = sheet.getDataRange().getValues();
  const headers = values[0];
  return values.slice(1).map((row) => {
    const obj = {};
    headers.forEach((h, i) => { obj[h] = row[i]; });
    return obj;
  });
}

function pullAllData() {
  const cfg = getStoredConfig();
  if (!cfg || !cfg.spreadsheetId) return { ok: false, connected: false };
  const ss = SpreadsheetApp.openById(cfg.spreadsheetId);
  return {
    ok: true,
    connected: true,
    config: cfg,
    orders: readSheetObjects(ss, 'Orders'),
    menus: readSheetObjects(ss, 'Menus'),
    promoVideos: readSheetObjects(ss, 'Promo_Videos'),
    mediaAssets: readSheetObjects(ss, 'Media_Assets'),
    staffSettings: readSheetObjects(ss, 'Staff_Settings')
  };
}