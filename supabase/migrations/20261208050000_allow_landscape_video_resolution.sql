-- Allow both portrait Shorts and landscape video projects.
alter table public.video_projects
  drop constraint if exists video_projects_resolution_check;

alter table public.video_projects
  add constraint video_projects_resolution_check
  check (resolution in ('1080x1920', '1920x1080'));
