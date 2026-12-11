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
  "sebuah","seorang","seperti","oleh","pun","lah","nya","mu","ku","the","of","to","a","an",
  "hei","aduh","aduhai","hai","oh","ohh","yeah","la","na"
]);

function clean(value: unknown, max = 5000) {
  return String(value || "").replace(/\s+/g, " ").trim().slice(0, max);
}

function applyCorrections(value: string, corrections: Record<string, unknown>) {
  let result = value;
  for (const [before, after] of Object.entries(corrections || {})) {
    if (before && typeof after === "string" && after.trim()) result = result.split(before).join(after.trim());
  }
  return result;
}

function wordsFrom(text: string) {
  return text.toLocaleLowerCase("id")
    .replace(/[^\p{L}\p{N}\s'-]/gu, " ")
    .split(/\s+/)
    .map(word => word.replace(/^['-]+|['-]+$/g, ""))
    .filter(word => word.length >= 3 && !stopWords.has(word) && !/^\d+$/.test(word));
}

function keywordsFrom(text: string) {
  const words = wordsFrom(text);
  const counts = new Map<string, number>();
  for (const word of words) counts.set(word, (counts.get(word) || 0) + 1);
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)
    .map(([word]) => word);
}

function phraseKeywords(text: string) {
  const tokens = text.toLocaleLowerCase("id")
    .replace(/[^\p{L}\p{N}\s'-]/gu, " ")
    .split(/\s+/)
    .filter(Boolean);
  const counts = new Map<string, number>();
  for (let i = 0; i < tokens.length - 1; i++) {
    const a = tokens[i], b = tokens[i + 1];
    if (a.length < 3 || b.length < 3 || stopWords.has(a) || stopWords.has(b)) continue;
    const phrase = a + " " + b;
    counts.set(phrase, (counts.get(phrase) || 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)
    .map(([phrase]) => phrase);
}

const meaningfulWords = new Set([
  "jangan","bicara","berisi","mulut","sok","tahu","benar","usaha","nasib","keadaan",
  "belajar","kesalahan","berubah","janji","paling","kerja","hidup","pilihan","malas",
  "ceramah","berantakan","lisan","kata","ucapan","sabar","hati","cinta","luka","ikhlas",
  "sukses","gagal","bersyukur","mengalah","menghargai","jujur","setia","pergi","terluka",
  "rindu","maaf","keluarga","teman","waktu","uang","rezeki","doa","harapan","perjuangan"
]);

function pickMainLine(lines: string[], fallback: string) {
  const candidates = lines
    .map(line => clean(line, 180).replace(/[.!?]+$/g, "").trim())
    .filter(line => {
      const words = line.split(/\s+/);
      return line.length >= 18 && words.length >= 3 && words.length <= 12;
    });
  if (!candidates.length) return clean(fallback, 90);
  const scored = candidates.map((line, index) => {
    const words = wordsFrom(line);
    const lower = line.toLocaleLowerCase("id");
    let score = 0;
    score += line.length >= 25 && line.length <= 58 ? 3 : 1;
    score += Math.min(words.filter(word => meaningfulWords.has(word)).length, 5) * 1.8;
    if (/\bjangan\b|\bbelum tentu\b|\bkalau\b|\bkarena\b|\bsetiap\b/i.test(lower)) score += 1.5;
    if (/\b(bicara belum tentu berisi|banyak bicara|sok tahu|mulut ceramah|mulutmu|ucapan|lisan)\b/i.test(lower)) score += 4;
    if (/\bhei\b|\baduh\b|\bya ya\b|\bla la\b/i.test(lower)) score -= 4;
    if (/[!?]/.test(line)) score += 0.3;
    return { line, score, index };
  });
  scored.sort((a, b) => b.score - a.score || a.index - b.index);
  return scored[0].line;
}

function hashtagify(value: string) {
  return value.split(/\s+/).map(word => word.replace(/[^\p{L}\p{N}]/gu, "")).filter(Boolean).join("");
}

function titleCase(value: string) {
  return value.charAt(0).toLocaleUpperCase("id") + value.slice(1);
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

    const settings = project.project_settings && typeof project.project_settings === "object" ? project.project_settings : {};
    const corrections = settings.subtitle_corrections && typeof settings.subtitle_corrections === "object"
      ? settings.subtitle_corrections as Record<string, unknown> : {};
    const category = clean(project.category || "Kehidupan", 80);
    const quote = applyCorrections(clean(project.quote_text, 3000), corrections);
    const displayTitle = clean(settings.display_title, 100);
    const cues = Array.isArray(settings.subtitle_cues) ? settings.subtitle_cues : [];
    const subtitleLines = cues
      .map((cue: { text?: unknown }) => applyCorrections(clean(cue?.text, 300), corrections))
      .filter((line: string) => line.length > 0);
    const transcript = clean([...new Set(subtitleLines)].join(" "), 12000);
    const analysisText = clean([transcript, quote, displayTitle].filter(Boolean).join(" "), 12000);
    if (!analysisText) return json({ error: "Teks quote atau subtitle video belum tersedia. Isi subtitle terlebih dahulu agar instrumen sesuai isi video." }, 422);

    // Judul dipilih dari kalimat subtitle yang paling kuat; tidak memakai AI atau API eksternal.
    const mainLine = pickMainLine([...subtitleLines, ...quote.split(/[.!?\n]+/)], quote || displayTitle);
    const titleSeed = mainLine || displayTitle || "Kata Bijak " + category;
    const title = (titleCase(titleSeed).toLocaleUpperCase("id") + " | Kata Bijak " + category + " #Shorts")
      .replace(/[|#]/g, match => match === "|" ? "|" : "#")
      .replace(/\s+/g, " ").trim().slice(0, 100);

    const phrases = phraseKeywords(analysisText).slice(0, 12);
    const words = keywordsFrom(analysisText).slice(0, 15);
    const topicTags: string[] = [];
    const topicRules: [RegExp, string][] = [
      [/\b(mulut|bicara|ucapan|lisan|sok tahu|paling benar|berisi)\b/i, "sindiran kehidupan"],
      [/\b(cinta|sayang|rindu|romantis|kasih)\b/i, "kata kata cinta"],
      [/\b(luka|pergi|kecewa|patah hati|terluka)\b/i, "kata kata sedih"],
      [/\b(usaha|kerja|malas|semangat|gagal|sukses)\b/i, "motivasi diri"],
      [/\b(ikhlas|sabar|syukur|doa|hati)\b/i, "renungan diri"],
      [/\b(keluarga|orang tua|ibu|ayah|anak)\b/i, "pesan kehidupan"]
    ];
    for (const [pattern, tag] of topicRules) if (pattern.test(analysisText)) topicTags.push(tag);

    const categoryTags: Record<string, string[]> = {
      "Kehidupan": ["kata bijak kehidupan", "pelajaran hidup"],
      "Renungan": ["kata renungan", "renungan diri"],
      "Motivasi": ["motivasi hidup", "semangat hidup"]
    };
    const tags = [...new Set([
      "KUBANGKATA", "kata bijak", "kata kata bijak", "shorts", "youtube shorts",
      ...(categoryTags[category] || ["kata bijak kehidupan"]),
      ...topicTags,
      ...phrases,
      ...words
    ])].filter(tag => tag.length >= 3).slice(0, 20);

    const hashtags = [...new Set([
      "KUBANGKATA", "KataBijak", "Shorts", hashtagify(category),
      ...topicTags.slice(0, 2).map(hashtagify),
      ...words.slice(0, 2).map(hashtagify)
    ].filter(Boolean))].slice(0, 8);

    const descriptionParts = [
      mainLine ? '"' + mainLine + '"' : titleSeed,
      "",
      transcript ? "Pesan dalam video:\n" + transcript : quote,
      "",
      "Video " + category.toLocaleLowerCase("id") + " dari KUBANGKATA.",
      "Menurutmu, apa pelajaran yang bisa diambil dari pesan ini? Tulis pendapatmu di kolom komentar dan bagikan kepada orang yang membutuhkan.",
      "",
      hashtags.map(tag => "#" + tag).join(" ")
    ];
    const description = descriptionParts.join("\n").slice(0, 5000);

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
      generation_method: "local_subtitle_content_rules_no_external_ai",
      analyzed_source: subtitleLines.length ? "subtitle_cues" : quote ? "quote_text" : "display_title",
      subtitle_line_count: subtitleLines.length
    });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Terjadi kesalahan saat membuat instrumen YouTube." }, 500);
  }
});
