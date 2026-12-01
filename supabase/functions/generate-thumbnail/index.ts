import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
    status, headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const openAiKey = Deno.env.get("OPENAI_API_KEY");
    if (!supabaseUrl || !anonKey || !serviceKey || !openAiKey) {
      return json({ error: "Konfigurasi server belum lengkap. Pastikan OPENAI_API_KEY dan secret Supabase tersedia." }, 500);
    }

    const authorization = req.headers.get("Authorization") || "";
    if (!authorization.startsWith("Bearer ")) return json({ error: "Silakan login terlebih dahulu." }, 401);
    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authorization } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: authData, error: authError } = await userClient.auth.getUser();
    if (authError || !authData.user) return json({ error: "Sesi login tidak valid." }, 401);

    const body = await req.json();
    const projectId = String(body?.project_id || "");
    if (!/^[0-9a-f-]{36}$/i.test(projectId)) return json({ error: "ID proyek tidak valid." }, 400);

    const { data: project, error: projectError } = await userClient
      .from("video_projects")
      .select("id,user_id,category,quote_text,status,thumbnail_path")
      .eq("id", projectId)
      .eq("user_id", authData.user.id)
      .single();
    if (projectError || !project) return json({ error: "Proyek tidak ditemukan atau bukan milik akun Anda." }, 404);
    if (project.status !== "completed") return json({ error: "Thumbnail hanya bisa dibuat untuk video yang sudah selesai dirender." }, 409);

    const prompt = [
      "Create a premium, high-click-through YouTube thumbnail for an Indonesian inspirational quote video.",
      "Landscape 16:9 composition, designed for small-screen readability, cinematic photorealistic background, dramatic lighting, rich contrast, polished professional creator-channel design.",
      "Use Indonesian typography and reproduce this exact quote as the dominant large headline, with correct spelling and line breaks: " + JSON.stringify(project.quote_text),
      "Add a small elegant channel signature reading KUBANGKATA. Keep all important text within safe margins. No extra words, no watermark, no mockup, no border.",
      "Category mood: " + project.category + ". Make the background visually relevant to the meaning of the quote."
    ].join("\n");

    const imageResponse = await fetch("https://api.openai.com/v1/images/generations", {
      method: "POST",
      headers: { Authorization: `Bearer ${openAiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "gpt-image-2",
        prompt,
        size: "1536x1024",
        quality: "medium",
        output_format: "png",
      }),
    });
    const imageResult = await imageResponse.json();
    if (!imageResponse.ok) {
      const message = imageResult?.error?.message || "OpenAI gagal membuat gambar.";
      return json({ error: message }, imageResponse.status >= 400 && imageResponse.status < 600 ? imageResponse.status : 502);
    }
    const base64 = imageResult?.data?.[0]?.b64_json;
    if (!base64) return json({ error: "OpenAI tidak mengembalikan file gambar." }, 502);

    const binary = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
    const path = `${authData.user.id}/${project.id}.png`;
    const admin = createClient(supabaseUrl, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { error: uploadError } = await admin.storage.from("youtube-thumbnails").upload(path, binary, {
      contentType: "image/png", upsert: true, cacheControl: "3600",
    });
    if (uploadError) return json({ error: "Gambar dibuat tetapi gagal disimpan: " + uploadError.message }, 500);

    const { error: updateError } = await admin.from("video_projects")
      .update({ thumbnail_path: path })
      .eq("id", project.id)
      .eq("user_id", authData.user.id);
    if (updateError) return json({ error: "Thumbnail tersimpan tetapi data proyek gagal diperbarui: " + updateError.message }, 500);

    return json({ success: true, thumbnail_path: path });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Terjadi kesalahan saat membuat thumbnail." }, 500);
  }
});
