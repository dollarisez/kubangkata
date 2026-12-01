# KUBANGKATA FFmpeg Render Worker

This worker claims queued jobs from Supabase, downloads private source media, renders a vertical 1080x1920 H.264/AAC MP4, and uploads the result to the private `rendered-videos` bucket.

## Render behavior

- MP3 duration controls the final output duration (40–60 seconds).
- The 6.5–9 second MP4 background is repeated with overlapping FFmpeg crossfades.
- Quote text is drawn in the center and revealed character-by-character at the project's `typing_speed_ms`.
- Output: 1080x1920, 30 FPS, H.264 video, AAC audio, fast-start MP4.
- Output object path: `<user_id>/<project_id>.mp4`.

## Deploy to Render (recommended setup)

This repository includes a `render.yaml` Blueprint. Render Background Worker is separate from Cloudflare Pages and is suitable for a long-running FFmpeg process.

1. Open Render and choose **New → Blueprint**.
2. Connect the GitHub repository `dollarisez/kubangkata`.
3. Render reads `render.yaml` and prepares `kubangkata-render-worker`.
4. When prompted, enter `SUPABASE_SECRET_KEY` using the server-side **Secret key** from Supabase Project Settings → API Keys → Secret keys. Alternatively, set `SUPABASE_SERVICE_ROLE_KEY` to the legacy **service_role** key.
5. Create the worker and wait for the Docker build and deploy.
6. Open the worker's logs and confirm: `[KUBANGKATA] FFmpeg worker started`.

You can also deploy the Dockerfile on Railway or a VPS. Keep the Docker build context at `render-worker` so `requirements.txt` is available to the Dockerfile.

Do not deploy this as a Cloudflare Pages Function: FFmpeg rendering needs a long-running process, native FFmpeg, and temporary disk space. Never put the secret/service-role key in Vite, Cloudflare Pages, GitHub source, or any browser variable.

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
