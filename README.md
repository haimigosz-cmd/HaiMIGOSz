# HaiMIGOSz Modular Architecture (v12)

Paket aplikasi web pemesanan & manajemen kuliner **HaiMIGOSz** dengan sinkronisasi Google Spreadsheet & Google Drive serta dukungan mode online dan offline.

## Pembaruan Utama v12
- **Auto-Refresh Berbasis Perubahan & Penambahan Data Baru:** Aplikasi membandingkan *signature* seluruh data (`orders`, `menus`, `promos`, `customers`, `staffAccounts`, dan konfigurasi) sebelum memperbarui tampilan. Jika tidak ada data baru atau perubahan, dashboard tidak di-render ulang sehingga posisi scroll, filter, dan input tetap stabil.
- **Tetap di Dalam Dashboard Admin / Staff:** Sesi internal Admin & Staff dipertahankan secara persisten selama belum menekan tombol keluar (*logout*), termasuk saat terjadi sinkronisasi latar belakang atau pembaruan antar-tab browser.
- **Riwayat Pesanan Customer Ringkas:** Hanya menampilkan **Status Pesanan**, **Status Pembayaran**, dan **Status Order**, dengan pembatalan yang hanya tersedia sebelum pembayaran lunas (tanpa cetak struk dan WA kasir di sisi customer).
