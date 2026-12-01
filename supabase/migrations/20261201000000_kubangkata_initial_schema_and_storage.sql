-- KUBANGKATA initial database and private storage setup
-- Apply this migration to the Supabase project apboubcxbzlymjqswrot.

create table public.quotes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  category text not null check (category in ('Kehidupan', 'Renungan', 'Motivasi')),
  content text not null check (char_length(btrim(content)) between 1 and 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.media_assets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  asset_type text not null check (asset_type in ('music', 'background')),
  storage_bucket text not null check (storage_bucket in ('source-audio', 'source-video')),
  storage_path text not null unique,
  original_name text not null,
  mime_type text not null,
  duration_seconds numeric(8,3) not null check (duration_seconds > 0),
  file_size_bytes bigint check (file_size_bytes is null or file_size_bytes > 0),
  created_at timestamptz not null default now()
);

create table public.video_projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  quote_id uuid references public.quotes(id) on delete set null,
  category text not null check (category in ('Kehidupan', 'Renungan', 'Motivasi')),
  quote_text text not null check (char_length(btrim(quote_text)) between 1 and 1000),
  music_asset_id uuid references public.media_assets(id) on delete set null,
  background_asset_id uuid references public.media_assets(id) on delete set null,
  typing_speed_ms integer not null default 55 check (typing_speed_ms between 18 and 300),
  resolution text not null default '1080x1920' check (resolution = '1080x1920'),
  fps integer not null default 30 check (fps in (24, 25, 30, 50, 60)),
  loop_mode text not null default 'seamless_adaptive' check (loop_mode in ('seamless_adaptive', 'crossfade', 'hard_loop')),
  status text not null default 'draft' check (status in ('draft', 'queued', 'rendering', 'completed', 'failed')),
  output_bucket text not null default 'rendered-videos',
  output_path text,
  output_duration_seconds numeric(8,3),
  render_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.render_jobs (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.video_projects(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'queued' check (status in ('queued', 'processing', 'completed', 'failed', 'cancelled')),
  progress integer not null default 0 check (progress between 0 and 100),
  attempts integer not null default 0 check (attempts >= 0),
  error_message text,
  worker_reference text,
  started_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index quotes_user_created_idx on public.quotes(user_id, created_at desc);
create index media_assets_user_type_idx on public.media_assets(user_id, asset_type, created_at desc);
create index video_projects_user_created_idx on public.video_projects(user_id, created_at desc);
create index render_jobs_status_created_idx on public.render_jobs(status, created_at);

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger quotes_set_updated_at
before update on public.quotes
for each row execute function public.set_updated_at();

create trigger video_projects_set_updated_at
before update on public.video_projects
for each row execute function public.set_updated_at();

create trigger render_jobs_set_updated_at
before update on public.render_jobs
for each row execute function public.set_updated_at();

alter table public.quotes enable row level security;
alter table public.media_assets enable row level security;
alter table public.video_projects enable row level security;
alter table public.render_jobs enable row level security;

grant select, insert, update, delete on public.quotes to authenticated;
grant select, insert, update, delete on public.media_assets to authenticated;
grant select, insert, update, delete on public.video_projects to authenticated;
grant select, insert, update, delete on public.render_jobs to authenticated;

create policy "Users manage their own quotes"
on public.quotes for all to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

create policy "Users manage their own media assets"
on public.media_assets for all to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

create policy "Users manage their own video projects"
on public.video_projects for all to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

create policy "Users view and manage their own render jobs"
on public.render_jobs for all to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('source-audio', 'source-audio', false, 31457280, array['audio/mpeg']),
  ('source-video', 'source-video', false, 104857600, array['video/mp4']),
  ('rendered-videos', 'rendered-videos', false, 524288000, array['video/mp4'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create policy "Users upload their own KUBANGKATA media"
on storage.objects for insert to authenticated
with check (
  bucket_id in ('source-audio', 'source-video')
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

create policy "Users read their own KUBANGKATA media"
on storage.objects for select to authenticated
using (
  bucket_id in ('source-audio', 'source-video', 'rendered-videos')
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

create policy "Users update their own KUBANGKATA media"
on storage.objects for update to authenticated
using (
  bucket_id in ('source-audio', 'source-video')
  and (storage.foldername(name))[1] = (select auth.uid())::text
)
with check (
  bucket_id in ('source-audio', 'source-video')
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

create policy "Users delete their own KUBANGKATA media"
on storage.objects for delete to authenticated
using (
  bucket_id in ('source-audio', 'source-video', 'rendered-videos')
  and (storage.foldername(name))[1] = (select auth.uid())::text
);
