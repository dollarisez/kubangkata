import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};
const ACTIVE_STATUSES = ["approved", "uploading", "scheduled", "published"];
const CATEGORY_TIME_KEY: Record<string, string> = {
  Motivasi: "motivation_time",
  Kehidupan: "kehidupan_time",
  Renungan: "renungan_time",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders });
}
function decodeBase64(value: string): Uint8Array {
  return Uint8Array.from(atob(value), c => c.charCodeAt(0));
}
function encodeBase64(value: Uint8Array): string {
  let binary = "";
  for (const byte of value) binary += String.fromCharCode(byte);
  return btoa(binary);
}
async function importAesKey(raw: Uint8Array, usage: KeyUsage[]) {
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, usage);
}
async function decryptToken(value: string, rawKey: Uint8Array): Promise<string> {
  const combined = decodeBase64(value);
  const iv = combined.slice(0, 12);
  const ciphertext = combined.slice(12);
  const key = await importAesKey(rawKey, ["decrypt"]);
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ciphertext);
  return new TextDecoder().decode(plain);
}
async function encryptToken(value: string, rawKey: Uint8Array): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await importAesKey(rawKey, ["encrypt"]);
  const encrypted = new Uint8Array(await crypto.subtle.encrypt(
    { name: "AES-GCM", iv }, key, new TextEncoder().encode(value)
  ));
  const combined = new Uint8Array(iv.length + encrypted.length);
  combined.set(iv);
  combined.set(encrypted, iv.length);
  return encodeBase64(combined);
}
function jakartaDate(value: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(value);
}
function addDays(value: string, amount: number): string {
  const date = new Date(value + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() + amount);
  return date.toISOString().slice(0, 10);
}
function localSlotToUtc(date: string, time: string): Date {
  return new Date(date + "T" + time.slice(0, 5) + ":00+07:00");
}
async function refreshGoogleToken(refreshToken: string, clientId: string, clientSecret: string) {
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId, client_secret: clientSecret,
      refresh_token: refreshToken, grant_type: "refresh_token",
    }),
  });
  const data = await response.json();
  if (!response.ok || !data.access_token) {
    throw new Error("Google gagal memperbarui token akses: " + (data.error_description || data.error || response.status));
  }
  return data;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  let admin: ReturnType<typeof createClient> | null = null;
  let uploadId: string | null = null;
  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const clientId = Deno.env.get("GOOGLE_CLIENT_ID");
    const clientSecret = Deno.env.get("GOOGLE_CLIENT_SECRET");
    const encryptionKey = Deno.env.get("YOUTUBE_TOKEN_ENCRYPTION_KEY");
    if (!supabaseUrl || !anonKey || !serviceKey || !clientId || !clientSecret || !encryptionKey) {
      return json({ error: "Konfigurasi server upload YouTube belum lengkap." }, 500);
    }
    const rawKey = decodeBase64(encryptionKey);
    if (rawKey.length !== 32) return json({ error: "Kunci enkripsi harus berupa Base64 32 byte." }, 500);

    const authorization = req.headers.get("Authorization") || "";
    const jwt = authorization.replace(/^Bearer\s+/i, "");
    if (!jwt) return json({ error: "Silakan login kembali ke KUBANGKATA." }, 401);
    const authClient = createClient(supabaseUrl, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: authData, error: authError } = await authClient.auth.getUser(jwt);
    if (authError || !authData.user) return json({ error: "Sesi login tidak valid. Silakan login kembali." }, 401);
    const userId = authData.user.id;

    const body = await req.json();
    const projectId = String(body?.project_id || "");
    if (!projectId) return json({ error: "Video yang akan diunggah belum dipilih." }, 400);

    admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: project, error: projectError } = await admin.from("video_projects")
      .select("id,user_id,category,status,output_bucket,output_path,youtube_title,youtube_description,youtube_tags")
      .eq("id", projectId).eq("user_id", userId).maybeSingle();
    if (projectError || !project) return json({ error: "Video tidak ditemukan atau bukan milik akun ini." }, 404);
    if (project.status !== "completed" || !project.output_path) return json({ error: "Video belum selesai dirender." }, 400);
    if (!Object.keys(CATEGORY_TIME_KEY).includes(project.category)) return json({ error: "Kategori video tidak valid." }, 400);

    const title = String(project.youtube_title || "").trim();
    const description = String(project.youtube_description || "").trim();
    const tags = Array.isArray(project.youtube_tags) ? project.youtube_tags.map((tag: unknown) => String(tag).trim()).filter(Boolean) : [];
    if (!title || title.length > 100 || !description || !tags.length) {
      return json({ error: "Judul, deskripsi, dan minimal satu tag wajib dilengkapi sebelum upload." }, 400);
    }

    const { data: prior } = await admin.from("youtube_uploads").select("*")
      .eq("user_id", userId).eq("project_id", projectId).maybeSingle();
    if (prior && ACTIVE_STATUSES.includes(prior.status)) {
      return json({ error: "Video ini sudah masuk antrean YouTube dengan status " + prior.status + ".", upload: prior }, 409);
    }

    const { data: settings, error: settingsError } = await admin.from("youtube_schedule_settings")
      .select("*").eq("user_id", userId).maybeSingle();
    if (settingsError || !settings) return json({ error: "Pengaturan jadwal YouTube belum tersedia." }, 400);
    const { data: bookedRows, error: bookedError } = await admin.from("youtube_uploads")
      .select("scheduled_publish_at,status,category")
      .eq("user_id", userId).eq("category", project.category).in("status", ACTIVE_STATUSES);
    if (bookedError) throw bookedError;
    const booked = new Set((bookedRows || []).map(row => jakartaDate(new Date(row.scheduled_publish_at))));
    const time = String(settings[CATEGORY_TIME_KEY[project.category]] || "00:00").slice(0, 5);
    const requestedAt = new Date(String(body?.scheduled_publish_at || ""));
    if (!Number.isFinite(requestedAt.getTime())) return json({ error: "Slot jadwal yang dipilih tidak valid. Muat ulang daftar video." }, 400);
    const requestedDate = jakartaDate(requestedAt);
    const expectedSlot = localSlotToUtc(requestedDate, time);
    if (requestedDate < String(settings.start_date) ||
        Math.abs(expectedSlot.getTime() - requestedAt.getTime()) > 60 * 1000) {
      return json({ error: "Jadwal yang dipilih tidak sesuai slot kategori atau tanggal mulai." }, 400);
    }
    if (requestedAt.getTime() <= Date.now() + 10 * 60 * 1000) {
      return json({ error: "Slot tayang sudah terlalu dekat atau telah lewat. Muat ulang jadwal." }, 409);
    }
    if (booked.has(requestedDate)) return json({ error: "Slot kategori ini sudah terisi. Muat ulang daftar video." }, 409);
    const scheduledAt = requestedAt;

    const uploadRow = {
      user_id: userId, project_id: projectId, category: project.category,
      title, description, tags, scheduled_publish_at: scheduledAt.toISOString(),
      timezone: "Asia/Jakarta", status: "uploading", approved_at: new Date().toISOString(),
      upload_error: null, youtube_video_id: null, youtube_url: null, uploaded_at: null,
    };
    if (prior) {
      const { data, error } = await admin.from("youtube_uploads").update(uploadRow)
        .eq("id", prior.id).select("id").single();
      if (error) throw error;
      uploadId = data.id;
    } else {
      const { data, error } = await admin.from("youtube_uploads").insert(uploadRow)
        .select("id").single();
      if (error) {
        if (error.code === "23505") return json({ error: "Slot kategori ini baru saja dipakai. Muat ulang lalu coba lagi." }, 409);
        throw error;
      }
      uploadId = data.id;
    }

    const { data: connection, error: connectionError } = await admin.from("youtube_connections")
      .select("access_token_encrypted,refresh_token_encrypted,token_expires_at")
      .eq("user_id", userId).maybeSingle();
    if (connectionError || !connection?.refresh_token_encrypted) throw new Error("Koneksi YouTube tidak ditemukan. Hubungkan kembali channel.");
    const refreshToken = await decryptToken(connection.refresh_token_encrypted, rawKey);
    let accessToken = await decryptToken(connection.access_token_encrypted, rawKey);
    let expiresAt = connection.token_expires_at ? new Date(connection.token_expires_at).getTime() : 0;
    if (expiresAt <= Date.now() + 120000) {
      const refreshed = await refreshGoogleToken(refreshToken, clientId, clientSecret);
      accessToken = refreshed.access_token;
      expiresAt = Date.now() + Number(refreshed.expires_in || 3600) * 1000;
      const { error: tokenSaveError } = await admin.from("youtube_connections").update({
        access_token_encrypted: await encryptToken(accessToken, rawKey),
        token_expires_at: new Date(expiresAt).toISOString(),
        updated_at: new Date().toISOString(),
      }).eq("user_id", userId);
      if (tokenSaveError) throw tokenSaveError;
    }

    // Resolve the destination playlist by exact title before uploading the video.
    const targetPlaylistTitle = String(project.category);
    let pageToken = "";
    let targetPlaylist: { id: string; title: string } | null = null;
    for (let page = 0; page < 10; page++) {
      const playlistUrl = new URL("https://www.googleapis.com/youtube/v3/playlists");
      playlistUrl.searchParams.set("part", "snippet");
      playlistUrl.searchParams.set("mine", "true");
      playlistUrl.searchParams.set("maxResults", "50");
      if (pageToken) playlistUrl.searchParams.set("pageToken", pageToken);
      const playlistResponse = await fetch(playlistUrl, { headers: { Authorization: "Bearer " + accessToken } });
      const playlistData = await playlistResponse.json();
      if (!playlistResponse.ok) {
        throw new Error("Gagal membaca playlist channel: " + (playlistData.error?.message || playlistResponse.status));
      }
      const match = (playlistData.items || []).find((item: any) => item?.snippet?.title === targetPlaylistTitle);
      if (match?.id) {
        targetPlaylist = { id: match.id, title: targetPlaylistTitle };
        break;
      }
      pageToken = playlistData.nextPageToken || "";
      if (!pageToken) break;
    }
    if (!targetPlaylist) {
      throw new Error('Playlist "' + targetPlaylistTitle + '" tidak ditemukan pada channel YouTube yang terhubung. Video belum diunggah. Pastikan playlist tersebut tersedia.');
    }

    const bucket = String(project.output_bucket || "rendered-videos");
    const { data: videoBlob, error: downloadError } = await admin.storage.from(bucket).download(project.output_path);
    if (downloadError || !videoBlob) throw new Error("File MP4 gagal diambil dari penyimpanan: " + (downloadError?.message || "file tidak ditemukan"));
    const videoBytes = new Uint8Array(await videoBlob.arrayBuffer());
    const initResponse = await fetch("https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + accessToken,
        "Content-Type": "application/json; charset=UTF-8",
        "X-Upload-Content-Type": "video/mp4",
        "X-Upload-Content-Length": String(videoBytes.byteLength),
      },
      body: JSON.stringify({
        snippet: { title, description, tags, categoryId: "22" },
        status: { privacyStatus: "private", publishAt: scheduledAt.toISOString() },
      }),
    });
    const uploadUrl = initResponse.headers.get("location");
    if (!initResponse.ok || !uploadUrl) {
      const detail = await initResponse.text();
      throw new Error("YouTube menolak permintaan upload: " + detail.slice(0, 700));
    }
    const uploadResponse = await fetch(uploadUrl, {
      method: "PUT",
      headers: { "Content-Type": "video/mp4" },
      body: videoBytes,
    });
    const uploadData = await uploadResponse.json();
    if (!uploadResponse.ok || !uploadData.id) {
      throw new Error("Upload MP4 ke YouTube gagal: " + (uploadData.error?.message || uploadResponse.status));
    }

    const youtubeUrl = "https://www.youtube.com/watch?v=" + uploadData.id;
    let playlistError: string | null = null;
    const playlistInsert = await fetch("https://www.googleapis.com/youtube/v3/playlistItems?part=snippet", {
      method: "POST",
      headers: { Authorization: "Bearer " + accessToken, "Content-Type": "application/json" },
      body: JSON.stringify({
        snippet: {
          playlistId: targetPlaylist.id,
          resourceId: { kind: "youtube#video", videoId: uploadData.id },
        },
      }),
    });
    if (!playlistInsert.ok) {
      const playlistFailure = await playlistInsert.json();
      playlistError = playlistFailure.error?.message || "Video terunggah, tetapi gagal dimasukkan ke playlist.";
    }
    const { error: finishError } = await admin.from("youtube_uploads").update({
      status: "scheduled", youtube_video_id: uploadData.id, youtube_url: youtubeUrl,
      youtube_playlist_id: targetPlaylist.id, youtube_playlist_title: targetPlaylist.title,
      playlist_error: playlistError,
      uploaded_at: new Date().toISOString(), updated_at: new Date().toISOString(),
    }).eq("id", uploadId);
    if (finishError) throw finishError;

    // Once YouTube confirms the upload and the scheduled upload record is saved,
    // remove this item from the Video OK queue only. Keep the project and MP4 intact.
    const { error: videoOkError } = await admin.from("video_projects")
      .update({ is_video_ok: false })
      .eq("id", projectId).eq("user_id", userId);
    if (videoOkError) {
      console.error("youtube-upload-approved: upload succeeded but Video OK flag could not be cleared:", videoOkError.message);
    }

    return json({
      success: true, youtube_url: youtubeUrl, title, video_ok_removed: !videoOkError,
      scheduled_publish_at: scheduledAt.toISOString(), timezone: "Asia/Jakarta",
      category: project.category, playlist_title: targetPlaylist.title,
      playlist_error: playlistError,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Terjadi kesalahan saat mengunggah video.";
    if (admin && uploadId) {
      await admin.from("youtube_uploads").update({
        status: "failed", upload_error: message.slice(0, 1000), updated_at: new Date().toISOString(),
      }).eq("id", uploadId);
    }
    console.error("youtube-upload-approved:", message);
    return json({ error: message }, 500);
  }
});
