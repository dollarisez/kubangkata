-- Atomic queue claim for the KUBANGKATA FFmpeg worker.
-- Only the server-side service_role can call this RPC.

create or replace function public.claim_next_render_job()
returns table(job_id uuid, project_id uuid, user_id uuid)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_job public.render_jobs%rowtype;
begin
  select *
    into v_job
    from public.render_jobs
   where status = 'queued'
   order by created_at asc
   for update skip locked
   limit 1;

  if not found then
    return;
  end if;

  update public.render_jobs
     set status = 'processing',
         progress = 1,
         attempts = attempts + 1,
         started_at = now(),
         finished_at = null,
         error_message = null,
         updated_at = now()
   where id = v_job.id;

  update public.video_projects
     set status = 'rendering',
         render_error = null,
         updated_at = now()
   where id = v_job.project_id;

  return query select v_job.id, v_job.project_id, v_job.user_id;
end;
$$;

revoke all on function public.claim_next_render_job() from public, anon, authenticated;
grant execute on function public.claim_next_render_job() to service_role;
