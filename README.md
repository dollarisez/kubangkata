# KUBANGKATA

Studio pembuat video YouTube Shorts bertema kata-kata bijak.

## Konsep produk

- Kategori konten: Kehidupan, Renungan, Motivasi.
- Satu video berisi satu kata-kata bijak.
- Musik MP3 berdurasi 40–60 detik menjadi penentu durasi hasil.
- Video latar MP4 berdurasi sekitar 7–8 detik di-loop hingga akhir musik.
- Teks menggunakan efek typewriter: diketik huruf demi huruf, lalu tetap tampil sampai musik selesai.
- Hasil akhir: MP4 vertikal 1080 × 1920, 30 fps.

## Status pembangunan

Repository ini dimulai dari kondisi kosong. Tahap awal menyiapkan antarmuka studio dan preview lokal di browser. Mesin render produksi belum diaktifkan pada tahap ini.

## Arsitektur yang direncanakan

- Frontend: React + Vite.
- Render video: layanan worker terpisah yang menjalankan FFmpeg.
- Penyimpanan aset dan hasil: Supabase Storage.
- Metadata proyek dan riwayat: Supabase Database.
- Hosting frontend: Cloudflare Pages.

## Menjalankan frontend

```bash
npm install
npm run dev
```

## Catatan looping

Looping mulus tidak bisa dijamin hanya dengan mengulang file yang sama. Worker nantinya perlu menganalisis kecocokan frame awal/akhir dan menyiapkan transisi crossfade atau mode loop alternatif. Audio musik tetap satu track kontinu dan tidak ikut di-loop.
