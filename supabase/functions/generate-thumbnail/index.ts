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

    const titleResponse = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${openAiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "gpt-4.1-mini",
        temperature: 0.7,
        max_tokens: 60,
        messages: [
          {
            role: "system",
            content: "Anda adalah editor judul thumbnail YouTube Shorts berbahasa Indonesia. Buat satu headline sangat singkat, menarik, alami, dan memancing rasa ingin tahu berdasarkan inti kutipan. Jangan menyalin kutipan atau memakai kalimat yang sama. Maksimal 3-6 kata. Jangan pakai tanda kutip, emoji, hashtag, atau penjelasan. Keluarkan hanya headline."
          },
          {
            role: "user",
            content: "Kategori: " + project.category + "\nKutipan video: " + project.quote_text
          }
        ],
      }),
    });
    const titleResult = await titleResponse.json();
    if (!titleResponse.ok) {
      const message = titleResult?.error?.message || "AI gagal menyusun judul thumbnail.";
      return json({ error: message }, titleResponse.status >= 400 && titleResponse.status < 600 ? titleResponse.status : 502);
    }
    const headline = String(titleResult?.choices?.[0]?.message?.content || "")
      .replace(/^["'“”‘’]+|["'“”‘’]+$/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .split("\n")[0]
      .slice(0, 90);
    if (!headline) return json({ error: "AI tidak menghasilkan judul thumbnail." }, 502);

    // Pilih art direction acak setiap kali thumbnail dibuat.
    const visualThemes = [
      "pegunungan luas saat matahari terbit, sosok kecil berjalan, fotografi sinematik hangat",
      "kota neon saat hujan malam, pantulan lampu, siluet manusia, nuansa cyber-noir",
      "dunia surealis dengan pulau melayang dan arsitektur mustahil, ilustrasi editorial imajinatif",
      "desa tenang berkabut saat fajar, fotografi dokumenter natural dengan warna bumi",
      "studio minimalis premium, objek pahatan artistik, ruang kosong luas, pencahayaan galeri",
      "lautan luas dan awan badai dramatis, perahu kecil menghadap cakrawala, fotografi epik",
      "perpustakaan kuno dengan rak buku menjulang dan berkas cahaya, suasana reflektif",
      "kota futuristik dari kaca di atas awan, concept art fiksi ilmiah",
      "gurun pasir dengan bayangan panjang dan satu orang berjalan, fotografi fine-art",
      "taman botani setelah hujan, detail makro, warna alami cerah dan puitis",
      "fotografi jalanan hitam putih, bayangan tegas, siluet candid, gaya editorial abadi",
      "ilustrasi paper-cut berlapis, bentuk geometris berwarna, tekstur kerajinan tangan",
      "taman bergaya Jepang yang tenang, jalan batu dan kolam koi, cahaya pagi lembut",
      "jalan pegunungan berkelok menembus kabut, sudut pandang aerial sinematik",
      "patung abstrak 3D kontemporer, geometri ekspresif, pencahayaan galeri",
      "kedai kopi kecil yang hangat di balik jendela hujan, fotografi slice-of-life",
      "astronaut kecil di antara nebula bercahaya, karya seni eksplorasi luar angkasa",
      "atap gedung kota bermandikan matahari sore, bayangan panjang, editorial optimistis",
      "jalur hutan misterius dengan kunang-kunang, realisme magis, cahaya hijau lembut",
      "kolase editorial modern dengan tekstur kertas, potongan fotografi dan bentuk grafis"
    ];
    const randomBytes = new Uint32Array(1);
    crypto.getRandomValues(randomBytes);
    const visualTheme = visualThemes[randomBytes[0] % visualThemes.length];

    const prompt = [
      "Create a distinctive premium vertical YouTube Shorts thumbnail for an Indonesian inspirational quote video.",
      "Exact portrait 9:16 composition, 1152x2048 pixels. Use this specific visual art direction: " + visualTheme + ".",
      "Every generation must feel like a different creative concept. Avoid repeating generic purple cinematic backgrounds, the same mountain silhouette, or the same centered composition. Vary environment, subject, camera angle, lighting, depth and color palette.",
      "Interpret the quote meaning through a clear visual metaphor. Category: " + project.category + ". Quote meaning: " + project.quote_text,
      "Display ONLY this exact Indonesian headline as the dominant large typography, with correct spelling: " + JSON.stringify(headline),
      "The headline is a short editorial title inspired by the quote, NOT the quote itself. Never display the original quote, any excerpt from it, or additional text.",
      "Add a small elegant channel signature reading KUBANGKATA. Keep headline and logo within generous safe margins. No extra words, no watermark, no mockup, no border.",
      "Make the image polished, readable at phone size, visually rich but uncluttered, with strong headline contrast."
    ].join("\n");

    const imageResponse = await fetch("https://api.openai.com/v1/images/generations", {
      method: "POST",
      headers: { Authorization: `Bearer ${openAiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "gpt-image-2",
        prompt,
        size: "1152x2048",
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
