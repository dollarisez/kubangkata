# Produksi Kata — Status Integrasi

Tanggal: 2026-12-06

## KUBANGKATA

- Modul Produksi Kata terpasang sebagai fitur terpisah.
- Alur Buat Narasi, Buat Berkas, pustaka aset, riwayat, pengelolaan thumbnail, serta impor/ekspor CSV tersedia.
- Fitur lama KUBANGKATA tetap berada pada modul dan tabelnya sendiri.
- Renderer memakai worker GETARAN yang dipin ke revisi `214472f3297862af29825893a73c5c87705fd83d`.
- Edge Function `dispatch-produksi-kata` aktif dan mengirim antrean ke workflow GitHub Actions KUBANGKATA.
- RLS berbasis pemilik aktif dan seluruh bucket Produksi Kata bersifat privat.

## Data yang sudah dipindahkan dan diverifikasi

| Data | Jumlah |
| --- | ---: |
| Proyek | 270 |
| Aset pustaka | 104 |
| Riwayat antrean render | 21 |
| MP4 hasil render | 42 |
| Video latar | 76 |
| Musik latar | 16 |
| Thumbnail | 11 |
| Video sumber | 1 |
| Sampel suara narasi | 8 |

Jumlah objek Storage KUBANGKATA: 154 pada enam bucket Produksi Kata. Seluruh referensi aset proyek lengkap. Semua 42 proyek yang memiliki output mengarah ke bucket `produksi-kata-rendered`.

## Pembersihan GETARAN selesai

- Menu dan modul Produksi Kata dihapus dari navigasi GETARAN.
- Komponen Buat Narasi dan Buat Berkas serta stylesheet khusus Produksi Kata dihapus dari kode GETARAN.
- 270 proyek Produksi Kata dihapus dari `gv_video_projects`.
- 21 antrean render yang terkait ikut terhapus melalui relasi cascade.
- 42 MP4 hasil render dihapus dari bucket `gv-rendered-videos`; penghapusan Storage diverifikasi.
- 8 sampel suara narasi dihapus dari bucket `gv-voice-samples`; penghapusan Storage diverifikasi.
- Build GETARAN setelah penghapusan modul berhasil.

## Data GETARAN yang sengaja dipertahankan

- 16 proyek non-Produksi Kata dan 29 antrean render tetap ada.
- 104 baris aset pustaka dan file sumbernya tetap ada karena pustaka musik, video latar, thumbnail, dan video dipakai bersama oleh fitur GETARAN lainnya. Sebanyak 33 aset masih direferensikan oleh proyek non-Kata; 5 di antaranya juga pernah dipakai proyek Produksi Kata.
- Fitur Produksi Musik, Video 16:9, dan alur Shorts yang masih dipakai tetap dipertahankan.
- Struktur tabel dan data profil artis GETARAN tidak dihapus.

## Batas verifikasi

- Uji render MP4 end-to-end dan pemutaran/unduhan hasil render di KUBANGKATA belum dilakukan sesuai arahan pengguna.
- Build GitHub berhasil; status deployment Cloudflare Pages belum dapat diverifikasi dari koneksi yang tersedia.
