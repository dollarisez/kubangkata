import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  AudioLines, Clapperboard, Download, FileAudio, FileVideo, Film, FolderOpen,
  Gauge, LayoutDashboard, Music2, Play, Plus, Settings2, Sparkles, Upload,
  Video, WandSparkles, X, CheckCircle2, AlertCircle, Type, Clock3, FolderInput, Pencil, Trash2
} from 'lucide-react';
import './styles.css';
import { supabase } from './lib/supabase';
import AuthDialog from './AuthDialog.jsx';

const CATEGORIES = ['Kehidupan', 'Renungan', 'Motivasi'];
const SAMPLE_QUOTE = 'Jangan terlalu sibuk mengejar dunia, sampai lupa kalau cicilan juga mengejar kita.';

function readEditorPreference(key, fallback) {
  try {
    const value = window.localStorage.getItem(`kubangkata:${key}`);
    return value === null ? fallback : value;
  } catch { return fallback; }
}

function formatTime(seconds) {
  if (!Number.isFinite(seconds)) return '—';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

function App() {
  const [activeNav, setActiveNav] = useState('Dashboard');
  const [historyCategory, setHistoryCategory] = useState('Semua');
  const [session, setSession] = useState(null);
  const [authOpen, setAuthOpen] = useState(false);
  const [authNotice, setAuthNotice] = useState('');
  const [renderHistory, setRenderHistory] = useState([]);
  const [dashboardRows, setDashboardRows] = useState([]);
  const [dashboardUsageLogs, setDashboardUsageLogs] = useState([]);
  const [dashboardLoading, setDashboardLoading] = useState(false);
  const [dashboardError, setDashboardError] = useState('');
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState('');
  const [historyRefresh, setHistoryRefresh] = useState(0);
  const [thumbnailBusy, setThumbnailBusy] = useState('');
  const [thumbnailNotice, setThumbnailNotice] = useState('');
  const [projectActionBusy, setProjectActionBusy] = useState('');
  const [thumbnailUploadProject, setThumbnailUploadProject] = useState(null);
  const [renderSubmitting, setRenderSubmitting] = useState(false);
  const [renderSubmission, setRenderSubmission] = useState(null);
  const [renderStatus, setRenderStatus] = useState('queued');
  const [renderProgress, setRenderProgress] = useState(0);
  const [renderError, setRenderError] = useState('');
  const [renderDownloadUrl, setRenderDownloadUrl] = useState('');
  const [category, setCategory] = useState('Kehidupan');
  const [quote, setQuote] = useState(SAMPLE_QUOTE);
  const [typingSpeed, setTypingSpeed] = useState(() => Math.max(25, Math.min(100, Number(readEditorPreference('typingSpeed', 55)) || 55)));
  const [textSize, setTextSize] = useState(() => Math.max(42, Math.min(96, Number(readEditorPreference('textSize', 72)) || 72)));
  const [textColor, setTextColor] = useState(() => ['cyan','white','gold'].includes(readEditorPreference('textColor','cyan')) ? readEditorPreference('textColor','cyan') : 'cyan');
  const [textPosition, setTextPosition] = useState(() => ['upper','center','lower'].includes(readEditorPreference('textPosition','center')) ? readEditorPreference('textPosition','center') : 'center');
  const [videoFile, setVideoFile] = useState(null);
  const [audioFile, setAudioFile] = useState(null);
  const [videoUrl, setVideoUrl] = useState('');
  const [audioUrl, setAudioUrl] = useState('');
  const [videoDuration, setVideoDuration] = useState(null);
  const [audioDuration, setAudioDuration] = useState(null);
  const [typed, setTyped] = useState('');
  const [playing, setPlaying] = useState(false);
  const [notice, setNotice] = useState('');
  const [videoError, setVideoError] = useState('');
  const [audioError, setAudioError] = useState('');
  const videoRef = useRef(null);
  const audioRef = useRef(null);
  const videoInputRef = useRef(null);
  const audioInputRef = useRef(null);
  const thumbnailInputRef = useRef(null);

  useEffect(() => {
    try {
      window.localStorage.setItem('kubangkata:typingSpeed', String(typingSpeed));
      window.localStorage.setItem('kubangkata:textSize', String(textSize));
      window.localStorage.setItem('kubangkata:textColor', textColor);
      window.localStorage.setItem('kubangkata:textPosition', textPosition);
    } catch {
      // Editor preferences remain usable even when browser storage is unavailable.
    }
  }, [typingSpeed, textSize, textColor, textPosition]);

  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => setSession(nextSession));
    return () => listener.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!renderSubmission?.projectId || !session?.user?.id || !supabase) return undefined;
    let active = true;
    let terminal = false;
    let timer;
    const refreshRenderStatus = async () => {
      if (terminal) return;
      const [{ data: project, error: projectError }, { data: job, error: jobError }] = await Promise.all([
        supabase.from('video_projects')
          .select('status, output_bucket, output_path, output_duration_seconds, render_error')
          .eq('id', renderSubmission.projectId).maybeSingle(),
        supabase.from('render_jobs')
          .select('status, progress, error_message')
          .eq('project_id', renderSubmission.projectId)
          .order('created_at', { ascending: false }).limit(1).maybeSingle()
      ]);
      if (!active) return;
      if (projectError || jobError) {
        setRenderError((projectError || jobError).message);
        return;
      }
      const status = job?.status === 'processing' ? 'rendering' : (project?.status || job?.status || 'queued');
      setRenderStatus(status);
      setRenderProgress(Number(job?.progress || 0));
      if (status === 'failed') {
        terminal = true;
        window.clearInterval(timer);
        setRenderError(project?.render_error || job?.error_message || 'Render gagal. Periksa log worker.');
        return;
      }
      if (status === 'completed' && project?.output_bucket && project?.output_path) {
        const { data, error } = await supabase.storage.from(project.output_bucket)
          .createSignedUrl(project.output_path, 60 * 60);
        if (!active) return;
        terminal = true;
        window.clearInterval(timer);
        if (error) setRenderError('Video selesai, tetapi tautan unduhan gagal dibuat: ' + error.message);
        else setRenderDownloadUrl(data.signedUrl);
        setHistoryRefresh(value => value + 1);
      }
    };
    refreshRenderStatus();
    timer = window.setInterval(refreshRenderStatus, 4000);
    return () => { active = false; window.clearInterval(timer); };
  }, [renderSubmission?.projectId, session?.user?.id]);

  useEffect(() => {
    let active = true;
    const loadRenderHistory = async () => {
      if (!session?.user?.id || !supabase) {
        setRenderHistory([]);
        return;
      }
      setHistoryLoading(true);
      setHistoryError('');
      const { data, error } = await supabase.from('video_projects')
        .select('id, category, quote_text, status, output_bucket, output_path, output_duration_seconds, created_at, render_error, thumbnail_path, thumbnail_usage, thumbnail_cost_usd, thumbnail_generated_at, is_video_ok')
        .eq('user_id', session.user.id)
        .order('created_at', { ascending: false })
        .limit(20);
      if (!active) return;
      if (error) {
        setHistoryError('Gagal memuat hasil video: ' + error.message);
        setRenderHistory([]);
        setHistoryLoading(false);
        return;
      }
      const projects = await Promise.all((data || []).map(async project => {
        if (project.status !== 'completed' || !project.output_bucket || !project.output_path) return { ...project, signedUrl: '', thumbnailUrl: '' };
        const { data: signed, error: signedError } = await supabase.storage
          .from(project.output_bucket).createSignedUrl(project.output_path, 60 * 60);
        const { data: thumb } = project.thumbnail_path ? await supabase.storage.from('youtube-thumbnails').createSignedUrl(project.thumbnail_path, 60 * 60) : { data: null };
        const { data: thumbDownload } = project.thumbnail_path ? await supabase.storage.from('youtube-thumbnails').createSignedUrl(project.thumbnail_path, 60 * 60, { download: 'kubangkata-thumbnail.png' }) : { data: null };
        return { ...project, signedUrl: signedError ? '' : signed?.signedUrl || '', thumbnailUrl: thumb?.signedUrl || '', thumbnailDownloadUrl: thumbDownload?.signedUrl || '', linkError: signedError?.message || '' };
      }));
      if (active) {
        setRenderHistory(projects);
        setHistoryLoading(false);
      }
    };
    loadRenderHistory();
    return () => { active = false; };
  }, [session?.user?.id, renderSubmission?.projectId, historyRefresh]);

  useEffect(() => {
    let active = true;
    const loadDashboard = async () => {
      if (!session?.user?.id || !supabase) {
        setDashboardRows([]);
        setDashboardUsageLogs([]);
        setDashboardLoading(false);
        return;
      }
      setDashboardLoading(true);
      setDashboardError('');
      try {
        const allRows = [];
        const pageSize = 1000;
        for (let offset = 0; ; offset += pageSize) {
          const { data, error } = await supabase.from('video_projects')
            .select('id, category, quote_text, status, created_at, is_video_ok, thumbnail_path, thumbnail_usage, thumbnail_cost_usd, thumbnail_generated_at')
            .eq('user_id', session.user.id)
            .order('created_at', { ascending: false })
            .range(offset, offset + pageSize - 1);
          if (error) throw error;
          allRows.push(...(data || []));
          if (!data || data.length < pageSize) break;
        }
        const usageRows = [];
        for (let offset = 0; ; offset += pageSize) {
          const { data, error } = await supabase.from('thumbnail_usage_logs')
            .select('id, total_tokens, text_total_tokens, image_total_tokens, estimated_cost_usd, created_at')
            .eq('user_id', session.user.id)
            .order('created_at', { ascending: false })
            .range(offset, offset + pageSize - 1);
          if (error) throw error;
          usageRows.push(...(data || []));
          if (!data || data.length < pageSize) break;
        }
        if (active) {
          setDashboardRows(allRows);
          setDashboardUsageLogs(usageRows);
        }
      } catch (error) {
        if (active) {
          setDashboardError('Gagal memuat ringkasan dashboard: ' + (error.message || 'Kesalahan tidak diketahui.'));
          setDashboardRows([]);
          setDashboardUsageLogs([]);
        }
      } finally {
        if (active) setDashboardLoading(false);
      }
    };
    loadDashboard();
    return () => { active = false; };
  }, [session?.user?.id, historyRefresh, renderSubmission?.projectId]);

  const moveProject = async (project, toVideoOk) => {
    if (!session?.user?.id || !supabase) return;
    setProjectActionBusy(project.id);
    setThumbnailNotice('');
    try {
      const { data, error } = await supabase.from('video_projects').update({ is_video_ok: toVideoOk }).eq('id', project.id).eq('user_id', session.user.id).select('id').maybeSingle();
      if (error || !data) throw new Error(error?.message || 'Video tidak dapat dipindahkan.');
      setThumbnailNotice(toVideoOk ? 'Video dipindahkan ke Video OK.' : 'Video dikembalikan ke Hasil Video.');
      setHistoryRefresh(value => value + 1);
    } catch (error) { setThumbnailNotice('Gagal memindahkan video: ' + (error.message || 'Kesalahan tidak diketahui.')); }
    finally { setProjectActionBusy(''); }
  };

  const moveProjectCategory = async (project, nextCategory) => {
    if (!session?.user?.id || !supabase || !['Motivasi', 'Renungan', 'Kehidupan'].includes(nextCategory)) return;
    if (project.category === nextCategory) {
      setThumbnailNotice('Video ini sudah berada di kategori ' + nextCategory + '.');
      return;
    }
    setProjectActionBusy(project.id);
    setThumbnailNotice('');
    try {
      const { data, error } = await supabase.from('video_projects')
        .update({ category: nextCategory })
        .eq('id', project.id)
        .eq('user_id', session.user.id)
        .select('id')
        .maybeSingle();
      if (error || !data) throw new Error(error?.message || 'Kategori video tidak dapat dipindahkan.');
      setThumbnailNotice('Video berhasil dipindahkan ke kategori ' + nextCategory + '.');
      setHistoryRefresh(value => value + 1);
    } catch (error) {
      setThumbnailNotice('Gagal memindahkan kategori: ' + (error.message || 'Kesalahan tidak diketahui.'));
    } finally {
      setProjectActionBusy('');
    }
  };

  const editProject = async (project) => {
    if (!session?.user?.id || !supabase) return;
    const nextQuote = window.prompt('Edit kata-kata video:', project.quote_text || '');
    if (nextQuote === null) return;
    const cleanQuote = nextQuote.trim();
    if (!cleanQuote || cleanQuote.length > 1000) { setThumbnailNotice('Kata-kata harus berisi 1–1000 karakter.'); return; }
    const nextCategory = window.prompt('Kategori (Kehidupan / Renungan / Motivasi):', project.category || 'Kehidupan');
    if (nextCategory === null) return;
    const cleanCategory = nextCategory.trim();
    if (!['Kehidupan', 'Renungan', 'Motivasi'].includes(cleanCategory)) { setThumbnailNotice('Kategori tidak valid.'); return; }
    setProjectActionBusy(project.id);
    setThumbnailNotice('');
    try {
      const { data, error } = await supabase.from('video_projects').update({ quote_text: cleanQuote, category: cleanCategory, status: 'queued', render_error: null }).eq('id', project.id).eq('user_id', session.user.id).select('id').maybeSingle();
      if (error || !data) throw new Error(error?.message || 'Video tidak dapat diedit.');
      const { data: job, error: jobError } = await supabase.from('render_jobs').insert({ project_id: project.id, user_id: session.user.id, status: 'queued', progress: 0 }).select('id').single();
      if (jobError) throw new Error('Perubahan tersimpan, tetapi antrean render gagal dibuat: ' + jobError.message);
      const { error: dispatchError } = await supabase.functions.invoke('dispatch-render', { body: { project_id: project.id, job_id: job.id } });
      if (dispatchError) throw new Error('Perubahan tersimpan, tetapi worker gagal dipanggil: ' + dispatchError.message);
      setThumbnailNotice('Perubahan disimpan. Video sedang dirender ulang dengan kata-kata terbaru.');
      setHistoryRefresh(value => value + 1);
    } catch (error) { setThumbnailNotice('Gagal mengedit video: ' + (error.message || 'Kesalahan tidak diketahui.')); }
    finally { setProjectActionBusy(''); }
  };

  const deleteProject = async (project) => {
    if (!session?.user?.id || !supabase) return;
    if (!window.confirm('Hapus video ini secara permanen? File MP4 dan thumbnail terkait juga akan dihapus.')) return;
    setProjectActionBusy(project.id);
    setThumbnailNotice('');
    try {
      const { error } = await supabase.from('video_projects').delete().eq('id', project.id).eq('user_id', session.user.id);
      if (error) throw new Error(error.message);
      if (project.output_path && project.output_bucket) await supabase.storage.from(project.output_bucket).remove([project.output_path]);
      if (project.thumbnail_path) await supabase.storage.from('youtube-thumbnails').remove([project.thumbnail_path]);
      setThumbnailNotice('Video berhasil dihapus.');
      setHistoryRefresh(value => value + 1);
    } catch (error) { setThumbnailNotice('Gagal menghapus video: ' + (error.message || 'Kesalahan tidak diketahui.')); }
    finally { setProjectActionBusy(''); }
  };
  const generateThumbnail = async (project) => {
    if (!session?.user?.id) { setAuthOpen(true); return; }
    setThumbnailBusy(project.id); setThumbnailNotice('');
    try {
      const { data, error } = await supabase.functions.invoke('generate-thumbnail', { body: { project_id: project.id } });
      if (error) throw new Error(error.message || 'Gagal memanggil generator thumbnail.');
      if (!data?.thumbnail_path) throw new Error(data?.error || 'Generator tidak mengembalikan file thumbnail.');
      const usage = data.usage || {};
      const tokenCount = Number(usage.total_tokens || 0);
      const textTokens = Number(usage.text_total_tokens || 0);
      const imageTokens = Number(usage.image_total_tokens || 0);
      const costUsd = Number(usage.estimated_cost_usd || 0);
      const usageLabel = tokenCount
        ? ` Token teks: ${textTokens.toLocaleString('id-ID')} · token gambar: ${imageTokens.toLocaleString('id-ID')} · total: ${tokenCount.toLocaleString('id-ID')} · estimasi biaya: US${costUsd.toFixed(6)}.`
        : ' Data token belum tersedia dari API.';
      setThumbnailNotice('Thumbnail Shorts berhasil dibuat.' + usageLabel);
      setHistoryRefresh(value => value + 1);
    } catch (error) {
      setThumbnailNotice('Gagal membuat thumbnail: ' + (error.message || 'Kesalahan tidak diketahui.'));
    } finally { setThumbnailBusy(''); }
  };

  const openThumbnailUpload = (project) => {
    if (!session?.user?.id) { setAuthOpen(true); return; }
    setThumbnailUploadProject(project);
    if (thumbnailInputRef.current) { thumbnailInputRef.current.value = ''; thumbnailInputRef.current.click(); }
  };

  const uploadCustomThumbnail = async (file) => {
    const project = thumbnailUploadProject;
    if (!file || !project || !session?.user?.id || !supabase) return;
    const allowedTypes = ['image/png', 'image/jpeg', 'image/webp'];
    if (!allowedTypes.includes(file.type)) { setThumbnailNotice('Format thumbnail harus PNG, JPG, atau WebP.'); return; }
    if (file.size > 20 * 1024 * 1024) { setThumbnailNotice('Ukuran thumbnail maksimal 20 MB.'); return; }
    const extension = file.type === 'image/jpeg' ? 'jpg' : file.type === 'image/webp' ? 'webp' : 'png';
    const path = session.user.id + '/' + project.id + '-' + crypto.randomUUID() + '.' + extension;
    setThumbnailBusy(project.id); setThumbnailNotice('');
    try {
      const { error: uploadError } = await supabase.storage.from('youtube-thumbnails').upload(path, file, { cacheControl: '3600', upsert: false, contentType: file.type });
      if (uploadError) throw new Error(uploadError.message || 'Upload thumbnail gagal.');
      const { data: updated, error: updateError } = await supabase.from('video_projects').update({ thumbnail_path: path }).eq('id', project.id).eq('user_id', session.user.id).select('id').maybeSingle();
      if (updateError || !updated) { await supabase.storage.from('youtube-thumbnails').remove([path]); throw new Error(updateError?.message || 'Proyek tidak ditemukan atau tidak dapat diperbarui.'); }
      if (project.thumbnail_path && project.thumbnail_path !== path) await supabase.storage.from('youtube-thumbnails').remove([project.thumbnail_path]);
      setThumbnailNotice('Thumbnail berhasil diunggah dan dipasang pada video.');
      setHistoryRefresh(value => value + 1);
    } catch (error) { setThumbnailNotice('Gagal mengunggah thumbnail: ' + (error.message || 'Kesalahan tidak diketahui.')); }
    finally { setThumbnailBusy(''); setThumbnailUploadProject(null); }
  };
  const quoteWords = useMemo(() => quote.trim().length, [quote]);
  const audioValid = audioDuration !== null && audioDuration >= 40 && audioDuration <= 60;
  const videoValid = videoDuration !== null && videoDuration >= 6.5 && videoDuration <= 9;
  const canPreview = quote.trim().length > 0 && videoUrl && audioUrl;

  useEffect(() => {
    if (!playing || !quote) return;
    let index = 0;
    setTyped('');
    const timer = window.setInterval(() => {
      index += 1;
      setTyped(quote.slice(0, index));
      if (index >= quote.length) window.clearInterval(timer);
    }, Math.max(18, typingSpeed));
    return () => window.clearInterval(timer);
  }, [playing, quote, typingSpeed]);

  useEffect(() => () => {
    if (videoUrl) URL.revokeObjectURL(videoUrl);
    if (audioUrl) URL.revokeObjectURL(audioUrl);
  }, [videoUrl, audioUrl]);

  const handleVideo = (file) => {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.mp4') && file.type !== 'video/mp4') { setVideoError('Format harus MP4.'); return; }
    if (videoUrl) URL.revokeObjectURL(videoUrl);
    const url = URL.createObjectURL(file);
    setVideoFile(file); setVideoUrl(url); setVideoDuration(null); setVideoError('');
  };

  const handleAudio = (file) => {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.mp3') && file.type !== 'audio/mpeg') { setAudioError('Format harus MP3.'); return; }
    if (audioUrl) URL.revokeObjectURL(audioUrl);
    const url = URL.createObjectURL(file);
    setAudioFile(file); setAudioUrl(url); setAudioDuration(null); setAudioError('');
  };

  const startPreview = async () => {
    if (!canPreview) { setNotice('Lengkapi kata-kata, video MP4, dan musik MP3 terlebih dahulu.'); return; }
    if (!audioValid) { setNotice('Durasi musik harus 40–60 detik.'); return; }
    if (!videoValid) { setNotice('Durasi video latar harus sekitar 7–8 detik (toleransi 6,5–9 detik).'); return; }
    setNotice('');
    setTyped('');
    setPlaying(true);
    if (videoRef.current) { videoRef.current.currentTime = 0; videoRef.current.loop = true; videoRef.current.play().catch(() => {}); }
    if (audioRef.current) { audioRef.current.currentTime = 0; await audioRef.current.play().catch(() => {}); }
  };

  const createVideoProject = async () => {
    if (!session?.user?.id || !supabase) {
      setAuthOpen(true);
      setNotice('Masuk terlebih dahulu sebelum membuat video.');
      return;
    }
    if (!quote.trim()) { setNotice('Tulis atau pilih kata-kata terlebih dahulu.'); return; }
    if (!videoFile || !audioFile) { setNotice('Pilih video MP4 dan musik MP3 terlebih dahulu.'); return; }
    if (!audioValid) { setNotice('Durasi musik harus 40–60 detik.'); return; }
    if (!videoValid) { setNotice('Durasi video latar harus 6,5–9 detik.'); return; }
    if (audioFile.size > 30 * 1024 * 1024) { setNotice('Ukuran MP3 maksimal 30 MB.'); return; }
    if (videoFile.size > 100 * 1024 * 1024) { setNotice('Ukuran video MP4 maksimal 100 MB.'); return; }

    setRenderSubmitting(true);
    setNotice('');
    setRenderSubmission(null);

    const userId = session.user.id;
    const safeName = (name) => name.toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(-90) || 'media';
    const audioPath = `${userId}/${crypto.randomUUID()}-${safeName(audioFile.name)}`;
    const videoPath = `${userId}/${crypto.randomUUID()}-${safeName(videoFile.name)}`;
    let audioUploaded = false;
    let videoUploaded = false;
    let mediaRows = [];

    try {
      const { error: audioUploadError } = await supabase.storage.from('source-audio').upload(audioPath, audioFile, {
        cacheControl: '3600', upsert: false, contentType: 'audio/mpeg'
      });
      if (audioUploadError) throw new Error('Gagal mengunggah MP3: ' + audioUploadError.message);
      audioUploaded = true;

      const { error: videoUploadError } = await supabase.storage.from('source-video').upload(videoPath, videoFile, {
        cacheControl: '3600', upsert: false, contentType: 'video/mp4'
      });
      if (videoUploadError) throw new Error('Gagal mengunggah MP4: ' + videoUploadError.message);
      videoUploaded = true;

      const { data: assets, error: assetsError } = await supabase.from('media_assets').insert([
        {
          user_id: userId, asset_type: 'music', storage_bucket: 'source-audio',
          storage_path: audioPath, original_name: audioFile.name, mime_type: 'audio/mpeg',
          duration_seconds: Number(audioDuration.toFixed(3)), file_size_bytes: audioFile.size
        },
        {
          user_id: userId, asset_type: 'background', storage_bucket: 'source-video',
          storage_path: videoPath, original_name: videoFile.name, mime_type: 'video/mp4',
          duration_seconds: Number(videoDuration.toFixed(3)), file_size_bytes: videoFile.size
        }
      ]).select('id, asset_type');
      if (assetsError) throw new Error('Media sudah diunggah, tetapi gagal menyimpan data media: ' + assetsError.message);
      mediaRows = assets || [];
      const musicAsset = mediaRows.find(item => item.asset_type === 'music');
      const backgroundAsset = mediaRows.find(item => item.asset_type === 'background');
      if (!musicAsset || !backgroundAsset) throw new Error('Data media tidak lengkap setelah diunggah.');

      const { data: project, error: projectError } = await supabase.from('video_projects').insert({
        user_id: userId,
        category,
        quote_text: quote.trim(),
        music_asset_id: musicAsset.id,
        background_asset_id: backgroundAsset.id,
        typing_speed_ms: typingSpeed,
        text_size: textSize,
        text_color: textColor,
        text_position: textPosition,
        resolution: '1080x1920',
        fps: 30,
        loop_mode: 'seamless_adaptive',
        status: 'queued'
      }).select('id, status, created_at').single();
      if (projectError) throw new Error('Media tersimpan, tetapi proyek gagal dibuat: ' + projectError.message);

      const { data: job, error: jobError } = await supabase.from('render_jobs').insert({
        project_id: project.id,
        user_id: userId,
        status: 'queued',
        progress: 0
      }).select('id, status').single();
      if (jobError) {
        await supabase.from('video_projects').update({ status: 'failed', render_error: jobError.message }).eq('id', project.id);
        throw new Error('Proyek dibuat, tetapi antrean render gagal dibuat: ' + jobError.message);
      }

      setRenderSubmission({ projectId: project.id, jobId: job.id, status: job.status, createdAt: project.created_at });
      setRenderStatus('queued');
      setRenderProgress(0);
      setRenderError('');
      setRenderDownloadUrl('');

      const { error: dispatchError } = await supabase.functions.invoke('dispatch-render', {
        body: { project_id: project.id, job_id: job.id }
      });
      if (dispatchError) {
        const message = 'Antrean tersimpan, tetapi runner gagal dipanggil: ' + dispatchError.message;
        await supabase.from('render_jobs').update({
          status: 'failed', error_message: message, finished_at: new Date().toISOString()
        }).eq('id', job.id);
        await supabase.from('video_projects').update({
          status: 'failed', render_error: message
        }).eq('id', project.id);
        setRenderStatus('failed');
        setRenderError(message);
        setNotice(message);
      } else {
        setNotice('Proyek berhasil dibuat. GitHub Actions sedang menyiapkan proses render video.');
      }
    } catch (error) {
      if (mediaRows.length) {
        await supabase.from('media_assets').delete().in('id', mediaRows.map(item => item.id));
      }
      if (audioUploaded) await supabase.storage.from('source-audio').remove([audioPath]);
      if (videoUploaded) await supabase.storage.from('source-video').remove([videoPath]);
      setNotice(error.message || 'Terjadi kesalahan saat membuat proyek video.');
    } finally {
      setRenderSubmitting(false);
    }
  };

  const stopPreview = () => {
    setPlaying(false);
    if (videoRef.current) videoRef.current.pause();
    if (audioRef.current) { audioRef.current.pause(); audioRef.current.currentTime = 0; }
    setTyped('');
  };

  const resetProject = () => {
    stopPreview();
    setQuote('');
    setNotice('Proyek baru siap. Masukkan satu kata-kata bijak.');
  };

  const navItems = [
    { label: 'Dashboard', icon: LayoutDashboard },
    { label: 'Buat Video', icon: Clapperboard },
    { label: 'Hasil Video', icon: Film },
    { label: 'Video OK', icon: CheckCircle2 },
  ];

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark"><Sparkles size={20} /></div>
          <div><strong>KUBANGKATA</strong><span>SHORTS STUDIO</span></div>
        </div>
        <div className="workspace-label">WORKSPACE</div>
        <nav>
          {navItems.map(({ label, icon: Icon }) => (
            <button key={label} className={`nav-item ${activeNav === label ? 'active' : ''}`} onClick={() => {
              setActiveNav(label);
              const targets = {
                'Dashboard': 'dashboard-overview',
                'Buat Video': 'quote-editor',
                'Hasil Video': 'render-output',
                'Video OK': 'render-output'
              };
              if (label === 'Hasil Video' || label === 'Video OK') return;
              const target = document.getElementById(targets[label]);
              if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }}>
              <Icon size={17} strokeWidth={1.8} /><span>{label}</span>
              {label === 'Buat Video' && <span className="nav-dot" />}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="plan-card">
            <div className="plan-icon"><WandSparkles size={17} /></div>
            <strong>Studio Kreator</strong>
            <p>Ruang produksi kata menjadi cerita.</p>
            <span className="plan-status"><i /> Tahap pengembangan</span>
          </div>
          <div className="profile-row"><div className="avatar">{session?.user?.email?.[0]?.toUpperCase() || "K"}</div><div><strong>{session?.user?.email || "Kreator"}</strong><span>{session ? "Akun terhubung" : "Workspace pribadi"}</span></div><Settings2 size={16} /></div>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div className="breadcrumb">Workspace <span>/</span> <b>{activeNav}</b></div>
          <div className="top-actions"><span className="saved-state"><CheckCircle2 size={14}/> {session ? "Akun terhubung" : "Preview lokal"}</span>{session ? <><span className="account-email">{session.user.email}</span><button className="auth-top-button" onClick={async () => { await supabase.auth.signOut(); setAuthNotice("Anda sudah keluar dari akun."); }}>Keluar</button></> : <button className="auth-top-button" onClick={() => { setAuthNotice(""); setAuthOpen(true); }}>Masuk / Daftar</button>}<button className="icon-button" title="Pengaturan"><Settings2 size={18}/></button><div className="top-avatar">{session?.user?.email?.[0]?.toUpperCase() || "K"}</div></div>
        </header>

        <div className="page-content" id="page-top">
          <section className="page-heading">
            <div><div className="eyebrow"><span className="eyebrow-line"/> WORKSPACE / {activeNav.toUpperCase()}</div><h1>{activeNav === 'Dashboard' ? <>Ringkasan <em>studio Anda.</em></> : activeNav === 'Hasil Video' ? <>Hasil video <em>Anda.</em></> : activeNav === 'Buat Video' ? <>Buat video <em>bermakna.</em></> : <>{activeNav} <em>KubangKata.</em></>}</h1><p>{activeNav === 'Dashboard' ? 'Pantau produksi Shorts dan pemakaian AI thumbnail dalam satu tempat.' : activeNav === 'Hasil Video' ? 'Semua video yang selesai dibuat dan thumbnail YouTube Anda.' : activeNav === 'Buat Video' ? 'Ubah satu kata-kata bijak menjadi YouTube Shorts dengan sentuhan sinematik.' : activeNav === 'Video OK' ? 'Kumpulan video pilihan yang sudah Anda tandai.' : 'Kelola workspace kreator KubangKata.'}</p></div>
            {activeNav === 'Buat Video' && <button className="button-quiet" onClick={resetProject}><Plus size={16}/> Proyek baru</button>}
          </section>

          {activeNav === 'Dashboard' && <section className="dashboard-overview" id="dashboard-overview">
            {!session ? <div className="panel dashboard-login"><div className="dashboard-card-icon"><LayoutDashboard size={20}/></div><h2>Dashboard kreator</h2><p>Masuk ke akun untuk melihat statistik video, token AI, dan estimasi biaya thumbnail Anda.</p><button className="button-primary" onClick={() => { setAuthNotice(''); setAuthOpen(true); }}>Masuk / Daftar</button></div>
              : <>
                {(() => {
                  const total = dashboardRows.length;
                  const completed = dashboardRows.filter(row => row.status === 'completed').length;
                  const videoOk = dashboardRows.filter(row => row.is_video_ok).length;
                  const thumbnailCount = dashboardUsageLogs.length;
                  const tokenText = dashboardUsageLogs.reduce((sum, row) => sum + Number(row.text_total_tokens || 0), 0);
                  const tokenImage = dashboardUsageLogs.reduce((sum, row) => sum + Number(row.image_total_tokens || 0), 0);
                  const tokenTotal = dashboardUsageLogs.reduce((sum, row) => sum + Number(row.total_tokens || 0), 0);
                  const cost = dashboardUsageLogs.reduce((sum, row) => sum + Number(row.estimated_cost_usd || 0), 0);
                  const recent = dashboardRows.slice(0, 5);
                  return <>
                    <div className="dashboard-stat-grid">
                      <article className="dashboard-stat-card"><span>TOTAL PROYEK</span><strong>{dashboardLoading ? '—' : total.toLocaleString('id-ID')}</strong><small>Semua proyek video</small><i className="dashboard-stat-icon purple"><Clapperboard size={18}/></i></article>
                      <article className="dashboard-stat-card"><span>VIDEO SELESAI</span><strong>{dashboardLoading ? '—' : completed.toLocaleString('id-ID')}</strong><small>Render berhasil</small><i className="dashboard-stat-icon green"><CheckCircle2 size={18}/></i></article>
                      <article className="dashboard-stat-card"><span>VIDEO OK</span><strong>{dashboardLoading ? '—' : videoOk.toLocaleString('id-ID')}</strong><small>Video pilihan Anda</small><i className="dashboard-stat-icon blue"><Film size={18}/></i></article>
                      <article className="dashboard-stat-card"><span>THUMBNAIL AI</span><strong>{dashboardLoading ? '—' : thumbnailCount.toLocaleString('id-ID')}</strong><small>Thumbnail dibuat dengan AI</small><i className="dashboard-stat-icon amber"><Sparkles size={18}/></i></article>
                    </div>
                    <div className="dashboard-usage-grid">
                      <article className="panel dashboard-usage-card">
                        <div className="dashboard-panel-heading"><div><span className="eyebrow">OPENAI API USAGE</span><h2>Pemakaian token AI</h2></div><span className="dashboard-live-tag">THUMBNAIL</span></div>
                        <div className="dashboard-token-total">{dashboardLoading ? '—' : tokenTotal.toLocaleString('id-ID')} <small>total token</small></div>
                        <div className="dashboard-token-breakdown"><div><span>GPT-4.1-mini · teks</span><strong>{dashboardLoading ? '—' : tokenText.toLocaleString('id-ID')}</strong></div><div><span>GPT-Image-2 · gambar</span><strong>{dashboardLoading ? '—' : tokenImage.toLocaleString('id-ID')}</strong></div></div>

                        <div className="dashboard-cost-row"><span>Estimasi total biaya API</span><strong>{dashboardLoading ? '—' : 'US$' + cost.toFixed(6)}</strong></div>
                        <p className="dashboard-footnote">Akumulasi seluruh proses pembuatan thumbnail AI yang tercatat. Biaya merupakan estimasi berdasarkan tarif model.</p>
                      </article>
                      <article className="panel dashboard-usage-card dashboard-cost-card">
                        <div className="dashboard-panel-heading"><div><span className="eyebrow">RINGKASAN PEMAKAIAN</span><h2>Aktivitas thumbnail</h2></div><Sparkles size={18}/></div>
                        <div className="dashboard-mini-metric"><span>Thumbnail AI dibuat</span><strong>{dashboardLoading ? '—' : thumbnailCount.toLocaleString('id-ID')}</strong></div>
                        <div className="dashboard-mini-metric"><span>Rata-rata token / thumbnail</span><strong>{dashboardLoading || !thumbnailCount ? '—' : Math.round(tokenTotal / thumbnailCount).toLocaleString('id-ID')}</strong></div>
                        <div className="dashboard-mini-metric"><span>Rata-rata biaya / thumbnail</span><strong>{dashboardLoading || !thumbnailCount ? '—' : 'US$' + (cost / thumbnailCount).toFixed(6)}</strong></div>
                        <p className="dashboard-footnote">Upload thumbnail manual tidak memakai token AI dan tidak masuk hitungan ini.</p>
                      </article>
                    </div>
                    <section className="panel dashboard-recent">
                      <div className="dashboard-panel-heading"><div><span className="eyebrow">AKTIVITAS TERBARU</span><h2>Proyek terbaru</h2></div><button className="history-refresh-button" onClick={() => setHistoryRefresh(value => value + 1)}>Muat ulang</button></div>
                      {dashboardError ? <div className="quotes-empty">{dashboardError}</div> : recent.length === 0 ? <div className="quotes-empty">{dashboardLoading ? 'Memuat ringkasan…' : 'Belum ada proyek video. Mulai dari menu Buat Video.'}</div> : <div className="dashboard-recent-list">{recent.map(row => <div className="dashboard-recent-row" key={row.id}><div className="dashboard-recent-icon"><Film size={15}/></div><div className="dashboard-recent-copy"><strong>{row.quote_text || 'Video tanpa judul'}</strong><span>{row.category || 'Tanpa kategori'} · {new Date(row.created_at).toLocaleDateString('id-ID')}</span></div><span className={'dashboard-status ' + (row.status === 'completed' ? 'done' : '')}>{row.status === 'completed' ? 'SELESAI' : String(row.status || '—').toUpperCase()}</span></div>)}</div>}
                    </section>
                  </>;
                })()}
              </>}
          </section>}
          <div className={'stats-row ' + (activeNav !== 'Buat Video' ? 'history-mode-hidden' : '')}>
            <div className="stat-card"><div className="stat-icon purple"><Clapperboard size={17}/></div><div><span>FORMAT OUTPUT</span><strong>Shorts 9:16</strong></div></div>
            <div className="stat-card"><div className="stat-icon blue"><Clock3 size={17}/></div><div><span>DURASI MUSIK</span><strong>40–60 detik</strong></div></div>
            <div className="stat-card"><div className="stat-icon amber"><AudioLines size={17}/></div><div><span>EFEK TULISAN</span><strong>Typewriter</strong></div></div>
          </div>

          <div className={`workspace-grid ${activeNav !== "Buat Video" ? "history-mode-hidden" : ""}`}>
            <section className="editor-column">
              <div className="panel" id="quote-editor">
                <div className="panel-heading"><div className="step-number">01</div><div><h2>Kata-kata bijak</h2><p>Satu video berisi satu kutipan.</p></div><span className="panel-tag">WAJIB</span></div>
                <label className="field-label">KATEGORI KONTEN</label>
                <div className="category-tabs">{CATEGORIES.map(item => <button key={item} className={category === item ? 'selected' : ''} onClick={() => setCategory(item)}>{item}</button>)}</div>
                <label className="field-label quote-label" htmlFor="quote">TULIS KATA-KATA ANDA <span>{quote.length}/500</span></label>
                <textarea id="quote" maxLength={500} value={quote} onChange={e => setQuote(e.target.value)} placeholder="Tuliskan satu kata-kata bijak di sini..." />
                <div className="field-foot"><span>{quoteWords} karakter</span><span>Disarankan 80–180 karakter</span></div>
                </div>

              <div className="panel" id="media-upload">
                <div className="panel-heading"><div className="step-number">02</div><div><h2>Media & musik</h2><p>Unggah aset yang akan dirangkai.</p></div><span className="panel-tag">MP3 + MP4</span></div>
                <div className="upload-grid">
                  <div className="upload-block">
                    <div className="upload-title"><div className="upload-icon video"><FileVideo size={17}/></div><div><strong>Video latar</strong><span>MP4 · sekitar 7–8 detik</span></div></div>
                    <input ref={videoInputRef} type="file" accept="video/mp4,video/*" hidden onChange={e => handleVideo(e.target.files?.[0])}/>
                    <button className={`dropzone ${videoFile ? 'has-file' : ''}`} onClick={() => videoInputRef.current?.click()}>
                      {videoFile ? <><CheckCircle2 size={20}/><strong>{videoFile.name}</strong><span>{videoDuration ? `${videoDuration.toFixed(1)} detik` : 'Memeriksa durasi…'}</span></> : <><Upload size={20}/><strong>Pilih video MP4</strong><span>atau klik untuk menelusuri file</span></>}
                    </button>
                    {videoError && <div className="validation error"><AlertCircle size={13}/>{videoError}</div>}
                    {videoDuration !== null && <div className={`validation ${videoValid ? 'success' : 'error'}`}>{videoValid ? <CheckCircle2 size={13}/> : <AlertCircle size={13}/>}Durasi {videoDuration.toFixed(1)} detik {videoValid ? 'sesuai' : 'di luar rentang yang disarankan'}</div>}
                  </div>
                  <div className="upload-block">
                    <div className="upload-title"><div className="upload-icon audio"><FileAudio size={17}/></div><div><strong>Musik latar</strong><span>MP3 · 40–60 detik</span></div></div>
                    <input ref={audioInputRef} type="file" accept="audio/mpeg,audio/mp3,audio/*" hidden onChange={e => handleAudio(e.target.files?.[0])}/>
                    <button className={`dropzone ${audioFile ? 'has-file' : ''}`} onClick={() => audioInputRef.current?.click()}>
                      {audioFile ? <><CheckCircle2 size={20}/><strong>{audioFile.name}</strong><span>{audioDuration ? formatTime(audioDuration) : 'Memeriksa durasi…'}</span></> : <><Upload size={20}/><strong>Pilih musik MP3</strong><span>atau klik untuk menelusuri file</span></>}
                    </button>
                    {audioError && <div className="validation error"><AlertCircle size={13}/>{audioError}</div>}
                    {audioDuration !== null && <div className={`validation ${audioValid ? 'success' : 'error'}`}>{audioValid ? <CheckCircle2 size={13}/> : <AlertCircle size={13}/>}Durasi {formatTime(audioDuration)} {audioValid ? 'sesuai' : 'harus 40–60 detik'}</div>}
                  </div>
                </div>
                {videoUrl && <video className="hidden-probe" src={videoUrl} muted playsInline onLoadedMetadata={e => setVideoDuration(e.currentTarget.duration)} />}
                {audioUrl && <audio ref={audioRef} className="hidden-probe" src={audioUrl} onLoadedMetadata={e => setAudioDuration(e.currentTarget.duration)} onEnded={() => { setPlaying(false); if (videoRef.current) videoRef.current.pause(); }} />}
                <div className="render-action-row">
                  <div><strong>Siap membuat video?</strong><span>MP3 menentukan durasi akhir. Video latar akan diulang oleh mesin render.</span></div>
                  <button className="button-primary render-button" onClick={createVideoProject} disabled={renderSubmitting || !session}>
                    <Clapperboard size={16}/>{renderSubmitting ? 'Mengunggah & membuat…' : 'Buat Video'}
                  </button>
                </div>
                {!session && <div className="render-hint">Masuk ke akun untuk mengunggah media dan membuat proyek video.</div>}
                {renderSubmission && <div className="render-queue-card">
                  <div className="render-queue-icon">{renderStatus === 'completed' ? <CheckCircle2 size={17}/> : renderStatus === 'failed' ? <AlertCircle size={17}/> : <Clock3 size={17}/>}</div>
                  <div className="render-queue-details">
                    <strong>{renderStatus === 'completed' ? 'Video berhasil dirender' : renderStatus === 'failed' ? 'Render video gagal' : renderStatus === 'rendering' ? 'Sedang membuat video' : 'Proyek masuk antrean'}</strong>
                    <span>ID proyek: {renderSubmission.projectId}</span>
                    <span>Status: {renderStatus.toUpperCase()} · {renderProgress}%</span>
                    {renderError && <span className="render-error-text">{renderError}</span>}
                    {renderDownloadUrl && <a className="render-download-button" href={renderDownloadUrl} target="_blank" rel="noreferrer"><Download size={14}/> Unduh MP4 hasil render</a>}
                  </div>
                  <span className="queue-pill">{renderStatus.toUpperCase()}</span>
                  <div className="render-progress-track"><i style={{ width: `${renderProgress}%` }}/></div>
                </div>}
              </div>

              <div className="panel" id="text-settings">
                <div className="panel-heading"><div className="step-number">03</div><div><h2>Gaya tulisan</h2><p>Atur karakter teks yang tampil di video.</p></div></div>
                <div className="style-preview"><div className="style-preview-icon"><Type size={19}/></div><div><strong>Mesin ketik · Typewriter</strong><span>Huruf muncul satu per satu, lalu tetap tampil sampai musik selesai.</span></div><span className="active-pill">AKTIF</span></div>
                <div className="range-row"><label htmlFor="speed">Kecepatan mengetik</label><span>{typingSpeed} ms / huruf</span></div>
                <input id="speed" className="range-input" type="range" min="25" max="100" step="5" value={typingSpeed} onChange={e => setTypingSpeed(Number(e.target.value))}/>
                <div className="range-labels"><span>Cepat</span><span>Perlahan</span></div>
                <div className="range-row"><label htmlFor="text-size">Ukuran huruf</label><span>{textSize} px</span></div>
                <input id="text-size" className="range-input" type="range" min="42" max="96" step="2" value={textSize} onChange={e => setTextSize(Number(e.target.value))}/>
                <div className="range-labels"><span>Kecil</span><span>Besar</span></div>
                <div className="style-control-grid">
                  <label>Warna teks
                    <select value={textColor} onChange={e => setTextColor(e.target.value)}>
                      <option value="cyan">Biru toska</option><option value="white">Putih</option><option value="gold">Emas</option>
                    </select>
                  </label>
                  <label>Posisi teks
                    <select value={textPosition} onChange={e => setTextPosition(e.target.value)}>
                      <option value="upper">Atas</option><option value="center">Tengah</option><option value="lower">Bawah</option>
                    </select>
                  </label>
                </div>
                <div className="setting-chips"><span>Garis tepi gelap</span><span>Bayangan</span><span>Logo channel tetap</span></div>
              </div>

              <div className="notice-box"><CheckCircle2 size={17}/><p><strong>Video tersimpan di cloud.</strong> Setelah proses render selesai, hasil MP4 akan muncul otomatis di bagian Hasil Video saya.</p></div>
              {notice && <div className="inline-notice">{notice}</div>}
              <div className="form-actions"><button className="button-secondary" onClick={stopPreview}>Hentikan preview</button><button className="button-primary" onClick={startPreview}><Play size={16} fill="currentColor"/> Preview video</button></div>
            </section>

            <aside className="preview-column">
              <div className="preview-panel">
                <div className="preview-header"><div><span className="eyebrow">LIVE PREVIEW</span><h2>Tampilan video</h2></div><span className="ratio-badge">9:16</span></div>
                <div className="phone-stage">
                  <div className="phone-frame">
                    {videoUrl ? <video ref={videoRef} className="preview-video" src={videoUrl} muted playsInline loop onEnded={() => {}} /> : <div className="preview-placeholder"><div className="placeholder-orb"><Video size={25}/></div><strong>Preview video Anda</strong><span>Unggah video MP4 untuk melihat latar.</span></div>}
                    <div className="video-vignette"/>
                    <div className="quote-overlay" style={{position:'absolute',left:0,right:0,top:textPosition==='upper'?'34%':textPosition==='lower'?'64%':'54%',transform:'translateY(-50%)'}}>
                      <div className="quote-category">{category.toUpperCase()}</div>
                      <p style={{fontSize:`clamp(13px, ${textSize/3.2}px, 32px)`,color:textColor==='gold'?'#ffbe23':textColor==='white'?'#ffffff':'#4ce1f0',WebkitTextStroke:'0.45px #10232b',textShadow:'2px 3px 0 #07121a, 0 3px 9px #000'}}>{playing ? typed : quote || 'Kata-kata bijak Anda akan tampil di sini.'}<span className={playing && typed.length < quote.length ? 'type-cursor visible' : 'type-cursor'}>|</span></p>
                      <div className="quote-brand"><span>Kubang</span><strong>Kata</strong><i>✒</i></div>
                    </div>
                    <div className="phone-bottom"><span>SHORTS PREVIEW</span><span>● ● ●</span></div>
                  </div>
                </div>
                <div className="preview-controls"><button className={playing ? 'control-playing' : ''} onClick={playing ? stopPreview : startPreview}><Play size={15} fill="currentColor"/>{playing ? 'Sedang preview' : 'Putar preview'}</button><span><span className="live-dot"/> {playing ? 'LIVE' : 'SIAP'}</span></div>
                <div className="preview-audio">{audioUrl ? <><Music2 size={15}/><div><strong>{audioFile?.name}</strong><span>{audioDuration ? formatTime(audioDuration) : 'Membaca durasi'}</span></div></> : <><Music2 size={15}/><div><strong>Belum ada musik</strong><span>Unggah MP3 untuk preview penuh</span></div></>}</div>
              </div>

              <div className="output-card"><div className="output-heading"><Sparkles size={16}/><strong>Spesifikasi output</strong></div><div className="output-line"><span>Resolusi</span><b>1080 × 1920</b></div><div className="output-line"><span>Format</span><b>MP4 · H.264</b></div><div className="output-line"><span>Frame rate</span><b>30 FPS</b></div><div className="output-line"><span>Durasi</span><b>{audioDuration ? formatTime(audioDuration) : 'Mengikuti MP3'}</b></div><div className="output-line"><span>Loop video</span><b>Seamless adaptif</b></div><div className="output-line"><span>Audio</span><b>Track kontinu</b></div><div className="output-foot"><Gauge size={14}/> Mesin render akan memvalidasi kualitas loop sebelum ekspor.</div></div>
            </aside>
          </div>
          {(activeNav === 'Hasil Video' || activeNav === 'Video OK') && <section className="panel standalone-history" id="render-output">
            <div className="panel-heading">
              <div className="step-number"><Film size={16}/></div>
              <div><h2>{activeNav === 'Video OK' ? 'Video OK' : 'Video hasil saya'}</h2><p>{activeNav === 'Video OK' ? 'Video yang Anda pindahkan secara manual ke folder Video OK.' : 'Semua video hasil render. Pindahkan video pilihan Anda ke Video OK.'}</p></div>
              <button className="history-refresh-button" onClick={() => setHistoryRefresh(value => value + 1)}>Muat ulang</button>
            </div>
            {activeNav === 'Hasil Video' && <div className="history-category-tabs" role="tablist" aria-label="Filter kategori video">
              {['Semua', 'Kehidupan', 'Renungan', 'Motivasi'].map(category => <button key={category} type="button" role="tab" aria-selected={historyCategory === category} className={historyCategory === category ? 'active' : ''} onClick={() => setHistoryCategory(category)}>{category}</button>)}
            </div>}
            <input ref={thumbnailInputRef} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={event => uploadCustomThumbnail(event.target.files?.[0])}/>
            {thumbnailNotice && <div className="inline-notice thumbnail-notice">{thumbnailNotice}</div>}
            {!session ? <div className="quotes-empty">Masuk ke akun untuk melihat hasil video Anda.</div>
              : historyLoading ? <div className="quotes-empty">Memuat hasil video…</div>
              : historyError ? <div className="quotes-empty">{historyError}</div>
              : (activeNav === 'Video OK' ? renderHistory.filter(item => item.is_video_ok) : renderHistory.filter(item => !item.is_video_ok)).filter(item => activeNav !== 'Hasil Video' || historyCategory === 'Semua' || item.category === historyCategory).length === 0 ? <div className="quotes-empty">{activeNav === 'Video OK' ? 'Belum ada video yang dipindahkan ke sini.' : 'Belum ada video di Hasil Video.'}</div>
              : <div className="render-history-grid">{(activeNav === 'Video OK' ? renderHistory.filter(item => item.is_video_ok) : renderHistory.filter(item => !item.is_video_ok)).filter(item => activeNav !== 'Hasil Video' || historyCategory === 'Semua' || item.category === historyCategory).map(item => <article className="video-result-card" key={item.id}>
                  <a className="video-result-cover" href={item.signedUrl || undefined} target={item.signedUrl ? "_blank" : undefined} rel="noreferrer" aria-label="Tonton video">
                    {item.thumbnailUrl
                      ? <img src={item.thumbnailUrl} alt="Thumbnail video Shorts"/>
                      : item.signedUrl
                        ? <video src={item.signedUrl} muted playsInline preload="metadata"/>
                        : <div className="video-result-placeholder"><Film size={25}/><span>KUBANGKATA</span></div>}
                    <span className={`video-result-status ${item.status === 'completed' ? 'is-completed' : ''}`}>{item.status === 'completed' ? 'SELESAI' : String(item.status || 'UNKNOWN').toUpperCase()}</span>
                    {item.signedUrl && <span className="video-result-play"><Play size={18} fill="currentColor"/></span>}
                  </a>
                  <div className="video-result-info">
                    <strong title={item.quote_text || 'Video tanpa judul'}>{item.quote_text || 'Video tanpa judul'}</strong>
                    <span>{item.output_duration_seconds ? formatTime(Number(item.output_duration_seconds)) : '—'} · {new Date(item.created_at).toLocaleDateString('id-ID')}</span>
                    {item.thumbnail_usage && <span title="Pemakaian token AI untuk thumbnail terakhir">AI Thumbnail: {Number(item.thumbnail_usage.total_tokens || 0).toLocaleString('id-ID')} token · US${Number(item.thumbnail_cost_usd || 0).toFixed(6)}</span>}
                    {(item.render_error || item.linkError) && <span className="video-result-error">{item.render_error || item.linkError}</span>}
                    <details className="video-result-menu">
                      <summary aria-label="Menu video">⋮</summary>
                      <div className="video-result-menu-pop">
                        {item.signedUrl && <><a href={item.signedUrl} target="_blank" rel="noreferrer"><Play size={13}/> Tonton Video</a><a href={item.signedUrl} download="kubangkata-short.mp4"><Download size={13}/> Download MP4</a></>}
                        {item.thumbnailDownloadUrl && <a href={item.thumbnailDownloadUrl}><Download size={13}/> Download Thumbnail</a>}
                        <button onClick={() => moveProject(item, !item.is_video_ok)} disabled={projectActionBusy === item.id}><FolderInput size={13}/>{projectActionBusy === item.id ? 'Memproses…' : item.is_video_ok ? 'Kembalikan ke Hasil Video' : 'Pindah ke Video OK'}</button>
                        <div className="video-result-menu-divider" aria-hidden="true"/>
                        <span className="video-result-menu-status">Pindahkan kategori</span>
                        {['Motivasi', 'Renungan', 'Kehidupan'].filter(name => name !== item.category).map(name => <button key={name} onClick={() => moveProjectCategory(item, name)} disabled={projectActionBusy === item.id}><FolderInput size={13}/>{projectActionBusy === item.id ? 'Memproses…' : 'Pindah ke ' + name}</button>)}
                        <button onClick={() => editProject(item)} disabled={projectActionBusy === item.id}><Pencil size={13}/> Edit</button>
                        <button onClick={() => deleteProject(item)} disabled={projectActionBusy === item.id}><Trash2 size={13}/> Hapus</button>
                        <button onClick={() => openThumbnailUpload(item)} disabled={thumbnailBusy === item.id}><Upload size={13}/>{thumbnailBusy === item.id ? 'Mengunggah…' : 'Upload Thumbnail'}</button>
                        {item.status === 'completed' && <button onClick={() => generateThumbnail(item)} disabled={thumbnailBusy === item.id}><Sparkles size={13}/>{thumbnailBusy === item.id ? 'Membuat…' : item.thumbnailUrl ? 'Buat ulang Thumbnail' : 'Buat Thumbnail Shorts'}</button>}
                        {item.status !== 'completed' && <span className="video-result-menu-status">{String(item.status || 'UNKNOWN').toUpperCase()}</span>}
                        {item.status === 'completed' && !item.signedUrl && <span className="video-result-menu-status">Tautan video belum tersedia</span>}
                      </div>
                    </details>
                  </div>
                </article>)}</div>}
          </section>}
          {authNotice && <div className="inline-notice">{authNotice}</div>}
          <footer className="footer"><span>© 2026 KUBANGKATA STUDIO</span><span>CREATE SOMETHING MEANINGFUL.</span></footer>
        </div>
      </main>
      {authOpen && <AuthDialog onClose={() => setAuthOpen(false)} onSuccess={() => { setAuthOpen(false); setAuthNotice("Berhasil masuk. Akun siap digunakan."); }} />}
    </div>
  );
}

createRoot(document.getElementById('root')).render(<App />);
 + cost.toFixed(6)}</strong></div>
                        <p className="dashboard-footnote">Akumulasi seluruh proses pembuatan thumbnail AI yang tercatat. Biaya merupakan estimasi berdasarkan tarif model.</p>
                      </article>
                      <article className="panel dashboard-usage-card dashboard-cost-card">
                        <div className="dashboard-panel-heading"><div><span className="eyebrow">RINGKASAN PEMAKAIAN</span><h2>Aktivitas thumbnail</h2></div><Sparkles size={18}/></div>
                        <div className="dashboard-mini-metric"><span>Thumbnail AI dibuat</span><strong>{dashboardLoading ? '—' : thumbnailCount.toLocaleString('id-ID')}</strong></div>
                        <div className="dashboard-mini-metric"><span>Rata-rata token / thumbnail</span><strong>{dashboardLoading || !thumbnailCount ? '—' : Math.round(tokenTotal / thumbnailCount).toLocaleString('id-ID')}</strong></div>
                        <div className="dashboard-mini-metric"><span>Rata-rata biaya / thumbnail</span><strong>{dashboardLoading || !thumbnailCount ? '—' : 'US
            <div className="stat-card"><div className="stat-icon purple"><Clapperboard size={17}/></div><div><span>FORMAT OUTPUT</span><strong>Shorts 9:16</strong></div></div>
            <div className="stat-card"><div className="stat-icon blue"><Clock3 size={17}/></div><div><span>DURASI MUSIK</span><strong>40–60 detik</strong></div></div>
            <div className="stat-card"><div className="stat-icon amber"><AudioLines size={17}/></div><div><span>EFEK TULISAN</span><strong>Typewriter</strong></div></div>
          </div>

          <div className={`workspace-grid ${activeNav !== "Buat Video" ? "history-mode-hidden" : ""}`}>
            <section className="editor-column">
              <div className="panel" id="quote-editor">
                <div className="panel-heading"><div className="step-number">01</div><div><h2>Kata-kata bijak</h2><p>Satu video berisi satu kutipan.</p></div><span className="panel-tag">WAJIB</span></div>
                <label className="field-label">KATEGORI KONTEN</label>
                <div className="category-tabs">{CATEGORIES.map(item => <button key={item} className={category === item ? 'selected' : ''} onClick={() => setCategory(item)}>{item}</button>)}</div>
                <label className="field-label quote-label" htmlFor="quote">TULIS KATA-KATA ANDA <span>{quote.length}/500</span></label>
                <textarea id="quote" maxLength={500} value={quote} onChange={e => setQuote(e.target.value)} placeholder="Tuliskan satu kata-kata bijak di sini..." />
                <div className="field-foot"><span>{quoteWords} karakter</span><span>Disarankan 80–180 karakter</span></div>
                </div>

              <div className="panel" id="media-upload">
                <div className="panel-heading"><div className="step-number">02</div><div><h2>Media & musik</h2><p>Unggah aset yang akan dirangkai.</p></div><span className="panel-tag">MP3 + MP4</span></div>
                <div className="upload-grid">
                  <div className="upload-block">
                    <div className="upload-title"><div className="upload-icon video"><FileVideo size={17}/></div><div><strong>Video latar</strong><span>MP4 · sekitar 7–8 detik</span></div></div>
                    <input ref={videoInputRef} type="file" accept="video/mp4,video/*" hidden onChange={e => handleVideo(e.target.files?.[0])}/>
                    <button className={`dropzone ${videoFile ? 'has-file' : ''}`} onClick={() => videoInputRef.current?.click()}>
                      {videoFile ? <><CheckCircle2 size={20}/><strong>{videoFile.name}</strong><span>{videoDuration ? `${videoDuration.toFixed(1)} detik` : 'Memeriksa durasi…'}</span></> : <><Upload size={20}/><strong>Pilih video MP4</strong><span>atau klik untuk menelusuri file</span></>}
                    </button>
                    {videoError && <div className="validation error"><AlertCircle size={13}/>{videoError}</div>}
                    {videoDuration !== null && <div className={`validation ${videoValid ? 'success' : 'error'}`}>{videoValid ? <CheckCircle2 size={13}/> : <AlertCircle size={13}/>}Durasi {videoDuration.toFixed(1)} detik {videoValid ? 'sesuai' : 'di luar rentang yang disarankan'}</div>}
                  </div>
                  <div className="upload-block">
                    <div className="upload-title"><div className="upload-icon audio"><FileAudio size={17}/></div><div><strong>Musik latar</strong><span>MP3 · 40–60 detik</span></div></div>
                    <input ref={audioInputRef} type="file" accept="audio/mpeg,audio/mp3,audio/*" hidden onChange={e => handleAudio(e.target.files?.[0])}/>
                    <button className={`dropzone ${audioFile ? 'has-file' : ''}`} onClick={() => audioInputRef.current?.click()}>
                      {audioFile ? <><CheckCircle2 size={20}/><strong>{audioFile.name}</strong><span>{audioDuration ? formatTime(audioDuration) : 'Memeriksa durasi…'}</span></> : <><Upload size={20}/><strong>Pilih musik MP3</strong><span>atau klik untuk menelusuri file</span></>}
                    </button>
                    {audioError && <div className="validation error"><AlertCircle size={13}/>{audioError}</div>}
                    {audioDuration !== null && <div className={`validation ${audioValid ? 'success' : 'error'}`}>{audioValid ? <CheckCircle2 size={13}/> : <AlertCircle size={13}/>}Durasi {formatTime(audioDuration)} {audioValid ? 'sesuai' : 'harus 40–60 detik'}</div>}
                  </div>
                </div>
                {videoUrl && <video className="hidden-probe" src={videoUrl} muted playsInline onLoadedMetadata={e => setVideoDuration(e.currentTarget.duration)} />}
                {audioUrl && <audio ref={audioRef} className="hidden-probe" src={audioUrl} onLoadedMetadata={e => setAudioDuration(e.currentTarget.duration)} onEnded={() => { setPlaying(false); if (videoRef.current) videoRef.current.pause(); }} />}
                <div className="render-action-row">
                  <div><strong>Siap membuat video?</strong><span>MP3 menentukan durasi akhir. Video latar akan diulang oleh mesin render.</span></div>
                  <button className="button-primary render-button" onClick={createVideoProject} disabled={renderSubmitting || !session}>
                    <Clapperboard size={16}/>{renderSubmitting ? 'Mengunggah & membuat…' : 'Buat Video'}
                  </button>
                </div>
                {!session && <div className="render-hint">Masuk ke akun untuk mengunggah media dan membuat proyek video.</div>}
                {renderSubmission && <div className="render-queue-card">
                  <div className="render-queue-icon">{renderStatus === 'completed' ? <CheckCircle2 size={17}/> : renderStatus === 'failed' ? <AlertCircle size={17}/> : <Clock3 size={17}/>}</div>
                  <div className="render-queue-details">
                    <strong>{renderStatus === 'completed' ? 'Video berhasil dirender' : renderStatus === 'failed' ? 'Render video gagal' : renderStatus === 'rendering' ? 'Sedang membuat video' : 'Proyek masuk antrean'}</strong>
                    <span>ID proyek: {renderSubmission.projectId}</span>
                    <span>Status: {renderStatus.toUpperCase()} · {renderProgress}%</span>
                    {renderError && <span className="render-error-text">{renderError}</span>}
                    {renderDownloadUrl && <a className="render-download-button" href={renderDownloadUrl} target="_blank" rel="noreferrer"><Download size={14}/> Unduh MP4 hasil render</a>}
                  </div>
                  <span className="queue-pill">{renderStatus.toUpperCase()}</span>
                  <div className="render-progress-track"><i style={{ width: `${renderProgress}%` }}/></div>
                </div>}
              </div>

              <div className="panel" id="text-settings">
                <div className="panel-heading"><div className="step-number">03</div><div><h2>Gaya tulisan</h2><p>Atur karakter teks yang tampil di video.</p></div></div>
                <div className="style-preview"><div className="style-preview-icon"><Type size={19}/></div><div><strong>Mesin ketik · Typewriter</strong><span>Huruf muncul satu per satu, lalu tetap tampil sampai musik selesai.</span></div><span className="active-pill">AKTIF</span></div>
                <div className="range-row"><label htmlFor="speed">Kecepatan mengetik</label><span>{typingSpeed} ms / huruf</span></div>
                <input id="speed" className="range-input" type="range" min="25" max="100" step="5" value={typingSpeed} onChange={e => setTypingSpeed(Number(e.target.value))}/>
                <div className="range-labels"><span>Cepat</span><span>Perlahan</span></div>
                <div className="range-row"><label htmlFor="text-size">Ukuran huruf</label><span>{textSize} px</span></div>
                <input id="text-size" className="range-input" type="range" min="42" max="96" step="2" value={textSize} onChange={e => setTextSize(Number(e.target.value))}/>
                <div className="range-labels"><span>Kecil</span><span>Besar</span></div>
                <div className="style-control-grid">
                  <label>Warna teks
                    <select value={textColor} onChange={e => setTextColor(e.target.value)}>
                      <option value="cyan">Biru toska</option><option value="white">Putih</option><option value="gold">Emas</option>
                    </select>
                  </label>
                  <label>Posisi teks
                    <select value={textPosition} onChange={e => setTextPosition(e.target.value)}>
                      <option value="upper">Atas</option><option value="center">Tengah</option><option value="lower">Bawah</option>
                    </select>
                  </label>
                </div>
                <div className="setting-chips"><span>Garis tepi gelap</span><span>Bayangan</span><span>Logo channel tetap</span></div>
              </div>

              <div className="notice-box"><CheckCircle2 size={17}/><p><strong>Video tersimpan di cloud.</strong> Setelah proses render selesai, hasil MP4 akan muncul otomatis di bagian Hasil Video saya.</p></div>
              {notice && <div className="inline-notice">{notice}</div>}
              <div className="form-actions"><button className="button-secondary" onClick={stopPreview}>Hentikan preview</button><button className="button-primary" onClick={startPreview}><Play size={16} fill="currentColor"/> Preview video</button></div>
            </section>

            <aside className="preview-column">
              <div className="preview-panel">
                <div className="preview-header"><div><span className="eyebrow">LIVE PREVIEW</span><h2>Tampilan video</h2></div><span className="ratio-badge">9:16</span></div>
                <div className="phone-stage">
                  <div className="phone-frame">
                    {videoUrl ? <video ref={videoRef} className="preview-video" src={videoUrl} muted playsInline loop onEnded={() => {}} /> : <div className="preview-placeholder"><div className="placeholder-orb"><Video size={25}/></div><strong>Preview video Anda</strong><span>Unggah video MP4 untuk melihat latar.</span></div>}
                    <div className="video-vignette"/>
                    <div className="quote-overlay" style={{position:'absolute',left:0,right:0,top:textPosition==='upper'?'34%':textPosition==='lower'?'64%':'54%',transform:'translateY(-50%)'}}>
                      <div className="quote-category">{category.toUpperCase()}</div>
                      <p style={{fontSize:`clamp(13px, ${textSize/3.2}px, 32px)`,color:textColor==='gold'?'#ffbe23':textColor==='white'?'#ffffff':'#4ce1f0',WebkitTextStroke:'0.45px #10232b',textShadow:'2px 3px 0 #07121a, 0 3px 9px #000'}}>{playing ? typed : quote || 'Kata-kata bijak Anda akan tampil di sini.'}<span className={playing && typed.length < quote.length ? 'type-cursor visible' : 'type-cursor'}>|</span></p>
                      <div className="quote-brand"><span>Kubang</span><strong>Kata</strong><i>✒</i></div>
                    </div>
                    <div className="phone-bottom"><span>SHORTS PREVIEW</span><span>● ● ●</span></div>
                  </div>
                </div>
                <div className="preview-controls"><button className={playing ? 'control-playing' : ''} onClick={playing ? stopPreview : startPreview}><Play size={15} fill="currentColor"/>{playing ? 'Sedang preview' : 'Putar preview'}</button><span><span className="live-dot"/> {playing ? 'LIVE' : 'SIAP'}</span></div>
                <div className="preview-audio">{audioUrl ? <><Music2 size={15}/><div><strong>{audioFile?.name}</strong><span>{audioDuration ? formatTime(audioDuration) : 'Membaca durasi'}</span></div></> : <><Music2 size={15}/><div><strong>Belum ada musik</strong><span>Unggah MP3 untuk preview penuh</span></div></>}</div>
              </div>

              <div className="output-card"><div className="output-heading"><Sparkles size={16}/><strong>Spesifikasi output</strong></div><div className="output-line"><span>Resolusi</span><b>1080 × 1920</b></div><div className="output-line"><span>Format</span><b>MP4 · H.264</b></div><div className="output-line"><span>Frame rate</span><b>30 FPS</b></div><div className="output-line"><span>Durasi</span><b>{audioDuration ? formatTime(audioDuration) : 'Mengikuti MP3'}</b></div><div className="output-line"><span>Loop video</span><b>Seamless adaptif</b></div><div className="output-line"><span>Audio</span><b>Track kontinu</b></div><div className="output-foot"><Gauge size={14}/> Mesin render akan memvalidasi kualitas loop sebelum ekspor.</div></div>
            </aside>
          </div>
          {(activeNav === 'Hasil Video' || activeNav === 'Video OK') && <section className="panel standalone-history" id="render-output">
            <div className="panel-heading">
              <div className="step-number"><Film size={16}/></div>
              <div><h2>{activeNav === 'Video OK' ? 'Video OK' : 'Video hasil saya'}</h2><p>{activeNav === 'Video OK' ? 'Video yang Anda pindahkan secara manual ke folder Video OK.' : 'Semua video hasil render. Pindahkan video pilihan Anda ke Video OK.'}</p></div>
              <button className="history-refresh-button" onClick={() => setHistoryRefresh(value => value + 1)}>Muat ulang</button>
            </div>
            {activeNav === 'Hasil Video' && <div className="history-category-tabs" role="tablist" aria-label="Filter kategori video">
              {['Semua', 'Kehidupan', 'Renungan', 'Motivasi'].map(category => <button key={category} type="button" role="tab" aria-selected={historyCategory === category} className={historyCategory === category ? 'active' : ''} onClick={() => setHistoryCategory(category)}>{category}</button>)}
            </div>}
            <input ref={thumbnailInputRef} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={event => uploadCustomThumbnail(event.target.files?.[0])}/>
            {thumbnailNotice && <div className="inline-notice thumbnail-notice">{thumbnailNotice}</div>}
            {!session ? <div className="quotes-empty">Masuk ke akun untuk melihat hasil video Anda.</div>
              : historyLoading ? <div className="quotes-empty">Memuat hasil video…</div>
              : historyError ? <div className="quotes-empty">{historyError}</div>
              : (activeNav === 'Video OK' ? renderHistory.filter(item => item.is_video_ok) : renderHistory.filter(item => !item.is_video_ok)).filter(item => activeNav !== 'Hasil Video' || historyCategory === 'Semua' || item.category === historyCategory).length === 0 ? <div className="quotes-empty">{activeNav === 'Video OK' ? 'Belum ada video yang dipindahkan ke sini.' : 'Belum ada video di Hasil Video.'}</div>
              : <div className="render-history-grid">{(activeNav === 'Video OK' ? renderHistory.filter(item => item.is_video_ok) : renderHistory.filter(item => !item.is_video_ok)).filter(item => activeNav !== 'Hasil Video' || historyCategory === 'Semua' || item.category === historyCategory).map(item => <article className="video-result-card" key={item.id}>
                  <a className="video-result-cover" href={item.signedUrl || undefined} target={item.signedUrl ? "_blank" : undefined} rel="noreferrer" aria-label="Tonton video">
                    {item.thumbnailUrl
                      ? <img src={item.thumbnailUrl} alt="Thumbnail video Shorts"/>
                      : item.signedUrl
                        ? <video src={item.signedUrl} muted playsInline preload="metadata"/>
                        : <div className="video-result-placeholder"><Film size={25}/><span>KUBANGKATA</span></div>}
                    <span className={`video-result-status ${item.status === 'completed' ? 'is-completed' : ''}`}>{item.status === 'completed' ? 'SELESAI' : String(item.status || 'UNKNOWN').toUpperCase()}</span>
                    {item.signedUrl && <span className="video-result-play"><Play size={18} fill="currentColor"/></span>}
                  </a>
                  <div className="video-result-info">
                    <strong title={item.quote_text || 'Video tanpa judul'}>{item.quote_text || 'Video tanpa judul'}</strong>
                    <span>{item.output_duration_seconds ? formatTime(Number(item.output_duration_seconds)) : '—'} · {new Date(item.created_at).toLocaleDateString('id-ID')}</span>
                    {item.thumbnail_usage && <span title="Pemakaian token AI untuk thumbnail terakhir">AI Thumbnail: {Number(item.thumbnail_usage.total_tokens || 0).toLocaleString('id-ID')} token · US${Number(item.thumbnail_cost_usd || 0).toFixed(6)}</span>}
                    {(item.render_error || item.linkError) && <span className="video-result-error">{item.render_error || item.linkError}</span>}
                    <details className="video-result-menu">
                      <summary aria-label="Menu video">⋮</summary>
                      <div className="video-result-menu-pop">
                        {item.signedUrl && <><a href={item.signedUrl} target="_blank" rel="noreferrer"><Play size={13}/> Tonton Video</a><a href={item.signedUrl} download="kubangkata-short.mp4"><Download size={13}/> Download MP4</a></>}
                        {item.thumbnailDownloadUrl && <a href={item.thumbnailDownloadUrl}><Download size={13}/> Download Thumbnail</a>}
                        <button onClick={() => moveProject(item, !item.is_video_ok)} disabled={projectActionBusy === item.id}><FolderInput size={13}/>{projectActionBusy === item.id ? 'Memproses…' : item.is_video_ok ? 'Kembalikan ke Hasil Video' : 'Pindah ke Video OK'}</button>
                        <div className="video-result-menu-divider" aria-hidden="true"/>
                        <span className="video-result-menu-status">Pindahkan kategori</span>
                        {['Motivasi', 'Renungan', 'Kehidupan'].filter(name => name !== item.category).map(name => <button key={name} onClick={() => moveProjectCategory(item, name)} disabled={projectActionBusy === item.id}><FolderInput size={13}/>{projectActionBusy === item.id ? 'Memproses…' : 'Pindah ke ' + name}</button>)}
                        <button onClick={() => editProject(item)} disabled={projectActionBusy === item.id}><Pencil size={13}/> Edit</button>
                        <button onClick={() => deleteProject(item)} disabled={projectActionBusy === item.id}><Trash2 size={13}/> Hapus</button>
                        <button onClick={() => openThumbnailUpload(item)} disabled={thumbnailBusy === item.id}><Upload size={13}/>{thumbnailBusy === item.id ? 'Mengunggah…' : 'Upload Thumbnail'}</button>
                        {item.status === 'completed' && <button onClick={() => generateThumbnail(item)} disabled={thumbnailBusy === item.id}><Sparkles size={13}/>{thumbnailBusy === item.id ? 'Membuat…' : item.thumbnailUrl ? 'Buat ulang Thumbnail' : 'Buat Thumbnail Shorts'}</button>}
                        {item.status !== 'completed' && <span className="video-result-menu-status">{String(item.status || 'UNKNOWN').toUpperCase()}</span>}
                        {item.status === 'completed' && !item.signedUrl && <span className="video-result-menu-status">Tautan video belum tersedia</span>}
                      </div>
                    </details>
                  </div>
                </article>)}</div>}
          </section>}
          {authNotice && <div className="inline-notice">{authNotice}</div>}
          <footer className="footer"><span>© 2026 KUBANGKATA STUDIO</span><span>CREATE SOMETHING MEANINGFUL.</span></footer>
        </div>
      </main>
      {authOpen && <AuthDialog onClose={() => setAuthOpen(false)} onSuccess={() => { setAuthOpen(false); setAuthNotice("Berhasil masuk. Akun siap digunakan."); }} />}
    </div>
  );
}

createRoot(document.getElementById('root')).render(<App />);
 + (cost / thumbnailCount).toFixed(6)}</strong></div>
                        <p className="dashboard-footnote">Upload thumbnail manual tidak memakai token AI dan tidak masuk hitungan ini.</p>
                      </article>
                    </div>
                    <section className="panel dashboard-recent">
                      <div className="dashboard-panel-heading"><div><span className="eyebrow">AKTIVITAS TERBARU</span><h2>Proyek terbaru</h2></div><button className="history-refresh-button" onClick={() => setHistoryRefresh(value => value + 1)}>Muat ulang</button></div>
                      {dashboardError ? <div className="quotes-empty">{dashboardError}</div> : recent.length === 0 ? <div className="quotes-empty">{dashboardLoading ? 'Memuat ringkasan…' : 'Belum ada proyek video. Mulai dari menu Buat Video.'}</div> : <div className="dashboard-recent-list">{recent.map(row => <div className="dashboard-recent-row" key={row.id}><div className="dashboard-recent-icon"><Film size={15}/></div><div className="dashboard-recent-copy"><strong>{row.quote_text || 'Video tanpa judul'}</strong><span>{row.category || 'Tanpa kategori'} · {new Date(row.created_at).toLocaleDateString('id-ID')}</span></div><span className={'dashboard-status ' + (row.status === 'completed' ? 'done' : '')}>{row.status === 'completed' ? 'SELESAI' : String(row.status || '—').toUpperCase()}</span></div>)}</div>}
                    </section>
                  </>;
                })()}
              </>}
          </section>}

          <div className={`stats-row ${activeNav !== "Buat Video" ? "history-mode-hidden" : ""}`}>
            <div className="stat-card"><div className="stat-icon purple"><Clapperboard size={17}/></div><div><span>FORMAT OUTPUT</span><strong>Shorts 9:16</strong></div></div>
            <div className="stat-card"><div className="stat-icon blue"><Clock3 size={17}/></div><div><span>DURASI MUSIK</span><strong>40–60 detik</strong></div></div>
            <div className="stat-card"><div className="stat-icon amber"><AudioLines size={17}/></div><div><span>EFEK TULISAN</span><strong>Typewriter</strong></div></div>
          </div>

          <div className={`workspace-grid ${activeNav !== "Buat Video" ? "history-mode-hidden" : ""}`}>
            <section className="editor-column">
              <div className="panel" id="quote-editor">
                <div className="panel-heading"><div className="step-number">01</div><div><h2>Kata-kata bijak</h2><p>Satu video berisi satu kutipan.</p></div><span className="panel-tag">WAJIB</span></div>
                <label className="field-label">KATEGORI KONTEN</label>
                <div className="category-tabs">{CATEGORIES.map(item => <button key={item} className={category === item ? 'selected' : ''} onClick={() => setCategory(item)}>{item}</button>)}</div>
                <label className="field-label quote-label" htmlFor="quote">TULIS KATA-KATA ANDA <span>{quote.length}/500</span></label>
                <textarea id="quote" maxLength={500} value={quote} onChange={e => setQuote(e.target.value)} placeholder="Tuliskan satu kata-kata bijak di sini..." />
                <div className="field-foot"><span>{quoteWords} karakter</span><span>Disarankan 80–180 karakter</span></div>
                </div>

              <div className="panel" id="media-upload">
                <div className="panel-heading"><div className="step-number">02</div><div><h2>Media & musik</h2><p>Unggah aset yang akan dirangkai.</p></div><span className="panel-tag">MP3 + MP4</span></div>
                <div className="upload-grid">
                  <div className="upload-block">
                    <div className="upload-title"><div className="upload-icon video"><FileVideo size={17}/></div><div><strong>Video latar</strong><span>MP4 · sekitar 7–8 detik</span></div></div>
                    <input ref={videoInputRef} type="file" accept="video/mp4,video/*" hidden onChange={e => handleVideo(e.target.files?.[0])}/>
                    <button className={`dropzone ${videoFile ? 'has-file' : ''}`} onClick={() => videoInputRef.current?.click()}>
                      {videoFile ? <><CheckCircle2 size={20}/><strong>{videoFile.name}</strong><span>{videoDuration ? `${videoDuration.toFixed(1)} detik` : 'Memeriksa durasi…'}</span></> : <><Upload size={20}/><strong>Pilih video MP4</strong><span>atau klik untuk menelusuri file</span></>}
                    </button>
                    {videoError && <div className="validation error"><AlertCircle size={13}/>{videoError}</div>}
                    {videoDuration !== null && <div className={`validation ${videoValid ? 'success' : 'error'}`}>{videoValid ? <CheckCircle2 size={13}/> : <AlertCircle size={13}/>}Durasi {videoDuration.toFixed(1)} detik {videoValid ? 'sesuai' : 'di luar rentang yang disarankan'}</div>}
                  </div>
                  <div className="upload-block">
                    <div className="upload-title"><div className="upload-icon audio"><FileAudio size={17}/></div><div><strong>Musik latar</strong><span>MP3 · 40–60 detik</span></div></div>
                    <input ref={audioInputRef} type="file" accept="audio/mpeg,audio/mp3,audio/*" hidden onChange={e => handleAudio(e.target.files?.[0])}/>
                    <button className={`dropzone ${audioFile ? 'has-file' : ''}`} onClick={() => audioInputRef.current?.click()}>
                      {audioFile ? <><CheckCircle2 size={20}/><strong>{audioFile.name}</strong><span>{audioDuration ? formatTime(audioDuration) : 'Memeriksa durasi…'}</span></> : <><Upload size={20}/><strong>Pilih musik MP3</strong><span>atau klik untuk menelusuri file</span></>}
                    </button>
                    {audioError && <div className="validation error"><AlertCircle size={13}/>{audioError}</div>}
                    {audioDuration !== null && <div className={`validation ${audioValid ? 'success' : 'error'}`}>{audioValid ? <CheckCircle2 size={13}/> : <AlertCircle size={13}/>}Durasi {formatTime(audioDuration)} {audioValid ? 'sesuai' : 'harus 40–60 detik'}</div>}
                  </div>
                </div>
                {videoUrl && <video className="hidden-probe" src={videoUrl} muted playsInline onLoadedMetadata={e => setVideoDuration(e.currentTarget.duration)} />}
                {audioUrl && <audio ref={audioRef} className="hidden-probe" src={audioUrl} onLoadedMetadata={e => setAudioDuration(e.currentTarget.duration)} onEnded={() => { setPlaying(false); if (videoRef.current) videoRef.current.pause(); }} />}
                <div className="render-action-row">
                  <div><strong>Siap membuat video?</strong><span>MP3 menentukan durasi akhir. Video latar akan diulang oleh mesin render.</span></div>
                  <button className="button-primary render-button" onClick={createVideoProject} disabled={renderSubmitting || !session}>
                    <Clapperboard size={16}/>{renderSubmitting ? 'Mengunggah & membuat…' : 'Buat Video'}
                  </button>
                </div>
                {!session && <div className="render-hint">Masuk ke akun untuk mengunggah media dan membuat proyek video.</div>}
                {renderSubmission && <div className="render-queue-card">
                  <div className="render-queue-icon">{renderStatus === 'completed' ? <CheckCircle2 size={17}/> : renderStatus === 'failed' ? <AlertCircle size={17}/> : <Clock3 size={17}/>}</div>
                  <div className="render-queue-details">
                    <strong>{renderStatus === 'completed' ? 'Video berhasil dirender' : renderStatus === 'failed' ? 'Render video gagal' : renderStatus === 'rendering' ? 'Sedang membuat video' : 'Proyek masuk antrean'}</strong>
                    <span>ID proyek: {renderSubmission.projectId}</span>
                    <span>Status: {renderStatus.toUpperCase()} · {renderProgress}%</span>
                    {renderError && <span className="render-error-text">{renderError}</span>}
                    {renderDownloadUrl && <a className="render-download-button" href={renderDownloadUrl} target="_blank" rel="noreferrer"><Download size={14}/> Unduh MP4 hasil render</a>}
                  </div>
                  <span className="queue-pill">{renderStatus.toUpperCase()}</span>
                  <div className="render-progress-track"><i style={{ width: `${renderProgress}%` }}/></div>
                </div>}
              </div>

              <div className="panel" id="text-settings">
                <div className="panel-heading"><div className="step-number">03</div><div><h2>Gaya tulisan</h2><p>Atur karakter teks yang tampil di video.</p></div></div>
                <div className="style-preview"><div className="style-preview-icon"><Type size={19}/></div><div><strong>Mesin ketik · Typewriter</strong><span>Huruf muncul satu per satu, lalu tetap tampil sampai musik selesai.</span></div><span className="active-pill">AKTIF</span></div>
                <div className="range-row"><label htmlFor="speed">Kecepatan mengetik</label><span>{typingSpeed} ms / huruf</span></div>
                <input id="speed" className="range-input" type="range" min="25" max="100" step="5" value={typingSpeed} onChange={e => setTypingSpeed(Number(e.target.value))}/>
                <div className="range-labels"><span>Cepat</span><span>Perlahan</span></div>
                <div className="range-row"><label htmlFor="text-size">Ukuran huruf</label><span>{textSize} px</span></div>
                <input id="text-size" className="range-input" type="range" min="42" max="96" step="2" value={textSize} onChange={e => setTextSize(Number(e.target.value))}/>
                <div className="range-labels"><span>Kecil</span><span>Besar</span></div>
                <div className="style-control-grid">
                  <label>Warna teks
                    <select value={textColor} onChange={e => setTextColor(e.target.value)}>
                      <option value="cyan">Biru toska</option><option value="white">Putih</option><option value="gold">Emas</option>
                    </select>
                  </label>
                  <label>Posisi teks
                    <select value={textPosition} onChange={e => setTextPosition(e.target.value)}>
                      <option value="upper">Atas</option><option value="center">Tengah</option><option value="lower">Bawah</option>
                    </select>
                  </label>
                </div>
                <div className="setting-chips"><span>Garis tepi gelap</span><span>Bayangan</span><span>Logo channel tetap</span></div>
              </div>

              <div className="notice-box"><CheckCircle2 size={17}/><p><strong>Video tersimpan di cloud.</strong> Setelah proses render selesai, hasil MP4 akan muncul otomatis di bagian Hasil Video saya.</p></div>
              {notice && <div className="inline-notice">{notice}</div>}
              <div className="form-actions"><button className="button-secondary" onClick={stopPreview}>Hentikan preview</button><button className="button-primary" onClick={startPreview}><Play size={16} fill="currentColor"/> Preview video</button></div>
            </section>

            <aside className="preview-column">
              <div className="preview-panel">
                <div className="preview-header"><div><span className="eyebrow">LIVE PREVIEW</span><h2>Tampilan video</h2></div><span className="ratio-badge">9:16</span></div>
                <div className="phone-stage">
                  <div className="phone-frame">
                    {videoUrl ? <video ref={videoRef} className="preview-video" src={videoUrl} muted playsInline loop onEnded={() => {}} /> : <div className="preview-placeholder"><div className="placeholder-orb"><Video size={25}/></div><strong>Preview video Anda</strong><span>Unggah video MP4 untuk melihat latar.</span></div>}
                    <div className="video-vignette"/>
                    <div className="quote-overlay" style={{position:'absolute',left:0,right:0,top:textPosition==='upper'?'34%':textPosition==='lower'?'64%':'54%',transform:'translateY(-50%)'}}>
                      <div className="quote-category">{category.toUpperCase()}</div>
                      <p style={{fontSize:`clamp(13px, ${textSize/3.2}px, 32px)`,color:textColor==='gold'?'#ffbe23':textColor==='white'?'#ffffff':'#4ce1f0',WebkitTextStroke:'0.45px #10232b',textShadow:'2px 3px 0 #07121a, 0 3px 9px #000'}}>{playing ? typed : quote || 'Kata-kata bijak Anda akan tampil di sini.'}<span className={playing && typed.length < quote.length ? 'type-cursor visible' : 'type-cursor'}>|</span></p>
                      <div className="quote-brand"><span>Kubang</span><strong>Kata</strong><i>✒</i></div>
                    </div>
                    <div className="phone-bottom"><span>SHORTS PREVIEW</span><span>● ● ●</span></div>
                  </div>
                </div>
                <div className="preview-controls"><button className={playing ? 'control-playing' : ''} onClick={playing ? stopPreview : startPreview}><Play size={15} fill="currentColor"/>{playing ? 'Sedang preview' : 'Putar preview'}</button><span><span className="live-dot"/> {playing ? 'LIVE' : 'SIAP'}</span></div>
                <div className="preview-audio">{audioUrl ? <><Music2 size={15}/><div><strong>{audioFile?.name}</strong><span>{audioDuration ? formatTime(audioDuration) : 'Membaca durasi'}</span></div></> : <><Music2 size={15}/><div><strong>Belum ada musik</strong><span>Unggah MP3 untuk preview penuh</span></div></>}</div>
              </div>

              <div className="output-card"><div className="output-heading"><Sparkles size={16}/><strong>Spesifikasi output</strong></div><div className="output-line"><span>Resolusi</span><b>1080 × 1920</b></div><div className="output-line"><span>Format</span><b>MP4 · H.264</b></div><div className="output-line"><span>Frame rate</span><b>30 FPS</b></div><div className="output-line"><span>Durasi</span><b>{audioDuration ? formatTime(audioDuration) : 'Mengikuti MP3'}</b></div><div className="output-line"><span>Loop video</span><b>Seamless adaptif</b></div><div className="output-line"><span>Audio</span><b>Track kontinu</b></div><div className="output-foot"><Gauge size={14}/> Mesin render akan memvalidasi kualitas loop sebelum ekspor.</div></div>
            </aside>
          </div>
          {(activeNav === 'Hasil Video' || activeNav === 'Video OK') && <section className="panel standalone-history" id="render-output">
            <div className="panel-heading">
              <div className="step-number"><Film size={16}/></div>
              <div><h2>{activeNav === 'Video OK' ? 'Video OK' : 'Video hasil saya'}</h2><p>{activeNav === 'Video OK' ? 'Video yang Anda pindahkan secara manual ke folder Video OK.' : 'Semua video hasil render. Pindahkan video pilihan Anda ke Video OK.'}</p></div>
              <button className="history-refresh-button" onClick={() => setHistoryRefresh(value => value + 1)}>Muat ulang</button>
            </div>
            {activeNav === 'Hasil Video' && <div className="history-category-tabs" role="tablist" aria-label="Filter kategori video">
              {['Semua', 'Kehidupan', 'Renungan', 'Motivasi'].map(category => <button key={category} type="button" role="tab" aria-selected={historyCategory === category} className={historyCategory === category ? 'active' : ''} onClick={() => setHistoryCategory(category)}>{category}</button>)}
            </div>}
            <input ref={thumbnailInputRef} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={event => uploadCustomThumbnail(event.target.files?.[0])}/>
            {thumbnailNotice && <div className="inline-notice thumbnail-notice">{thumbnailNotice}</div>}
            {!session ? <div className="quotes-empty">Masuk ke akun untuk melihat hasil video Anda.</div>
              : historyLoading ? <div className="quotes-empty">Memuat hasil video…</div>
              : historyError ? <div className="quotes-empty">{historyError}</div>
              : (activeNav === 'Video OK' ? renderHistory.filter(item => item.is_video_ok) : renderHistory.filter(item => !item.is_video_ok)).filter(item => activeNav !== 'Hasil Video' || historyCategory === 'Semua' || item.category === historyCategory).length === 0 ? <div className="quotes-empty">{activeNav === 'Video OK' ? 'Belum ada video yang dipindahkan ke sini.' : 'Belum ada video di Hasil Video.'}</div>
              : <div className="render-history-grid">{(activeNav === 'Video OK' ? renderHistory.filter(item => item.is_video_ok) : renderHistory.filter(item => !item.is_video_ok)).filter(item => activeNav !== 'Hasil Video' || historyCategory === 'Semua' || item.category === historyCategory).map(item => <article className="video-result-card" key={item.id}>
                  <a className="video-result-cover" href={item.signedUrl || undefined} target={item.signedUrl ? "_blank" : undefined} rel="noreferrer" aria-label="Tonton video">
                    {item.thumbnailUrl
                      ? <img src={item.thumbnailUrl} alt="Thumbnail video Shorts"/>
                      : item.signedUrl
                        ? <video src={item.signedUrl} muted playsInline preload="metadata"/>
                        : <div className="video-result-placeholder"><Film size={25}/><span>KUBANGKATA</span></div>}
                    <span className={`video-result-status ${item.status === 'completed' ? 'is-completed' : ''}`}>{item.status === 'completed' ? 'SELESAI' : String(item.status || 'UNKNOWN').toUpperCase()}</span>
                    {item.signedUrl && <span className="video-result-play"><Play size={18} fill="currentColor"/></span>}
                  </a>
                  <div className="video-result-info">
                    <strong title={item.quote_text || 'Video tanpa judul'}>{item.quote_text || 'Video tanpa judul'}</strong>
                    <span>{item.output_duration_seconds ? formatTime(Number(item.output_duration_seconds)) : '—'} · {new Date(item.created_at).toLocaleDateString('id-ID')}</span>
                    {item.thumbnail_usage && <span title="Pemakaian token AI untuk thumbnail terakhir">AI Thumbnail: {Number(item.thumbnail_usage.total_tokens || 0).toLocaleString('id-ID')} token · US${Number(item.thumbnail_cost_usd || 0).toFixed(6)}</span>}
                    {(item.render_error || item.linkError) && <span className="video-result-error">{item.render_error || item.linkError}</span>}
                    <details className="video-result-menu">
                      <summary aria-label="Menu video">⋮</summary>
                      <div className="video-result-menu-pop">
                        {item.signedUrl && <><a href={item.signedUrl} target="_blank" rel="noreferrer"><Play size={13}/> Tonton Video</a><a href={item.signedUrl} download="kubangkata-short.mp4"><Download size={13}/> Download MP4</a></>}
                        {item.thumbnailDownloadUrl && <a href={item.thumbnailDownloadUrl}><Download size={13}/> Download Thumbnail</a>}
                        <button onClick={() => moveProject(item, !item.is_video_ok)} disabled={projectActionBusy === item.id}><FolderInput size={13}/>{projectActionBusy === item.id ? 'Memproses…' : item.is_video_ok ? 'Kembalikan ke Hasil Video' : 'Pindah ke Video OK'}</button>
                        <div className="video-result-menu-divider" aria-hidden="true"/>
                        <span className="video-result-menu-status">Pindahkan kategori</span>
                        {['Motivasi', 'Renungan', 'Kehidupan'].filter(name => name !== item.category).map(name => <button key={name} onClick={() => moveProjectCategory(item, name)} disabled={projectActionBusy === item.id}><FolderInput size={13}/>{projectActionBusy === item.id ? 'Memproses…' : 'Pindah ke ' + name}</button>)}
                        <button onClick={() => editProject(item)} disabled={projectActionBusy === item.id}><Pencil size={13}/> Edit</button>
                        <button onClick={() => deleteProject(item)} disabled={projectActionBusy === item.id}><Trash2 size={13}/> Hapus</button>
                        <button onClick={() => openThumbnailUpload(item)} disabled={thumbnailBusy === item.id}><Upload size={13}/>{thumbnailBusy === item.id ? 'Mengunggah…' : 'Upload Thumbnail'}</button>
                        {item.status === 'completed' && <button onClick={() => generateThumbnail(item)} disabled={thumbnailBusy === item.id}><Sparkles size={13}/>{thumbnailBusy === item.id ? 'Membuat…' : item.thumbnailUrl ? 'Buat ulang Thumbnail' : 'Buat Thumbnail Shorts'}</button>}
                        {item.status !== 'completed' && <span className="video-result-menu-status">{String(item.status || 'UNKNOWN').toUpperCase()}</span>}
                        {item.status === 'completed' && !item.signedUrl && <span className="video-result-menu-status">Tautan video belum tersedia</span>}
                      </div>
                    </details>
                  </div>
                </article>)}</div>}
          </section>}
          {authNotice && <div className="inline-notice">{authNotice}</div>}
          <footer className="footer"><span>© 2026 KUBANGKATA STUDIO</span><span>CREATE SOMETHING MEANINGFUL.</span></footer>
        </div>
      </main>
      {authOpen && <AuthDialog onClose={() => setAuthOpen(false)} onSuccess={() => { setAuthOpen(false); setAuthNotice("Berhasil masuk. Akun siap digunakan."); }} />}
    </div>
  );
}

createRoot(document.getElementById('root')).render(<App />);
