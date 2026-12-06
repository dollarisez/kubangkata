import { createClient } from "@supabase/supabase-js";

const sourceUrl = process.env.GETARAN_SUPABASE_URL;
const sourceKey = process.env.GETARAN_SUPABASE_SECRET_KEY;
if (!sourceUrl || !sourceKey) throw new Error("GETARAN Supabase credentials are missing.");

const source = createClient(sourceUrl, sourceKey, { auth: { persistSession: false } });
const ownerId = "b48efd1a-7c41-4bb1-b921-77adf73b3b77";
const confirmPurge = process.env.CONFIRM_PURGE === "true";

const { data: allProjects, error: allError } = await source
  .from("gv_video_projects")
  .select("id,user_id,output_bucket,output_path,project_settings")
  .eq("user_id", ownerId);
if (allError) throw new Error("Cannot inspect GETARAN projects: " + allError.message);

const targets = (allProjects || []).filter((p) =>
  ["kata_bijak", "kata_bijak_short"].includes(p.project_settings?.workflow_type)
);
const others = (allProjects || []).filter((p) => !targets.some((t) => t.id === p.id));
if (targets.length !== 270) {
  throw new Error(`Safety stop: expected 270 Produksi Kata projects, found ${targets.length}.`);
}
const paths = targets.filter((p) => p.output_path).map((p) => ({
  bucket: p.output_bucket,
  path: p.output_path,
}));
if (paths.length !== 42) {
  throw new Error(`Safety stop: expected 42 rendered outputs, found ${paths.length}.`);
}
if (paths.some((p) => p.bucket !== "gv-rendered-videos")) {
  throw new Error("Safety stop: a Produksi Kata output is outside gv-rendered-videos.");
}
if (new Set(paths.map((p) => p.path)).size !== paths.length) {
  throw new Error("Safety stop: duplicate output paths detected.");
}
const otherPaths = new Set(others.filter((p) => p.output_path).map((p) => `${p.output_bucket}/${p.output_path}`));
if (paths.some((p) => otherPaths.has(`${p.bucket}/${p.path}`))) {
  throw new Error("Safety stop: an output is also referenced by a non-Produksi Kata project.");
}

console.log(JSON.stringify({
  mode: confirmPurge ? "LIVE" : "DRY RUN",
  target_projects: targets.length,
  retained_non_kata_projects: others.length,
  output_files_to_remove: paths.length,
  bucket: "gv-rendered-videos",
}, null, 2));

if (!confirmPurge) {
  console.log("Dry run only. No Storage objects were removed.");
  process.exit(0);
}

for (let i = 0; i < paths.length; i += 50) {
  const batch = paths.slice(i, i + 50).map((p) => p.path);
  const { data, error } = await source.storage.from("gv-rendered-videos").remove(batch);
  if (error) throw new Error("Storage removal failed: " + error.message);
  console.log(`Removed batch ${Math.floor(i / 50) + 1}: ${data?.length ?? batch.length} objects.`);
}

let remaining = [];
for (const item of paths) {
  const slash = item.path.lastIndexOf("/");
  const folder = slash >= 0 ? item.path.slice(0, slash) : "";
  const fileName = slash >= 0 ? item.path.slice(slash + 1) : item.path;
  const { data, error } = await source.storage.from("gv-rendered-videos")
    .list(folder, { limit: 1000, search: fileName });
  if (error) throw new Error("Cannot verify removed object " + item.path + ": " + error.message);
  if ((data || []).some((entry) => entry.name === fileName)) remaining.push(item.path);
}
if (remaining.length) throw new Error("Storage verification failed; remaining objects: " + remaining.join(", "));
console.log("Verified: all 42 Produksi Kata rendered MP4 objects are absent from GETARAN.");
