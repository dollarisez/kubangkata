import { createClient } from "@supabase/supabase-js";

const sourceUrl = process.env.GETARAN_SUPABASE_URL;
const sourceKey = process.env.GETARAN_SUPABASE_SECRET_KEY;
if (!sourceUrl || !sourceKey) throw new Error("GETARAN Supabase credentials are missing.");
if (process.env.CONFIRM_PURGE !== "true") throw new Error("Safety stop: CONFIRM_PURGE must be true.");

const source = createClient(sourceUrl, sourceKey, { auth: { persistSession: false } });
const ownerId = "b48efd1a-7c41-4bb1-b921-77adf73b3b77";
const { data, error } = await source.storage.from("gv-voice-samples")
  .list(ownerId, { limit: 1000, offset: 0 });
if (error) throw new Error("Cannot list GETARAN voice samples: " + error.message);

const files = (data || []).filter((file) => file.id && file.name);
if (files.length !== 8) {
  throw new Error(`Safety stop: expected 8 migrated Produksi Kata voice samples, found ${files.length}.`);
}
const paths = files.map((file) => `${ownerId}/${file.name}`);
console.log(JSON.stringify({ mode: "LIVE", bucket: "gv-voice-samples", files_to_remove: paths.length }, null, 2));

const { data: removed, error: removeError } = await source.storage.from("gv-voice-samples").remove(paths);
if (removeError) throw new Error("Voice sample removal failed: " + removeError.message);
console.log(`Removed ${removed?.length ?? paths.length} voice sample objects.`);

for (const file of files) {
  const { data: remaining, error: verifyError } = await source.storage.from("gv-voice-samples")
    .list(ownerId, { limit: 1000, search: file.name });
  if (verifyError) throw new Error("Cannot verify voice sample " + file.name + ": " + verifyError.message);
  if ((remaining || []).some((entry) => entry.name === file.name)) {
    throw new Error("Voice sample still exists after removal: " + file.name);
  }
}
console.log("Verified: all 8 migrated Produksi Kata voice samples are absent from GETARAN.");
