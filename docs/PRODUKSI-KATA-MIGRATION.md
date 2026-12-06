# Migrasi Produksi Kata GETARAN -> KUBANGKATA

Status: persiapan aman; belum ada data produksi yang disalin atau dihapus.

## Batas migrasi terverifikasi
- GETARAN `gv_video_projects`: 286 baris.
- Workflow `kata_bijak`: 249 proyek.
- Workflow `kata_bijak_short`: 21 proyek.
- Total sasaran Produksi Kata: 270 proyek.
- Proyek tanpa workflow marker: 16; dikecualikan karena bukan sasaran yang dapat dipastikan.
- Sasaran yang memiliki output MP4: 42.
- Render jobs terkait: 21.
- Aset yang direferensikan proyek sasaran: 2 musik dan 24 latar unik; tidak ada thumbnail_asset_id yang terpasang.
- GETARAN juga memiliki aset dan proyek lain yang dipakai fitur produksi musik. Aset bersama harus disalin, tidak dihapus dari sumber.

## Storage sumber
Semua bucket privat:
- `gv-backgrounds`
- `gv-music`
- `gv-rendered-videos`
- `gv-thumbnails`
- `gv-videos`
- `gv-voice-samples`

KUBANGKATA saat ini memiliki bucket privat:
- `rendered-videos`
- `source-audio`
- `source-video`
- `youtube-thumbnails`

## Skema tujuan yang perlu dipertahankan
KUBANGKATA sudah menggunakan `video_projects`, `media_assets`, dan `render_jobs`. Jangan mengganti tabel atau alur tersebut. Proyek migrasi perlu menyimpan ID sumber GETARAN secara unik, mempertahankan judul dan project_settings lengkap, memetakan rasio 9:16/16:9, asset references, output bucket/path, dan render history. Salin objek Storage ke bucket tujuan privat sebelum memasukkan metadata yang menunjuk ke objek tersebut.

## Identitas pemilik
- Pemilik sumber GETARAN: `b48efd1a-7c41-4bb1-b921-77adf73b3b77`.
- Pemilik KUBANGKATA yang ada: `4870f023-443a-4c5d-99ca-ec09358e636f`.
- UUID auth berbeda; jangan menyalin user_id sumber ke KUBANGKATA. Migrasi harus mengaitkan semua baris dengan akun tujuan yang telah diverifikasi.

## Pengaman
1. Salin objek Storage terlebih dahulu dan verifikasi ukuran serta MIME type.
2. Upsert metadata dengan source IDs untuk idempotensi.
3. Migrasikan 270 proyek, 21 render jobs, dan output MP4 terkait; pertahankan status terminal/history.
4. Verifikasi jumlah baris, semua FK, semua object path, signed URL, dan unduhan MP4.
5. Baru setelah uji aplikasi berhasil, buat perubahan terpisah untuk menyembunyikan menu Produksi Kata di GETARAN. Jangan menghapus data atau bucket yang masih dipakai Produksi Musik.

## Kendala eksekusi saat ini
Koneksi yang tersedia memberi akses SQL dan Edge Function, tetapi tidak menyediakan operasi baca/salin objek Supabase Storage lintas project. Transfer file privat (termasuk voice samples dan MP4) memerlukan proses memakai Supabase Storage API dengan service-role keys yang hanya disimpan sebagai environment variables lokal/CI, tidak ditempelkan ke chat. Jangan menjalankan migrasi database yang menunjuk ke file sebelum transfer file berhasil.
