create table if not exists public.thumbnail_usage_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  project_id uuid not null references public.video_projects(id) on delete cascade,
  usage jsonb not null default '{}'::jsonb,
  total_tokens bigint not null default 0,
  text_total_tokens bigint not null default 0,
  image_total_tokens bigint not null default 0,
  estimated_cost_usd numeric(14,8) not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists thumbnail_usage_logs_user_created_idx
  on public.thumbnail_usage_logs (user_id, created_at desc);
create index if not exists thumbnail_usage_logs_project_idx
  on public.thumbnail_usage_logs (project_id, created_at desc);

alter table public.thumbnail_usage_logs enable row level security;

drop policy if exists "Users can read their own thumbnail usage logs" on public.thumbnail_usage_logs;
create policy "Users can read their own thumbnail usage logs"
  on public.thumbnail_usage_logs for select
  to authenticated
  using ((select auth.uid()) = user_id);

grant select on public.thumbnail_usage_logs to authenticated;
