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

    // Kombinasi dinamis: setiap sumbu dipilih secara independen pada setiap generasi.
    // Kombinasi lintas kategori menghasilkan variasi jauh lebih besar daripada daftar tema tetap.
    const visualAxes: Record<string, string[]> = {
      environments: [
        "misty mountain ridge", "rainy neon megacity", "quiet fishing village", "vast desert dunes",
        "tropical rainforest", "ancient stone library", "coastal cliffs", "snow-covered forest",
        "futuristic glass city", "sunlit rooftop", "underground metro station", "bamboo garden",
        "open ocean", "volcanic landscape", "old European street", "floating surreal islands",
        "minimalist gallery", "rural rice fields", "night market", "cloud kingdom",
        "abandoned greenhouse", "busy crosswalk", "remote lighthouse", "canyon at golden hour",
        "Japanese-inspired courtyard", "space nebula", "quiet bedroom by a window", "winding country road",
        "botanical conservatory", "abstract architectural space"
      ],
      artStyles: [
        "cinematic photorealism", "fine-art photography", "documentary photography", "editorial fashion photography",
        "surrealist painting", "premium 3D render", "layered paper-cut illustration", "watercolor illustration",
        "ink and charcoal artwork", "retro-futurist concept art", "Japanese woodblock-inspired art",
        "minimalist graphic design", "analog film photography", "dreamlike magical realism",
        "bold contemporary collage", "isometric illustration", "hyperreal macro photography",
        "cinematic matte painting", "soft pastel illustration", "architectural visualization"
      ],
      palettes: [
        "warm amber and deep brown", "teal and burnt orange", "emerald and muted gold",
        "indigo and silver", "crimson and charcoal", "soft cream and sage", "monochrome black and white",
        "violet and electric cyan", "terracotta and dusty pink", "ice blue and graphite",
        "sunset coral and navy", "forest green and copper", "muted earth tones", "vivid primary colors",
        "champagne gold and midnight blue", "lavender and warm peach", "deep ocean blue", "natural greens"
      ],
      lighting: [
        "dramatic chiaroscuro", "soft sunrise glow", "golden-hour backlight", "moody rainy reflections",
        "volumetric god rays", "soft overcast daylight", "neon rim lighting", "moonlit atmosphere",
        "warm practical lights", "hard noon sunlight", "candlelit ambience", "studio spotlight",
        "mist-diffused light", "silhouette against bright horizon", "subtle bioluminescence"
      ],
      camera: [
        "extreme wide establishing shot", "low-angle heroic perspective", "top-down aerial view",
        "intimate close-up with shallow depth of field", "off-center editorial composition",
        "symmetrical architectural framing", "over-the-shoulder perspective", "wide lens environmental portrait",
        "macro detail foreground", "long-lens compressed perspective", "dynamic diagonal composition",
        "negative-space composition with subject near lower third", "silhouette framed against the horizon"
      ],
      visualMetaphors: [
        "a tiny person facing an immense horizon", "a bridge connecting two distant places",
        "a seedling growing through cracked concrete", "a single lit window in a dark building",
        "a winding staircase ascending into light", "a paper boat crossing a vast puddle",
        "a lantern glowing in deep fog", "a doorway opening into a bright landscape",
        "a lone tree standing through changing seasons", "ripples spreading across still water",
        "a kite rising against strong wind", "a path splitting into several directions",
        "a clock casting an unusually long shadow", "a small flower emerging between stones",
        "a reflection revealing a different world", "a traveler pausing at a crossroads",
        "a candle illuminating a large dark room", "a mountain path disappearing into clouds",
        "a repaired ceramic object with visible golden seams", "a bird leaving an open cage"
      ],
      compositions: [
        "strong visual hierarchy and generous clean space for headline typography",
        "layered foreground, middle ground and atmospheric background",
        "bold subject silhouette with graphic negative space",
        "asymmetric balance and editorial framing",
        "foreground framing elements guiding the eye toward the subject",
        "large-scale environment with a small meaningful focal subject",
        "graphic geometric framing with a clear central focal point",
        "cinematic depth with a softly blurred distant background"
      ]
    };

    const randomIndex = (length: number): number => {
      const bytes = new Uint32Array(1);
      crypto.getRandomValues(bytes);
      return bytes[0] % length;
    };
    const selectedVisual = Object.entries(visualAxes).map(([axis, options]) =>
      axis + ": " + options[randomIndex(options.length)]
    ).join("\\n");
    const visualTheme = selectedVisual;

    const prompt = [
      "Create a highly distinctive premium vertical YouTube Shorts thumbnail for an Indonesian inspirational quote video.",
      "Exact portrait 9:16 composition, 1152x2048 pixels.",
      "Use this newly randomized art direction as a coordinated creative brief. Do not ignore or replace it with a generic template:",
      visualTheme,
      "Interpret the actual meaning of the quote with a thoughtful, emotionally clear visual metaphor. Category: " + project.category + ". Quote meaning: " + project.quote_text,
      "Make each generation visually independent: do not reuse the same scene layout, central subject, generic purple gradient, stock background, or repeated mountain silhouette. Invent a fresh scene that fits this quote.",
      "Display ONLY this exact Indonesian headline as the dominant large typography, with correct spelling: " + JSON.stringify(headline),
      "The headline is a short editorial title inspired by the quote, NOT the quote itself. Never display the original quote, any excerpt from it, or additional text.",
      "Add a small elegant channel signature reading KUBANGKATA. Keep headline and logo within generous safe margins. No extra words, no watermark, no mockup, no border.",
      "Ensure polished professional art direction, strong headline contrast, legibility at phone size, and a visually uncluttered result."
    ].join("\\n");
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
