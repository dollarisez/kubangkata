# KUBANGKATA

Studio pembuat video YouTube Shorts bertema kata-kata bijak.

## Konsep produk

- Kategori konten: Kehidupan, Renungan, Motivasi.
- Satu video berisi satu kata-kata bijak.
- Musik MP3 berdurasi 40–60 detik menjadi penentu durasi hasil.
- Video latar MP4 berdurasi sekitar 7–8 detik di-loop hingga akhir musik.
- Teks menggunakan efek typewriter: diketik huruf demi huruf, lalu tetap tampil sampai musik selesai.
- Hasil akhir: MP4 vertikal 1080 × 1920, 30 fps.

## Stack

- Frontend: React + Vite.
- Database dan autentikasi: Supabase.
- Penyimpanan aset dan hasil: Supabase Storage.
- Mesin render: worker terpisah yang menjalankan FFmpeg (tahap berikutnya).
- Hosting frontend: Cloudflare Pages.

## Supabase project

- Project ref: `apboubcxbzlymjqswrot`
- Project URL: `https://apboubcxbzlymjqswrot.supabase.co`
- Database migration: `supabase/migrations/20261201000000_kubangkata_initial_schema_and_storage.sql`

Tabel awal:
- `quotes`: koleksi kata-kata bijak.
- `media_assets`: metadata file musik dan video latar.
- `video_projects`: pengaturan dan status proyek video.
- `render_jobs`: antrean dan status proses render.

Storage buckets (private):
- `source-audio`: musik MP3, maksimal 30 MB.
- `source-video`: video latar MP4, maksimal 100 MB.
- `rendered-videos`: hasil MP4, maksimal 500 MB.

Semua tabel mengaktifkan RLS. Akses data dan file dibatasi ke pengguna terautentikasi berdasarkan `auth.uid()`. Worker render nantinya menggunakan kredensial server-side yang disimpan sebagai secret; jangan pernah memasukkan secret/service-role key ke frontend.

## Environment variables

Buat file `.env.local` dari `.env.example` dan isi:

```env
VITE_SUPABASE_URL=https://apboubcxbzlymjqswrot.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
```

Untuk Cloudflare Pages, atur kedua variable tersebut pada **Settings → Environment variables** untuk environment Production dan Preview, lalu lakukan redeploy.

Gunakan publishable key untuk frontend. Jangan pernah memakai `sb_secret_...` atau `service_role` di browser, source code publik, atau variable yang diawali `VITE_`.

## Menjalankan frontend

```bash
npm install
npm run dev
```

## Status

Fondasi dashboard, preview lokal, Supabase client configuration, schema database, RLS, dan private storage buckets sudah disiapkan. Autentikasi UI, upload permanen dari dashboard, antrean worker, dan render MP4 final masih menjadi tahap implementasi berikutnya.

## Catatan looping

Looping mulus tidak bisa dijamin hanya dengan mengulang file yang sama. Worker nantinya perlu menganalisis kecocokan frame awal/akhir dan menyiapkan transisi crossfade atau mode loop alternatif. Audio musik tetap satu track kontinu dan tidak ikut di-loop.
