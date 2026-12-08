-- Allow music-only videos while keeping the quote text length limit.
alter table public.video_projects
  drop constraint if exists video_projects_quote_text_check;

alter table public.video_projects
  add constraint video_projects_quote_text_check
  check (char_length(btrim(quote_text)) <= 1000);
