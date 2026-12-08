-- Add subtitle correction settings for the KUBANGKATA Buat Video workflow only.
alter table public.video_projects
  add column if not exists project_settings jsonb not null default '{}'::jsonb;
