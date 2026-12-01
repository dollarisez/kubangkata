# KUBANGKATA FFmpeg Render Worker

This worker claims queued jobs from Supabase, downloads private source media, renders a vertical 1080x1920 H.264/AAC MP4, and uploads the result to the private `rendered-videos` bucket.

## Render behavior

- MP3 duration controls the final output duration (40–60 seconds).
- The 6.5–9 second MP4 background is repeated with overlapping FFmpeg crossfades.
- Quote text is drawn in the center and revealed character-by-character at the project's `typing_speed_ms`.
- Output: 1080x1920, 30 FPS, H.264 video, AAC audio, fast-start MP4.
- Output object path: `<user_id>/<project_id>.mp4`.

## Deploy as a Docker worker

Use a container service that supports persistent background workers (for example Railway, Render Background Worker, or a small VPS). Do not deploy this as a Cloudflare Pages Function: FFmpeg rendering needs a long-running process, native FFmpeg, and temporary disk space.

1. Create a new service from this GitHub repository.
2. Set the service root directory to `render-worker` if the platform supports it; otherwise set Dockerfile path to `render-worker/Dockerfile`.
3. Select Docker deployment / worker process (not a public web service).
4. Add these environment variables:
   - `SUPABASE_URL`: `https://apboubcxbzlymjqswrot.supabase.co`
   - `SUPABASE_SECRET_KEY`: the server-side **Secret key** from Supabase Project Settings → API Keys → Secret keys (recommended). Alternatively, set `SUPABASE_SERVICE_ROLE_KEY` to the legacy **service_role** key during migration. Never put this value in Vite, Cloudflare Pages, GitHub source, or any browser variable.
   - `POLL_SECONDS`: `5` (optional)
5. Deploy and check logs for: `[KUBANGKATA] FFmpeg worker started`.

The service_role/secret key grants broad project access. Keep it only in the worker's encrypted environment variables and rotate it if it is ever exposed.

## Supabase database

The migration `supabase/migrations/20261201010000_kubangkata_render_worker.sql` creates `public.claim_next_render_job()`. It atomically claims one queued job using `FOR UPDATE SKIP LOCKED` and grants execution only to `service_role`.

The migration has already been applied to the connected Supabase project. It is also committed in this repository for reproducibility.

## Local run

```bash
cd render-worker
docker build -t kubangkata-render-worker .
docker run --rm \
  -e SUPABASE_URL=https://apboubcxbzlymjqswrot.supabase.co \
  -e SUPABASE_SECRET_KEY=YOUR_SERVER_SIDE_SECRET \
  kubangkata-render-worker
```

Do not commit the secret key. The worker only processes jobs after the database queue function is available.
