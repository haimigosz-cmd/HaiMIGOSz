# HaiMIGOSz v3 — Server-Backed (Netlify Functions)

Perbaikan seluruh masalah di situs Netlify:
1. **Password/PIN admin tidak di-hardcode di kode situs:** autentikasi dipindah ke `netlify/functions/auth.js` dengan HMAC token & `AUTH_JWT_SECRET`.
2. **Pesanan lintas perangkat:** pelanggan memesan via `netlify/functions/orders.js` dan kasir melakukan polling `netlify/functions/store.js` (untuk produksi jangka panjang, ganti `globalThis.__HMZ_DB__` dengan Netlify Blobs / database persisten agar tidak reset saat cold start).
3. **Batas 2 menit khusus QRIS / Transfer:** COD dan pesanan yang sudah `Dikerjakan` / `Lunas` tidak dibatalkan otomatis.
4. **Privasi riwayat:** endpoint `store.js` hanya mengembalikan pesanan milik pelanggan yang login, dan `0` pesanan untuk pengunjung anonim.
5. **Omzet hanya Lunas:** `getPaidRevenue()` hanya menghitung `paymentStatus === 'Lunas'`.
6. **COD khusus Delivery:** divalidasi di UI maupun server (`orders.js`).
7. **Header HP muat semua tombol:** `.topbar-actions` anti-overflow.
