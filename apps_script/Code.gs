// apps_script/Code.gs — Backend Web App untuk HaiMIGOSz_Master_DB & Google Drive

const DEFAULT_SPREADSHEET_ID = '1a5JBfI6iQ6wznYbworEinVN9TmSzuiEQEgmHaPhAmho';
const DEFAULT_MEDIA_FOLDER_ID = '1rUmi5FmmJ5UL3fIGb7cdkWSNmBIzD4vQ';
const DEFAULT_IMAGE_FOLDER_ID = '1HW4sak081nX1g5jQuxaFRuCPAH_0SG5q';
const DEFAULT_VIDEO_FOLDER_ID = '1fVo0HBqdwmsha11u7tJxrPFLxQkEJ2SH';

const SHEET_HEADERS = {
  Orders: [
    'invoice_id', 'date', 'customer_name', 'customer_phone', 'delivery_method',
    'address', 'order_type', 'po_schedule', 'payment_method', 'payment_status',
    'order_status', 'note', 'items_json', 'total', 'cashier', 'synced_at'
  ],
  Menus: [
    'menu_id', 'name', 'category', 'price', 'status', 'visible',
    'image_drive_id', 'image_url', 'desc', 'updated_at'
  ],
  Promo_Videos: [
    'video_id', 'title', 'subtitle', 'video_drive_id', 'video_url',
    'active', 'order_index', 'updated_at'
  ],
  Media_Assets: [
    'asset_id', 'kind', 'ref_id', 'title', 'drive_file_id',
    'drive_url', 'website_url', 'mime_type', 'sync_status', 'updated_at'
  ],
  Staff_Settings: [
    'record_type', 'key_or_id', 'name', 'username', 'password',
    'active', 'value_json', 'updated_at'
  ]
};

function jsonResponse(payload) {
  return ContentService
    .createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}

function getTargetSpreadsheet(spreadsheetId) {
  const id = String(spreadsheetId || '').trim() || DEFAULT_SPREADSHEET_ID;
  return SpreadsheetApp.openById(id);
}

function ensureSheetWithHeaders(ss, sheetName) {
  let sheet = ss.getSheetByName(sheetName);
  const headers = SHEET_HEADERS[sheetName] || [];
  if (!sheet) {
    sheet = ss.insertSheet(sheetName);
  }
  if (headers.length > 0) {
    const firstRow = sheet.getRange(1, 1, 1, headers.length).getValues()[0];
    const isEmpty = firstRow.every(cell => String(cell || '').trim() === '');
    if (isEmpty) {
      sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    }
  }
  return sheet;
}

function getRowsAsObjects(sheet) {
  const lastRow = sheet.getLastRow();
  const lastCol = sheet.getLastColumn();
  if (lastRow < 2 || lastCol < 1) return [];
  const headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(h => String(h || '').trim());
  const rows = sheet.getRange(2, 1, lastRow - 1, lastCol).getValues();
  return rows
    .filter(r => r.some(c => String(c || '').trim() !== ''))
    .map(r => {
      const obj = {};
      headers.forEach((h, idx) => {
        if (h) obj[h] = r[idx];
      });
      return obj;
    });
}

function writeObjectsToSheet(sheet, objects) {
  const headers = SHEET_HEADERS[sheet.getName()];
  if (!headers) return;
  sheet.clearContents();
  sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
  if (!Array.isArray(objects) || objects.length === 0) return;
  const matrix = objects.map(item => headers.map(h => {
    const val = item[h];
    if (val === undefined || val === null) return '';
    if (typeof val === 'object') return JSON.stringify(val);
    return val;
  }));
  sheet.getRange(2, 1, matrix.length, headers.length).setValues(matrix);
}


function listFolderMediaAndEnsurePublic(folderId, kind) {
  const results = [];
  if (!folderId) return results;
  try {
    const folder = DriveApp.getFolderById(folderId);
    const files = folder.getFiles();
    while (files.hasNext()) {
      const file = files.next();
      const mime = String(file.getMimeType() || '');
      const isMatch = kind === 'video' ? mime.indexOf('video/') === 0 : mime.indexOf('image/') === 0;
      if (!isMatch) continue;
      try {
        file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
      } catch (e) {}
      const fid = file.getId();
      results.push({
        id: fid,
        name: file.getName(),
        mimeType: mime,
        size: file.getSize(),
        updatedAt: file.getLastUpdated().toISOString(),
        viewUrl: kind === 'video'
          ? 'https://drive.google.com/file/d/' + fid + '/preview'
          : 'https://lh3.googleusercontent.com/d/' + fid
      });
    }
  } catch (e) {}
  return results;
}

function getDriveFileAsBase64(fileId) {
  if (!fileId) return { ok: false, error: 'fileId kosong' };
  try {
    const file = DriveApp.getFileById(fileId);
    const blob = file.getBlob();
    const bytes = blob.getBytes();
    if (bytes.length > 18 * 1024 * 1024) {
      return { ok: false, error: 'Ukuran file melebihi batas 18MB untuk cache offline' };
    }
    return {
      ok: true,
      fileId: fileId,
      name: file.getName(),
      mimeType: blob.getContentType(),
      base64Data: Utilities.base64Encode(bytes)
    };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

function pullAllData(spreadsheetId, imageFolderId, videoFolderId) {
  const ss = getTargetSpreadsheet(spreadsheetId);
  const ordersSheet = ensureSheetWithHeaders(ss, 'Orders');
  const menusSheet = ensureSheetWithHeaders(ss, 'Menus');
  const promosSheet = ensureSheetWithHeaders(ss, 'Promo_Videos');
  const staffSettingsSheet = ensureSheetWithHeaders(ss, 'Staff_Settings');

  const rawMenus = getRowsAsObjects(menusSheet);
  const menus = rawMenus
    .filter(m => String(m.visible ?? 'TRUE').toUpperCase() !== 'FALSE')
    .map(m => ({
      id: String(m.menu_id || m.id || '').trim(),
      name: String(m.name || '').trim(),
      category: String(m.category || 'Makanan Utama').trim(),
      price: Number(m.price || 0),
      available: String(m.status || 'Tersedia').toLowerCase() !== 'habis' && String(m.status || '').toLowerCase() !== 'tidak tersedia',
      image: String(m.image_url || m.image || '').trim(),
      desc: String(m.desc || '').trim(),
      updatedAt: String(m.updated_at || '')
    }))
    .filter(m => m.id && m.name);

  const rawOrders = getRowsAsObjects(ordersSheet);
  const orders = rawOrders.map(o => {
    let items = [];
    try {
      items = typeof o.items_json === 'string' && o.items_json ? JSON.parse(o.items_json) : (Array.isArray(o.items) ? o.items : []);
    } catch (e) {
      items = [];
    }
    return {
      id: String(o.invoice_id || o.id || '').trim(),
      createdAt: String(o.date || o.createdAt || new Date().toISOString()),
      customerName: String(o.customer_name || '').trim(),
      customerPhone: String(o.customer_phone || '').trim(),
      orderType: String(o.delivery_method || o.order_type || 'Dine-In').trim(),
      address: String(o.address || '').trim(),
      paymentMethod: String(o.payment_method || 'QRIS / Transfer').trim(),
      paymentStatus: String(o.payment_status || 'Menunggu Pembayaran').trim(),
      status: String(o.order_status || 'Menunggu Konfirmasi').trim(),
      notes: String(o.note || '').trim(),
      items,
      total: Number(o.total || 0),
      cashier: String(o.cashier || '').trim(),
      syncedAt: String(o.synced_at || o.date || new Date().toISOString()),
      syncedToCloud: true
    };
  }).filter(o => o.id);

  const rawPromos = getRowsAsObjects(promosSheet);
  const promos = rawPromos
    .filter(p => String(p.active ?? 'TRUE').toUpperCase() !== 'FALSE')
    .sort((a, b) => Number(a.order_index || 999) - Number(b.order_index || 999))
    .map(p => ({
      id: String(p.video_id || p.id || '').trim(),
      title: String(p.title || '').trim(),
      subtitle: String(p.subtitle || '').trim(),
      url: String(p.video_url || p.url || '').trim()
    }))
    .filter(p => p.id && p.url);

  const staffRows = getRowsAsObjects(staffSettingsSheet);
  const staffAccounts = [];
  let storeConfig = null;

  staffRows.forEach(row => {
    const type = String(row.record_type || '').toUpperCase().trim();
    let parsedJson = null;
    try {
      if (row.value_json) parsedJson = JSON.parse(row.value_json);
    } catch (e) {
      parsedJson = null;
    }

    if (type === 'STAFF' && String(row.active ?? 'TRUE').toUpperCase() !== 'FALSE') {
      staffAccounts.push({
        username: String(row.username || parsedJson?.username || '').trim(),
        name: String(row.name || parsedJson?.name || '').trim(),
        password: String(row.password ?? parsedJson?.password ?? '').trim()
      });
    } else if (type === 'SETTINGS' && String(row.key_or_id || '').trim() === 'STORE_CONFIG') {
      storeConfig = parsedJson;
    }
  });

  let ownerGmail = '';
  let mediaAudit = null;
  staffRows.forEach(row => {
    const rType = String(row.record_type || '').toUpperCase().trim();
    const rKey = String(row.key_or_id || '').trim();
    if (rType === 'CLOUD_CONFIG' && rKey === 'OWNER_GMAIL') {
      ownerGmail = String(row.username || '').trim();
    } else if (rType === 'MEDIA_AUDIT' && rKey === 'LAST_SETTERS') {
      try {
        if (row.value_json) mediaAudit = JSON.parse(row.value_json);
      } catch (e) {}
    }
  });

  const imgFid = String(imageFolderId || '').trim() || DEFAULT_IMAGE_FOLDER_ID;
  const vidFid = String(videoFolderId || '').trim() || DEFAULT_VIDEO_FOLDER_ID;
  const driveImages = listFolderMediaAndEnsurePublic(imgFid, 'image');
  const driveVideos = listFolderMediaAndEnsurePublic(vidFid, 'video');

  return {
    ok: true,
    spreadsheetId: ss.getId(),
    ownerGmail,
    mediaAudit,
    driveImages,
    driveVideos,
    menus,
    orders,
    promos,
    staffAccounts,
    storeConfig
  };
}

function upsertOrderRow(spreadsheetId, order) {
  if (!order || !order.id) return { ok: false, error: 'Order ID kosong' };
  const ss = getTargetSpreadsheet(spreadsheetId);
  const sheet = ensureSheetWithHeaders(ss, 'Orders');
  const headers = SHEET_HEADERS.Orders;
  const nowIso = new Date().toISOString();

  const rowValues = [
    String(order.id),
    String(order.createdAt || nowIso),
    String(order.customerName || ''),
    String(order.customerPhone || ''),
    String(order.orderType || 'Dine-In'),
    String(order.address || ''),
    String(order.orderType || 'Regular'),
    String(order.poSchedule || ''),
    String(order.paymentMethod || ''),
    String(order.paymentStatus || ''),
    String(order.status || 'Menunggu Konfirmasi'),
    String(order.notes || ''),
    JSON.stringify(order.items || []),
    Number(order.total || 0),
    String(order.cashier || ''),
    nowIso
  ];

  const lastRow = sheet.getLastRow();
  let targetRow = -1;
  if (lastRow >= 2) {
    const ids = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
    for (let i = 0; i < ids.length; i++) {
      if (String(ids[i][0] || '').trim() === String(order.id).trim()) {
        targetRow = i + 2;
        break;
      }
    }
  }

  if (targetRow > 0) {
    sheet.getRange(targetRow, 1, 1, headers.length).setValues([rowValues]);
  } else {
    sheet.appendRow(rowValues);
  }

  return { ok: true, invoice_id: order.id, synced_at: nowIso };
}


function applyOwnerGmailAccess(ss, ownerGmail, imageFolderId, videoFolderId) {
  const email = String(ownerGmail || '').trim();
  if (!email || !email.includes('@')) return { shared: false };

  try {
    ss.addEditor(email);
  } catch (e) {}

  [imageFolderId || DEFAULT_IMAGE_FOLDER_ID, videoFolderId || DEFAULT_VIDEO_FOLDER_ID].forEach(fid => {
    try {
      if (fid) DriveApp.getFolderById(fid).addEditor(email);
    } catch (e) {}
  });

  const staffSettingsSheet = ensureSheetWithHeaders(ss, 'Staff_Settings');
  const rows = getRowsAsObjects(staffSettingsSheet);
  const nowIso = new Date().toISOString();
  const cloudCfgPayload = JSON.stringify({
    ownerGmail: email,
    spreadsheetId: ss.getId(),
    imageFolderId: imageFolderId || DEFAULT_IMAGE_FOLDER_ID,
    videoFolderId: videoFolderId || DEFAULT_VIDEO_FOLDER_ID
  });

  const existingIdx = rows.findIndex(r => String(r.record_type || '').toUpperCase() === 'CLOUD_CONFIG' && String(r.key_or_id || '') === 'OWNER_GMAIL');
  if (existingIdx >= 0) {
    staffSettingsSheet.getRange(existingIdx + 2, 1, 1, 8).setValues([[
      'CLOUD_CONFIG', 'OWNER_GMAIL', 'Akun Gmail Pengelola Cloud', email, '', 'TRUE', cloudCfgPayload, nowIso
    ]]);
  } else {
    staffSettingsSheet.appendRow([
      'CLOUD_CONFIG', 'OWNER_GMAIL', 'Akun Gmail Pengelola Cloud', email, '', 'TRUE', cloudCfgPayload, nowIso
    ]);
  }
  return { shared: true, ownerGmail: email };
}

function syncAllPayload(payload) {
  const ss = getTargetSpreadsheet(payload.spreadsheetId);
  const nowIso = new Date().toISOString();

  if (Array.isArray(payload.orders)) {
    const ordersSheet = ensureSheetWithHeaders(ss, 'Orders');
    const orderRows = payload.orders.map(o => ({
      invoice_id: o.id || '',
      date: o.createdAt || nowIso,
      customer_name: o.customerName || '',
      customer_phone: o.customerPhone || '',
      delivery_method: o.orderType || 'Dine-In',
      address: o.address || '',
      order_type: o.orderType || 'Regular',
      po_schedule: o.poSchedule || '',
      payment_method: o.paymentMethod || '',
      payment_status: o.paymentStatus || '',
      order_status: o.status || 'Menunggu Konfirmasi',
      note: o.notes || '',
      items_json: JSON.stringify(o.items || []),
      total: Number(o.total || 0),
      cashier: o.cashier || '',
      synced_at: nowIso
    }));
    writeObjectsToSheet(ordersSheet, orderRows);
  }

  if (Array.isArray(payload.menus)) {
    const menusSheet = ensureSheetWithHeaders(ss, 'Menus');
    const menuRows = payload.menus.map(m => ({
      menu_id: m.id || '',
      name: m.name || '',
      category: m.category || 'Makanan Utama',
      price: Number(m.price || 0),
      status: m.available === false ? 'Habis' : 'Tersedia',
      visible: 'TRUE',
      image_drive_id: extractDriveId(m.image || ''),
      image_url: m.image || '',
      desc: m.desc || '',
      updated_at: nowIso
    }));
    writeObjectsToSheet(menusSheet, menuRows);
  }

  if (Array.isArray(payload.promos)) {
    const promosSheet = ensureSheetWithHeaders(ss, 'Promo_Videos');
    const promoRows = payload.promos.map((p, idx) => ({
      video_id: p.id || ('VID-' + (idx + 1)),
      title: p.title || '',
      subtitle: p.subtitle || '',
      video_drive_id: extractDriveId(p.url || ''),
      video_url: p.url || '',
      active: 'TRUE',
      order_index: idx + 1,
      updated_at: nowIso
    }));
    writeObjectsToSheet(promosSheet, promoRows);
  }

  if (payload.mediaAudit && typeof payload.mediaAudit === 'object') {
    const staffSettingsSheet = ensureSheetWithHeaders(ss, 'Staff_Settings');
    const rows = getRowsAsObjects(staffSettingsSheet);
    const auditJson = JSON.stringify(payload.mediaAudit);
    const existingIdx = rows.findIndex(r => String(r.record_type || '').toUpperCase() === 'MEDIA_AUDIT' && String(r.key_or_id || '') === 'LAST_SETTERS');
    if (existingIdx >= 0) {
      staffSettingsSheet.getRange(existingIdx + 2, 1, 1, 8).setValues([[
        'MEDIA_AUDIT', 'LAST_SETTERS', 'Riwayat Pengatur Image & Video', '', '', 'TRUE', auditJson, nowIso
      ]]);
    } else {
      staffSettingsSheet.appendRow([
        'MEDIA_AUDIT', 'LAST_SETTERS', 'Riwayat Pengatur Image & Video', '', '', 'TRUE', auditJson, nowIso
      ]);
    }
  }

  if (payload.ownerGmail) {
    applyOwnerGmailAccess(ss, payload.ownerGmail, payload.imageFolderId, payload.videoFolderId);
  }
  return { ok: true, synced_at: nowIso };
}

function uploadMediaToDrive(payload) {
  const fileName = String(payload.fileName || ('upload_' + Date.now())).trim();
  const mimeType = String(payload.mimeType || 'application/octet-stream').trim();
  const isVideo = String(payload.mediaKind || '').toLowerCase() === 'promo_video' || mimeType.startsWith('video/');
  const folderId = String(
    payload.folderId ||
    (isVideo ? (payload.videoFolderId || DEFAULT_VIDEO_FOLDER_ID) : (payload.imageFolderId || DEFAULT_IMAGE_FOLDER_ID)) ||
    DEFAULT_MEDIA_FOLDER_ID
  ).trim();
  const base64Data = String(payload.base64Data || '').trim();
  if (!base64Data) {
    return { ok: false, error: 'base64Data kosong' };
  }

  const decoded = Utilities.base64Decode(base64Data);
  const blob = Utilities.newBlob(decoded, mimeType, fileName);
  const folder = DriveApp.getFolderById(folderId);
  const file = folder.createFile(blob);
  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);

  const fileId = file.getId();
  const driveUrl = file.getUrl();
  const websiteUrl = mimeType.startsWith('image/')
    ? `https://lh3.googleusercontent.com/d/${fileId}`
    : `https://drive.google.com/file/d/${fileId}/preview`;

  const ss = getTargetSpreadsheet(payload.spreadsheetId);
  const mediaSheet = ensureSheetWithHeaders(ss, 'Media_Assets');
  const nowIso = new Date().toISOString();
  mediaSheet.appendRow([
    'ASSET_' + fileId.slice(0, 8),
    mimeType.startsWith('video/') ? 'promo_video' : 'menu_image',
    String(payload.refId || ''),
    fileName,
    fileId,
    driveUrl,
    websiteUrl,
    mimeType,
    'SYNCED',
    nowIso
  ]);

  return {
    ok: true,
    fileId,
    viewUrl: websiteUrl,
    previewUrl: driveUrl
  };
}

function extractDriveId(url) {
  const str = String(url || '');
  const dMatch = str.match(/\/d\/([a-zA-Z0-9_-]+)/);
  if (dMatch) return dMatch[1];
  const idMatch = str.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  if (idMatch) return idMatch[1];
  return '';
}

function doGet(e) {
  try {
    const action = String(e?.parameter?.action || 'pull_all').trim();
    const spreadsheetId = String(e?.parameter?.spreadsheetId || '').trim();
    const imageFolderId = String(e?.parameter?.imageFolderId || '').trim();
    const videoFolderId = String(e?.parameter?.videoFolderId || '').trim();
    if (action === 'get_media_base64') {
      const fileId = String(e?.parameter?.fileId || '').trim();
      return jsonResponse(getDriveFileAsBase64(fileId));
    }
    if (action === 'pull_all' || action === 'ping') {
      return jsonResponse(pullAllData(spreadsheetId, imageFolderId, videoFolderId));
    }
    return jsonResponse({ ok: false, error: 'Aksi GET tidak dikenali: ' + action });
  } catch (err) {
    return jsonResponse({ ok: false, error: err.message || String(err) });
  }
}

function doPost(e) {
  try {
    const raw = e?.postData?.contents || '{}';
    const payload = JSON.parse(raw);
    const action = String(payload.action || '').trim();

    if (action === 'upsert_order') {
      return jsonResponse(upsertOrderRow(payload.spreadsheetId, payload.order));
    }
    if (action === 'sync_all') {
      return jsonResponse(syncAllPayload(payload));
    }
    if (action === 'upload_media') {
      return jsonResponse(uploadMediaToDrive(payload));
    }
    return jsonResponse({ ok: false, error: 'Aksi POST tidak dikenali: ' + action });
  } catch (err) {
    return jsonResponse({ ok: false, error: err.message || String(err) });
  }
}
