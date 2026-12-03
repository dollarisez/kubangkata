import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

function b64urlDecode(value: string): Uint8Array {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(normalized + "=".repeat((4 - normalized.length % 4) % 4)), c => c.charCodeAt(0));
}
function redirect(status: string): Response {
  const url = new URL("https://kubangkata.pages.dev/");
  url.searchParams.set("youtube_oauth", status);
  return Response.redirect(url.toString(), 303);
}
async function encryptToken(value: string, rawKey: Uint8Array): Promise<string> {
  const key = await crypto.subtle.importKey("raw", rawKey, "AES-GCM", false, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(value)));
  const combined = new Uint8Array(iv.length + encrypted.length);
  combined.set(iv);
  combined.set(encrypted, iv.length);
  return btoa(String.fromCharCode(...combined));
}

Deno.serve(async (req) => {
  if (req.method !== "GET") return new Response("Method not allowed", { status: 405 });
  const requestUrl = new URL(req.url);
  const code = requestUrl.searchParams.get("code");
  const state = requestUrl.searchParams.get("state") || "";
  const oauthError = requestUrl.searchParams.get("error");
  if (oauthError) return redirect("denied");
  if (!code || !state.includes(".")) return redirect("invalid");

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const clientId = Deno.env.get("GOOGLE_CLIENT_ID");
    const clientSecret = Deno.env.get("GOOGLE_CLIENT_SECRET");
    const encryptionKey = Deno.env.get("YOUTUBE_TOKEN_ENCRYPTION_KEY");
    if (!supabaseUrl || !serviceKey || !clientId || !clientSecret || !encryptionKey) {
      console.error("YouTube OAuth callback missing server configuration");
      return redirect("server_error");
    }

    const rawKey = Uint8Array.from(atob(encryptionKey), c => c.charCodeAt(0));
    if (rawKey.length !== 32) return redirect("server_error");
    const [payloadPart, signaturePart] = state.split(".");
    const payloadBytes = b64urlDecode(payloadPart);
    const signature = b64urlDecode(signaturePart);
    const hmacKey = await crypto.subtle.importKey("raw", rawKey, { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
    const valid = await crypto.subtle.verify("HMAC", hmacKey, signature, payloadBytes);
    if (!valid) return redirect("invalid");
    const payload = JSON.parse(new TextDecoder().decode(payloadBytes));
    if (!payload.uid || !payload.exp || payload.exp < Math.floor(Date.now() / 1000)) return redirect("expired");

    const callbackUrl = `${supabaseUrl}/functions/v1/youtube-oauth-callback`;
    const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: callbackUrl,
        grant_type: "authorization_code",
      }),
    });
    const tokenData = await tokenResponse.json();
    if (!tokenResponse.ok || !tokenData.access_token) {
      console.error("Google token exchange failed:", tokenData.error || tokenResponse.status);
      return redirect("token_error");
    }
    if (!tokenData.refresh_token) {
      console.error("Google did not return a refresh token; revoke app access and reconnect with consent.");
      return redirect("refresh_token_missing");
    }

    const channelResponse = await fetch("https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true", {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    });
    const channelData = await channelResponse.json();
    const channel = channelData.items?.[0];
    if (!channel?.id) {
      console.error("Unable to resolve YouTube channel:", channelData.error?.message || "No channel");
      return redirect("channel_not_found");
    }

    const supabaseAdmin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const now = new Date();
    const expiresAt = new Date(now.getTime() + Number(tokenData.expires_in || 3600) * 1000).toISOString();
    const { error } = await supabaseAdmin.from("youtube_connections").upsert({
      user_id: payload.uid,
      channel_id: channel.id,
      channel_title: channel.snippet?.title || "YouTube Channel",
      access_token_encrypted: await encryptToken(tokenData.access_token, rawKey),
      refresh_token_encrypted: await encryptToken(tokenData.refresh_token, rawKey),
      token_expires_at: expiresAt,
      scopes: String(tokenData.scope || "").split(/\s+/).filter(Boolean),
      connected_at: now.toISOString(),
      updated_at: now.toISOString(),
    }, { onConflict: "user_id" });
    if (error) {
      console.error("Saving YouTube connection failed:", error.message);
      return redirect("save_error");
    }
    return redirect("connected");
  } catch (error) {
    console.error("youtube-oauth-callback:", error);
    return redirect("server_error");
  }
});
