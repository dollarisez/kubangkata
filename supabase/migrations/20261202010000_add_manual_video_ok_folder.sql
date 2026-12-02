-- Add a user-managed Video OK folder flag to video projects.
-- Existing projects remain in Hasil Video until the owner moves them.

alter table public.video_projects
  add column if not exists is_video_ok boolean not null default false;
