# HaiMIGOSz Modular Architecture (v5)

Struktur folder dipisah berdasarkan tanggung jawab modul agar mudah dirawat dan di-upgrade tanpa mengubah seluruh kode sekaligus:

- `index.html` — Kerangka antarmuka (toko pelanggan, keranjang, riwayat, portal internal, backoffice/POS, dan modal struk 80mm).
- `js/config.js` — Konfigurasi kunci storage, nilai default, state aplikasi terpusat, dan fungsi helper bersama.
- `js/cloud-media.js` — Sinkronisasi Google Spreadsheet dan upload gambar/video ke Google Drive.
- `js/notifications.js` — Notifikasi WhatsApp (webhook/gateway & `wa.me`) serta pengecekan batas waktu otomatis 2 menit untuk pesanan belum dibayar.
- `js/customer-store.js` — Autentikasi pelanggan terdaftar, katalog menu & promo, keranjang, checkout terkunci, riwayat proses, pembatalan bersyarat, dan struk cetak.
- `js/backoffice-pos.js` — Login internal (Admin & Kasir), POS kasir, pembaruan status/pembayaran, CRUD menu & promo, serta manajemen akun & password khusus Admin.
- `js/app-bootstrap.js` — Inisialisasi aplikasi dan loop pengecekan berkala.
- `apps_script/Code.gs` — Endpoint Google Apps Script untuk Spreadsheet & Google Drive.

## Panduan Upgrade Aman
1. Saat ingin menambah fitur notifikasi baru, cukup perbarui `js/notifications.js`.
2. Saat ingin mengubah aturan checkout atau tampilan katalog pelanggan, cukup perbarui `js/customer-store.js`.
3. Saat ingin menambah laporan atau alur kasir/admin, cukup perbarui `js/backoffice-pos.js`.
4. Pertahankan kontrak nama fungsi dan properti pada `state` agar integrasi antar-modul tetap kompatibel.
