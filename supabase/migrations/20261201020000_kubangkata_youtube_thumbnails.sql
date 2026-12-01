-- Separate YouTube thumbnail assets from rendered MP4 files.
alter table public.video_projects
  add column if not exists thumbnail_path text;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('youtube-thumbnails', 'youtube-thumbnails', false, 20971520, array['image/png','image/jpeg','image/webp'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create policy "Users read their own KUBANGKATA thumbnails"
on storage.objects for select to authenticated
using (
  bucket_id = 'youtube-thumbnails'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

create policy "Users delete their own KUBANGKATA thumbnails"
on storage.objects for delete to authenticated
using (
  bucket_id = 'youtube-thumbnails'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);
