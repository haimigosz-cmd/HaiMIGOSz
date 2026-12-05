function doGet(e) {
  var action = (e && e.parameter && e.parameter.action) || 'ping';
  if (action === 'pull_all') {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    return jsonOut({
      ok: true,
      orders: readSheet_(ss, 'Orders'),
      menus: readSheet_(ss, 'Menus'),
      promos: readSheet_(ss, 'Promo_Videos'),
      customers: readSheet_(ss, 'Customers')
    });
  }
  return jsonOut({ ok: true, message: 'HaiMIGOSz Webhook Ready' });
}

function doPost(e) {
  var body = JSON.parse(e.postData.contents || '{}');
  var ss = SpreadsheetApp.getActiveSpreadsheet();

  if (body.action === 'upload_media' && body.base64Data && body.fileName) {
    var folder = body.folderId ? DriveApp.getFolderById(body.folderId) : DriveApp.getRootFolder();
    var bytes = Utilities.base64Decode(body.base64Data);
    var blob = Utilities.newBlob(bytes, body.mimeType || 'application/octet-stream', body.fileName);
    var file = folder.createFile(blob);
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    var fileId = file.getId();
    var viewUrl = 'https://drive.google.com/uc?export=view&id=' + fileId;
    var previewUrl = 'https://drive.google.com/file/d/' + fileId + '/preview';
    upsertRow_(ss, 'Media_Assets', 'id', {
      id: fileId,
      name: body.fileName,
      mimeType: body.mimeType || '',
      viewUrl: viewUrl,
      previewUrl: previewUrl,
      createdAt: new Date().toISOString()
    });
    return jsonOut({ ok: true, fileId: fileId, viewUrl: viewUrl, previewUrl: previewUrl });
  }

  if (body.action === 'upsert_order' && body.order) {
    upsertRow_(ss, 'Orders', 'id', body.order);
  } else if (body.action === 'upsert_customer' && body.customer) {
    upsertRow_(ss, 'Customers', 'phone', body.customer);
  } else if (body.action === 'sync_all') {
    if (Array.isArray(body.orders)) body.orders.forEach(function(r){ upsertRow_(ss, 'Orders', 'id', r); });
    if (Array.isArray(body.menus)) body.menus.forEach(function(r){ upsertRow_(ss, 'Menus', 'id', r); });
    if (Array.isArray(body.promos)) body.promos.forEach(function(r){ upsertRow_(ss, 'Promo_Videos', 'id', r); });
    if (Array.isArray(body.customers)) body.customers.forEach(function(r){ upsertRow_(ss, 'Customers', 'phone', r); });
  }
  return jsonOut({ ok: true });
}

function readSheet_(ss, name) {
  var sh = ss.getSheetByName(name);
  if (!sh || sh.getLastRow() < 2) return [];
  var values = sh.getDataRange().getValues();
  var headers = values.shift();
  return values.map(function(row) {
    var obj = {};
    headers.forEach(function(h, idx) {
      var val = row[idx];
      if (typeof val === 'string' && (val.startsWith('[') || val.startsWith('{'))) {
        try { val = JSON.parse(val); } catch (err) {}
      }
      obj[h] = val;
    });
    return obj;
  });
}

function upsertRow_(ss, name, keyCol, record) {
  var sh = ss.getSheetByName(name) || ss.insertSheet(name);
  var keys = Object.keys(record);
  if (sh.getLastRow() === 0) {
    sh.appendRow(keys);
  }
  var headers = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
  var keyIdx = headers.indexOf(keyCol);
  var targetRow = -1;
  if (keyIdx >= 0 && sh.getLastRow() > 1) {
    var colVals = sh.getRange(2, keyIdx + 1, sh.getLastRow() - 1, 1).getValues();
    for (var i = 0; i < colVals.length; i++) {
      if (String(colVals[i][0]) === String(record[keyCol])) {
        targetRow = i + 2;
        break;
      }
    }
  }
  var rowData = headers.map(function(h) {
    var v = record[h];
    return (typeof v === 'object' && v !== null) ? JSON.stringify(v) : (v !== undefined ? v : '');
  });
  if (targetRow > 0) {
    sh.getRange(targetRow, 1, 1, rowData.length).setValues([rowData]);
  } else {
    sh.appendRow(rowData);
  }
}

function jsonOut(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
