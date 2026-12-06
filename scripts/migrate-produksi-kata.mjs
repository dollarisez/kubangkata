import { createClient } from '@supabase/supabase-js';

const source = createClient(process.env.GETARAN_SUPABASE_URL, process.env.GETARAN_SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
const dest = createClient(process.env.KUBANGKATA_SUPABASE_URL, process.env.KUBANGKATA_SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
const ownerId = '4870f023-443a-4c5d-99ca-ec09358e636f';
const dryRun = process.env.DRY_RUN !== 'false';
const pageSize = 500;

async function allRows(table, configure) {
  const rows = [];
  for (let from = 0; ; from += pageSize) {
    let q = source.from(table).select('*').range(from, from + pageSize - 1);
    if (configure) q = configure(q);
    const { data, error } = await q;
    if (error) throw new Error(`${table}: ${error.message}`);
    rows.push(...(data || []));
    if (!data || data.length < pageSize) break;
  }
  return rows;
}
const bucketFor = (type) => ({ background: 'gv-backgrounds', music: 'gv-music', thumbnail: 'gv-thumbnails', video: 'gv-videos' }[type] || null);
const destBucketFor = (type) => ({ background: 'produksi-kata-backgrounds', music: 'produksi-kata-music', thumbnail: 'produksi-kata-thumbnails', video: 'source-video' }[type] || null);
function safePath(path) { return String(path || '').split('/').map(encodeURIComponent).join('/'); }

async function copyObject(fromBucket, fromPath, toBucket, toPath, contentType) {
  if (!fromBucket || !fromPath || !toBucket || !toPath) return false;
  const srcUrl = `${process.env.GETARAN_SUPABASE_URL}/storage/v1/object/${encodeURIComponent(fromBucket)}/${safePath(fromPath)}`;
  const response = await fetch(srcUrl, { headers: { apikey: process.env.GETARAN_SUPABASE_SECRET_KEY, Authorization: `Bearer ${process.env.GETARAN_SUPABASE_SECRET_KEY}` } });
  if (!response.ok) throw new Error(`Storage download ${fromBucket}/${fromPath}: HTTP ${response.status}`);
  const bytes = await response.arrayBuffer();
  if (dryRun) return true;
  const targetUrl = `${process.env.KUBANGKATA_SUPABASE_URL}/storage/v1/object/${encodeURIComponent(toBucket)}/${safePath(toPath)}`;
  const upload = await fetch(targetUrl, { method: 'POST', headers: {
    apikey: process.env.KUBANGKATA_SUPABASE_SECRET_KEY,
    Authorization: `Bearer ${process.env.KUBANGKATA_SUPABASE_SECRET_KEY}`,
    'Content-Type': contentType || 'application/octet-stream',
    'x-upsert': 'true'
  }, body: bytes });
  if (!upload.ok) throw new Error(`Storage upload ${toBucket}/${toPath}: HTTP ${upload.status} ${await upload.text()}`);
  return true;
}

async function main() {
  const projects = await allRows('gv_video_projects', q => q.contains('project_settings', { workflow_type: 'kata_bijak' })
    .or('project_settings->>workflow_type.eq.kata_bijak,project_settings->>workflow_type.eq.kata_bijak_short'));
  const shorts = await allRows('gv_video_projects', q => q.eq('project_settings->>workflow_type', 'kata_bijak_short'));
  const projectMap = new Map([...projects, ...shorts].map(p => [p.id, p]));
  const targetProjects = [...projectMap.values()];
  const projectIds = targetProjects.map(p => p.id);
  console.log(`Found ${targetProjects.length} Produksi Kata projects. Mode: ${dryRun ? 'DRY RUN' : 'LIVE'}`);
  if (!projectIds.length) return;

  const assetIds = [...new Set(targetProjects.flatMap(p => [p.music_asset_id, p.background_asset_id, p.thumbnail_asset_id, p.video_asset_id]).filter(Boolean))];
  let assets = [];
  for (let i = 0; i < assetIds.length; i += 100) {
    const batch = assetIds.slice(i, i + 100);
    const { data, error } = await source.from('gv_media_assets').select('*').in('id', batch);
    if (error) throw error;
    assets.push(...(data || []));
  }
  const jobs = await allRows('gv_render_jobs', q => q.in('project_id', projectIds));
  console.log(`Found ${assets.length} linked assets and ${jobs.length} render jobs.`);

  for (const a of assets) {
    const srcBucket = bucketFor(a.asset_type);
    const dstBucket = destBucketFor(a.asset_type);
    const destPath = `getaran-import/${a.user_id}/${a.storage_path}`;
    if (srcBucket && dstBucket) await copyObject(srcBucket, a.storage_path, dstBucket, destPath, a.mime_type);
    const row = {
      id: a.id, user_id: ownerId, source_asset_id: a.id, source_user_id: a.user_id,
      asset_type: a.asset_type, name: a.name, source_bucket: srcBucket,
      source_path: a.storage_path, storage_bucket: dstBucket, storage_path: destPath,
      mime_type: a.mime_type, size_bytes: a.size_bytes, duration_seconds: a.duration_seconds,
      metadata: a.metadata || {}, created_at: a.created_at
    };
    if (!dryRun) {
      const { error } = await dest.from('produksi_kata_assets').upsert(row, { onConflict: 'source_asset_id' });
      if (error) throw error;
    }
  }

  for (const p of targetProjects) {
    const outputBucket = p.output_path ? (p.output_bucket || 'gv-rendered-videos') : null;
    const outputDestBucket = p.output_path ? 'produksi-kata-rendered' : null;
    const outputDestPath = p.output_path ? `getaran-import/${p.user_id}/${p.output_path}` : null;
    if (p.output_path) await copyObject(outputBucket, p.output_path, outputDestBucket, outputDestPath, 'video/mp4');
    const row = {
      id: p.id, user_id: ownerId, source_project_id: p.id, source_user_id: p.user_id,
      title: p.title, quote_text: p.quote_text, category: p.category, aspect_ratio: p.aspect_ratio,
      status: p.status, music_asset_id: p.music_asset_id, background_asset_id: p.background_asset_id,
      thumbnail_asset_id: p.thumbnail_asset_id, video_asset_id: p.video_asset_id,
      output_bucket: outputDestBucket, output_path: outputDestPath,
      output_duration_seconds: p.output_duration_seconds, render_error: p.render_error,
      project_settings: p.project_settings || {}, source_record: p,
      created_at: p.created_at, updated_at: p.updated_at
    };
    if (!dryRun) {
      const { error } = await dest.from('produksi_kata_projects').upsert(row, { onConflict: 'source_project_id' });
      if (error) throw error;
    }
  }

  for (const j of jobs) {
    const row = {
      id: j.id, user_id: ownerId, source_job_id: j.id, source_project_id: j.project_id,
      project_id: j.project_id, status: j.status, progress: j.progress, attempts: j.attempts,
      error_message: j.error_message, started_at: j.started_at, finished_at: j.finished_at,
      created_at: j.created_at, updated_at: j.updated_at, source_record: j
    };
    if (!dryRun) {
      const { error } = await dest.from('produksi_kata_render_jobs').upsert(row, { onConflict: 'source_job_id' });
      if (error) throw error;
    }
  }
  console.log(`Completed ${dryRun ? 'DRY RUN' : 'LIVE migration'}: projects=${targetProjects.length}, assets=${assets.length}, jobs=${jobs.length}.`);
}
main().catch(error => { console.error(error.message || error); process.exit(1); });
