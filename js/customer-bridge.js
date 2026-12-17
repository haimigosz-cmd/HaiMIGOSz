{\rtf1\ansi\ansicpg1252\cocoartf2908
\cocoatextscaling0\cocoaplatform0{\fonttbl\f0\froman\fcharset0 Times-Roman;}
{\colortbl;\red255\green255\blue255;\red0\green0\blue0;\red255\green255\blue255;}
{\*\expandedcolortbl;;\cssrgb\c0\c1\c1;\cssrgb\c100000\c100000\c99956;}
\paperw11900\paperh16840\margl1440\margr1440\vieww11520\viewh8400\viewkind0
\deftab720
\pard\tx3350\pardeftab720\partightenfactor0

\f0\fs24 \cf2 \cb3 \expnd0\expndtw0\kerning0
// js/customer-bridge.js \'97 Penghubung Customer UI ke Google Spreadsheet & Backoffice\
import \{ initCustomerOrderController \} from './customer-order-ui.js';\
\
let controller = null;\
\
function buildCloudSettingsBridge() \{\
  return \{\
    storeName: 'HaiMIGOSz',\
    qrisEnabled: Boolean(state.settings.showQrisAtCheckout),\
    qrisImage: state.settings.qrisImageUrl || ''\
  \};\
\}\
\
function handleCustomerStateSync(moduleState) \{\
  state.cart = Array.isArray(moduleState.cart) ? moduleState.cart : [];\
  saveJson(STORAGE_KEYS.CART, state.cart);\
\
  const prevMap = new Map((state.orders || []).map((o) => [o.id, o]));\
  state.orders = Array.isArray(moduleState.orders) ? moduleState.orders : [];\
  saveJson(STORAGE_KEYS.ORDERS, state.orders);\
\
  state.orders.forEach((ord) => \{\
    const prev = prevMap.get(ord.id);\
    const isNew = !prev;\
    const isStatusChanged = prev && (prev.status !== ord.status || prev.paymentStatus !== ord.paymentStatus);\
    if ((isNew || isStatusChanged) && state.cloud.connected && state.cloud.webhookUrl) \{\
      sendOrderToCloud(ord).then((ok) => \{\
        if (ok) \{\
          ord.syncedToCloud = true;\
          saveJson(STORAGE_KEYS.ORDERS, state.orders);\
        \}\
      \});\
    \}\
  \});\
\}\
\
function startUnifiedApp() \{\
  state.menus = loadJson(STORAGE_KEYS.MENUS, DEFAULT_MENUS);\
  state.orders = loadJson(STORAGE_KEYS.ORDERS, []);\
  state.settings = \{ ...structuredClone(DEFAULT_SETTINGS), ...loadJson(STORAGE_KEYS.SETTINGS, DEFAULT_SETTINGS) \};\
\
  const savedCloud = loadJson(STORAGE_KEYS.CLOUD, DEFAULT_CLOUD);\
  state.cloud = \{\
    ...structuredClone(DEFAULT_CLOUD),\
    ...savedCloud,\
    webhookUrl: savedCloud?.webhookUrl || DEFAULT_CLOUD.webhookUrl,\
    spreadsheetId: savedCloud?.spreadsheetId || DEFAULT_CLOUD.spreadsheetId,\
    folderId: savedCloud?.folderId || DEFAULT_CLOUD.folderId,\
    connected: Boolean(savedCloud?.webhookUrl || DEFAULT_CLOUD.webhookUrl)\
  \};\
  saveJson(STORAGE_KEYS.CLOUD, state.cloud);\
  state.cart = loadJson(STORAGE_KEYS.CART, []);\
\
  updateCloudIndicators();\
\
  const moduleState = \{\
    settings: buildCloudSettingsBridge(),\
    cart: state.cart,\
    orders: state.orders,\
    currentCustomer: \{ name: '', phone: '' \},\
    selectedPaymentMethod: 'Tunai'\
  \};\
\
  controller = initCustomerOrderController(\{\
    state: moduleState,\
    menus: state.menus.filter((m) => m.available !== false),\
    onStateChange: handleCustomerStateSync\
  \});\
\
  if (state.cloud.connected && state.cloud.webhookUrl) \{\
    pullFromCloud(false).then(() => \{\
      moduleState.orders = state.orders;\
      moduleState.settings = buildCloudSettingsBridge();\
      if (controller) controller.refresh();\
    \});\
  \}\
\}\
\
window.buildOrderSummaryText = window.buildOrderSummaryText || function (o) \{\
  const items = (o.items || []).map((i) => `- $\{i.name\} x$\{i.qty\}`).join('\\n');\
  return `Order $\{o.id\}\\nNama: $\{o.customerName\}\\nItem:\\n$\{items\}\\nTotal: $\{formatRupiah(o.total)\}`;\
\};\
window.dispatchWhatsAppNotification = window.dispatchWhatsAppNotification || async function () \{ return false; \};\
window.openWhatsAppDirect = window.openWhatsAppDirect || function (phone, text) \{\
  const clean = normalizePhone(phone || state.settings.staffWhatsapp);\
  if (clean) window.open(`https://wa.me\{clean\}?text=$\{encodeURIComponent(text)\}`, '_blank');\
\};\
\
window.enforceTwoMinuteCheckoutExpiry = function () \{ return; \};\
\
window.addEventListener('DOMContentLoaded', startUnifiedApp);\
}