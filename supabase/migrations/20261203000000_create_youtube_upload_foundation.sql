-- YouTube upload foundation for KUBANGKATA.
-- OAuth tokens are server-managed and must be AES-GCM encrypted by Edge Functions.
-- The browser must never receive refresh tokens or raw access tokens.

create table if not exists public.youtube_connections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  channel_id text,
  channel_title text,
  access_token_encrypted text,
  refresh_token_encrypted text,
  token_expires_at timestamptz,
  scopes text[] not null default '{}',
  connected_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.youtube_connections enable row level security;

create table if not exists public.youtube_schedule_settings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  timezone text not null default 'Asia/Jakarta' check (timezone = 'Asia/Jakarta'),
  start_date date not null default date '2026-12-04',
  motivation_time time not null default time '06:00',
  kehidupan_time time not null default time '12:00',
  renungan_time time not null default time '19:00',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.youtube_schedule_settings enable row level security;
create policy "Users can view own YouTube schedule settings"
  on public.youtube_schedule_settings for select to authenticated
  using (auth.uid() = user_id);
create policy "Users can insert own YouTube schedule settings"
  on public.youtube_schedule_settings for insert to authenticated
  with check (auth.uid() = user_id);
create policy "Users can update own YouTube schedule settings"
  on public.youtube_schedule_settings for update to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
grant select, insert, update on public.youtube_schedule_settings to authenticated;

create table if not exists public.youtube_uploads (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  project_id uuid not null references public.video_projects(id) on delete cascade,
  category text not null check (category = any(array['Motivasi','Kehidupan','Renungan'])),
  title text not null check (char_length(btrim(title)) between 1 and 100),
  description text not null default '',
  tags text[] not null default '{}',
  scheduled_publish_at timestamptz not null,
  timezone text not null default 'Asia/Jakarta' check (timezone = 'Asia/Jakarta'),
  status text not null default 'draft' check (status = any(array['draft','approved','uploading','scheduled','published','failed','cancelled'])),
  youtube_video_id text,
  youtube_url text,
  upload_error text,
  approved_at timestamptz,
  uploaded_at timestamptz,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(project_id)
);
create index if not exists youtube_uploads_user_schedule_idx
  on public.youtube_uploads(user_id, scheduled_publish_at);
create index if not exists youtube_uploads_user_status_idx
  on public.youtube_uploads(user_id, status);
alter table public.youtube_uploads enable row level security;
create policy "Users can view own YouTube uploads"
  on public.youtube_uploads for select to authenticated
  using (auth.uid() = user_id);
create policy "Users can insert own YouTube uploads"
  on public.youtube_uploads for insert to authenticated
  with check (auth.uid() = user_id);
create policy "Users can update own YouTube uploads"
  on public.youtube_uploads for update to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
grant select, insert, update on public.youtube_uploads to authenticated;

comment on table public.youtube_connections is 'Server-managed YouTube OAuth connection. Tokens must be AES-GCM encrypted by Edge Functions; no client RLS policies.';
comment on table public.youtube_schedule_settings is 'Per-user YouTube Shorts schedule defaults. Three daily category slots in Asia/Jakarta.';
comment on table public.youtube_uploads is 'Manual-review-approved YouTube uploads with assigned publication slots. Thumbnail is intentionally not stored or uploaded.';
