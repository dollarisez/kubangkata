alter table public.video_projects
  add column if not exists thumbnail_usage jsonb,
  add column if not exists thumbnail_cost_usd numeric(14,8),
  add column if not exists thumbnail_generated_at timestamptz;

comment on column public.video_projects.thumbnail_usage is
  'Token usage returned by OpenAI for the latest AI thumbnail generation.';
comment on column public.video_projects.thumbnail_cost_usd is
  'Estimated OpenAI API cost in USD for the latest AI thumbnail generation, calculated from published token rates.';
comment on column public.video_projects.thumbnail_generated_at is
  'Timestamp of the latest successful AI thumbnail generation.';
