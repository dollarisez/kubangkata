import React, { useCallback, useEffect, useMemo, useState } from 'react';
import './produksi-kata.css';

const PLAYLISTS = ['Kehidupan', 'Renungan', 'Motivasi'];

function classifyCategory(value) {
  const text = String(value || '').toLocaleLowerCase('id-ID');
  const rules = [
    ['Motivasi', ['motivasi','semangat','bangkit','berjuang','perjuangan','usaha','kerja keras','mimpi','sukses','pantang menyerah','percaya diri','tujuan','disiplin']],
    ['Renungan', ['renungan','hikmah','makna','takdir','ikhlas','bersyukur','kesalahan','pelajaran','diam','kehilangan','luka','cobaan','ujian','penyesalan']],
    ['Kehidupan', ['kehidupan','hidup','keluarga','orang tua','teman','sahabat','dunia','masa depan','perjalanan','usia','rezeki','uang','rumah','pekerjaan']]
  ];
  let best = PLAYLISTS[0], score = 0;
  for (const [category, words] of rules) {
    const next = words.reduce((sum, word) => sum + (text.includes(word) ? (word.includes(' ') ? 2 : 1) : 0), 0);
    if (next > score) { best = category; score = next; }
  }
  return best;
}

const BUCKETS = {
  background: 'produksi-kata-backgrounds',
  music: 'produksi-kata-music',
  thumbnail: 'produksi-kata-thumbnails',
  video: 'produksi-kata-videos'
};
const formatDate = value => value ? new Date(value).toLocaleString('id-ID') : '—';

function parseBerkasCsv(text) {
  const rows = [];
  let row = [], cell = '', quoted = false;
  const source = String(text || '').replace(/^\uFEFF/, '');
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (quoted) {
      if (ch === '"' && source[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell.length === 0) quoted = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && source[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  row.push(cell);
  if (row.some(value => value.trim())) rows.push(row);
  if (rows.length < 2) throw new Error('CSV belum berisi baris data.');
  const headers = rows[0].map(value => value.trim().toLocaleLowerCase('id-ID').replace(/\s+/g, ' '));
  const titleIndex = headers.findIndex(value => ['judul', 'title'].includes(value));
  const quoteIndex = headers.findIndex(value => ['kata bijak', 'kata_bijak', 'quote', 'quote_text'].includes(value));
  if (quoteIndex < 0) throw new Error('Kolom "Kata Bijak" tidak ditemukan. Gunakan header Judul,Kata Bijak.');
  return rows.slice(1).map((values, index) => ({
    line: index + 2,
    title: titleIndex < 0 ? '' : (values[titleIndex] || '').trim().slice(0, 160),
    quote: (values[quoteIndex] || '').trim().slice(0, 10000)
  }));
}

const NARRATION_STYLES = [['menasihati','Menasehati'],['bercerita','Bercerita'],['sedih','Sedih'],['romantis','Romantis'],['tegas','Tegas'],['penuh_kasih','Penuh kasih sayang'],['inspiratif','Semangat dan inspiratif'],['natural','Natural (percakapan sehari-hari)'],['promosi_jualan','Promosi jualan online']];

const formatBytes = value => {
  const bytes = Number(value || 0);
  return bytes >= 1024 * 1024 ? (bytes / 1024 / 1024).toFixed(1) + ' MB' : Math.max(1, Math.round(bytes / 1024)) + ' KB';
};

export default function ProduksiKata({ session, supabase }) {
  const userId = session?.user?.id;
  const [tab, setTab] = useState('narasi');
  const [projects, setProjects] = useState([]);
  const [assets, setAssets] = useState({ background: [], music: [], thumbnail: [], video: [] });
  const [voiceSamples, setVoiceSamples] = useState({ female: null, male: null });
  const [title, setTitle] = useState('');
  const [quote, setQuote] = useState('');
  const [ratio, setRatio] = useState('9:16');
  const [voice, setVoice] = useState('laras-cloned');
  const [narrationStyle, setNarrationStyle] = useState('menasihati');
  const [typingSpeed, setTypingSpeed] = useState(55);
  const [typingEffectEnabled, setTypingEffectEnabled] = useState(true);
  const [textSize, setTextSize] = useState(80);
  const [textColor, setTextColor] = useState('white');
  const [textPosition, setTextPosition] = useState('center');
  const [backgroundId, setBackgroundId] = useState('');
  const [musicId, setMusicId] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('semua');
  const [selectedProject, setSelectedProject] = useState(null);
  const [editingProjectId, setEditingProjectId] = useState('');
  const [activePlaylist, setActivePlaylist] = useState(PLAYLISTS[0]);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftQuote, setDraftQuote] = useState('');
  const [draftRatio, setDraftRatio] = useState('9:16');
  const [draftVoice, setDraftVoice] = useState('id-ID-GadisNeural');
  const [draftNarrationStyle, setDraftNarrationStyle] = useState('menasihati');
  const [draftBackgroundId, setDraftBackgroundId] = useState('');
  const [draftMusicId, setDraftMusicId] = useState('');
  const [draftEditingId, setDraftEditingId] = useState('');
  const [draftBackgroundFile, setDraftBackgroundFile] = useState(null);
  const [draftMusicFile, setDraftMusicFile] = useState(null);
  const [draftBusy, setDraftBusy] = useState('');
  const [activeRenderId, setActiveRenderId] = useState('');
  const [batchRenderIds, setBatchRenderIds] = useState([]);
  const [renderStates, setRenderStates] = useState({});
  const [importRows, setImportRows] = useState([]);
  const [importFileName, setImportFileName] = useState('');
  const [importing, setImporting] = useState(false);
  const [draftSearch, setDraftSearch] = useState('');
  const [selectedMusicProjects, setSelectedMusicProjects] = useState([]);
  const [bulkMusicId, setBulkMusicId] = useState('');
  const [bulkPlaylist, setBulkPlaylist] = useState(PLAYLISTS[0]);
  const [bulkRelatedVideoUrl, setBulkRelatedVideoUrl] = useState('');
  const [bulkMoveBusy, setBulkMoveBusy] = useState(false);
  const [bulkDeleteBusy, setBulkDeleteBusy] = useState(false);

  const loadData = useCallback(async () => {
    if (!userId || !supabase) { setProjects([]); setAssets({ background: [], music: [], thumbnail: [], video: [] }); setLoading(false); return; }
    setLoading(true); setError('');
    const [projectResult, assetResult, voiceResult] = await Promise.all([
      supabase.from('produksi_kata_projects').select('*').eq('user_id', userId).order('created_at', { ascending: false }).limit(1000),
      supabase.from('produksi_kata_assets').select('*').eq('user_id', userId).order('created_at', { ascending: false }).limit(1000),
      Promise.all([
        supabase.storage.from('produksi-kata-voice-samples').list(userId, { limit: 100, sortBy: { column: 'created_at', order: 'desc' } }),
        supabase.storage.from('produksi-kata-voice-samples').list('getaran-import/b48efd1a-7c41-4bb1-b921-77adf73b3b77/b48efd1a-7c41-4bb1-b921-77adf73b3b77', { limit: 100, sortBy: { column: 'created_at', order: 'desc' } })
      ])
    ]);
    if (projectResult.error) setError('Gagal memuat proyek: ' + projectResult.error.message);
    else setProjects((projectResult.data || []).map(project => {
      const settings = typeof project.project_settings === 'string'
        ? (() => { try { return JSON.parse(project.project_settings); } catch { return {}; } })()
        : (project.project_settings || {});
      if (settings.workflow_type !== 'kata_bijak') return project;
      return { ...project, category: PLAYLISTS.includes(settings.playlist_override) ? settings.playlist_override : classifyCategory((project.title || '') + ' ' + (project.quote_text || '')) };
    }));
    if (assetResult.error) setError('Gagal memuat aset: ' + assetResult.error.message);
    else {
      const rows = assetResult.data || [];
      setAssets({
        background: rows.filter(x => x.asset_type === 'background'),
        music: rows.filter(x => x.asset_type === 'music'),
        thumbnail: rows.filter(x => x.asset_type === 'thumbnail'),
        video: rows.filter(x => x.asset_type === 'video')
      });
    }
    if (!voiceResult[0]?.error && !voiceResult[1]?.error) {
      const files = [
        ...(voiceResult[0]?.data || []).map(x => ({ ...x, folder: userId })),
        ...(voiceResult[1]?.data || []).map(x => ({ ...x, folder: 'getaran-import/b48efd1a-7c41-4bb1-b921-77adf73b3b77/b48efd1a-7c41-4bb1-b921-77adf73b3b77' }))
      ].filter(x => x?.name && /\.(mp3|wav)$/i.test(x.name));
      const male = files.find(x => /(^male-|\-pa2\.(mp3|wav)$)/i.test(x.name));
      const female = files.find(x => !/(^male-|\-pa2\.(mp3|wav)$)/i.test(x.name));
      const resolve = async file => {
        if (!file) return null;
        const path = file.name.includes('/') ? file.name : file.folder + '/' + file.name;
        const { data } = await supabase.storage.from('produksi-kata-voice-samples').createSignedUrl(path, 3600);
        return data?.signedUrl ? { name: file.name, path, url: data.signedUrl } : { name: file.name, path, url: '' };
      };
      const [femaleSample, maleSample] = await Promise.all([resolve(female), resolve(male)]);
      setVoiceSamples({ female: femaleSample, male: maleSample });
    }
    setLoading(false);
  }, [userId, supabase]);

  useEffect(() => { loadData(); }, [loadData]);

  const playlistOptions = PLAYLISTS;

  const projectAssets = useMemo(() => ({
    background: assets.background.concat(assets.video),
    music: assets.music
  }), [assets]);

  async function uploadAsset(type, file) {
    if (!file || !userId) return;
    const config = {
      background: { bucket: BUCKETS.background, valid: file.type.startsWith('video/') || /\.(mp4|webm|mov|m4v)$/i.test(file.name), max: 500 * 1024 * 1024, mime: file.type || 'video/mp4' },
      music: { bucket: BUCKETS.music, valid: file.type.startsWith('audio/') || /\.(mp3|wav|m4a|aac|ogg|flac)$/i.test(file.name), max: 50 * 1024 * 1024, mime: file.type || 'audio/mpeg' },
      thumbnail: { bucket: BUCKETS.thumbnail, valid: ['image/jpeg','image/png','image/webp'].includes(file.type), max: 10 * 1024 * 1024, mime: file.type || 'image/jpeg' }
    }[type];
    if (!config.valid) throw new Error('Format file tidak sesuai.');
    if (type === 'music') {
      const duration = await new Promise((resolve, reject) => {
        const audio = new Audio();
        const objectUrl = URL.createObjectURL(file);
        audio.preload = 'metadata';
        audio.onloadedmetadata = () => { URL.revokeObjectURL(objectUrl); resolve(audio.duration); };
        audio.onerror = () => { URL.revokeObjectURL(objectUrl); reject(new Error('Durasi musik tidak dapat dibaca. Pastikan file audio valid.')); };
        audio.src = objectUrl;
      });
      if (!Number.isFinite(duration) || duration < 120 || duration > 360) {
        throw new Error('Musik latar harus berdurasi 2 sampai 6 menit. Durasi file ini ' + Math.round(duration) + ' detik.');
      }
    }
    if (file.size > config.max) throw new Error('Ukuran file melewati batas yang diizinkan.');
    const safeName = file.name.normalize('NFKD').replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || type;
    const assetId = crypto.randomUUID();
    const path = userId + '/' + assetId + '-' + safeName;
    const { error: uploadError } = await supabase.storage.from(config.bucket).upload(path, file, { contentType: config.mime, upsert: false });
    if (uploadError) throw uploadError;
    const { data, error: rowError } = await supabase.from('produksi_kata_assets').insert({
      id: assetId, source_asset_id: assetId,
      user_id: userId, source_user_id: userId, asset_type: type, name: file.name,
      source_bucket: config.bucket, source_path: path,
      storage_bucket: config.bucket, storage_path: path, mime_type: config.mime,
      size_bytes: file.size, metadata: { original_name: file.name }
    }).select('*').single();
    if (rowError) { await supabase.storage.from(config.bucket).remove([path]); throw rowError; }
    setAssets(current => ({ ...current, [type]: [data, ...(current[type] || [])] }));
    return data;
  }

  async function uploadVoice(event, gender) {
    const file = event.target.files?.[0]; event.target.value = '';
    if (!file) return;
    if (!/\.(mp3|wav)$/i.test(file.name) || file.size > 10 * 1024 * 1024) {
      setError('Sampel suara harus MP3/WAV dan maksimal 10 MB.'); return;
    }
    setBusy('voice'); setError(''); setNotice('');
    try {
      const safeName = file.name.normalize('NFKD').replace(/[^a-zA-Z0-9._-]+/g, '-');
      const path = userId + '/' + (gender === 'male' ? 'male-' : 'female-') + crypto.randomUUID() + '-' + safeName;
      const { error: uploadError } = await supabase.storage.from('produksi-kata-voice-samples').upload(path, file, { contentType: file.type || (file.name.endsWith('.wav') ? 'audio/wav' : 'audio/mpeg'), upsert: false });
      if (uploadError) throw uploadError;
      setNotice('Sampel suara berhasil disimpan.');
      await loadData();
    } catch (e) { setError('Gagal menyimpan sampel: ' + e.message); }
    finally { setBusy(''); }
  }

  async function submitProject(event) {
    event.preventDefault();
    if (!userId) { setError('Silakan masuk terlebih dahulu.'); return; }
    if (!quote.trim()) { setError('Isi kata bijak wajib diisi.'); return; }
    if (voice === 'laras-female-cloned' && !voiceSamples.female) { setError('Sampel kloning perempuan belum tersedia.'); return; }
    if (voice === 'laras-male-cloned' && !voiceSamples.male) { setError('Sampel kloning laki-laki belum tersedia.'); return; }
    setBusy('render'); setError(''); setNotice('');
    try {
      const projectTitle = title.trim() || quote.trim().split(/\s+/).slice(0, 2).join(' ').slice(0, 160);
      const category = classifyCategory(projectTitle + ' ' + quote);
      const settings = {
        editor_version: 1, canvas_ratio: ratio, workflow_type: 'kata_bijak', is_draft: false,
        narration_voice: voice, narration_style: narrationStyle, karaoke_mode: 'word',
        typing_speed_ms: typingSpeed, typing_effect_enabled: typingEffectEnabled, text_size: textSize, text_color: textColor, text_position: textPosition
      };
      const projectId = editingProjectId || crypto.randomUUID();
      const projectResult = editingProjectId
        ? await supabase.from('produksi_kata_projects').update({ title: projectTitle, quote_text: quote.trim(), category, aspect_ratio: ratio, status: 'queued', render_error: null, music_asset_id: musicId || null, background_asset_id: backgroundId || null, project_settings: settings, updated_at: new Date().toISOString() }).eq('id', editingProjectId).eq('user_id', userId).select('*').single()
        : await supabase.from('produksi_kata_projects').insert({ id: projectId, source_project_id: projectId, user_id: userId, source_user_id: userId, title: projectTitle, quote_text: quote.trim(), category, aspect_ratio: ratio, status: 'queued', music_asset_id: musicId || null, background_asset_id: backgroundId || null, project_settings: settings, source_record: { migrated: false, workflow_type: 'kata_bijak' } }).select('*').single();
      const project = projectResult.data;
      const projectError = projectResult.error;
      if (projectError) throw projectError;
      const renderJobId = crypto.randomUUID();
      const { data: job, error: jobError } = await supabase.from('produksi_kata_render_jobs').insert({
        id: renderJobId, source_job_id: renderJobId, user_id: userId,
        source_project_id: project.id, project_id: project.id, status: 'queued', progress: 0,
        source_record: { requested_from: 'kubangkata-produksi-kata' }
      }).select('id').single();
      if (jobError) throw jobError;
      const { data: dispatchData, error: dispatchError } = await supabase.functions.invoke('dispatch-produksi-kata', {
        body: { project_id: project.id, job_id: job.id }
      });
      if (dispatchError) {
        await supabase.from('produksi_kata_render_jobs').delete().eq('id', job.id).eq('user_id', userId);
        await supabase.from('produksi_kata_projects').update({ status: 'failed', render_error: dispatchError.message }).eq('id', project.id).eq('user_id', userId);
        throw dispatchError;
      }
      if (dispatchData?.error) throw new Error(dispatchData.error);
      setActiveRenderId(project.id);
      setRenderStates(current => ({ ...current, [project.id]: 'Sedang dibuat' }));
      setNotice(editingProjectId ? 'Perubahan tersimpan. Video sedang dirender ulang.' : 'Proyek masuk antrean. Mesin render sedang dipanggil.');
      setTitle(''); setQuote(''); setEditingProjectId('');
      await loadData();
    } catch (e) { setError('Gagal memulai produksi: ' + (e.message || 'Kesalahan tidak diketahui.')); }
    finally { setBusy(''); }
  }

  const playlistRows = projects.filter(project => {
    const settings = typeof project.project_settings === 'string' ? (() => { try { return JSON.parse(project.project_settings); } catch { return {}; } })() : (project.project_settings || {});
    const category = project.category || classifyCategory((project.title || '') + ' ' + (project.quote_text || ''));
    return settings.workflow_type === 'kata_bijak' && category === activePlaylist && String(project.quote_text || '').trim();
  });

  const visibleDraftRows = useMemo(() => {
    const term = draftSearch.trim().toLocaleLowerCase('id-ID');
    const filtered = term
      ? playlistRows.filter(project => [project.title, project.quote_text].some(value => String(value || '').toLocaleLowerCase('id-ID').includes(term)))
      : playlistRows;
    return [...filtered].sort((a, b) => {
      const aHasMusic = Boolean(a.music_asset_id);
      const bHasMusic = Boolean(b.music_asset_id);
      return Number(aHasMusic) - Number(bHasMusic);
    });
  }, [playlistRows, draftSearch]);

  const readyToCreateCount = projects.filter(project => {
    const settings = typeof project.project_settings === 'string' ? (() => { try { return JSON.parse(project.project_settings); } catch { return {}; } })() : (project.project_settings || {});
    return settings.workflow_type === 'kata_bijak' && settings.is_draft === true && Boolean(project.music_asset_id) &&
      String(project.quote_text || '').trim() && project.status !== 'completed';
  }).length;

  const exportRows = projects.filter(project => {
    const settings = typeof project.project_settings === 'string'
      ? (() => { try { return JSON.parse(project.project_settings); } catch { return {}; } })()
      : (project.project_settings || {});
    const category = project.category || classifyCategory((project.title || '') + ' ' + (project.quote_text || ''));
    return settings.workflow_type === 'kata_bijak' && category === activePlaylist && String(project.quote_text || '').trim();
  });

  async function deleteAllMusicReadyDrafts() {
    if (bulkDeleteBusy) return;
    const targets = projects.filter(project => {
      const settings = typeof project.project_settings === 'string' ? (() => { try { return JSON.parse(project.project_settings); } catch { return {}; } })() : (project.project_settings || {});
      return settings.workflow_type === 'kata_bijak' &&
        Boolean(project.music_asset_id) && String(project.quote_text || '').trim();
    });
    if (!targets.length) { setNotice('Tidak ada berkas bermusik untuk dihapus.'); return; }
    if (!window.confirm(`Hapus semua ${targets.length} berkas yang sudah memiliki musik latar? Semua berkas akan dihapus tanpa pengecualian status.`)) return;
    setBulkDeleteBusy(true); setError(''); setNotice('');
    let deleted = 0, failed = 0;
    try {
      for (const project of targets) {
        try {
          const { error: jobsError } = await supabase.from('produksi_kata_render_jobs').delete()
            .eq('project_id', project.id).eq('user_id', userId);
          if (jobsError) throw jobsError;
          const { error: deleteError } = await supabase.from('produksi_kata_projects').delete()
            .eq('id', project.id).eq('user_id', userId);
          if (deleteError) throw deleteError;
          deleted++;
        } catch (e) { failed++; }
      }
      await loadData();
      setNotice(failed ? `${deleted} berkas dihapus, ${failed} gagal.` : `Berhasil menghapus semua ${deleted} berkas.`);
    } catch (e) {
      setError(e.message || 'Gagal menghapus berkas.');
    } finally {
      setBulkDeleteBusy(false);
    }
  }

  async function createAllMusicReadyVideos() {
    if (activeRenderId || batchRenderIds.length || draftBusy) { setError('Tunggu proses yang sedang berjalan selesai.'); return; }
    setError(''); setNotice('');
    setDraftBusy('bulk-render');
    const updatedProjects = [];
    let insertedJobIds = [];
    try {
      const { data: activeJobs, error: activeJobError } = await supabase.from('produksi_kata_render_jobs')
        .select('project_id').eq('user_id', userId).in('status', ['queued', 'processing']);
      if (activeJobError) throw activeJobError;
      const activeIds = new Set((activeJobs || []).map(job => job.project_id));
      const ready = projects.filter(project => {
        const settings = typeof project.project_settings === 'string' ? (() => { try { return JSON.parse(project.project_settings); } catch { return {}; } })() : (project.project_settings || {});
        return settings.workflow_type === 'kata_bijak' && settings.is_draft === true &&
          Boolean(project.music_asset_id) && String(project.quote_text || '').trim() &&
          project.status !== 'completed' && !activeIds.has(project.id);
      });
      if (!ready.length) {
        setNotice('Tidak ada berkas baru yang siap dibuat. Pastikan berkas memiliki musik latar dan belum selesai atau sedang diproses.');
        return;
      }
      for (const project of ready) {
        const settings = typeof project.project_settings === 'string' ? (() => { try { return JSON.parse(project.project_settings); } catch { return {}; } })() : (project.project_settings || {});
        const voice = settings.narration_voice || 'id-ID-GadisNeural';
        if (voice !== 'none' && ['laras-cloned', 'laras-female-cloned'].includes(voice) && !voiceSamples.female) {
          throw new Error('Sampel kloning perempuan belum ditemukan. Upload sampel atau pilih suara bawaan sebelum membuat semua.');
        }
        if (voice === 'laras-male-cloned' && !voiceSamples.male) {
          throw new Error('Sampel kloning laki-laki belum ditemukan. Upload sampel atau pilih suara bawaan sebelum membuat semua.');
        }
      }
      const jobs = ready.map(project => ({
        id: crypto.randomUUID(), source_job_id: null, user_id: userId,
        source_project_id: project.id, project_id: project.id, status: 'queued', progress: 0,
        source_record: { requested_from: 'kubangkata-buat-semua' }
      }));
      jobs.forEach(job => { job.source_job_id = job.id; });
      const { error: insertError } = await supabase.from('produksi_kata_render_jobs').insert(jobs);
      if (insertError) throw insertError;
      insertedJobIds = jobs.map(job => job.id);
      for (const project of ready) {
        const settings = typeof project.project_settings === 'string' ? (() => { try { return JSON.parse(project.project_settings); } catch { return {}; } })() : (project.project_settings || {});
        const nextSettings = { ...settings, workflow_type: 'kata_bijak', is_draft: false, canvas_ratio: project.aspect_ratio || settings.canvas_ratio || '9:16', narration_voice: settings.narration_voice || 'id-ID-GadisNeural', narration_style: settings.narration_style || 'menasihati', karaoke_mode: 'word' };
        const { error: updateError } = await supabase.from('produksi_kata_projects').update({ project_settings: nextSettings, status: 'queued', render_error: null, updated_at: new Date().toISOString() }).eq('id', project.id).eq('user_id', userId);
        if (updateError) throw updateError;
        updatedProjects.push(project);
      }
      const { error: dispatchError } = await supabase.functions.invoke('dispatch-produksi-kata', {
        body: { project_id: ready[0].id, job_id: jobs[0].id }
      });
      if (dispatchError) throw dispatchError;
      setRenderStates(current => ({ ...current, ...Object.fromEntries(ready.map(project => [project.id, 'Dalam antrean'])) }));
      setBatchRenderIds(ready.map(project => project.id));
      setNotice(ready.length + ' video masuk antrean. Render akan berjalan satu per satu.');
      await loadData();
    } catch (e) {
      if (insertedJobIds.length) await supabase.from('produksi_kata_render_jobs').delete().in('id', insertedJobIds).eq('user_id', userId);
      for (const project of updatedProjects) {
        const settings = typeof project.project_settings === 'string' ? (() => { try { return JSON.parse(project.project_settings); } catch { return {}; } })() : (project.project_settings || {});
        await supabase.from('produksi_kata_projects').update({ project_settings: settings, status: project.status || 'draft' }).eq('id', project.id).eq('user_id', userId);
      }
      await loadData();
      setError('Gagal menyiapkan produksi massal: ' + (e.message || 'Kesalahan tidak diketahui.'));
    } finally {
      setDraftBusy('');
    }
  }

  async function applyMusicToSelected() {
    const ids = selectedMusicProjects.filter(id => playlistRows.some(project => project.id === id));
    if (!ids.length) { setNotice('Pilih minimal satu kata bijak terlebih dahulu.'); return; }
    if (!bulkMusicId) { setError('Pilih musik latar yang akan dipasang.'); return; }
    setDraftBusy('bulk-music'); setError(''); setNotice('');
    try {
      const { error: updateError } = await supabase.from('produksi_kata_projects')
        .update({ music_asset_id: bulkMusicId, updated_at: new Date().toISOString() })
        .in('id', ids).eq('user_id', userId);
      if (updateError) throw updateError;
      setProjects(current => current.map(project => ids.includes(project.id) ? { ...project, music_asset_id: bulkMusicId } : project));
      setSelectedMusicProjects([]);
      setNotice('Musik latar berhasil dipasang ke ' + ids.length + ' kata bijak.');
    } catch (e) { setError('Gagal memasang musik latar: ' + e.message); }
    finally { setDraftBusy(''); }
  }

  async function applyPlaylistToSelected() {
    const ids = selectedMusicProjects.filter(id => playlistRows.some(project => project.id === id));
    if (!ids.length) { setNotice('Pilih minimal satu kata bijak terlebih dahulu.'); return; }
    setDraftBusy('bulk-playlist'); setError(''); setNotice('');
    try {
      for (const id of ids) {
        const project = projects.find(item => item.id === id);
        const current = typeof project?.project_settings === 'string'
          ? (() => { try { return JSON.parse(project.project_settings); } catch { return {}; } })()
          : (project?.project_settings || {});
        const { error: updateError } = await supabase.from('produksi_kata_projects')
          .update({ project_settings: { ...current, playlist_override: bulkPlaylist }, category: bulkPlaylist, updated_at: new Date().toISOString() })
          .eq('id', id).eq('user_id', userId);
        if (updateError) throw updateError;
      }
      setProjects(current => current.map(project => ids.includes(project.id)
        ? { ...project, category: bulkPlaylist, project_settings: { ...(typeof project.project_settings === 'string' ? (() => { try { return JSON.parse(project.project_settings); } catch { return {}; } })() : (project.project_settings || {})), playlist_override: bulkPlaylist } }
        : project));
      setSelectedMusicProjects([]);
      setNotice(ids.length + ' kata bijak dipindahkan ke playlist ' + bulkPlaylist + '.');
    } catch (e) { setError('Gagal mengubah playlist: ' + e.message); }
    finally { setDraftBusy(''); }
  }

  async function applyRelatedVideoToSelected() {
    const ids = selectedMusicProjects.filter(id => playlistRows.some(project => project.id === id));
    if (!ids.length) { setNotice('Pilih minimal satu kata bijak terlebih dahulu.'); return; }
    const url = bulkRelatedVideoUrl.trim();
    if (url) {
      try {
        const parsed = new URL(url);
        const host = parsed.hostname.toLowerCase().replace(/^www\\./, '');
        if (!['youtube.com', 'm.youtube.com', 'youtu.be', 'youtube-nocookie.com'].includes(host) || !(parsed.protocol === 'https:' || parsed.protocol === 'http:')) {
          throw new Error();
        }
      } catch {
        setError('Masukkan link video YouTube yang valid (youtube.com atau youtu.be).');
        return;
      }
    } else {
      setError('Masukkan link Video Terkait terlebih dahulu.');
      return;
    }
    setDraftBusy('bulk-related-video'); setError(''); setNotice('');
    try {
      for (const id of ids) {
        const project = projects.find(item => item.id === id);
        const current = typeof project?.project_settings === 'string'
          ? (() => { try { return JSON.parse(project.project_settings); } catch { return {}; } })()
          : (project?.project_settings || {});
        const { error: updateError } = await supabase.from('produksi_kata_projects')
          .update({ project_settings: { ...current, related_video_url: url }, updated_at: new Date().toISOString() })
          .eq('id', id).eq('user_id', userId);
        if (updateError) throw updateError;
      }
      setProjects(current => current.map(project => ids.includes(project.id)
        ? { ...project, project_settings: { ...(typeof project.project_settings === 'string' ? (() => { try { return JSON.parse(project.project_settings); } catch { return {}; } })() : (project.project_settings || {})), related_video_url: url } }
        : project));
      setSelectedMusicProjects([]);
      setNotice('Link Video Terkait berhasil disimpan untuk ' + ids.length + ' berkas.');
    } catch (e) { setError('Gagal menyimpan Video Terkait: ' + e.message); }
    finally { setDraftBusy(''); }
  }

  function exportDraftsCsv() {
    if (!exportRows.length) {
      setNotice('Belum ada kata bijak di playlist ' + activePlaylist + ' untuk diekspor.');
      return;
    }
    const quoteCell = value => '"' + String(value ?? '').replace(/"/g, '""') + '"';
    const rows = [['Judul', 'Kata Bijak'], ...exportRows.map(item => [item.title || '', item.quote_text || ''])];
    const csv = '\uFEFF' + rows.map(row => row.map(quoteCell).join(',')).join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'kubangkata-' + activePlaylist.toLocaleLowerCase('id-ID') + '-kata-bijak.csv';
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    setNotice(exportRows.length + ' kata bijak dari playlist ' + activePlaylist + ' berhasil diekspor ke CSV.');
  }

  async function previewImportCsv(event) {
    const file = event.target.files?.[0]; event.target.value = '';
    if (!file) return;
    setError(''); setNotice(''); setImportRows([]); setImportFileName('');
    if (!/\.csv$/i.test(file.name) && file.type !== 'text/csv') { setError('Pilih file CSV.'); return; }
    if (file.size > 10 * 1024 * 1024) { setError('Ukuran CSV maksimal 10 MB.'); return; }
    try {
      const parsed = parseBerkasCsv(await file.text());
      const valid = parsed.filter(row => row.quote);
      if (!valid.length) throw new Error('Tidak ada baris dengan Kata Bijak yang terisi.');
      setImportRows(valid); setImportFileName(file.name);
      setNotice('CSV terbaca: ' + valid.length + ' baris siap ditambahkan.');
    } catch (e) { setError(e.message || 'Gagal membaca CSV.'); }
  }

  async function importDraftsCsv() {
    if (!importRows.length || importing) return;
    setImporting(true); setError(''); setNotice('');
    try {
      const values = importRows.map(row => {
        const projectId = crypto.randomUUID();
        return {
        id: projectId, source_project_id: projectId, user_id: userId, source_user_id: userId, title: row.title, quote_text: row.quote,
        category: classifyCategory((row.title || '') + ' ' + row.quote), aspect_ratio: '9:16', status: 'draft',
        background_asset_id: null, music_asset_id: null,
        project_settings: { editor_version: 1, canvas_ratio: '9:16', workflow_type: 'kata_bijak', is_draft: true, narration_voice: 'none', narration_style: draftNarrationStyle, karaoke_mode: 'word', typing_effect_enabled: false },
        source_record: { migrated: false, imported_from_csv: importFileName, source_line: row.line }
      }; });
      const insertedProjects = [];
      const batchSize = 40;
      for (let offset = 0; offset < values.length; offset += batchSize) {
        const batch = values.slice(offset, offset + batchSize);
        const { data, error: insertError } = await supabase.from('produksi_kata_projects').insert(batch).select('*');
        if (insertError) {
          if (insertedProjects.length) setProjects(current => [...insertedProjects, ...current]);
          const remainingRows = importRows.slice(offset);
          setImportRows(remainingRows);
          setError('Impor berhenti pada kelompok berikutnya: ' + insertError.message);
          setNotice(insertedProjects.length + ' berkas berhasil disimpan. ' + remainingRows.length + ' berkas tersisa dan belum dicoba lagi.');
          return;
        }
        insertedProjects.push(...(data || []));
      }
      setProjects(current => [...insertedProjects, ...current]);
      setNotice(insertedProjects.length + ' dari ' + values.length + ' berkas berhasil diimpor. Berkas lama tetap tidak berubah.');
      setImportRows([]); setImportFileName('');
    } catch (e) { setError('Impor CSV gagal: ' + e.message); }
    finally { setImporting(false); }
  }

  async function saveDraft(event) {
    event.preventDefault();
    if (!userId || !draftQuote.trim()) { setError('Kata Bijak wajib diisi.'); return; }
    setDraftBusy('save'); setError(''); setNotice('');
    let newBackground = null, newMusic = null;
    try {
      if (draftBackgroundFile) newBackground = await uploadAsset('background', draftBackgroundFile);
      if (draftMusicFile) newMusic = await uploadAsset('music', draftMusicFile);
      const values = {
        title: draftTitle.trim(),
        quote_text: draftQuote.trim(),
        category: classifyCategory((draftTitle || '') + ' ' + draftQuote),
        aspect_ratio: draftRatio,
        music_asset_id: newMusic?.id || draftMusicId || null,
        background_asset_id: newBackground?.id || draftBackgroundId || null,
        project_settings: {
          editor_version: 1, canvas_ratio: draftRatio, workflow_type: 'kata_bijak',
          is_draft: true, narration_voice: draftVoice,
          narration_style: draftNarrationStyle, karaoke_mode: 'word',
          typing_speed_ms: typingSpeed, typing_effect_enabled: typingEffectEnabled, text_size: textSize, text_color: textColor, text_position: textPosition
        },
        status: 'draft'
      };
      const result = draftEditingId
        ? await supabase.from('produksi_kata_projects').update(values).eq('id', draftEditingId).eq('user_id', userId).select('*').single()
        : await (() => { const projectId = crypto.randomUUID(); return supabase.from('produksi_kata_projects').insert({ ...values, id: projectId, source_project_id: projectId, user_id: userId, source_user_id: userId, source_record: { migrated: false, workflow_type: 'kata_bijak', is_draft: true } }).select('*').single(); })();
      if (result.error) throw result.error;
      setProjects(current => draftEditingId ? current.map(x => x.id === draftEditingId ? result.data : x) : [result.data, ...current]);
      setDraftTitle(''); setDraftQuote(''); setDraftRatio('9:16'); setDraftVoice('id-ID-GadisNeural'); setDraftNarrationStyle('menasihati');
      setDraftBackgroundId(''); setDraftMusicId(''); setDraftBackgroundFile(null); setDraftMusicFile(null); setDraftEditingId('');
      setNotice(draftEditingId ? 'Berkas berhasil diperbarui.' : 'Berkas berhasil disimpan. Baris kosong berikutnya siap diisi.');
    } catch (e) { setError('Gagal menyimpan berkas: ' + e.message); }
    finally { setDraftBusy(''); }
  }

  function editHistoryProject(project) {
    const settings = typeof project.project_settings === 'string' ? (() => { try { return JSON.parse(project.project_settings); } catch { return {}; } })() : (project.project_settings || {});
    setEditingProjectId(project.id);
    setTitle(project.title || ''); setQuote(project.quote_text || '');
    setRatio(project.aspect_ratio || settings.canvas_ratio || '9:16');
    setVoice(settings.narration_voice || 'laras-cloned');
    setNarrationStyle(settings.narration_style || 'menasihati');
    setTypingSpeed(Number(settings.typing_speed_ms || 55)); setTypingEffectEnabled(settings.typing_effect_enabled !== false); setTextSize(Number(settings.text_size || 80));
    setTextColor(settings.text_color || 'white'); setTextPosition(settings.text_position || 'center');
    setBackgroundId(project.background_asset_id || ''); setMusicId(project.music_asset_id || '');
    setTab('narasi'); setError(''); setNotice('Edit riwayat produksi. Simpan untuk merender ulang video dengan perubahan terbaru.');
    document.getElementById('produksi-kata')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function cancelHistoryEdit() {
    setEditingProjectId(''); setTitle(''); setQuote(''); setRatio('9:16'); setVoice('laras-cloned');
    setNarrationStyle('menasihati'); setTypingSpeed(55); setTypingEffectEnabled(true); setTextSize(80); setTextColor('white'); setTextPosition('center');
    setBackgroundId(''); setMusicId(''); setError(''); setNotice('Edit dibatalkan.');
  }

  function editDraft(project) {
    const settings = typeof project.project_settings === 'string' ? (() => { try { return JSON.parse(project.project_settings); } catch { return {}; } })() : (project.project_settings || {});
    setDraftEditingId(project.id); setActivePlaylist(project.category || PLAYLISTS[0]);
    setDraftTitle(project.title || ''); setDraftQuote(project.quote_text || '');
    setDraftRatio(project.aspect_ratio || settings.canvas_ratio || '9:16');
    setDraftVoice(settings.narration_voice || 'id-ID-GadisNeural');
    setDraftNarrationStyle(settings.narration_style || 'menasihati');
    setTypingSpeed(Number(settings.typing_speed_ms || 55)); setTextSize(Number(settings.text_size || 80));
    setTextColor(settings.text_color || 'white'); setTextPosition(settings.text_position || 'center');
    setDraftBackgroundId(project.background_asset_id || ''); setDraftMusicId(project.music_asset_id || '');
    setDraftBackgroundFile(null); setDraftMusicFile(null); setTab('berkas');
    document.getElementById('produksi-kata-berkas-form')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  async function createDraftVideo(project) {
    if (activeRenderId || batchRenderIds.length) { setError('Tunggu render yang sedang berjalan selesai.'); return; }
    const settings = typeof project.project_settings === 'string' ? (() => { try { return JSON.parse(project.project_settings); } catch { return {}; } })() : (project.project_settings || {});
    const chosenVoice = settings.narration_voice || 'id-ID-GadisNeural';
    if (chosenVoice !== 'none' && (chosenVoice === 'laras-cloned' || chosenVoice === 'laras-female-cloned') && !voiceSamples.female) {
      setError('Sampel kloning perempuan belum ditemukan. Upload sampel atau pilih suara bawaan.'); return;
    }
    if (chosenVoice !== 'none' && chosenVoice === 'laras-male-cloned' && !voiceSamples.male) {
      setError('Sampel kloning laki-laki belum ditemukan. Upload sampel atau pilih suara bawaan.'); return;
    }
    setDraftBusy(project.id); setError(''); setNotice('');
    let jobId = '';
    try {
      const nextSettings = { ...settings, workflow_type: 'kata_bijak', is_draft: false, canvas_ratio: project.aspect_ratio || '9:16', narration_voice: chosenVoice, narration_style: settings.narration_style || 'menasihati', karaoke_mode: 'word' };
      const { error: updateError } = await supabase.from('produksi_kata_projects').update({ project_settings: nextSettings, status: 'queued', render_error: null, updated_at: new Date().toISOString() }).eq('id', project.id).eq('user_id', userId);
      if (updateError) throw updateError;
      const renderJobId = crypto.randomUUID();
      const { data: job, error: jobError } = await supabase.from('produksi_kata_render_jobs').insert({
        id: renderJobId, source_job_id: renderJobId, user_id: userId,
        source_project_id: project.id, project_id: project.id, status: 'queued', progress: 0,
        source_record: { requested_from: 'kubangkata-berkas' }
      }).select('id').single();
      if (jobError) throw jobError;
      jobId = job.id;
      const { error: dispatchError } = await supabase.functions.invoke('dispatch-produksi-kata', { body: { project_id: project.id, job_id: job.id } });
      if (dispatchError) throw dispatchError;
      setActiveRenderId(project.id);
      setRenderStates(current => ({ ...current, [project.id]: 'Sedang dibuat' }));
      setNotice('Video untuk berkas ini mulai diproses. Berkas lain tidak ikut dibuat.');
      await loadData();
    } catch (e) {
      if (jobId) await supabase.from('produksi_kata_render_jobs').delete().eq('id', jobId).eq('user_id', userId);
      await supabase.from('produksi_kata_projects').update({ project_settings: { ...settings, workflow_type: 'kata_bijak', is_draft: true }, status: 'queued' }).eq('id', project.id).eq('user_id', userId);
      setError('Gagal memulai render: ' + e.message);
    } finally { setDraftBusy(''); }
  }

  useEffect(() => {
    const trackedIds = batchRenderIds.length ? batchRenderIds : (activeRenderId ? [activeRenderId] : []);
    if (!trackedIds.length) return undefined;
    let active = true;
    const poll = async () => {
      const { data: jobs, error: pollError } = await supabase.from('produksi_kata_render_jobs')
        .select('id,project_id,status,progress,error_message')
        .in('project_id', trackedIds).order('created_at', { ascending: false });
      if (!active || pollError) return;
      const latestByProject = new Map();
      (jobs || []).forEach(job => { if (!latestByProject.has(job.project_id)) latestByProject.set(job.project_id, job); });
      setRenderStates(current => {
        const next = { ...current };
        trackedIds.forEach(id => {
          const job = latestByProject.get(id);
          if (job) next[id] = job.status === 'completed' ? 'Selesai' : job.status === 'failed' ? 'Gagal' : 'Sedang dibuat · ' + Number(job.progress || 0) + '%';
        });
        return next;
      });
      if (batchRenderIds.length) {
        const allTerminal = trackedIds.every(id => {
          const job = latestByProject.get(id);
          return job && ['completed', 'failed'].includes(job.status);
        });
        if (allTerminal) {
          const completed = trackedIds.filter(id => latestByProject.get(id)?.status === 'completed').length;
          const failedIds = trackedIds.filter(id => latestByProject.get(id)?.status === 'failed');
          setBatchRenderIds([]); setActiveRenderId('');
          for (const id of failedIds) {
            const project = projects.find(item => item.id === id);
            const settings = typeof project?.project_settings === 'string' ? (() => { try { return JSON.parse(project.project_settings); } catch { return {}; } })() : (project?.project_settings || {});
            await supabase.from('produksi_kata_projects').update({ project_settings: { ...settings, is_draft: true }, status: 'draft' }).eq('id', id).eq('user_id', userId);
          }
          await loadData();
          if (failedIds.length) setError(failedIds.length + ' dari ' + trackedIds.length + ' video gagal dibuat. Berkas yang gagal dikembalikan ke DRAFT agar bisa dicoba lagi.');
          else setNotice('Selesai! Semua ' + completed + ' video tersimpan di Riwayat Kata Bijak.');
        }
      } else {
        const job = latestByProject.get(activeRenderId);
        if (job?.status === 'completed') {
          setActiveRenderId(''); setNotice('Selesai! Video tersimpan di Riwayat Kata Bijak.'); await loadData();
        } else if (job?.status === 'failed') {
          const project = projects.find(x => x.id === activeRenderId);
          const settings = typeof project?.project_settings === 'string' ? (() => { try { return JSON.parse(project.project_settings); } catch { return {}; } })() : (project?.project_settings || {});
          await supabase.from('produksi_kata_projects').update({ project_settings: { ...settings, is_draft: true }, status: 'draft' }).eq('id', activeRenderId).eq('user_id', userId);
          setActiveRenderId(''); setError(job.error_message || 'Render gagal. Berkas dapat dicoba kembali.'); await loadData();
        }
      }
    };
    poll();
    const timer = window.setInterval(poll, 4000);
    return () => { active = false; window.clearInterval(timer); };
  }, [activeRenderId, batchRenderIds, userId]);

  async function attachThumbnail(project, file) {
    if (!file) return;
    setBusy('thumbnail-' + project.id); setError(''); setNotice('');
    try {
      const asset = await uploadAsset('thumbnail', file);
      const { error: updateError } = await supabase.from('produksi_kata_projects').update({ thumbnail_asset_id: asset.id }).eq('id', project.id).eq('user_id', userId);
      if (updateError) throw updateError;
      setProjects(current => current.map(x => x.id === project.id ? { ...x, thumbnail_asset_id: asset.id } : x));
      setNotice('Thumbnail berhasil diunggah dan dipasang.');
    } catch (e) { setError('Gagal memasang thumbnail: ' + e.message); }
    finally { setBusy(''); }
  }

  function getProjectSettings(project) {
    if (typeof project?.project_settings === 'string') {
      try { return JSON.parse(project.project_settings); } catch { return {}; }
    }
    return project?.project_settings || {};
  }

  async function moveProjectToVideoOk(project) {
    const settings = getProjectSettings(project);
    if (project.status !== 'completed' || !project.output_bucket || !project.output_path) {
      throw new Error('Video harus selesai dirender dan file MP4 tersedia sebelum dipindahkan.');
    }
    if (String(project.quote_text || '').length > 1000) {
      throw new Error('Isi kata bijak melebihi batas 1.000 karakter pada Video OK.');
    }
    const { data: existing, error: lookupError } = await supabase.from('video_projects')
      .select('id')
      .eq('user_id', userId)
      .contains('project_settings', { produksi_kata_project_id: project.id })
      .maybeSingle();
    if (lookupError) throw lookupError;

    let targetId = existing?.id || null;
    if (targetId) {
      const { error: updateTargetError } = await supabase.from('video_projects')
        .update({ is_video_ok: true })
        .eq('id', targetId).eq('user_id', userId);
      if (updateTargetError) throw updateTargetError;
    } else {
      const ratio = project.aspect_ratio || settings.canvas_ratio || '9:16';
      const targetSettings = {
        ...settings,
        workflow_type: settings.workflow_type || 'kata_bijak',
        produksi_kata_project_id: project.id,
        source: 'produksi_kata'
      };
      const { data: inserted, error: insertError } = await supabase.from('video_projects').insert({
        user_id: userId,
        category: project.category || classifyCategory((project.title || '') + ' ' + (project.quote_text || '')),
        quote_text: project.quote_text || project.title || '',
        typing_speed_ms: Math.min(300, Math.max(18, Number(settings.typing_speed_ms || 55))),
        resolution: ratio === '16:9' ? '1920x1080' : '1080x1920',
        fps: 30,
        loop_mode: 'seamless_adaptive',
        status: 'completed',
        output_bucket: project.output_bucket,
        output_path: project.output_path,
        output_duration_seconds: project.output_duration_seconds || null,
        text_color: ['cyan', 'white', 'gold'].includes(settings.text_color) ? settings.text_color : 'white',
        text_position: ['upper', 'center', 'lower'].includes(settings.text_position) ? settings.text_position : 'center',
        text_size: Math.min(96, Math.max(42, Number(settings.text_size || 72))),
        is_video_ok: true,
        project_settings: targetSettings,
        youtube_review_hidden: false
      }).select('id').single();
      if (insertError) throw insertError;
      targetId = inserted.id;
    }

    const { error: sourceUpdateError } = await supabase.from('produksi_kata_projects')
      .update({
        project_settings: { ...settings, moved_to_video_ok: true, video_ok_project_id: targetId },
        updated_at: new Date().toISOString()
      })
      .eq('id', project.id).eq('user_id', userId);
    if (sourceUpdateError) throw sourceUpdateError;
    return targetId;
  }

  async function moveOneToVideoOk(project) {
    setBusy('move-' + project.id); setError(''); setNotice('');
    try {
      await moveProjectToVideoOk(project);
      setProjects(current => current.map(item => item.id === project.id
        ? { ...item, project_settings: { ...getProjectSettings(item), moved_to_video_ok: true } }
        : item));
      setNotice('Kata bijak berhasil dipindahkan ke Video OK. File MP4 asli tetap sama.');
    } catch (e) {
      setError('Gagal memindahkan kata bijak: ' + (e.message || 'Kesalahan tidak diketahui.'));
    } finally { setBusy(''); }
  }

  async function moveAllToVideoOk() {
    const ready = projects.filter(project => {
      const settings = getProjectSettings(project);
      return !settings.moved_to_video_ok && project.status === 'completed' && project.output_bucket && project.output_path;
    });
    if (!ready.length || bulkMoveBusy) return;
    setBulkMoveBusy(true); setError(''); setNotice('');
    let moved = 0, failed = 0;
    for (const project of ready) {
      try {
        await moveProjectToVideoOk(project);
        moved++;
        setProjects(current => current.map(item => item.id === project.id
          ? { ...item, project_settings: { ...getProjectSettings(item), moved_to_video_ok: true } }
          : item));
      } catch (e) {
        failed++;
        setError('Sebagian kata bijak gagal dipindahkan. ' + (e.message || 'Periksa kembali lalu coba lagi.'));
      }
    }
    setNotice(failed
      ? moved + ' kata bijak dipindahkan. ' + failed + ' gagal; data dan file aslinya tetap tersimpan.'
      : 'Selesai! ' + moved + ' kata bijak dipindahkan ke Video OK. File MP4 asli tetap sama.');
    setBulkMoveBusy(false);
  }

  async function deleteAllHistoryProjects() {
    const targets = projects.filter(project => !getProjectSettings(project).moved_to_video_ok);
    if (!targets.length || bulkDeleteBusy) return;
    if (!window.confirm(`Hapus semua ${targets.length} riwayat kata bijak? File hasil render terkait juga akan dihapus. Proyek yang sudah dipindahkan ke Video OK tetap aman.`)) return;
    setBulkDeleteBusy(true); setError(''); setNotice('');
    let deleted = 0, failed = 0;
    for (const project of targets) {
      try {
        if (project.output_bucket && project.output_path) {
          const { error: storageError } = await supabase.storage.from(project.output_bucket).remove([project.output_path]);
          if (storageError) throw storageError;
        }
        const { error: deleteError } = await supabase.from('produksi_kata_projects').delete().eq('id', project.id).eq('user_id', userId);
        if (deleteError) throw deleteError;
        deleted++;
      } catch (e) { failed++; }
    }
    await loadData();
    setNotice(failed ? `${deleted} riwayat dihapus, ${failed} gagal. Proyek di Video OK tetap aman.` : `Berhasil menghapus ${deleted} riwayat kata bijak. Proyek di Video OK tetap aman.`);
    setBulkDeleteBusy(false);
  }

  async function deleteProject(project) {
    if (!window.confirm('Hapus proyek ini? File hasil render yang terkait juga akan dihapus.')) return;
    setBusy(project.id); setError('');
    try {
      if (project.output_bucket && project.output_path) {
        const { error: storageError } = await supabase.storage.from(project.output_bucket).remove([project.output_path]);
        if (storageError) throw storageError;
      }
      const { error: deleteError } = await supabase.from('produksi_kata_projects').delete().eq('id', project.id).eq('user_id', userId);
      if (deleteError) throw deleteError;
      setProjects(current => current.filter(x => x.id !== project.id));
      setNotice('Proyek berhasil dihapus.');
    } catch (e) { setError('Gagal menghapus proyek: ' + e.message); }
    finally { setBusy(''); }
  }

  const filteredProjects = projects.filter(project => {
    const settings = getProjectSettings(project);
    if (settings.moved_to_video_ok) return false;
    const workflow = settings.workflow_type || 'kata_bijak';
    if (filter === 'narasi') return workflow === 'kata_bijak';
    if (filter === 'shorts') return workflow === 'kata_bijak_short';
    return true;
  });

  return <section className="content music-content produksi-kata-page" id="produksi-kata">
    <div className="music-heading">
      <div><div className="eyebrow">RUANG PRODUKSI NARASI</div><h1>Produksi <em>Kata.</em></h1><p>Kelola proyek, suara narasi, video latar, musik, dan hasil MP4.</p></div>
      <div className="pk-heading-actions"><button type="button" className={tab === 'narasi' ? 'pk-tab active' : 'pk-tab'} onClick={() => setTab('narasi')}>Buat Narasi</button><button type="button" className={tab === 'berkas' ? 'pk-tab active' : 'pk-tab'} onClick={() => setTab('berkas')}>Buat Berkas</button></div>
    </div>
    {!userId ? <div className="music-empty"><strong>Masuk untuk membuka Produksi Kata.</strong><p>Gunakan akun KUBANGKATA untuk mengakses proyek yang sudah dimigrasikan.</p></div> : <>
      {tab === 'narasi' && <div className="pk-layout">
        <form className="pk-panel pk-form" onSubmit={submitProject}>
          <div className="studio-section-title"><span>01 / TULISAN</span><strong>{editingProjectId ? 'Edit riwayat produksi' : 'Siapkan kata bijak'}</strong></div>
          <label className="studio-label">Judul<input value={title} onChange={e => setTitle(e.target.value)} maxLength={160} placeholder="Opsional — judul otomatis jika kosong" /></label>
          <label className="studio-label">Isi kata bijak<textarea value={quote} onChange={e => setQuote(e.target.value)} rows={5} maxLength={10000} placeholder="Tuliskan kalimat yang akan dibacakan..." required /></label>
          <div className="studio-category-hint">Playlist otomatis: <strong>{classifyCategory(title + ' ' + quote)}</strong></div>
          <div className="studio-section-title"><span>02 / FORMAT VIDEO</span><strong>Rasio layar</strong></div>
          <div className="pk-ratios"><button type="button" className={ratio === '9:16' ? 'selected' : ''} onClick={() => setRatio('9:16')}>9:16 <small>Vertikal · Shorts</small></button><button type="button" className={ratio === '16:9' ? 'selected' : ''} onClick={() => setRatio('16:9')}>16:9 <small>Horizontal · Maks. 3 menit</small></button></div>
          <p className="studio-footnote">Durasi mengikuti suara narasi. 9:16 maksimal 60 detik; 16:9 maksimal 3 menit.</p>
          <div className="studio-section-title"><span>03 / TAMPILAN TEKS</span><strong>Tulisan besar di video</strong></div>
          <label className="studio-label">Efek tulisan mengetik<select value={typingEffectEnabled ? "on" : "off"} onChange={e => setTypingEffectEnabled(e.target.value === "on")}><option value="on">ON — tulisan muncul bertahap</option><option value="off">OFF — tulisan langsung tampil</option></select></label>{typingEffectEnabled && <label className="studio-label">Kecepatan efek ketik: {typingSpeed} ms per huruf<input type="range" min="25" max="100" step="5" value={typingSpeed} onChange={e => setTypingSpeed(Number(e.target.value))} /></label>}
          <label className="studio-label">Ukuran teks: {textSize}px<input type="range" min="42" max="96" step="2" value={textSize} onChange={e => setTextSize(Number(e.target.value))} /></label>
          <div className="pk-berkas-grid">
            <label className="studio-label">Warna teks<select value={textColor} onChange={e => setTextColor(e.target.value)}><option value="white">Putih</option><option value="cyan">Biru toska</option><option value="gold">Emas</option></select></label>
            <label className="studio-label">Posisi teks<select value={textPosition} onChange={e => setTextPosition(e.target.value)}><option value="upper">Atas</option><option value="center">Tengah</option><option value="lower">Bawah</option></select></label>
          </div>
          <div className="studio-section-title"><span>04 / SUARA NARASI</span><strong>Pilih suara</strong></div>
          <div className="pk-voice-grid">
            <div><label className="studio-label">Sampel kloning perempuan<input type="file" accept=".mp3,.wav,audio/mpeg,audio/wav" disabled={busy === 'voice'} onChange={e => uploadVoice(e, 'female')} /></label><small>{voiceSamples.female?.name || 'Belum tersedia'}</small></div>
            <div><label className="studio-label">Sampel kloning laki-laki<input type="file" accept=".mp3,.wav,audio/mpeg,audio/wav" disabled={busy === 'voice'} onChange={e => uploadVoice(e, 'male')} /></label><small>{voiceSamples.male?.name || 'Belum tersedia'}</small></div>
          </div>
          <label className="studio-label">Karakter suara<select value={voice} onChange={e => setVoice(e.target.value)}>
            <option value="none">Tanpa suara narasi</option><option value="id-ID-GadisNeural">Perempuan — tenang dan lembut</option><option value="id-ID-ArdiNeural">Laki-laki — tenang dan tegas</option>
            <option value="laras-female-cloned" disabled={!voiceSamples.female}>Kloning suara perempuan</option><option value="laras-male-cloned" disabled={!voiceSamples.male}>Kloning suara laki-laki</option><option value="laras-cloned">Suara Kloning Saya</option>
          </select></label>
          <label className="studio-label">Gaya intonasi<select value={narrationStyle} onChange={e => setNarrationStyle(e.target.value)}>{NARRATION_STYLES.map(([value,label]) => <option key={value} value={value}>{label}</option>)}</select><small className="pk-help">Mengatur jeda dan penekanan penyampaian narasi.</small></label>
          <div className="studio-section-title"><span>05 / MEDIA (OPSIONAL)</span><strong>Video dan musik latar</strong></div>
          <label className="studio-label">Video latar<select value={backgroundId} onChange={e => setBackgroundId(e.target.value)}><option value="">Tanpa video latar — hitam polos</option>{projectAssets.background.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
          <label className="studio-label pk-upload-label">Upload video latar<input type="file" accept="video/*,.mp4,.webm,.mov,.m4v" onChange={async e => { const file = e.target.files?.[0]; e.target.value=''; if (!file) return; setBusy('asset'); setError(''); try { const item = await uploadAsset('background', file); setBackgroundId(item.id); setNotice('Video latar ditambahkan.'); } catch (x) { setError(x.message); } finally { setBusy(''); } }} /></label>
          <label className="studio-label">Musik latar<select value={musicId} onChange={e => setMusicId(e.target.value)}><option value="">Tanpa musik latar</option>{projectAssets.music.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
          <small className="pk-help">Gunakan musik 2–6 menit. Sistem otomatis memilih 18 detik terbaik sesuai isi kata bijak.</small>
          <label className="studio-label pk-upload-label">Upload musik latar<input type="file" accept="audio/*,.mp3,.wav,.m4a" onChange={async e => { const file=e.target.files?.[0]; e.target.value=''; if(!file)return; setBusy('asset'); setError(''); try { const item=await uploadAsset('music',file); setMusicId(item.id); setNotice('Musik latar ditambahkan.'); } catch(x) { setError(x.message); } finally { setBusy(''); } }} /></label>
          {error && <div className="music-message error">{error}</div>}{notice && <div className="music-message success">{notice}</div>}
          <button className="studio-render-button" type="submit" disabled={busy !== ''}>{busy === 'render' ? 'Menyiapkan render…' : editingProjectId ? 'SIMPAN & RENDER ULANG' : '▶ BUAT VIDEO KATA BIJAK'}</button>
          {editingProjectId && <button type="button" className="preview-button" onClick={cancelHistoryEdit}>Batal Edit</button>}
        </form>
        <aside className="pk-panel pk-summary"><div className="studio-section-title"><span>RINGKASAN PRODUKSI</span><strong>Pengaturan video</strong></div><div className="pk-summary-card"><span>RASIO</span><strong>{ratio}</strong></div><div className="pk-summary-card"><span>SUARA</span><strong>{voice === 'none' ? 'Tanpa suara narasi' : voice === 'laras-cloned' ? 'Suara Kloning Saya' : voice}</strong></div><div className="pk-summary-card"><span>GAYA INTONASI</span><strong>{NARRATION_STYLES.find(([value]) => value === narrationStyle)?.[1] || 'Menasehati'}</strong></div><div className="pk-summary-card"><span>VIDEO LATAR</span><strong>{projectAssets.background.find(x => x.id === backgroundId)?.name || 'Hitam polos'}</strong></div><div className="pk-summary-card"><span>MUSIK LATAR</span><strong>{projectAssets.music.find(x => x.id === musicId)?.name || 'Tanpa musik'}</strong></div></aside>
      </div>}
      {tab === 'berkas' && <div className="pk-berkas">
        <div className="pk-playlists">{playlistOptions.map(name => <button type="button" key={name} className={activePlaylist === name ? 'active' : ''} onClick={() => { setActivePlaylist(name); setSelectedMusicProjects([]); setDraftEditingId(''); setError(''); setNotice(''); }}>{name} <small>({projects.filter(p => { const settings = typeof p.project_settings === 'string' ? (() => { try { return JSON.parse(p.project_settings); } catch { return {}; } })() : (p.project_settings || {}); return settings.workflow_type === 'kata_bijak' && (p.category || classifyCategory((p.title || '') + ' ' + (p.quote_text || ''))) === name && String(p.quote_text || '').trim(); }).length})</small></button>)}</div>
        <div className="pk-panel pk-csv-tools"><div><strong>Kelola berkas dengan CSV</strong><small>Ekspor cadangan atau impor berkas baru tanpa menimpa data lama.</small></div><button type="button" onClick={exportDraftsCsv} disabled={!exportRows.length} title={exportRows.length ? 'Ekspor semua kata bijak pada playlist ini' : 'Belum ada kata bijak untuk diekspor'}>↓ Ekspor CSV</button><label>↑ Pilih CSV<input type="file" accept=".csv,text/csv" onChange={previewImportCsv} /></label></div>
        {importRows.length > 0 && <div className="pk-panel pk-import-preview"><strong>{importFileName}</strong><small>{importRows.length} baris valid siap ditambahkan.</small><div>{importRows.slice(0,6).map(row => <p key={row.line}>{row.line}. {row.title || '(Tanpa judul)'} — {row.quote.slice(0,100)}</p>)}</div><button type="button" onClick={importDraftsCsv} disabled={importing}>{importing ? 'Mengimpor…' : '＋ Tambahkan ' + importRows.length + ' Berkas Baru'}</button><button type="button" onClick={() => { setImportRows([]); setImportFileName(''); }}>Batal</button></div>}
        <form id="produksi-kata-berkas-form" className="pk-panel pk-form" onSubmit={saveDraft}>
          <div className="studio-section-title"><span>PLAYLIST OTOMATIS</span><strong>{classifyCategory((draftTitle || '') + ' ' + draftQuote)}</strong></div>
          <label className="studio-label">Judul<input value={draftTitle} onChange={e => setDraftTitle(e.target.value)} maxLength={160} placeholder="Masukkan judul... (opsional)" /></label>
          <label className="studio-label">Kata Bijak<textarea value={draftQuote} onChange={e => setDraftQuote(e.target.value)} rows={4} maxLength={10000} placeholder="Ketik atau tempel kata bijak di sini..." required /></label>
          <small className="pk-help">Musik latar harus berdurasi 2–6 menit. Sistem memilih cuplikan 18 detik yang paling sesuai dengan kata bijak.</small>
          <div className="pk-berkas-grid">
            <label className="studio-label">Video Latar<select value={draftBackgroundId} onChange={e => setDraftBackgroundId(e.target.value)}><option value="">Tanpa video latar</option>{projectAssets.background.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select><input type="file" accept="video/*,.mp4,.webm,.mov,.m4v" onChange={e => { const file=e.target.files?.[0]; e.target.value=''; if(file) setDraftBackgroundFile(file); }} /><small>{draftBackgroundFile?.name || 'Upload video latar opsional'}</small></label>
            <label className="studio-label">Musik Latar<select value={draftMusicId} onChange={e => setDraftMusicId(e.target.value)}><option value="">Tanpa musik latar</option>{projectAssets.music.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select><input type="file" accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg" onChange={e => { const file=e.target.files?.[0]; e.target.value=''; if(file) setDraftMusicFile(file); }} /><small>{draftMusicFile?.name || 'Upload musik opsional'}</small></label>
          </div>
          <div className="pk-berkas-grid">
            <label className="studio-label">Rasio layar<select value={draftRatio} onChange={e => setDraftRatio(e.target.value)}><option value="9:16">9:16 · Vertikal</option><option value="16:9">16:9 · Horizontal</option></select></label>
            <label className="studio-label">Suara narasi<select value={draftVoice} onChange={e => setDraftVoice(e.target.value)}><option value="none">Tanpa suara narasi</option><option value="id-ID-GadisNeural">Perempuan — Gadis Neural</option><option value="id-ID-ArdiNeural">Laki-laki — Ardi Neural</option><option value="laras-female-cloned" disabled={!voiceSamples.female}>Kloning perempuan</option><option value="laras-male-cloned" disabled={!voiceSamples.male}>Kloning laki-laki</option></select></label>
          </div>
          <div className="studio-section-title"><span>TAMPILAN TEKS</span><strong>Tulisan besar di video</strong></div>
          <label className="studio-label">Efek tulisan mengetik<select value={typingEffectEnabled ? "on" : "off"} onChange={e => setTypingEffectEnabled(e.target.value === "on")}><option value="on">ON — tulisan muncul bertahap</option><option value="off">OFF — tulisan langsung tampil</option></select></label>{typingEffectEnabled && <label className="studio-label">Kecepatan efek ketik: {typingSpeed} ms per huruf<input type="range" min="25" max="100" step="5" value={typingSpeed} onChange={e => setTypingSpeed(Number(e.target.value))} /></label>}
          <label className="studio-label">Ukuran teks: {textSize}px<input type="range" min="42" max="96" step="2" value={textSize} onChange={e => setTextSize(Number(e.target.value))} /></label>
          <div className="pk-berkas-grid">
            <label className="studio-label">Warna teks<select value={textColor} onChange={e => setTextColor(e.target.value)}><option value="white">Putih</option><option value="cyan">Biru toska</option><option value="gold">Emas</option></select></label>
            <label className="studio-label">Posisi teks<select value={textPosition} onChange={e => setTextPosition(e.target.value)}><option value="upper">Atas</option><option value="center">Tengah</option><option value="lower">Bawah</option></select></label>
          </div>
          <label className="studio-label">Gaya intonasi<select value={draftNarrationStyle} onChange={e => setDraftNarrationStyle(e.target.value)}>{NARRATION_STYLES.map(([value,label]) => <option key={value} value={value}>{label}</option>)}</select><small className="pk-help">Pilihan ini disimpan bersama berkas dan digunakan saat tombol Buat dijalankan.</small></label>
          {error && <div className="music-message error">{error}</div>}{notice && <div className="music-message success">{notice}</div>}
          <button className="studio-render-button" type="submit" disabled={draftBusy !== ''}>{draftBusy === 'save' ? 'Menyimpan...' : draftEditingId ? 'SIMPAN PERUBAHAN' : '＋ SIMPAN'}</button>
          {draftEditingId && <button type="button" className="preview-button" onClick={() => { setDraftEditingId(''); setDraftTitle(''); setDraftQuote(''); setDraftBackgroundId(''); setDraftMusicId(''); setDraftBackgroundFile(null); setDraftMusicFile(null); }}>Batal Edit</button>}
        </form>
        <div className="pk-panel pk-history"><div className="pk-history-head"><div><div className="eyebrow">DAFTAR MATERI</div><h2>Checklist Musik Latar</h2></div><span>{playlistRows.length} kata bijak</span></div>
        <div className="pk-music-check-summary"><span><i className="pk-dot missing"/>Belum ada musik: <strong>{playlistRows.filter(p => !p.music_asset_id).length}</strong></span><span><i className="pk-dot has-music"/>Sudah ada musik: <strong>{playlistRows.filter(p => Boolean(p.music_asset_id)).length}</strong></span><span><i className="pk-dot processed"/>Video selesai: <strong>{playlistRows.filter(p => p.status === 'completed').length}</strong></span></div>
        <div className="pk-music-bulk"><label className="studio-label">Musik latar untuk {selectedMusicProjects.length} pilihan<select value={bulkMusicId} onChange={e => setBulkMusicId(e.target.value)}><option value="">Pilih musik latar…</option>{projectAssets.music.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label><button type="button" onClick={applyMusicToSelected} disabled={!selectedMusicProjects.length || !bulkMusicId || draftBusy !== ''}>{draftBusy === 'bulk-music' ? 'Memasang…' : 'Pasang ke pilihan'}</button><button type="button" className="pk-clear-selection" onClick={() => setSelectedMusicProjects([])} disabled={!selectedMusicProjects.length}>Batal pilih</button></div>
          <div className="pk-music-bulk pk-playlist-bulk"><label className="studio-label">Playlist untuk {selectedMusicProjects.length} pilihan<select value={bulkPlaylist} onChange={e => setBulkPlaylist(e.target.value)}>{PLAYLISTS.map(name => <option key={name} value={name}>{name}</option>)}</select></label><button type="button" onClick={applyPlaylistToSelected} disabled={!selectedMusicProjects.length || draftBusy !== ''}>{draftBusy === 'bulk-playlist' ? 'Memindahkan…' : 'Pindahkan ke playlist'}</button></div>
          <div className="pk-music-bulk pk-related-video-bulk"><label className="studio-label">Video Terkait untuk {selectedMusicProjects.length} pilihan<input type="url" value={bulkRelatedVideoUrl} onChange={e => setBulkRelatedVideoUrl(e.target.value)} placeholder="Tempel link YouTube di sini…" /></label><button type="button" onClick={applyRelatedVideoToSelected} disabled={!selectedMusicProjects.length || !bulkRelatedVideoUrl.trim() || draftBusy !== ''}>{draftBusy === 'bulk-related-video' ? 'Menyimpan…' : 'Terapkan ke pilihan'}</button></div>
          <div className="pk-create-all-row"><div><strong>Buat semua berkas yang sudah ada musik latar</strong><small>{readyToCreateCount} berkas siap diproses dari seluruh playlist. Render berjalan satu per satu.</small></div><div className="pk-project-actions"><button type="button" className="danger" onClick={deleteAllMusicReadyDrafts} disabled={bulkDeleteBusy}>{bulkDeleteBusy ? 'Menghapus…' : 'Hapus Semua'}</button><button type="button" onClick={() => setSelectedMusicProjects(current => playlistRows.length && playlistRows.every(project => current.includes(project.id)) ? current.filter(id => !playlistRows.some(project => project.id === id)) : [...new Set([...current, ...playlistRows.map(project => project.id)])])} disabled={!playlistRows.length || draftBusy !== ''}>{playlistRows.length && playlistRows.every(project => selectedMusicProjects.includes(project.id)) ? 'Batal Pilih Semua' : 'Pilih Semua'}</button><button type="button" onClick={createAllMusicReadyVideos} disabled={!readyToCreateCount || draftBusy !== '' || Boolean(activeRenderId) || batchRenderIds.length > 0}>{draftBusy === 'bulk-render' ? 'Menyiapkan…' : batchRenderIds.length ? 'Sedang memproses…' : '▶ BUAT SEMUA'}</button></div></div>
        <label className="pk-search-field"><span className="sr-only">Cari materi</span><span aria-hidden="true">⌕</span><input type="search" value={draftSearch} onChange={e => setDraftSearch(e.target.value)} placeholder="Cari judul atau isi kata bijak..." aria-label="Cari di daftar materi" /></label>
          {playlistRows.length === 0 ? <div className="music-empty">Belum ada materi di playlist ini. Isi formulir di atas untuk menambahkan materi.</div> : visibleDraftRows.length === 0 ? <div className="music-empty">Materi yang cocok dengan “{draftSearch}” tidak ditemukan.</div> : <div className="pk-project-list">{visibleDraftRows.map((project,index) => <article className="pk-project-row" key={project.id}>
            <label className="pk-music-check"><input type="checkbox" checked={selectedMusicProjects.includes(project.id)} onChange={e => setSelectedMusicProjects(current => e.target.checked ? [...new Set([...current, project.id])] : current.filter(id => id !== project.id))} aria-label={'Pilih ' + (project.title || 'kata bijak') + ' untuk musik latar'} /><span>{String(index+1).padStart(2,'0')}</span></label><div className="pk-project-copy"><strong>{project.title || 'Tanpa judul'}</strong><span>{project.category || classifyCategory((project.title || '') + ' ' + (project.quote_text || ''))} · {project.project_settings?.is_draft === false ? 'Narasi' : 'Berkas'} · {project.aspect_ratio || '9:16'} · {formatDate(project.created_at)}</span><small>{project.quote_text}</small><small>Video: {projectAssets.background.find(x => x.id === project.background_asset_id)?.name || 'Tanpa video'} · Musik: {projectAssets.music.find(x => x.id === project.music_asset_id)?.name || 'Tanpa musik'}</small><span className="pk-music-statuses"><i className={'pk-music-pill ' + (project.music_asset_id ? 'has-music' : 'missing')}>{project.music_asset_id ? '✓ Sudah ada musik latar' : '○ Belum ada musik latar'}</i><i className={'pk-music-pill ' + (project.project_settings?.related_video_url ? 'has-music' : 'missing')}>{project.project_settings?.related_video_url ? '✓ Sudah ada link video terkait' : '○ Belum ada link video terkait'}</i>{project.status === 'completed' && <i className="pk-music-pill processed">✓ Video selesai</i>}</span></div>
            <div className="pk-project-actions"><button type="button" onClick={() => editDraft(project)}>Edit</button><label className="pk-upload-action">Thumbnail<input type="file" accept="image/png,image/jpeg,image/webp" onChange={e => { const file=e.target.files?.[0]; e.target.value=''; attachThumbnail(project,file); }} /></label><button type="button" className="danger" disabled={draftBusy === project.id} onClick={() => deleteProject(project)}>Hapus</button>{project.project_settings?.is_draft !== false && <button type="button" disabled={Boolean(activeRenderId) || draftBusy !== '' || renderStates[project.id] === 'Selesai'} onClick={() => createDraftVideo(project)}>{renderStates[project.id] === 'Selesai' ? '✓ Selesai' : activeRenderId === project.id ? 'Memproses…' : '▶ Buat'}</button>}</div>
          </article>)}<div className="pk-empty-row">＋ Baris kosong — isi materi baru pada formulir di atas</div></div>}
        </div>
      </div>}
      <div className="pk-panel pk-history">
        <div className="pk-history-head"><div><div className="eyebrow">ARSIP PRODUKSI</div><h2>Riwayat Kata Bijak</h2></div><div className="pk-project-actions"><button type="button" className="history-refresh-button danger" onClick={deleteAllHistoryProjects} disabled={loading || bulkMoveBusy || bulkDeleteBusy || !projects.some(project => !getProjectSettings(project).moved_to_video_ok)}>{bulkDeleteBusy ? 'Menghapus semua…' : 'Hapus Semua'}</button><button className="history-refresh-button" onClick={loadData} disabled={loading || bulkMoveBusy || bulkDeleteBusy}>Muat ulang</button></div></div>
        <div className="pk-history-bulk-move">
          <button type="button" className="history-refresh-button" onClick={moveAllToVideoOk} disabled={bulkMoveBusy || loading || !projects.some(project => { const settings = getProjectSettings(project); return !settings.moved_to_video_ok && project.status === 'completed' && project.output_bucket && project.output_path; })}>
            {bulkMoveBusy ? 'Memindahkan semua…' : 'Pindahkan Semua ke Video OK'}
          </button>
        </div>
        {error && <div className="music-message error">{error}</div>}
        {notice && <div className="music-message success">{notice}</div>}
        <div className="history-category-tabs">{[['semua','Semua'],['narasi','Narasi'],['shorts','Shorts']].map(([key,label]) => <button key={key} className={filter === key ? 'active' : ''} onClick={() => setFilter(key)}>{label}</button>)}</div>
        {loading ? <div className="music-empty">Memuat proyek…</div> : filteredProjects.length === 0 ? <div className="music-empty">Belum ada proyek pada kategori ini.</div> : <div className="pk-project-list">{filteredProjects.map(project => <article className="pk-project-row" key={project.id}>
          <div className="pk-project-icon">♫</div><div className="pk-project-copy"><strong>{project.title || project.quote_text || 'Tanpa judul'}</strong><span>{project.category || 'Tanpa playlist'} · {project.aspect_ratio || '9:16'} · {formatDate(project.created_at)}</span><small>{project.quote_text || 'Proyek Shorts / berkas lama'}</small>{project.render_error && <small className="pk-error-text">{project.render_error}</small>}</div>
          <span className={'pk-status ' + (project.status === 'completed' ? 'done' : '')}>{String(project.status || 'draft').toUpperCase()}</span>
          <div className="pk-project-actions"><button type="button" disabled={Boolean(activeRenderId) || busy !== ''} onClick={() => editHistoryProject(project)}>Edit</button>{project.output_path && project.output_bucket && <button type="button" onClick={async () => { const { data, error: e } = await supabase.storage.from(project.output_bucket).createSignedUrl(project.output_path, 3600); if (e) setError(e.message); else window.open(data.signedUrl, '_blank', 'noopener'); }}>Tonton / Unduh</button>}<label className="pk-upload-action">Upload Thumbnail<input type="file" accept="image/png,image/jpeg,image/webp" onChange={e => { const file=e.target.files?.[0]; e.target.value=''; attachThumbnail(project,file); }} /></label><button type="button" onClick={() => setSelectedProject(project)}>Detail</button>{project.status === 'completed' && project.output_bucket && project.output_path && <button type="button" disabled={busy !== '' || bulkMoveBusy} onClick={() => moveOneToVideoOk(project)}>{busy === 'move-' + project.id ? 'Memindahkan…' : 'Pindahkan'}</button>}<button type="button" className="danger" disabled={busy === project.id} onClick={() => deleteProject(project)}>Hapus</button></div>
        </article>)}</div>}
      </div>
      {selectedProject && <div className="pk-modal-backdrop" onClick={() => setSelectedProject(null)}><div className="pk-modal" onClick={e => e.stopPropagation()}><button className="pk-modal-close" onClick={() => setSelectedProject(null)}>×</button><h2>{selectedProject.title || 'Detail Proyek'}</h2><p>{selectedProject.quote_text}</p><dl><dt>Status</dt><dd>{selectedProject.status}</dd><dt>Playlist</dt><dd>{selectedProject.category || '—'}</dd><dt>Rasio</dt><dd>{selectedProject.aspect_ratio || '—'}</dd><dt>Suara</dt><dd>{selectedProject.project_settings?.narration_voice || '—'}</dd><dt>Dibuat</dt><dd>{formatDate(selectedProject.created_at)}</dd></dl></div></div>}
    </>}
  </section>;
}