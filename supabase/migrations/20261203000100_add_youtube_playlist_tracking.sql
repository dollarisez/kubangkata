alter table public.youtube_uploads
  add column if not exists youtube_playlist_id text,
  add column if not exists youtube_playlist_title text,
  add column if not exists playlist_error text;
