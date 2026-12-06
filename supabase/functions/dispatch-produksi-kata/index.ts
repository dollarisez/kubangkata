import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "https://kubangkata.pages.dev",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
};

function reply(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return reply({ error: "Method not allowed" }, 405);

  try {
    const authorization = req.headers.get("Authorization") || "";
    const apiKey = req.headers.get("apikey") || "";
    const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
    const publishableKey = Deno.env.get("SUPABASE_ANON_KEY") ||
      Deno.env.get("SUPABASE_PUBLISHABLE_KEY") ||
      (Deno.env.get("SUPABASE_PUBLISHABLE_KEYS")
        ? JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS")!)[ "default" ]
        : "");
    const githubToken = Deno.env.get("GITHUB_ACTIONS_TOKEN");
    if (!authorization.startsWith("Bearer ") || !apiKey || !supabaseUrl || !publishableKey || !githubToken) {
      return reply({ error: "Konfigurasi autentikasi atau token GitHub belum lengkap." }, 500);
    }

    const userClient = createClient(supabaseUrl, publishableKey, {
      global: { headers: { Authorization: authorization, apikey: apiKey } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: authData, error: authError } = await userClient.auth.getUser();
    const user = authData?.user;
    if (authError || !user) return reply({ error: "Sesi login tidak valid." }, 401);

    const body = await req.json().catch(() => ({}));
    const projectId = String(body?.project_id || "");
    const jobId = String(body?.job_id || "");
    if (!projectId || !jobId) return reply({ error: "ID proyek dan antrean wajib diisi." }, 400);

    const [{ data: project, error: projectError }, { data: job, error: jobError }] = await Promise.all([
      userClient.from("produksi_kata_projects").select("id,status").eq("id", projectId).eq("user_id", user.id).maybeSingle(),
      userClient.from("produksi_kata_render_jobs").select("id,status,project_id").eq("id", jobId).eq("project_id", projectId).eq("user_id", user.id).maybeSingle(),
    ]);
    if (projectError || jobError) return reply({ error: (projectError || jobError)?.message || "Gagal memeriksa antrean." }, 500);
    if (!project || !job) return reply({ error: "Proyek atau antrean render tidak ditemukan." }, 404);
    if (job.status !== "queued") return reply({ error: "Antrean render tidak berstatus queued." }, 409);

    const dispatch = await fetch("https://api.github.com/repos/dollarisez/kubangkata/actions/workflows/produksi-kata-render.yml/dispatches", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + githubToken,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "Content-Type": "application/json",
        "User-Agent": "KUBANGKATA-Produksi-Kata",
      },
      body: JSON.stringify({ ref: "main" }),
    });
    if (dispatch.status !== 204) {
      const detail = await dispatch.text();
      console.error("Produksi Kata workflow dispatch failed", dispatch.status, detail);
      return reply({ error: "GitHub gagal memulai proses render. Periksa token dan izin Actions." }, 502);
    }
    return reply({ success: true, message: "Antrean Produksi Kata berhasil dikirim." }, 202);
  } catch (error) {
    console.error("dispatch-produksi-kata:", error);
    return reply({ error: error instanceof Error ? error.message : "Gagal memulai render." }, 500);
  }
});
