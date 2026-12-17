# HaiMIGOSz — Pembaruan Halaman Customer & Riwayat Pemesanan

Perbaikan pada revisi ini:
- Notice / banner pembatalan otomatis pesanan (`Pesanan ... otomatis dibatalkan...`) hanya muncul untuk customer yang melakukan pemesanan (berdasarkan sesi checkout atau kecocokan nomor/nama pelanggan aktif), dan ditandai `cancelNoticeShownToCustomer: true` setelah tampil agar tidak muncul berulang pada customer lain.
- Riwayat pemesanan dan status order difilter sesuai customer aktif yang memesan.
- Judul halaman hanya `HaiMIGOSz` tanpa teks versi lama, metode pembayaran default `Tunai` (QRIS non-aktif default hingga diaktifkan Admin), hanya `Takeaway`, dan batas pembayaran 5 menit.
