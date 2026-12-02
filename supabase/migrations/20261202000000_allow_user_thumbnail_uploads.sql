create policy "Users upload their own KUBANGKATA thumbnails"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'youtube-thumbnails'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);
