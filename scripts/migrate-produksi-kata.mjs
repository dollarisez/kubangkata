import { createClient } from '@supabase/supabase-js';

const required = ['GETARAN_SUPABASE_URL', 'GETARAN_SUPABASE_SECRET_KEY', 'KUBANGKATA_SUPABASE_URL', 'KUBANGKATA_SUPABASE_SECRET_KEY'];
for (const key of required) if (!process.env[key]) throw new Error(`Missing required environment variable: ${key}`);

const source = createClient(process.env.GETARAN_SUPABASE_URL, process.env.GETARAN_SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
const dest = createClient(process.env.KUBANGKATA_SUPABASE_URL, process.env.KUBANGKATA_SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
const sourceOwnerId = 'b48efd1a-7c41-4bb1-b921-77adf73b3b77';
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

const bucketFor = (type) => ({
  background: 'gv-backgrounds',
  music: 'gv-music',
  thumbnail: 'gv-thumbnails',
  video: 'gv-videos',
}[type] || null);

const destBucketFor = (type) => ({
  background: 'produksi-kata-backgrounds',
  music: 'produksi-kata-music',
  thumbnail: 'produksi-kata-thumbnails',
  video: 'produksi-kata-videos',
}[type] || null);

function safePath(path) {
  return String(path || '').split('/').map(encodeURIComponent).join('/');
}

async function copyObject(fromBucket, fromPath, toBucket, toPath, contentType) {
  if (!fromBucket || !fromPath || !toBucket || !toPath) {
    throw new Error(`Missing storage location: ${fromBucket}/${fromPath} -> ${toBucket}/${toPath}`);
  }
  const srcUrl = `${process.env.GETARAN_SUPABASE_URL}/storage/v1/object/${encodeURIComponent(fromBucket)}/${safePath(fromPath)}`;
  const response = await fetch(srcUrl, {
    headers: {
      apikey: process.env.GETARAN_SUPABASE_SECRET_KEY,
      Authorization: `Bearer ${process.env.GETARAN_SUPABASE_SECRET_KEY}`,
    },
  });
  if (!response.ok) throw new Error(`Storage download ${fromBucket}/${fromPath}: HTTP ${response.status}`);
  const bytes = await response.arrayBuffer();
  if (dryRun) return { bytes: bytes.byteLength, copied: false };

  const targetUrl = `${process.env.KUBANGKATA_SUPABASE_URL}/storage/v1/object/${encodeURIComponent(toBucket)}/${safePath(toPath)}`;
  const upload = await fetch(targetUrl, {
    method: 'POST',
    headers: {
      apikey: process.env.KUBANGKATA_SUPABASE_SECRET_KEY,
      Authorization: `Bearer ${process.env.KUBANGKATA_SUPABASE_SECRET_KEY}`,
      'Content-Type': contentType || 'application/octet-stream',
      'x-upsert': 'true',
    },
    body: bytes,
  });
  if (!upload.ok) throw new Error(`Storage upload ${toBucket}/${toPath}: HTTP ${upload.status} ${(await upload.text()).slice(0, 400)}`);
  return { bytes: bytes.byteLength, copied: true };
}

async function main() {
  const targetProjects = await allRows('gv_video_projects', q =>
    q.eq('user_id', sourceOwnerId)
      .or('project_settings->>workflow_type.eq.kata_bijak,project_settings->>workflow_type.eq.kata_bijak_short')
  );
  const projectIds = targetProjects.map(p => p.id);
  if (new Set(projectIds).size !== projectIds.length) throw new Error('Duplicate source project IDs detected.');

  console.log(`Found ${targetProjects.length} Produksi Kata projects. Mode: ${dryRun ? 'DRY RUN' : 'LIVE'}`);
  if (targetProjects.length !== 270) throw new Error(`Expected 270 source projects, found ${targetProjects.length}. Stop for review.`);
  if (!projectIds.length) return;

  // Copy the complete Produksi Kata media libraries owned by the source account.
  // This preserves backgrounds/music/thumbnails/videos available in the editor,
  // not only the assets currently selected by an individual project.
  const assets = await allRows('gv_media_assets', q => q.eq('user_id', sourceOwnerId));
  const assetById = new Map(assets.map(a => [a.id, a]));
  for (const p of targetProjects) {
    for (const id of [p.music_asset_id, p.background_asset_id, p.thumbnail_asset_id, p.video_asset_id].filter(Boolean)) {
      if (!assetById.has(id)) throw new Error(`Referenced asset missing from source library: ${id}`);
    }
  }

  const { data: voiceFiles, error: voiceListError } = await source.storage
    .from('gv-voice-samples')
    .list(sourceOwnerId, { limit: 1000, offset: 0 });
  if (voiceListError) throw new Error(`List voice samples: ${voiceListError.message}`);
  const voiceSamples = (voiceFiles || []).filter(file => file.id && file.name);
  const jobs = await allRows('gv_render_jobs', q => q.in('project_id', projectIds));
  console.log(`Found ${assets.length} library assets, ${voiceSamples.length} voice samples and ${jobs.length} render jobs.`);

  let copiedObjects = 0;
  let totalBytes = 0;

  for (const a of assets) {
    const srcBucket = bucketFor(a.asset_type);
    const dstBucket = destBucketFor(a.asset_type);
    if (!srcBucket || !dstBucket) throw new Error(`Unsupported asset type ${a.asset_type} for asset ${a.id}`);
    const destPath = `getaran-import/${sourceOwnerId}/${a.storage_path}`;
    const result = await copyObject(srcBucket, a.storage_path, dstBucket, destPath, a.mime_type);
    totalBytes += result.bytes;
    if (result.copied) copiedObjects++;

    const row = {
      id: a.id,
      user_id: ownerId,
      source_asset_id: a.id,
      source_user_id: a.user_id,
      asset_type: a.asset_type,
      name: a.name,
      source_bucket: srcBucket,
      source_path: a.storage_path,
      storage_bucket: dstBucket,
      storage_path: destPath,
      mime_type: a.mime_type,
      size_bytes: a.size_bytes,
      duration_seconds: a.duration_seconds,
      metadata: a.metadata || {},
      created_at: a.created_at,
    };
    if (!dryRun) {
      const { error } = await dest.from('produksi_kata_assets').upsert(row, { onConflict: 'source_asset_id' });
      if (error) throw new Error(`Insert asset ${a.id}: ${error.message}`);
    }
  }

  for (const file of voiceSamples) {
    const srcPath = `${sourceOwnerId}/${file.name}`;
    const destPath = `getaran-import/${sourceOwnerId}/${srcPath}`;
    const result = await copyObject('gv-voice-samples', srcPath, 'produksi-kata-voice-samples', destPath, file.metadata?.mimetype || 'audio/mpeg');
    totalBytes += result.bytes;
    if (result.copied) copiedObjects++;
  }

  for (const p of targetProjects) {
    let outputBucket = null;
    let outputPath = null;
    if (p.output_path) {
      outputBucket = 'produksi-kata-rendered';
      outputPath = `getaran-import/${sourceOwnerId}/${p.output_path}`;
      const result = await copyObject(p.output_bucket, p.output_path, outputBucket, outputPath, 'video/mp4');
      totalBytes += result.bytes;
      if (result.copied) copiedObjects++;
    }

    const row = {
      id: p.id,
      user_id: ownerId,
      source_project_id: p.id,
      source_user_id: p.user_id,
      title: p.title,
      quote_text: p.quote_text,
      category: p.category,
      aspect_ratio: p.aspect_ratio,
      status: p.status,
      music_asset_id: p.music_asset_id,
      background_asset_id: p.background_asset_id,
      thumbnail_asset_id: p.thumbnail_asset_id,
      video_asset_id: p.video_asset_id,
      output_bucket: outputBucket,
      output_path: outputPath,
      output_duration_seconds: p.output_duration_seconds,
      render_error: p.render_error,
      project_settings: p.project_settings || {},
      source_record: p,
      created_at: p.created_at,
      updated_at: p.updated_at,
    };
    if (!dryRun) {
      const { error } = await dest.from('produksi_kata_projects').upsert(row, { onConflict: 'source_project_id' });
      if (error) throw new Error(`Insert project ${p.id}: ${error.message}`);
    }
  }

  for (const j of jobs) {
    const row = {
      id: j.id,
      user_id: ownerId,
      source_job_id: j.id,
      source_project_id: j.project_id,
      project_id: j.project_id,
      status: j.status,
      progress: j.progress,
      attempts: j.attempts,
      error_message: j.error_message,
      started_at: j.started_at,
      finished_at: j.finished_at,
      created_at: j.created_at,
      updated_at: j.updated_at,
      source_record: j,
    };
    if (!dryRun) {
      const { error } = await dest.from('produksi_kata_render_jobs').upsert(row, { onConflict: 'source_job_id' });
      if (error) throw new Error(`Insert render job ${j.id}: ${error.message}`);
    }
  }

  console.log(`Completed ${dryRun ? 'DRY RUN' : 'LIVE migration'}: projects=${targetProjects.length}, assets=${assets.length}, jobs=${jobs.length}, storage_objects=${assets.length + voiceSamples.length + targetProjects.filter(p => p.output_path).length}, voice_samples=${voiceSamples.length}, verified_bytes=${totalBytes}, uploaded_objects=${copiedObjects}.`);
}

main().catch(error => {
  console.error(error instanceof Error ? error.stack : error);
  process.exit(1);
});
