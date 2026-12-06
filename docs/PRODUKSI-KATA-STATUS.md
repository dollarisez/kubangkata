# Produksi Kata — Status Integrasi

Tanggal: 2026-12-06

## Integrasi KUBANGKATA

- Menu Produksi Kata terpasang sebagai modul terpisah di aplikasi KUBANGKATA.
- Alur Buat Narasi, Buat Berkas, pustaka aset, riwayat, pengelolaan thumbnail, serta impor/ekspor CSV telah ditambahkan.
- Fitur lama KUBANGKATA tetap berada pada modul dan tabelnya sendiri.
- Renderer menggunakan kode worker GETARAN yang dipin ke revisi `214472f3297862af29825893a73c5c87705fd83d`; tidak menyalin atau menghapus fitur produksi musik GETARAN.
- Fungsi Edge `dispatch-produksi-kata` aktif dan mengirim antrean ke workflow GitHub Actions KUBANGKATA.
- Workflow renderer dan pemeriksaan sintaks Python sudah tersedia.
- Uji render MP4 end-to-end sengaja ditunda atas arahan pengguna.

## Hasil migrasi terverifikasi

| Data | Jumlah |
| --- | ---: |
| Proyek Produksi Kata | 270 |
| Aset pustaka | 104 |
| Riwayat antrean render | 21 |
| Video hasil render yang disalin | 42 |
| File latar | 76 |
| File musik | 16 |
| Thumbnail | 11 |
| File video sumber | 1 |
| Sampel suara kloning | 8 |

Jumlah objek Storage tujuan: 154, tersebar pada enam bucket Produksi Kata.

Seluruh 42 proyek yang memiliki output telah diarahkan ke bucket `produksi-kata-rendered`; tidak ditemukan output dengan bucket kosong. Pemeriksaan relasi aset proyek tidak menemukan referensi aset yang hilang.

## Keamanan dan batas migrasi

- Tabel Produksi Kata memakai kebijakan RLS berbasis pemilik.
- Bucket tujuan tetap privat.
- Aset hasil migrasi dipertahankan pada jalur impor khusus dan hanya diberi akses baca untuk pemilik akun KUBANGKATA.
- Penghapusan file hasil render diizinkan untuk pemilik KUBANGKATA; file pustaka hasil migrasi tidak diberi izin hapus melalui kebijakan khusus impor.
- Data dan fitur GETARAN tidak dihapus atau diubah sebagai bagian dari migrasi ini.
- Fitur produksi musik dan video musik GETARAN tetap berada di GETARAN.

## Belum dilakukan

- Uji render MP4 end-to-end.
- Verifikasi pemutaran dan unduhan MP4 hasil render.
- Penghapusan menu Produksi Kata dari GETARAN. Langkah ini tetap ditahan sampai pengguna menyetujui setelah seluruh pemeriksaan akhir.
