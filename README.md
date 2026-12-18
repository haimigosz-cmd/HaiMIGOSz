# HaiMIGOSz — Versi Baru (POS + Pelanggan + Kasir + Admin)

Paket aplikasi web modular lengkap yang telah menerapkan seluruh perbaikan:

1. **Header HP responsif:** tombol Keranjang tidak lagi terdorong keluar layar saat pelanggan sudah masuk.
2. **Batas bayar 2 menit:** hanya berlaku untuk **QRIS / Transfer** yang masih `Menunggu Konfirmasi`. Pesanan **Tunai di Kasir** dan **COD** tidak dibatalkan otomatis.
3. **Privasi Riwayat Pesanan:** pelanggan hanya melihat dan membatalkan pesanannya sendiri. Pengunjung yang belum masuk tidak dapat membaca pesanan, profil, atau peran siapa pun.
4. **Aturan COD:** **COD** hanya muncul dan diizinkan untuk layanan **Delivery**.
5. **Omzet Selesai / Dibayar:** hanya menghitung pesanan yang berstatus **Lunas**.
6. **Gambar Menu:** state upload foto direset setiap tambah menu baru sehingga tidak pernah memakai gambar menu sebelumnya.
7. **Hapus & Status Menu/Video:** menggunakan penanda `deleted: true` dan sinkronisasi lokal konsisten sehingga perubahan tidak kembali ke kondisi lama.
8. **Nomor Pesanan Unik:** menggunakan kombinasi tanggal, urutan, dan kode acak (`HMZ-YYMMDD-0001-XXX`).
9. **Label & Video Promo:** label `Perlu Konfirmasi` tidak muncul pada pesanan batal, dan petunjuk admin tidak tampil di bagian Video Promo pelanggan.
10. **PIN aman:** minimal 6 karakter, disimpan dalam hash SHA-256, tidak pernah ditampilkan kembali, dan Admin dapat melakukan reset PIN pelanggan/kasir.
