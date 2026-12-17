/**
 * HaiMIGOSz Backend — Google Apps Script Web App (Spreadsheet + Google Drive)
 * Deploy sebagai Web App:
 * - Execute as: Me (Pemilik Spreadsheet & Drive)
 * - Who has access: Anyone (Siapa saja)
 */

const SHEET_NAMES = {
  ORDERS: 'Orders',
  MENUS: 'Menus',
  PROMOS: 'Promos',
  CUSTOMERS: 'Customers'
};

function getTargetSpreadsheet_(spreadsheetId) {
  const cleanId = extractGoogleId_(spreadsheetId);
  if (cleanId) {
    return SpreadsheetApp.openById(cleanId);
  }
  const active = SpreadsheetApp.getActiveSpreadsheet();
  if (active) return active;
  throw new Error('Spreadsheet ID kosong dan script tidak terikat ke Spreadsheet aktif.');
}

function extractGoogleId_(val) {
  const s = String(val || '').trim();
  if (!s) return '';
  const m = s.match(/[-\w]{25,}/);
  return m ? m[0] : s;
}

function getOrCreateSheet_(ss, name, headers) {
  let sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
  }
  if (sheet.getLastRow() === 0 && headers && headers.length) {
    sheet.appendRow(headers);
  }
  return sheet;
}

function normalizeCellValue_(val) {
  if (val instanceof Date) {
    return isNaN(val.getTime()) ? '' : val.toISOString();
  }
  return val;
}

function readSheetObjects_(ss, name) {
  const sheet = ss.getSheetByName(name);
  if (!sheet || sheet.getLastRow() < 2) return [];
  const values = sheet.getDataRange().getValues();
  const headers = values[0].map(h => String(h || '').trim());
  const rows = [];
  for (let i = 1; i < values.length; i++) {
    const row = values[i];
    if (row.every(cell => cell === '' || cell === null || cell === undefined)) continue;
    const obj = {};
    headers.forEach((h, idx) => {
      if (!h) return;
      let val = normalizeCellValue_(row[idx]);
      if (typeof val === 'string') {
        const trimmed = val.trim();
        if ((trimmed.startsWith('[') && trimmed.endsWith(']')) || (trimmed.startsWith('{') && trimmed.endsWith('}'))) {
          try { val = JSON.parse(trimmed); } catch (e) {}
        }
      }
      if (h === 'available' || h === 'lockedAfterCheckout' || h === 'syncedToCloud' || h === 'cancelNoticeShownToCustomer') {
        val = (val === true || String(val).toLowerCase() === 'true');
      }
      if (h === 'price' || h === 'total') {
        val = Number(val || 0);
      }
      obj[h] = val;
    });
    rows.push(obj);
  }
  return rows;
}

function writeSheetObjects_(ss, name, headers, items) {
  const sheet = getOrCreateSheet_(ss, name, headers);
  sheet.clearContents();
  sheet.appendRow(headers);
  if (!Array.isArray(items) || !items.length) return;
  const rows = items.map(item => headers.map(h => {
    const v = item[h];
    if (v === undefined || v === null) return '';
    if (typeof v === 'object') return JSON.stringify(v);
    return v;
  }));
  sheet.getRange(2, 1, rows.length, headers.length).setValues(rows);
}

function upsertSingleRow_(ss, name, headers, keyField, item) {
  getOrCreateSheet_(ss, name, headers);
  const existing = readSheetObjects_(ss, name);
  const idx = existing.findIndex(r => String(r[keyField]) === String(item[keyField]));
  if (idx >= 0) existing[idx] = item;
  else existing.unshift(item);
  writeSheetObjects_(ss, name, headers, existing);
}

function buildResponse_(payload, callbackName) {
  const json = JSON.stringify(payload);
  if (callbackName && /^[a-zA-Z0-9_$.]+$/.test(callbackName)) {
    return ContentService
      .createTextOutput(callbackName + '(' + json + ');')
      .setMimeType(ContentService.MimeType.JAVASCRIPT);
  }
  return ContentService
    .createTextOutput(json)
    .setMimeType(ContentService.MimeType.JSON);
}

function doGet(e) {
  const params = (e && e.parameter) ? e.parameter : {};
  const callback = params.callback || '';
  const action = params.action || 'ping';

  try {
    const ss = getTargetSpreadsheet_(params.spreadsheetId);
    if (action === 'ping' || action === 'test_connection') {
      return buildResponse_({
        ok: true,
        action: action,
        spreadsheetName: ss.getName(),
        spreadsheetId: ss.getId(),
        serverTime: new Date().toISOString()
      }, callback);
    }

    if (action === 'pull_all') {
      return buildResponse_({
        ok: true,
        spreadsheetName: ss.getName(),
        spreadsheetId: ss.getId(),
        menus: readSheetObjects_(ss, SHEET_NAMES.MENUS),
        orders: readSheetObjects_(ss, SHEET_NAMES.ORDERS),
        promos: readSheetObjects_(ss, SHEET_NAMES.PROMOS),
        customers: readSheetObjects_(ss, SHEET_NAMES.CUSTOMERS),
        serverTime: new Date().toISOString()
      }, callback);
    }

    return buildResponse_({ ok: false, error: 'Action GET tidak dikenal: ' + action }, callback);
  } catch (err) {
    return buildResponse_({ ok: false, error: String(err.message || err) }, callback);
  }
}

function doPost(e) {
  const params = (e && e.parameter) ? e.parameter : {};
  const callback = params.callback || '';
  const lock = LockService.getScriptLock();

  try {
    lock.waitLock(15000); // Mencegah data tertimpa saat order masuk bersamaan
    const raw = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    const body = JSON.parse(raw);
    const action = body.action || params.action || '';

    if (action === 'upload_media') {
      const folderId = extractGoogleId_(body.folderId);
      const fileName = body.fileName || ('upload_' + Date.now());
      const mimeType = body.mimeType || 'application/octet-stream';
      const bytes = Utilities.base64Decode(body.base64Data || '');
      const blob = Utilities.newBlob(bytes, mimeType, fileName);
      const folder = folderId ? DriveApp.getFolderById(folderId) : DriveApp.getRootFolder();
      const file = folder.createFile(blob);
      file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
      const fileId = file.getId();
      return buildResponse_({
        ok: true,
        fileId: fileId,
        // Format thumbnail agar foto menu & bukti bayar pasti tampil di browser
        viewUrl: 'https://google.com' + fileId + '&sz=w1000',
        previewUrl: 'https://google.com' + fileId + '/preview'
      }, callback);
    }

    const ss = getTargetSpreadsheet_(body.spreadsheetId || params.spreadsheetId);

    if (action === 'ping' || action === 'test_connection') {
      return buildResponse_({
        ok: true,
        spreadsheetName: ss.getName(),
        spreadsheetId: ss.getId(),
        serverTime: new Date().toISOString()
      }, callback);
    }

    const ORDER_HEADERS = [
      'id', 'createdAt', 'checkoutExpiresAt', 'lockedAfterCheckout',
      'customerName', 'customerPhone', 'orderType', 'address',
      'paymentMethod', 'paymentStatus', 'notes', 'items', 'total',
      'status', 'cancelReason', 'cancelNoticeShownToCustomer', 'syncedToCloud'
    ];

    if (action === 'upsert_order' && body.order) {
      upsertSingleRow_(ss, SHEET_NAMES.ORDERS, ORDER_HEADERS, 'id', body.order);
      return buildResponse_({ ok: true, id: body.order.id }, callback);
    }

    if (action === 'upsert_customer' && body.customer) {
      upsertSingleRow_(ss, SHEET_NAMES.CUSTOMERS, [
        'phone', 'name', 'address', 'pin', 'registeredAt'
      ], 'phone', body.customer);
      return buildResponse_({ ok: true, phone: body.customer.phone }, callback);
    }

    if (action === 'sync_all') {
      if (Array.isArray(body.menus)) {
        writeSheetObjects_(ss, SHEET_NAMES.MENUS, ['id', 'name', 'category', 'price', 'available', 'image'], body.menus);
      }
      if (Array.isArray(body.orders)) {
        writeSheetObjects_(ss, SHEET_NAMES.ORDERS, ORDER_HEADERS, body.orders);
      }
      if (Array.isArray(body.promos)) {
        writeSheetObjects_(ss, SHEET_NAMES.PROMOS, ['id', 'title', 'url'], body.promos);
      }
      if (Array.isArray(body.customers)) {
        writeSheetObjects_(ss, SHEET_NAMES.CUSTOMERS, ['phone', 'name', 'address', 'pin', 'registeredAt'], body.customers);
      }
      return buildResponse_({
        ok: true,
        spreadsheetName: ss.getName(),
        spreadsheetId: ss.getId(),
        serverTime: new Date().toISOString()
      }, callback);
    }

    return buildResponse_({ ok: false, error: 'Action POST tidak dikenal: ' + action }, callback);
  } catch (err) {
    return buildResponse_({ ok: false, error: String(err.message || err) }, callback);
  } finally {
    lock.releaseLock();
  }
}
