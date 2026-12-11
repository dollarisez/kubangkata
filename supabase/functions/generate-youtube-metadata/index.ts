import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders });
}

const stopWords = new Set([
  "yang","dan","di","ke","dari","untuk","dengan","pada","adalah","itu","ini","atau","karena",
  "aku","saya","kamu","dia","kita","kami","mereka","tak","tidak","bukan","akan","sudah","telah",
  "ada","jadi","lebih","sangat","bisa","dapat","hanya","juga","dalam","saat","ketika","agar",
  "sebuah","seorang","seperti","oleh","pun","lah","nya","mu","ku","the","of","to","a","an"
]);

function clean(value: unknown, max = 5000) {
  return String(value || "").replace(/\s+/g, " ").trim().slice(0, max);
}

function keywordsFrom(text: string) {
  const words = text.toLocaleLowerCase("id")
    .replace(/[^\p{L}\p{N}\s-]/gu, " ")
    .split(/\s+/)
    .filter(word => word.length >= 4 && !stopWords.has(word) && !/^\d+$/.test(word));
  const counts = new Map<string, number>();
  for (const word of words) counts.set(word, (counts.get(word) || 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([word]) => word);
}

function hashtagify(value: string) {
  return value.split(/\s+/).map(word => word.replace(/[^\p{L}\p{N}]/gu, "")).filter(Boolean).join("");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    if (!supabaseUrl || !anonKey) return json({ error: "Konfigurasi Supabase belum lengkap." }, 500);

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

    const { data: project, error: projectError } = await userClient.from("video_projects")
      .select("id,user_id,category,quote_text,project_settings,status,output_path")
      .eq("id", projectId).eq("user_id", authData.user.id).single();
    if (projectError || !project) return json({ error: "Video tidak ditemukan atau bukan milik akun Anda." }, 404);
    if (project.status !== "completed" || !project.output_path) return json({ error: "Instrumen hanya dapat dibuat untuk video yang sudah selesai." }, 409);

    const category = clean(project.category || "Kehidupan", 80);
    const quote = clean(project.quote_text, 3000);
    const sourceTitle = clean(project.project_settings?.display_title, 100) || clean(quote.split(/[.!?\n]/)[0], 100);
    if (!sourceTitle && !quote) return json({ error: "Judul atau teks video belum tersedia untuk dibuatkan instrumen." }, 422);

    // Metadata dibuat secara lokal dengan aturan dan templat; tidak memanggil layanan AI atau API eksternal.
    const title = (sourceTitle || "Kata Bijak " + category).replace(/[|#]/g, " ").replace(/\s+/g, " ").trim().slice(0, 100);
    const keywords = keywordsFrom(quote + " " + sourceTitle).slice(0, 10);
    const categoryTags: Record<string, string[]> = {
      "Kehidupan": ["kata bijak kehidupan", "pelajaran hidup", "motivasi kehidupan"],
      "Renungan": ["kata renungan", "renungan diri", "makna kehidupan"],
      "Motivasi": ["motivasi hidup", "semangat hidup", "inspirasi sukses"]
    };
    const tags = [...new Set([
      "KUBANGKATA", "kata bijak", "kata-kata bijak", "shorts", "youtube shorts",
      ...(categoryTags[category] || ["kata bijak kehidupan"]),
      ...keywords,
    ])].slice(0, 20);

    const hashtags = [...new Set([
      "KUBANGKATA", "KataBijak", "Shorts",
      hashtagify(category),
      ...keywords.slice(0, 3).map(hashtagify)
    ].filter(Boolean))].slice(0, 7);
    const description = [
      quote ? quote : title,
      "",
      "Video " + category.toLocaleLowerCase("id") + " dari KUBANGKATA.",
      "Semoga pesan ini bermanfaat. Tulis pendapatmu di kolom komentar dan bagikan kepada orang yang membutuhkan.",
      "",
      hashtags.map(tag => "#" + tag).join(" ")
    ].join("\n").slice(0, 5000);

    const { error: saveError } = await userClient.from("video_projects").update({
      youtube_title: title,
      youtube_description: description,
      youtube_tags: tags,
      youtube_metadata_status: "ready",
      youtube_metadata_generated_at: new Date().toISOString(),
      youtube_review_hidden: false
    }).eq("id", projectId).eq("user_id", authData.user.id);
    if (saveError) return json({ error: "Metadata dibuat tetapi gagal disimpan: " + saveError.message }, 500);

    return json({
      success: true,
      title,
      description,
      tags,
      category,
      playlist: category,
      audience: "not_made_for_kids",
      audience_label: "Tidak dibuat untuk anak-anak",
      altered_or_synthetic_content: "Perlu ditinjau sebelum upload berdasarkan isi video.",
      generation_method: "template_local_no_external_ai"
    });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Terjadi kesalahan saat membuat instrumen YouTube." }, 500);
  }
});
