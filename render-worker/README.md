# KUBANGKATA FFmpeg Render Worker

This worker claims one queued job from Supabase, downloads private source media, renders a vertical 1080x1920 H.264/AAC MP4, and uploads the result to the private `rendered-videos` bucket.

## Render behavior
- MP3 duration controls the final output duration (40–60 seconds).
- The 6.5–9 second MP4 background is repeated with overlapping FFmpeg crossfades.
- Quote text is drawn in the center with bold turquoise lettering, a thick dark outline, and a soft shadow; it is revealed character-by-character at the project's `typing_speed_ms`.
- A persistent white-and-gold **KubangKata** wordmark with a quill mark is embedded near the bottom of every rendered frame.
- Each project can choose text size (42–96 px), text color (cyan/white/gold), and vertical position (upper/center/lower); the selected settings are saved with the project and applied by the render worker.
- Output: 1080x1920, 30 FPS, H.264 video, AAC audio, fast-start MP4.
- Output object path: `<user_id>/<project_id>.mp4`.

## Run without Render or a credit card: GitHub Actions

The production setup uses GitHub Actions standard Ubuntu runners. This repository is public, so standard GitHub-hosted runner usage for this repository is free under GitHub's Actions billing rules. This is an on-demand job: a runner starts only when a user clicks **Buat Video**, processes one queued job, then shuts down.

### One-time setup
1. In GitHub, open **Settings → Secrets and variables → Actions → New repository secret**.
2. Add `SUPABASE_URL` with value `https://apboubcxbzlymjqswrot.supabase.co`.
3. Add `SUPABASE_SECRET_KEY` with the server-side Supabase **Secret key**. The legacy `service_role` key is also accepted. Never use a publishable key here.
4. Add `OPENAI_API_KEY` with your OpenAI API key if you want to use **AI cocokkan adegan dengan lirik**. Keep it only as a GitHub repository secret; never put it in the website/browser or source code.
5. Create a GitHub fine-grained personal access token for only the `dollarisez/kubangkata` repository. Grant **Actions: Read and write**. No other repository permissions are needed.
6. In Supabase Dashboard, open **Edge Functions → Secrets** and add `GITHUB_ACTIONS_TOKEN` with the fine-grained token value.
7. The Supabase Edge Function `dispatch-render` is deployed. It validates the signed-in user's project and queued job before dispatching the workflow.
8. Confirm the GitHub Actions workflow **KUBANGKATA Render** is enabled in the repository's **Actions** tab.

### How it works
1. The website uploads MP3 and MP4 to private Supabase Storage and creates a project plus queued render job.
2. The website calls the authenticated Supabase Edge Function `dispatch-render`.
3. The Edge Function checks that the project and job belong to the signed-in user, then asks GitHub to dispatch `.github/workflows/render.yml`.
4. A GitHub-hosted Ubuntu runner installs FFmpeg, claims one queued job through the atomic Supabase RPC, renders it, uploads the MP4, and exits.
5. The website polls Supabase and shows progress and the download link when rendering completes.

The Supabase secret key is stored only in GitHub Actions secrets. The GitHub token is stored only in Supabase Edge Function secrets. Neither key belongs in the browser or Git repository.

## Supabase database

The migration `supabase/migrations/20261201010000_kubangkata_render_worker.sql` creates `public.claim_next_render_job()`. It atomically claims one queued job using `FOR UPDATE SKIP LOCKED` and grants execution only to `service_role`.

The migration has already been applied to the connected Supabase project. It is also committed in this repository for reproducibility.

## Local run

Install the dependencies in `render-worker/requirements.txt` and FFmpeg, then run `python run_once.py` with `SUPABASE_URL` and `SUPABASE_SECRET_KEY` set in the environment. Do not commit the secret key. Each invocation processes at most one queued job.
