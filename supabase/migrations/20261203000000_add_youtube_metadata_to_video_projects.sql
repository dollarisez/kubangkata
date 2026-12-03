-- Store editable YouTube metadata for each KUBANGKATA video.
alter table public.video_projects
  add column if not exists youtube_title text,
  add column if not exists youtube_description text,
  add column if not exists youtube_tags text[] not null default '{}',
  add column if not exists youtube_metadata_status text not null default 'draft'
    check (youtube_metadata_status in ('draft', 'ready', 'uploaded')),
  add column if not exists youtube_metadata_generated_at timestamptz;

comment on column public.video_projects.youtube_title is 'Editable title used when uploading this video to YouTube.';
comment on column public.video_projects.youtube_description is 'Editable description used when uploading this video to YouTube.';
comment on column public.video_projects.youtube_tags is 'Tags used when uploading this video to YouTube.';
comment on column public.video_projects.youtube_metadata_status is 'YouTube metadata workflow state: draft, ready, or uploaded.';
