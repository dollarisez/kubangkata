import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  AudioLines, ArrowDown, ArrowUp, Captions, Clapperboard, Download, FileAudio, FileVideo, Film, FolderOpen,
  Gauge, LayoutDashboard, Music2, Play, Plus, Settings2, Sparkles, Square, Upload,
  Video, Youtube, WandSparkles, X, CheckCircle2, AlertCircle, Type, Clock3, FolderInput, Pencil, Trash2
} from 'lucide-react';
import './styles.css';
import { supabase } from './lib/supabase';
import AuthDialog from './AuthDialog.jsx';
import YoutubeReview from './YoutubeReview.jsx';
import ProduksiKata from './ProduksiKata.jsx';
import SusunLatar from './SusunLatar.jsx';
import kubangkataLogo from '../render-worker/assets/kubangkata-logo.png';

const CATEGORIES = ['Kehidupan', 'Renungan', 'Motivasi'];
const SAMPLE_QUOTE = '';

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

function formatSubtitleTime(seconds) {
  const milliseconds = Math.max(0, Math.round(Number(seconds || 0) * 1000));
  const minutes = Math.floor(milliseconds / 60000);
  const secondsPart = Math.floor(milliseconds / 1000) % 60;
  const millis = milliseconds % 1000;
  return `${String(minutes).padStart(2, '0')}:${String(secondsPart).padStart(2, '0')}.${String(millis).padStart(3, '0')}`;
}

function makeDownloadName(project, suffix = '') {
  const title = String(project?.quote_text || project?.category || 'video-kubangkata')
    .normalize('NFKD')
    .replace(/[\\u0300-\\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase()
    .slice(0, 72)
    .replace(/-+$/g, '') || 'video-kubangkata';
  return title + (suffix ? '-' + suffix : '');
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
  const [youtubeMetadataBusy, setYoutubeMetadataBusy] = useState('');
  const [thumbnailNotice, setThumbnailNotice] = useState('');
  const [projectActionBusy, setProjectActionBusy] = useState('');
  const [bulkDeleteBusy, setBulkDeleteBusy] = useState(false);
  const [bulkDownloadBusy, setBulkDownloadBusy] = useState('');
  const [youtubeConnecting, setYoutubeConnecting] = useState(false);
  const [youtubeNotice, setYoutubeNotice] = useState('');
  const [thumbnailUploadProject, setThumbnailUploadProject] = useState(null);
  const [renderSubmitting, setRenderSubmitting] = useState(false);
  const [renderSubmission, setRenderSubmission] = useState(null);
  const [renderStatus, setRenderStatus] = useState('queued');
  const [renderProgress, setRenderProgress] = useState(0);
  const [renderError, setRenderError] = useState('');
  const [renderDownloadUrl, setRenderDownloadUrl] = useState('');
  const [category, setCategory] = useState('Kehidupan');
  const [creationMode, setCreationMode] = useState('standard');
  const [editingProject, setEditingProject] = useState(null);
  const [editingLoadMessage, setEditingLoadMessage] = useState('');
  const [quote, setQuote] = useState(SAMPLE_QUOTE);
  const [subtitleCorrections, setSubtitleCorrections] = useState('');
  const [subtitleCues, setSubtitleCues] = useState([]);
  const [typingSpeed, setTypingSpeed] = useState(() => Math.max(25, Math.min(100, Number(readEditorPreference('typingSpeed', 55)) || 55)));
  const [textSize, setTextSize] = useState(() => Math.max(42, Math.min(96, Number(readEditorPreference('textSize', 72)) || 72)));
  const [textColor, setTextColor] = useState(() => ['cyan','white','gold'].includes(readEditorPreference('textColor','cyan')) ? readEditorPreference('textColor','cyan') : 'cyan');
  const [textPosition, setTextPosition] = useState(() => ['upper','center','lower'].includes(readEditorPreference('textPosition','center')) ? readEditorPreference('textPosition','center') : 'center');
  const [videoFile, setVideoFile] = useState(null);
  const [videoMode, setVideoMode] = useState('loop');
  const [sequenceVideos, setSequenceVideos] = useState([]);
  const [crossfadeSeconds, setCrossfadeSeconds] = useState(0.5);
  const [previewSequenceIndex, setPreviewSequenceIndex] = useState(0);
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
  const sequenceInputRef = useRef(null);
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
      const allProjects = [];
      const pageSize = 1000;
      let historyErrorResult = null;
      for (let offset = 0; ; offset += pageSize) {
        const { data, error } = await supabase.from('video_projects')
          .select('id, category, quote_text, project_settings, status, output_bucket, output_path, output_duration_seconds, created_at, render_error, thumbnail_path, thumbnail_usage, thumbnail_cost_usd, thumbnail_generated_at, is_video_ok, youtube_title, youtube_description, youtube_tags, youtube_metadata_status, youtube_metadata_generated_at')
          .eq('user_id', session.user.id)
          .order('created_at', { ascending: false })
          .range(offset, offset + pageSize - 1);
        if (error) { historyErrorResult = error; break; }
        allProjects.push(...(data || []));
        if (!data || data.length < pageSize) break;
      }
      if (!active) return;
      if (historyErrorResult) {
        setHistoryError('Gagal memuat hasil video: ' + historyErrorResult.message);
        setRenderHistory([]);
        setHistoryLoading(false);
        return;
      }
      const projects = await Promise.all(allProjects.map(async project => {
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

  const connectYouTube = async () => {
    if (!session?.user?.id) { setAuthOpen(true); return; }
    if (!supabase || youtubeConnecting) return;
    setYoutubeConnecting(true);
    setYoutubeNotice('Membuka halaman izin Google…');
    try {
      const { data, error } = await supabase.functions.invoke('youtube-oauth-start', { body: {} });
      if (error) {
        let detail = error.message || 'Gagal memulai koneksi YouTube.';
        try {
          const response = error.context;
          if (response && typeof response.clone === 'function') {
            const payload = await response.clone().json();
            if (payload?.error) detail = payload.error;
          }
        } catch {}
        throw new Error(detail);
      }
      if (!data?.url) throw new Error(data?.error || 'Google tidak memberikan alamat otorisasi.');
      window.location.assign(data.url);
    } catch (error) {
      setYoutubeNotice('Gagal menghubungkan YouTube: ' + (error.message || 'Kesalahan tidak diketahui.'));
      setYoutubeConnecting(false);
    }
  };

  useEffect(() => {
    const status = new URLSearchParams(window.location.search).get('youtube_oauth');
    if (!status) return;
    const messages = {
      connected: 'Channel YouTube berhasil dihubungkan. Token tersimpan dengan enkripsi.',
      denied: 'Izin Google dibatalkan. Belum ada channel yang dihubungkan.',
      invalid: 'Respons OAuth tidak valid. Silakan coba hubungkan kembali.',
      expired: 'Sesi izin Google kedaluwarsa. Silakan coba lagi.',
      token_error: 'Google gagal memberikan token akses. Periksa konfigurasi OAuth.',
      refresh_token_missing: 'Google tidak mengirim Refresh Token. Cabut akses aplikasi di akun Google lalu hubungkan kembali.',
      channel_not_found: 'Akun Google belum memiliki channel YouTube yang dapat diakses.',
      save_error: 'Channel ditemukan, tetapi data koneksi gagal disimpan.',
      server_error: 'Terjadi kesalahan konfigurasi di server OAuth.'
    };
    setYoutubeNotice(messages[status] || 'Proses koneksi YouTube selesai dengan status: ' + status);
    const cleanUrl = new URL(window.location.href);
    cleanUrl.searchParams.delete('youtube_oauth');
    window.history.replaceState({}, '', cleanUrl.toString());
    setActiveNav('YouTube');
  }, []);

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

  const generateYoutubeMetadata = async (project) => {
    if (!session?.user?.id || !supabase || youtubeMetadataBusy) return;
    setYoutubeMetadataBusy(project.id);
    setThumbnailNotice('Sedang membuat instrumen YouTube otomatis…');
    try {
      const { data, error } = await supabase.functions.invoke('generate-youtube-metadata', { body: { project_id: project.id } });
      if (error) {
        let detail = error.message || 'Gagal membuat instrumen YouTube.';
        try { const response = error.context; if (response && typeof response.clone === 'function') { const payload = await response.clone().json(); if (payload?.error) detail = payload.error; } } catch {}
        throw new Error(detail);
      }
      if (!data?.success) throw new Error(data?.error || 'Sistem belum mengonfirmasi pembuatan metadata.');
      setRenderHistory(rows => rows.map(row => row.id === project.id ? { ...row, youtube_title: data.title, youtube_description: data.description, youtube_tags: data.tags, youtube_metadata_status: 'ready', youtube_metadata_generated_at: new Date().toISOString() } : row));
      setThumbnailNotice('Instrumen YouTube berhasil dibuat dan disimpan. Judul, deskripsi, dan tag bisa diperiksa atau diedit di menu YouTube. Playlist otomatis: ' + data.playlist + '. Audiens: ' + data.audience_label + '. Pengungkapan konten sintetis perlu ditinjau sebelum upload.');
    } catch (error) {
      setThumbnailNotice('Gagal membuat instrumen YouTube: ' + (error.message || 'Kesalahan tidak diketahui.'));
    } finally { setYoutubeMetadataBusy(''); }
  };

  const generateAllYoutubeMetadata = async () => {
    if (!session?.user?.id || !supabase || youtubeMetadataBusy) return;
    const pending = renderHistory.filter(item => item.is_video_ok && item.status === 'completed' && item.output_bucket && item.output_path && item.youtube_metadata_status !== 'ready');
    if (!pending.length) {
      setThumbnailNotice('Semua video di Video OK sudah memiliki Instrumen YouTube.');
      return;
    }
    setYoutubeMetadataBusy('bulk');
    setThumbnailNotice('Membuat Instrumen YouTube: 0/' + pending.length + '…');
    let success = 0;
    const failures = [];
    for (const project of pending) {
      try {
        const { data, error } = await supabase.functions.invoke('generate-youtube-metadata', { body: { project_id: project.id } });
        if (error) {
          let detail = error.message || 'Gagal membuat instrumen YouTube.';
          try { const response = error.context; if (response && typeof response.clone === 'function') { const payload = await response.clone().json(); if (payload?.error) detail = payload.error; } } catch {}
          throw new Error(detail);
        }
        if (!data?.success) throw new Error(data?.error || 'Sistem belum mengonfirmasi pembuatan metadata.');
        success += 1;
        setRenderHistory(rows => rows.map(row => row.id === project.id ? { ...row, youtube_title: data.title, youtube_description: data.description, youtube_tags: data.tags, youtube_metadata_status: 'ready', youtube_metadata_generated_at: new Date().toISOString() } : row));
        setThumbnailNotice('Membuat Instrumen YouTube: ' + success + '/' + pending.length + '…');
      } catch (error) {
        failures.push((project.project_settings?.display_title || project.quote_text || project.id) + ': ' + (error.message || 'Kesalahan tidak diketahui.'));
      }
    }
    setYoutubeMetadataBusy('');
    setHistoryRefresh(value => value + 1);
    setThumbnailNotice(failures.length
      ? 'Selesai: ' + success + ' instrumen berhasil dibuat, ' + failures.length + ' gagal. ' + failures.join(' | ')
      : 'Berhasil membuat Instrumen YouTube untuk ' + success + ' video. Semua judul, deskripsi, dan tag tersimpan.');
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

  const renameProjectTitle = async (project) => {
    if (!session?.user?.id || !supabase) return;
    const currentTitle = String(project.project_settings?.display_title || project.quote_text || '');
    const nextTitle = window.prompt('Masukkan judul video:', currentTitle);
    if (nextTitle === null) return;
    const title = nextTitle.trim();
    if (!title) {
      setThumbnailNotice('Judul video tidak boleh kosong.');
      return;
    }
    setProjectActionBusy(project.id);
    try {
      const settings = project.project_settings && typeof project.project_settings === 'object' ? project.project_settings : {};
      const { error } = await supabase.from('video_projects')
        .update({ project_settings: { ...settings, display_title: title } })
        .eq('id', project.id).eq('user_id', session.user.id);
      if (error) throw error;
      setRenderHistory(rows => rows.map(row => row.id === project.id
        ? { ...row, project_settings: { ...(row.project_settings || {}), display_title: title } } : row));
      setThumbnailNotice('Judul video berhasil diperbarui.');
    } catch (error) {
      setThumbnailNotice('Gagal mengubah judul: ' + (error.message || 'Kesalahan tidak diketahui.'));
    } finally {
      setProjectActionBusy('');
    }
  };

  const editProject = async (project, options = {}) => {
    const focusSubtitle = options.focusSubtitle === true;
    if (!session?.user?.id || !supabase) return;
    setProjectActionBusy(project.id);
    setThumbnailNotice('');
    setEditingLoadMessage('Membuka data proyek…');
    setEditingProject(null);
    setCreationMode('standard');
    setVideoFile(null); setVideoUrl(''); setVideoDuration(null);
    setSequenceVideos([]); setAudioFile(null); setAudioUrl(''); setAudioDuration(null);
    setRenderSubmission(null); setRenderError(''); setRenderDownloadUrl('');
    setActiveNav('Buat Video');
    window.setTimeout(() => document.getElementById('quote-editor')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 80);
    try {
      const { data: fullProject, error: projectError } = await supabase.from('video_projects')
        .select('*').eq('id', project.id).eq('user_id', session.user.id).maybeSingle();
      if (projectError || !fullProject) throw new Error(projectError?.message || 'Data proyek tidak ditemukan.');

      const settings = fullProject.project_settings || {};
      const sequence = Array.isArray(settings.background_sequence)
        ? [...settings.background_sequence].sort((a, b) => Number(a.order || 0) - Number(b.order || 0))
        : [];

      // Isi seluruh data teks dan pengaturan lebih dulu agar editor tidak tampak kosong
      // ketika file media yang besar masih sedang diunduh.
      setEditingProject(fullProject);
      setCategory(fullProject.category || 'Kehidupan');
      setQuote(fullProject.quote_text || '');
      setSubtitleCorrections(Object.entries(settings.subtitle_corrections || {}).map(([a, b]) => a + '=' + b).join('\n'));
      setSubtitleCues(Array.isArray(settings.subtitle_cues) ? settings.subtitle_cues.map(cue => ({ start: Number(cue.start) || 0, end: Number(cue.end) || 0, text: String(cue.text || '') })) : []);
      setTypingSpeed(Number(fullProject.typing_speed_ms) || 55);
      setTextSize(Number(fullProject.text_size) || 72);
      setTextColor(['cyan', 'white', 'gold'].includes(fullProject.text_color) ? fullProject.text_color : 'cyan');
      setTextPosition(['upper', 'center', 'lower'].includes(fullProject.text_position) ? fullProject.text_position : 'center');
      const mode = settings.background_mode === 'sequence' ? 'sequence' : 'loop';
      setVideoMode(mode);
      setCrossfadeSeconds(Number(settings.crossfade_seconds) || 0.5);
      setNotice('Data proyek berhasil dimuat. Sedang mengambil file musik dan video latar…');
      setEditingLoadMessage('Data proyek dimuat. Mengunduh file musik dan video latar…');

      const ids = [...new Set([fullProject.music_asset_id, fullProject.background_asset_id, ...sequence.map(x => x.asset_id)].filter(Boolean))];
      if (!ids.length) throw new Error('ID media sumber tidak tersimpan pada proyek ini.');
      const { data: assets, error: assetsError } = await supabase.from('media_assets')
        .select('id, asset_type, storage_bucket, storage_path, original_name, mime_type, duration_seconds, file_size_bytes')
        .in('id', ids).eq('user_id', session.user.id);
      if (assetsError) throw assetsError;
      const byId = new Map((assets || []).map(asset => [asset.id, asset]));
      const toFile = async (asset, index, total) => {
        if (!asset) throw new Error('Data media sumber tidak ditemukan di database.');
        const name = asset.original_name || 'media';
        const sizeMb = Number(asset.file_size_bytes) > 0 ? ' (' + (Number(asset.file_size_bytes) / 1048576).toFixed(1) + ' MB)' : '';
        setEditingLoadMessage('Mengunduh media ' + (index + 1) + '/' + total + ': ' + name + sizeMb + '…');
        const signedResult = await Promise.race([
          supabase.storage.from(asset.storage_bucket).createSignedUrl(asset.storage_path, 1800),
          new Promise((_, reject) => window.setTimeout(() => reject(new Error('Waktu habis saat meminta tautan ' + name + '.')), 20000))
        ]);
        const { data: signed, error } = signedResult;
        if (error || !signed?.signedUrl) throw new Error('Gagal membuka ' + name + ': ' + (error?.message || 'URL tidak tersedia.'));
        const controller = new AbortController();
        const timeout = window.setTimeout(() => controller.abort(), 120000);
        try {
          const response = await fetch(signed.signedUrl, { signal: controller.signal });
          if (!response.ok) throw new Error('Gagal mengunduh ' + name + ' (HTTP ' + response.status + ').');
          const blob = await response.blob();
          setEditingLoadMessage('Media ' + (index + 1) + '/' + total + ' berhasil dimuat: ' + name + '.');
          return new File([blob], name, { type: asset.mime_type || blob.type || 'application/octet-stream' });
        } catch (downloadError) {
          if (downloadError.name === 'AbortError') throw new Error('Unduhan ' + name + ' melewati batas 2 menit. Periksa koneksi atau akses Storage.');
          throw downloadError;
        } finally {
          window.clearTimeout(timeout);
        }
      };

      const subtitleOnly = settings.subtitle_only === true;
      const musicAsset = byId.get(fullProject.music_asset_id);
      const mediaAssets = subtitleOnly
        ? [byId.get(fullProject.background_asset_id)]
        : (mode === 'loop'
          ? [musicAsset, byId.get(fullProject.background_asset_id)]
          : [musicAsset, ...sequence.map(entry => byId.get(entry.asset_id))]);
      // Batasi unduhan paralel agar banyak klip latar tidak membebani koneksi browser/Storage.
      const mediaFiles = [];
      const downloadBatchSize = 3;
      for (let start = 0; start < mediaAssets.length; start += downloadBatchSize) {
        const batch = await Promise.all(
          mediaAssets.slice(start, start + downloadBatchSize)
            .map((asset, offset) => toFile(asset, start + offset, mediaAssets.length))
        );
        mediaFiles.push(...batch);
      }
      const musicFile = subtitleOnly ? null : mediaFiles[0];
      let bgFile = null;
      let bgUrl = '';
      let bgDuration = null;
      let seq = [];
      if (mode === 'loop') {
        bgFile = mediaFiles[subtitleOnly ? 0 : 1];
        bgUrl = URL.createObjectURL(bgFile);
        bgDuration = Number(byId.get(fullProject.background_asset_id)?.duration_seconds) || null;
      } else {
        seq = sequence.map((entry, index) => {
          const asset = byId.get(entry.asset_id);
          const file = mediaFiles[index + 1];
          return { id: crypto.randomUUID(), file, url: URL.createObjectURL(file), duration: Number(entry.source_duration_seconds || asset?.duration_seconds) || null, trimStart: Number(entry.start_seconds) || 0, trimEnd: Number(entry.end_seconds) || Number(entry.source_duration_seconds || asset?.duration_seconds) || null, speed: Number(entry.speed) || 1 };
        });
      }

      if (videoUrl) URL.revokeObjectURL(videoUrl);
      if (audioUrl) URL.revokeObjectURL(audioUrl);
      setCreationMode(subtitleOnly ? 'subtitle_only' : 'standard');
      setVideoFile(bgFile); setVideoUrl(bgUrl); setVideoDuration(bgDuration);
      setSequenceVideos(seq);
      setAudioFile(musicFile); setAudioUrl(musicFile ? URL.createObjectURL(musicFile) : '');
      setAudioDuration(subtitleOnly ? null : (Number(musicAsset?.duration_seconds) || null));
      setVideoError(''); setAudioError('');
      setNotice('Mode edit aktif. Semua data dan media sumber berhasil dimuat. Ubah bagian yang diperlukan, lalu klik Simpan & Render Ulang.');
      setEditingLoadMessage('');
    } catch (error) {
      setEditingLoadMessage('Data proyek terbuka, tetapi media gagal dimuat: ' + (error.message || 'Kesalahan tidak diketahui.'));
    } finally {
      setProjectActionBusy('');
      if (focusSubtitle) window.setTimeout(() => document.getElementById('subtitle-corrections')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 120);
    }
  };

  const deleteAllHasilVideo = async () => {
    if (!session?.user?.id || !supabase || bulkDeleteBusy) return;
    const targets = renderHistory.filter(item => !item.is_video_ok);
    if (!targets.length) { setThumbnailNotice('Tidak ada video di Hasil Video untuk dihapus.'); return; }
    if (!window.confirm(`Hapus semua ${targets.length} video dari Hasil Video? File MP4 dan thumbnail terkait akan ikut dihapus. Video di Video OK tidak akan disentuh.`)) return;
    setBulkDeleteBusy(true); setThumbnailNotice('');
    let deleted = 0, failed = 0;
    for (const item of targets) {
      try {
        if (item.output_path && item.output_bucket) {
          const { error } = await supabase.storage.from(item.output_bucket).remove([item.output_path]);
          if (error) throw error;
        }
        if (item.thumbnail_path) {
          const { error } = await supabase.storage.from('youtube-thumbnails').remove([item.thumbnail_path]);
          if (error) throw error;
        }
        const { error } = await supabase.from('video_projects').delete().eq('id', item.id).eq('user_id', session.user.id).eq('is_video_ok', false);
        if (error) throw error;
        deleted++;
      } catch (error) { failed++; }
    }
    setThumbnailNotice(failed ? `${deleted} video dihapus, ${failed} gagal. Video OK tetap aman.` : `Berhasil menghapus ${deleted} video dari Hasil Video. Video OK tetap aman.`);
    setHistoryRefresh(value => value + 1);
    setBulkDeleteBusy(false);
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
  const downloadAllVideoOk = async (kind) => {
    const items = renderHistory.filter(item => item.is_video_ok && item.status === 'completed' && (kind === 'video' ? item.signedUrl : item.thumbnailDownloadUrl));
    if (!items.length) {
      setThumbnailNotice(kind === 'video' ? 'Belum ada file MP4 Video OK yang siap diunduh.' : 'Belum ada thumbnail Video OK yang siap diunduh.');
      return;
    }
    if (bulkDownloadBusy) return;
    setBulkDownloadBusy(kind);
    let completed = 0;
    const label = kind === 'video' ? 'video' : 'thumbnail';
    setThumbnailNotice('Menyiapkan ' + items.length + ' ' + label + ' untuk diunduh…');
    try {
      for (const [index, item] of items.entries()) {
        const url = kind === 'video' ? item.signedUrl : item.thumbnailDownloadUrl;
        const response = await fetch(url);
        if (!response.ok) throw new Error('Gagal mengambil ' + label + ' ke-' + (index + 1) + '.');
        const blob = await response.blob();
        const objectUrl = URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = objectUrl;
        anchor.download = kind === 'video' ? makeDownloadName(item) + '.mp4' : makeDownloadName(item, 'thumbnail') + '.png';
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60000);
        completed += 1;
        setThumbnailNotice('Mengunduh ' + label + ': ' + completed + '/' + items.length);
        await new Promise(resolve => window.setTimeout(resolve, 350));
      }
      setThumbnailNotice('Selesai. ' + completed + ' ' + label + ' Video OK sudah dikirim ke unduhan browser.');
    } catch (error) {
      setThumbnailNotice('Unduhan berhenti setelah ' + completed + ' dari ' + items.length + ' file. ' + (error.message || 'Periksa koneksi lalu coba lagi.'));
    } finally {
      setBulkDownloadBusy('');
    }
  };

  const generateThumbnail = async (project) => {
    if (!session?.user?.id) { setAuthOpen(true); return; }
    if (!supabase) { setThumbnailNotice('Koneksi database belum siap. Muat ulang halaman lalu coba lagi.'); return; }
    if (thumbnailBusy) return;
    setThumbnailBusy(project.id);
    setThumbnailNotice('Sedang membuat thumbnail Shorts dengan AI. Proses ini bisa memerlukan waktu hingga beberapa menit; jangan tutup halaman.');
    try {
      const { data, error } = await supabase.functions.invoke('generate-thumbnail', { body: { project_id: project.id } });
      if (error) {
        let detail = error.message || 'Gagal memanggil generator thumbnail.';
        try {
          const response = error.context;
          if (response && typeof response.clone === 'function') {
            const payload = await response.clone().json();
            if (payload?.error) detail = payload.error;
          }
        } catch {}
        throw new Error(detail);
      }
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
  const audioValid = audioDuration !== null && Number.isFinite(audioDuration) && audioDuration > 0;
  const videoValid = videoDuration !== null && Number.isFinite(videoDuration) && videoDuration > 0 && (creationMode === 'subtitle_only' || (videoDuration >= 6.5 && videoDuration <= 9));
  const sequenceClipDurations = sequenceVideos.map(item => Math.max(0, Math.min(item.duration || 0, (item.trimEnd ?? item.duration ?? 0)) - (item.trimStart || 0)) / Math.max(0.25, Number(item.speed) || 1));
  const sequenceFadeDurations = sequenceClipDurations.slice(1).map((duration, index) => Math.min(crossfadeSeconds, sequenceClipDurations[index] / 5, duration / 5));
  const sequenceEffectiveDuration = sequenceClipDurations.reduce((sum, duration) => sum + duration, 0) - sequenceFadeDurations.reduce((sum, fade) => sum + fade, 0);
  const sequenceReady = sequenceVideos.length > 0 && sequenceVideos.every((item, index) => Number.isFinite(item.duration) && item.duration > 0 && sequenceClipDurations[index] >= 0.1) && sequenceEffectiveDuration >= (audioDuration || Infinity);
  const activeVideoReady = creationMode === 'subtitle_only' ? Boolean(videoFile && videoValid) : (videoMode === 'loop' ? Boolean(videoFile && videoValid) : sequenceReady);
  const canPreview = creationMode === 'subtitle_only' ? Boolean(videoUrl) : (videoMode === 'loop' ? Boolean(videoUrl) : sequenceVideos.length > 0) && Boolean(audioUrl);

  useEffect(() => {
    if (!playing || videoMode !== 'sequence' || !sequenceVideos.length) return;
    const video = videoRef.current;
    if (!video) return;
    video.currentTime = Math.max(0, sequenceVideos[previewSequenceIndex]?.trimStart || 0);
    video.playbackRate = Math.max(0.25, Number(sequenceVideos[previewSequenceIndex]?.speed) || 1);
    video.play().catch(() => {});
  }, [previewSequenceIndex, playing, videoMode, sequenceVideos.length]);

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

  const addSequenceVideos = (files) => {
    const accepted = Array.from(files || []).filter(file => file.type === 'video/mp4' || file.name.toLowerCase().endsWith('.mp4'));
    const rejected = Array.from(files || []).length - accepted.length;
    if (rejected) setVideoError(`${rejected} file dilewati. Format video harus MP4.`);
    if (!accepted.length) return;
    const additions = accepted.map(file => ({ id: crypto.randomUUID(), file, url: URL.createObjectURL(file), duration: null, trimStart: 0, trimEnd: null, speed: 1 }));
    setSequenceVideos(current => [...current, ...additions]);
    setVideoError('');
  };

  const updateSequenceDuration = (id, duration) => {
    setSequenceVideos(current => current.map(item => item.id === id ? { ...item, duration, trimEnd: item.trimEnd == null ? duration : Math.min(item.trimEnd, duration) } : item));
  };

  const updateSequenceSpeed = (id, speed) => setSequenceVideos(current => current.map(item => item.id === id ? { ...item, speed: Number(speed) || 1 } : item));

  const updateSequenceTrim = (id, field, value) => {
    const number = Math.max(0, Number(value) || 0);
    setSequenceVideos(current => current.map(item => {
      if (item.id !== id) return item;
      const end = item.duration || 0;
      if (field === 'trimStart') return { ...item, trimStart: Math.min(number, Math.max(0, (item.trimEnd ?? end) - 0.1)) };
      return { ...item, trimEnd: Math.min(end, Math.max((item.trimStart || 0) + 0.1, number)) };
    }));
  };

  const removeSequenceVideo = (id) => {
    setSequenceVideos(current => {
      const removed = current.find(item => item.id === id);
      if (removed?.url) URL.revokeObjectURL(removed.url);
      return current.filter(item => item.id !== id);
    });
  };

  const moveSequenceVideo = (index, direction) => {
    setSequenceVideos(current => {
      const target = index + direction;
      if (index < 0 || index >= current.length || target < 0 || target >= current.length) return current;
      const next = [...current];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  };

  const handleAudio = (file) => {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.mp3') && file.type !== 'audio/mpeg') { setAudioError('Format harus MP3.'); return; }
    if (audioUrl) URL.revokeObjectURL(audioUrl);
    const url = URL.createObjectURL(file);
    setAudioFile(file); setAudioUrl(url); setAudioDuration(null); setAudioError('');
  };

  const startPreview = async () => {
    if (!canPreview) { setNotice(creationMode === 'subtitle_only' ? 'Pilih video MP4 terlebih dahulu.' : 'Lengkapi video MP4 dan musik MP3 terlebih dahulu.'); return; }
    if (creationMode === 'standard' && !audioValid) { setNotice('Pilih musik MP3 dan tunggu durasinya terbaca.'); return; }
    if (creationMode === 'standard' && videoMode === 'loop' && !activeVideoReady) { setNotice('Durasi video tunggal harus 6,5–9 detik.'); return; }
    if (creationMode === 'subtitle_only' && !activeVideoReady) { setNotice('Tunggu durasi video terbaca.'); return; }
    if (creationMode === 'standard' && videoMode === 'sequence' && (!sequenceVideos.length || !sequenceVideos.every(item => Number.isFinite(item.duration) && item.duration > 0))) { setNotice('Tunggu durasi video berurutan terbaca.'); return; }
    setNotice(''); setTyped(''); setPlaying(true);
    if (videoMode === 'sequence' && creationMode === 'standard') setPreviewSequenceIndex(0);
    if (videoRef.current) { videoRef.current.currentTime = 0; videoRef.current.loop = creationMode === 'standard' && videoMode === 'loop'; videoRef.current.play().catch(() => {}); }
    if (audioRef.current && creationMode === 'standard') { audioRef.current.currentTime = 0; await audioRef.current.play().catch(() => {}); }
  };

  const createVideoProject = async () => {
    if (!session?.user?.id || !supabase) {
      setAuthOpen(true);
      setNotice('Masuk terlebih dahulu sebelum membuat video.');
      return;
    }
    const subtitleOnly = creationMode === 'subtitle_only';
    if (subtitleOnly) {
      if (!videoFile || !videoValid) { setNotice('Pilih satu MP4 dan tunggu durasi videonya terbaca.'); return; }
      if (videoFile.size > 100 * 1024 * 1024) { setNotice('Ukuran video MP4 maksimal 100 MB.'); return; }
    } else {
      if (!audioFile || !audioValid) { setNotice('Pilih musik MP3 dan tunggu durasinya terbaca.'); return; }
      if (audioFile.size > 30 * 1024 * 1024) { setNotice('Ukuran MP3 maksimal 30 MB.'); return; }
    }
    const selectedVideos = subtitleOnly
      ? [{ id: 'subtitle-source', file: videoFile, duration: videoDuration }]
      : (videoMode === 'loop'
        ? (videoFile && videoValid ? [{ id: 'loop-background', file: videoFile, duration: videoDuration }] : [])
        : sequenceVideos);
    if (!selectedVideos.length) { setNotice('Pilih minimal satu video MP4.'); return; }
    if (!subtitleOnly && videoMode === 'sequence' && !sequenceReady) {
      setNotice(sequenceVideos.some(item => !item.duration)
        ? 'Tunggu sampai durasi semua video terbaca.'
        : 'Total durasi video latar masih kurang dari durasi musik. Tambahkan video lagi.');
      return;
    }
    const oversized = selectedVideos.find(item => item.file.size > 100 * 1024 * 1024);
    if (oversized) { setNotice('Ukuran setiap video MP4 maksimal 100 MB: ' + oversized.file.name); return; }

    setRenderSubmitting(true);
    setNotice('');
    setRenderSubmission(null);
    const userId = session.user.id;
    const safeName = (name) => name.toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(-90) || 'media';
    const uploadedPaths = [];
    let mediaRows = [];
    let projectSaved = false;

    try {
      let musicAsset = null;
      let audioPath = null;
      if (!subtitleOnly) {
        audioPath = `${userId}/${crypto.randomUUID()}-${safeName(audioFile.name)}`;
        const { error: audioUploadError } = await supabase.storage.from('source-audio').upload(audioPath, audioFile, {
          cacheControl: '3600', upsert: false, contentType: 'audio/mpeg'
        });
        if (audioUploadError) throw new Error('Gagal mengunggah MP3: ' + audioUploadError.message);
        uploadedPaths.push({ bucket: 'source-audio', path: audioPath });
        const result = await supabase.from('media_assets').insert({
          user_id: userId, asset_type: 'music', storage_bucket: 'source-audio',
          storage_path: audioPath, original_name: audioFile.name, mime_type: 'audio/mpeg',
          duration_seconds: Number(audioDuration.toFixed(3)), file_size_bytes: audioFile.size
        }).select('id, asset_type').single();
        if (result.error) throw new Error('Musik sudah diunggah, tetapi data media gagal disimpan: ' + result.error.message);
        musicAsset = result.data;
        mediaRows.push(musicAsset);
      }

      const backgroundAssets = [];
      for (let index = 0; index < selectedVideos.length; index += 1) {
        const item = selectedVideos[index];
        const path = `${userId}/${crypto.randomUUID()}-${safeName(item.file.name)}`;
        const { error: uploadError } = await supabase.storage.from('source-video').upload(path, item.file, {
          cacheControl: '3600', upsert: false, contentType: 'video/mp4'
        });
        if (uploadError) throw new Error(`Gagal mengunggah video MP4 ${index + 1}: ` + uploadError.message);
        uploadedPaths.push({ bucket: 'source-video', path });
        const result = await supabase.from('media_assets').insert({
          user_id: userId, asset_type: 'background', storage_bucket: 'source-video',
          storage_path: path, original_name: item.file.name, mime_type: 'video/mp4',
          duration_seconds: Number(((videoMode === 'sequence' ? Math.max(0.1, Math.min(item.duration, item.trimEnd ?? item.duration) - (item.trimStart || 0)) : item.duration)).toFixed(3)), file_size_bytes: item.file.size
        }).select('id, asset_type, original_name').single();
        if (result.error) throw new Error(`Video MP4 ${index + 1} sudah diunggah, tetapi data media gagal disimpan: ` + result.error.message);
        const asset = result.data;
        mediaRows.push(asset);
        backgroundAssets.push({ ...asset, duration_seconds: Number((videoMode === 'sequence' ? Math.max(0.1, Math.min(item.duration, item.trimEnd ?? item.duration) - (item.trimStart || 0)) : item.duration).toFixed(3)), order: index });
        if (subtitleOnly && !musicAsset) {
          // Mode subtitle-only mengambil audio dari video yang sama.
          // Gunakan satu media_assets row agar storage_path tidak didaftarkan dua kali.
          musicAsset = asset;
        }
      }

      const backgroundAsset = backgroundAssets[0];
      const subtitleCorrectionsMap = Object.fromEntries(subtitleCorrections.split(/\\r?\\n/).map(line => {
        const i = line.indexOf('=');
        return i > 0 ? [line.slice(0, i).trim().toLocaleLowerCase('id-ID'), line.slice(i + 1).trim()] : null;
      }).filter(item => item && item[0] && item[1]));
      const projectSettings = {
        subtitle_only: subtitleOnly,
        subtitle_corrections: subtitleCorrectionsMap,
        subtitle_cues: Array.isArray(subtitleCues) ? subtitleCues.map(cue => ({ start: Number(cue.start), end: Number(cue.end), text: String(cue.text || '').trim() })).filter(cue => Number.isFinite(cue.start) && Number.isFinite(cue.end) && cue.end > cue.start && cue.text) : [],
        background_mode: subtitleOnly ? 'loop' : videoMode,
        background_sequence: backgroundAssets.map((item, index) => ({ asset_id: item.id, order: item.order, duration_seconds: item.duration_seconds, source_duration_seconds: Number(selectedVideos[index].duration), start_seconds: Number(selectedVideos[index].trimStart || 0), end_seconds: Number(selectedVideos[index].trimEnd ?? selectedVideos[index].duration), speed: Number(selectedVideos[index].speed) || 1 })),
        crossfade_seconds: Number(crossfadeSeconds)
      };

      const payload = {
        user_id: userId, category, quote_text: subtitleOnly ? videoFile.name.replace(/\.[^.]+$/, '') : quote.trim(),
        project_settings: projectSettings, music_asset_id: musicAsset.id,
        background_asset_id: backgroundAsset.id, typing_speed_ms: typingSpeed,
        text_size: textSize, text_color: textColor, text_position: textPosition,
        resolution: '1920x1080', fps: 30, loop_mode: 'seamless_adaptive',
        status: 'queued', render_error: null
      };
      let project, projectError;
      if (editingProject?.id) {
        const result = await supabase.from('video_projects').update(payload).eq('id', editingProject.id).eq('user_id', userId).select('id,status,created_at').single();
        project = result.data; projectError = result.error;
      } else {
        const result = await supabase.from('video_projects').insert(payload).select('id,status,created_at').single();
        project = result.data; projectError = result.error;
      }
      if (projectError) throw new Error('Media tersimpan, tetapi proyek gagal disimpan: ' + projectError.message);
      projectSaved = true;
      const { data: job, error: jobError } = await supabase.from('render_jobs').insert({
        project_id: project.id, user_id: userId, status: 'queued', progress: 0
      }).select('id, status').single();
      if (jobError) {
        await supabase.from('video_projects').update({ status: 'failed', render_error: jobError.message }).eq('id', project.id);
        throw new Error('Proyek dibuat, tetapi antrean render gagal dibuat: ' + jobError.message);
      }
      setRenderSubmission({ projectId: project.id, jobId: job.id, status: job.status, createdAt: project.created_at });
      setEditingProject(null);
      setRenderStatus('queued');
      setRenderProgress(0);
      setRenderError('');
      setRenderDownloadUrl('');
      const { error: dispatchError } = await supabase.functions.invoke('dispatch-render', {
        body: { project_id: project.id, job_id: job.id }
      });
      if (dispatchError) {
        const message = 'Antrean tersimpan, tetapi runner gagal dipanggil: ' + dispatchError.message;
        await supabase.from('render_jobs').update({ status: 'failed', error_message: message, finished_at: new Date().toISOString() }).eq('id', job.id);
        await supabase.from('video_projects').update({ status: 'failed', render_error: message }).eq('id', project.id);
        setRenderStatus('failed');
        setRenderError(message);
        setNotice(message);
      } else {
        setNotice(subtitleOnly
          ? 'Video diterima. Sistem lokal KUBANGKATA sedang mengenali audio dan menyusun subtitle.'
          : (editingProject ? 'Perubahan berhasil disimpan. Video sedang disiapkan untuk render ulang.' : 'Proyek berhasil dibuat. GitHub Actions sedang menyiapkan proses render video.'));
      }
    } catch (error) {
      if (!projectSaved) {
        if (mediaRows.length) await supabase.from('media_assets').delete().in('id', mediaRows.map(item => item.id));
        for (const uploaded of uploadedPaths) await supabase.storage.from(uploaded.bucket).remove([uploaded.path]);
      }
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
    setSubtitleCues([]);
    setSubtitleCorrections('');
    setEditingProject(null);
    setCreationMode('standard');
    setNotice('Proyek baru siap. Pilih mode pembuatan video.');
  };

  const navItems = [
    { label: 'Dashboard', icon: LayoutDashboard },
    { label: 'Buat Video', icon: Clapperboard },
    { label: 'Produksi Kata', icon: AudioLines },
    { label: 'Susun Latar', icon: Film }, 
    { label: 'Hasil Video', icon: Film },
    { label: 'Video OK', icon: CheckCircle2 },
    { label: 'YouTube', icon: Youtube },
  ];

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <img className="brand-logo" src={kubangkataLogo} alt="KUBANGKATA" />
        </div>
        <div className="workspace-label">WORKSPACE</div>
        <nav>
          {navItems.map(({ label, icon: Icon }) => (
            <button key={label} className={`nav-item ${activeNav === label ? 'active' : ''}`} onClick={() => {
              setActiveNav(label);
              const targets = {
                'Dashboard': 'dashboard-overview',
                'Buat Video': 'quote-editor',
                'Produksi Kata': 'produksi-kata',
                'Susun Latar': 'susun-latar',
                'Hasil Video': 'render-output',
                'Video OK': 'render-output',
                'YouTube': 'youtube-connect'
              };
              if (label === 'Hasil Video' || label === 'Video OK' || label === 'YouTube' || label === 'Produksi Kata') return;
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

          {activeNav === 'YouTube' && <YoutubeReview session={session} supabase={supabase} connectYouTube={connectYouTube} youtubeConnecting={youtubeConnecting} />}
          {activeNav === 'Produksi Kata' && <ProduksiKata session={session} supabase={supabase} />}
          {activeNav === 'Susun Latar' && <div id="susun-latar"><SusunLatar /></div>}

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
            <div className="stat-card"><div className="stat-icon blue"><Clock3 size={17}/></div><div><span>DURASI MUSIK</span><strong>Mengikuti MP3</strong></div></div>
            <div className="stat-card"><div className="stat-icon amber"><AudioLines size={17}/></div><div><span>EFEK TULISAN</span><strong>Typewriter</strong></div></div>
          </div>

          <div id="quote-editor" className={`workspace-grid ${activeNav !== "Buat Video" ? "history-mode-hidden" : ""}`}>
            <section className="editor-column">
              {(editingProject || editingLoadMessage) && <div className="inline-notice" style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:12}}><span>{editingLoadMessage ? editingLoadMessage : <><strong>EDIT VIDEO</strong> · {editingProject.quote_text || 'Video tanpa judul'}</>}</span>{editingProject && <button type="button" className="button-secondary" onClick={() => { stopPreview(); setEditingProject(null); setEditingLoadMessage(''); setQuote(''); setCategory('Kehidupan'); setVideoFile(null); setVideoUrl(''); setVideoDuration(null); setSequenceVideos([]); setAudioFile(null); setAudioUrl(''); setAudioDuration(null); setSubtitleCorrections(''); setNotice('Mode edit dibatalkan.'); }}>Batal Edit</button>}</div>}
              <div className="panel" id="video-category">
                <div className="panel-heading"><div className="step-number">01</div><div><h2>Kategori video</h2><p>Pilih kategori untuk mengelompokkan hasil video.</p></div></div>
                <label className="field-label">KATEGORI KONTEN</label>
                <div className="category-tabs">{CATEGORIES.map(item => <button key={item} className={category === item ? 'selected' : ''} onClick={() => setCategory(item)}>{item}</button>)}</div>
              </div>

              <div className="panel" id="media-upload">
                <div className="panel-heading"><div className="step-number">02</div><div><h2>Media & musik</h2><p>Pilih mode pembuatan video.</p></div><span className="panel-tag">{creationMode === 'subtitle_only' ? 'SUBTITLE MP4' : 'MP3 + MP4'}</span></div>
                <div className="video-mode-switch" style={{display:'flex',gap:8,marginBottom:16,flexWrap:'wrap'}}>
                  <button type="button" className={creationMode === 'standard' ? 'button-primary' : 'button-secondary'} onClick={() => { setCreationMode('standard'); setNotice('Mode video biasa dipilih.'); }}>Buat Video Biasa</button>
                  <button type="button" className={creationMode === 'subtitle_only' ? 'button-primary' : 'button-secondary'} onClick={() => { setCreationMode('subtitle_only'); setNotice('Mode subtitle otomatis dipilih. Unggah MP4 yang sudah memiliki audio.'); }}>Tambah Subtitle Otomatis</button>
                </div>
                {creationMode === 'subtitle_only' ? (
                  <div className="upload-grid"><div className="upload-block">
                    <div className="upload-title"><div className="upload-icon video"><Captions size={17}/></div><div><strong>Video MP4 sumber</strong><span>Audio asli akan dikenali otomatis dan disinkronkan menjadi subtitle.</span></div></div>
                    <input ref={videoInputRef} type="file" accept="video/mp4,.mp4" hidden onChange={e => handleVideo(e.target.files?.[0])}/>
                    <button type="button" className={`dropzone ${videoFile ? 'has-file' : ''}`} onClick={() => videoInputRef.current?.click()}>{videoFile ? <><CheckCircle2 size={20}/><strong>{videoFile.name}</strong><span>{videoDuration ? formatTime(videoDuration) : 'Memeriksa durasi…'}</span></> : <><Upload size={20}/><strong>Pilih satu video MP4</strong><span>Video harus sudah memiliki suara atau musik.</span></>}</button>
                    {videoError && <div className="validation error"><AlertCircle size={13}/>{videoError}</div>}
                    {videoDuration !== null && <div className="validation success"><CheckCircle2 size={13}/>Durasi {formatTime(videoDuration)} · siap diproses</div>}
                    <div className="render-hint">Tidak perlu mengunggah MP3 atau mengetik lirik. Gambar dan audio asli video akan dipertahankan.</div>
                  </div></div>
                ) : (
                <div className="upload-grid">
                  <div className="upload-block">
                    <div className="upload-title"><div className="upload-icon video"><FileVideo size={17}/></div><div><strong>Video latar</strong><span>Pilih satu video loop atau susun beberapa video tanpa pengulangan</span></div></div>
                    <div className="video-mode-switch" style={{display:'flex',gap:8,marginBottom:12,flexWrap:'wrap'}}>
                      <button type="button" className={videoMode === 'loop' ? 'button-primary' : 'button-secondary'} onClick={() => setVideoMode('loop')}>1 video (loop)</button>
                      <button type="button" className={videoMode === 'sequence' ? 'button-primary' : 'button-secondary'} onClick={() => setVideoMode('sequence')}>Banyak video (urutan)</button>
                    </div>
                    {videoMode === 'loop' ? <>
                      <input ref={videoInputRef} type="file" accept="video/mp4,video/*" hidden onChange={e => handleVideo(e.target.files?.[0])}/>
                      <button className={`dropzone ${videoFile ? 'has-file' : ''}`} onClick={() => videoInputRef.current?.click()}>
                        {videoFile ? <><CheckCircle2 size={20}/><strong>{videoFile.name}</strong><span>{videoDuration ? `${videoDuration.toFixed(1)} detik` : 'Memeriksa durasi…'}</span></> : <><Upload size={20}/><strong>Pilih satu video MP4</strong><span>Video ini akan di-loop sampai musik selesai</span></>}
                      </button>
                      {videoError && <div className="validation error"><AlertCircle size={13}/>{videoError}</div>}
                      {videoDuration !== null && <div className={`validation ${videoValid ? 'success' : 'error'}`}>{videoValid ? <CheckCircle2 size={13}/> : <AlertCircle size={13}/>}Durasi {videoDuration.toFixed(1)} detik {videoValid ? 'sesuai' : 'video loop harus 6,5–9 detik'}</div>}
                    </> : <>
                      <input ref={sequenceInputRef} type="file" accept="video/mp4,video/*" multiple hidden onChange={e => { addSequenceVideos(e.target.files); e.target.value = ''; }}/>
                      <button type="button" className="dropzone" onClick={() => sequenceInputRef.current?.click()}><Upload size={20}/><strong>Tambah video MP4</strong><span>Jumlah bebas · pilih banyak file sekaligus</span></button>
                      <div style={{fontSize:12,color:'var(--muted)',margin:'10px 0'}}>Atur urutan dengan tombol panah naik dan turun. Video tidak akan di-loop.</div>
                      {sequenceVideos.length > 0 && <div className="sequence-video-list" style={{display:'grid',gap:8,marginTop:10}}>
                        {sequenceVideos.map((item,index) => <div key={item.id} style={{display:'flex',alignItems:'center',gap:10,padding:10,border:'1px solid var(--border)',borderRadius:12,background:'var(--panel-soft, rgba(255,255,255,.03))'}}>
                          <span style={{fontWeight:700,minWidth:24}}>{String(index+1).padStart(2,'0')}</span>
                          <video src={item.url} muted playsInline preload="metadata" onLoadedMetadata={e => updateSequenceDuration(item.id,e.currentTarget.duration)} style={{width:64,height:76,objectFit:'cover',borderRadius:7,background:'#111'}}/>
                          <div style={{minWidth:0,flex:1}}><strong style={{display:'block',fontSize:12,overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{item.file.name}</strong><span style={{fontSize:11,color:'var(--muted)'}}>{item.duration ? formatTime(item.duration) : 'Membaca durasi…'}</span></div>
                          <div style={{display:'grid',gap:4,flexShrink:0}}>
                            <button type="button" className="icon-button" title="Naikkan video" aria-label={`Naikkan ${item.file.name}`} onClick={() => moveSequenceVideo(index,-1)} disabled={index===0} style={{opacity:index===0?0.35:1,cursor:index===0?'not-allowed':'pointer'}}><ArrowUp size={15}/></button>
                            <button type="button" className="icon-button" title="Turunkan video" aria-label={`Turunkan ${item.file.name}`} onClick={() => moveSequenceVideo(index,1)} disabled={index===sequenceVideos.length-1} style={{opacity:index===sequenceVideos.length-1?0.35:1,cursor:index===sequenceVideos.length-1?'not-allowed':'pointer'}}><ArrowDown size={15}/></button>
                          </div>
                          <button type="button" className="icon-button" title="Hapus video" onClick={() => removeSequenceVideo(item.id)}><Trash2 size={15}/></button>
                          <div style={{display:'flex',gap:10,flexWrap:'wrap',width:'100%',paddingLeft:34,alignItems:'center'}}>
                            <label style={{fontSize:11,color:'var(--muted)'}}>Mulai (detik) <input type="number" min="0" max={Math.max(0,(item.duration || 0)-0.1)} step="0.1" value={item.trimStart || 0} disabled={!item.duration} onChange={e => updateSequenceTrim(item.id,'trimStart',e.target.value)} style={{width:82,marginLeft:5}}/></label>
                            <label style={{fontSize:11,color:'var(--muted)'}}>Akhir (detik) <input type="number" min={(item.trimStart || 0)+0.1} max={item.duration || undefined} step="0.1" value={item.trimEnd ?? item.duration ?? ''} disabled={!item.duration} onChange={e => updateSequenceTrim(item.id,'trimEnd',e.target.value)} style={{width:82,marginLeft:5}}/></label>
                            <label style={{fontSize:11,color:'var(--muted)'}}>Kecepatan <select value={item.speed || 1} onChange={e => updateSequenceSpeed(item.id,e.target.value)} style={{width:100,marginLeft:5}}><option value="0.5">0,5× Perlambat</option><option value="0.75">0,75×</option><option value="1">1× Normal</option><option value="1.25">1,25×</option><option value="1.5">1,5×</option><option value="2">2× Percepat</option></select></label>
                             <span style={{fontSize:11,color:'var(--muted)'}}>Dipakai: {item.duration ? formatTime(Math.max(0,(item.trimEnd ?? item.duration)-(item.trimStart || 0))/Math.max(0.25,Number(item.speed)||1)) : '—'}</span>
                          </div>
                        </div>)}
                      </div>}
                      <div style={{display:'flex',alignItems:'center',gap:10,marginTop:14,flexWrap:'wrap'}}><label className="field-label" style={{margin:0}}>TRANSISI</label><select value={crossfadeSeconds} onChange={e => setCrossfadeSeconds(Number(e.target.value))} style={{maxWidth:150}}><option value="0.3">Crossfade 0,3 detik</option><option value="0.5">Crossfade 0,5 detik</option><option value="1">Crossfade 1 detik</option></select></div>
                      {sequenceVideos.length > 0 && sequenceVideos.every(item => item.duration) && <div className={`validation ${sequenceReady ? 'success' : 'error'}`}>{sequenceReady ? <CheckCircle2 size={13}/> : <AlertCircle size={13}/>}Total efektif {formatTime(sequenceEffectiveDuration)} · musik {audioDuration ? formatTime(audioDuration) : 'belum terbaca'}{sequenceReady ? ' · cukup' : ' · tambahkan video sampai durasi mencukupi'}</div>}
                    </>}
                  </div>
                  <div className="upload-block">
                    <div className="upload-title"><div className="upload-icon audio"><FileAudio size={17}/></div><div><strong>Musik latar</strong><span>MP3 · durasi bebas, menentukan durasi akhir video</span></div></div>
                    <input ref={audioInputRef} type="file" accept="audio/mpeg,audio/mp3,audio/*" hidden onChange={e => handleAudio(e.target.files?.[0])}/>
                    <button className={`dropzone ${audioFile ? 'has-file' : ''}`} onClick={() => audioInputRef.current?.click()}>
                      {audioFile ? <><CheckCircle2 size={20}/><strong>{audioFile.name}</strong><span>{audioDuration ? formatTime(audioDuration) : 'Memeriksa durasi…'}</span></> : <><Upload size={20}/><strong>Pilih musik MP3</strong><span>atau klik untuk menelusuri file</span></>}
                    </button>
                    {audioError && <div className="validation error"><AlertCircle size={13}/>{audioError}</div>}
                    {audioDuration !== null && <div className={`validation ${audioValid ? 'success' : 'error'}`}>{audioValid ? <CheckCircle2 size={13}/> : <AlertCircle size={13}/>}Durasi {formatTime(audioDuration)} {audioValid ? 'sesuai' : 'harus 40–60 detik'}</div>}
                  </div>
                </div>
                )}
                {videoUrl && <video className="hidden-probe" src={videoUrl} muted playsInline onLoadedMetadata={e => setVideoDuration(e.currentTarget.duration)} />}
                {creationMode === 'standard' && audioUrl && <audio ref={audioRef} className="hidden-probe" src={audioUrl} onLoadedMetadata={e => setAudioDuration(e.currentTarget.duration)} onEnded={() => { setPlaying(false); if (videoRef.current) videoRef.current.pause(); }} />}
                <div className="render-action-row">
                  <div><strong>{creationMode === 'subtitle_only' ? 'Siap membuat subtitle?' : 'Siap membuat video?'}</strong><span>{creationMode === 'subtitle_only' ? 'Audio MP4 akan ditranskripsi secara lokal dan video asli tetap dipertahankan.' : (videoMode === 'loop' ? 'Satu video akan di-loop sampai musik selesai.' : 'Klip disusun sesuai urutan, crossfade lembut, tanpa loop. Durasi akhir mengikuti musik.')}</span></div>
                  <button type="button" className="button-primary render-button" onClick={createVideoProject} disabled={renderSubmitting}>
                    <Clapperboard size={16}/>{renderSubmitting ? (editingProject ? 'Menyimpan & render ulang…' : 'Mengunggah & membuat…') : editingProject ? 'Simpan & Render Ulang' : creationMode === 'subtitle_only' ? 'Buat Subtitle Otomatis' : 'Buat Video'}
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

              <div className="panel" id="subtitle-corrections">
                <div className="panel-heading"><div><h2>Edit Subtitle</h2><p>Perbaiki teks subtitle yang sudah dikenali dari audio. Waktu tampil tetap mengikuti audio.</p></div></div>
                {subtitleCues.length > 0 ? (
                  <div className="subtitle-cue-list">
                    <div className="subtitle-cue-summary">{subtitleCues.length} baris subtitle · waktu terkunci agar tetap sinkron</div>
                    {subtitleCues.map((cue, index) => (
                      <div className="subtitle-cue-row" key={index}>
                        <div className="subtitle-cue-time">{formatSubtitleTime(cue.start)} – {formatSubtitleTime(cue.end)}</div>
                        <textarea aria-label={'Teks subtitle ' + (index + 1)} rows={2} value={cue.text} onChange={event => setSubtitleCues(current => current.map((item, itemIndex) => itemIndex === index ? { ...item, text: event.target.value } : item))} />
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="subtitle-cue-empty">
                    {editingProject
                      ? 'Subtitle video lama belum memiliki data teks yang tersimpan. Klik Simpan & Render Ulang satu kali agar sistem membuat dan menyimpan daftar subtitle. Setelah selesai, buka Edit Subtitle lagi untuk membetulkan setiap baris.'
                      : 'Subtitle akan dibuat otomatis dari audio saat render pertama. Setelah video selesai, buka Edit Subtitle untuk membetulkan teks per baris.'}
                  </div>
                )}
                <div className="subtitle-editor-fields">
                  <div className="field-label">KOREKSI OTOMATIS KATA (OPSIONAL)</div>
                  <textarea value={subtitleCorrections} onChange={e => setSubtitleCorrections(e.target.value)} rows={3} placeholder={'Kata salah=Kata benar\ncontoh: bahagya=bahagia'} />
                  <small>Dipakai saat sistem membuat subtitle pertama kali. Format satu koreksi per baris: kata salah=kata benar.</small>
                </div>
              </div>

              <div className="notice-box"><CheckCircle2 size={17}/><p><strong>Video tersimpan di cloud.</strong> Setelah proses render selesai, hasil MP4 akan muncul otomatis di bagian Hasil Video saya.</p></div>
              {notice && <div className="inline-notice">{notice}</div>}
              <div className="form-actions"><button className="button-secondary" onClick={stopPreview}>Hentikan preview</button><button className="button-primary" onClick={startPreview}><Play size={16} fill="currentColor"/> Preview video</button></div>
            </section>

            <aside className="preview-column">
              <div className="preview-panel">
                <div className="preview-header"><div><span className="eyebrow">LIVE PREVIEW</span><h2>Tampilan video</h2></div><span className="ratio-badge">{creationMode === 'subtitle_only' ? 'ASLI' : '16:9'}</span></div>
                <div className="phone-stage landscape-stage">
                  <div className="phone-frame landscape-frame">
                    {(creationMode === 'subtitle_only' ? videoUrl : (videoMode === 'loop' ? videoUrl : sequenceVideos[previewSequenceIndex]?.url)) ? <video ref={videoRef} className="preview-video" src={videoMode === 'loop' || creationMode === 'subtitle_only' ? videoUrl : sequenceVideos[previewSequenceIndex]?.url} muted={creationMode !== 'subtitle_only'} playsInline loop={creationMode === 'standard' && (videoMode === 'loop' || (videoMode === 'sequence' && sequenceVideos.length === 1))} onLoadedMetadata={e => { if (videoMode === 'sequence') { e.currentTarget.currentTime = Math.max(0, sequenceVideos[previewSequenceIndex]?.trimStart || 0); e.currentTarget.playbackRate = Math.max(0.25, Number(sequenceVideos[previewSequenceIndex]?.speed) || 1); } }} onTimeUpdate={e => { const item = sequenceVideos[previewSequenceIndex]; if (videoMode === 'sequence' && item && e.currentTarget.currentTime >= (item.trimEnd ?? item.duration ?? Infinity) - 0.04) { if (previewSequenceIndex < sequenceVideos.length - 1) setPreviewSequenceIndex(index => index + 1); else { e.currentTarget.pause(); setPlaying(false); } } }} onEnded={() => { if (videoMode === 'sequence' && previewSequenceIndex < sequenceVideos.length - 1) setPreviewSequenceIndex(index => index + 1); }} /> : <div className="preview-placeholder"><div className="placeholder-orb"><Video size={25}/></div><strong>Preview video Anda</strong><span>Unggah video MP4 untuk melihat latar.</span></div>}
                    <div className="video-vignette"/>
                    
                    <div className="phone-bottom"><span>VIDEO PREVIEW</span><span>● ● ●</span></div>
                  </div>
                </div>
                <div className="preview-controls"><div style={{display:'flex',gap:8,alignItems:'center'}}><button className={playing ? 'control-playing' : ''} onClick={playing ? stopPreview : startPreview}><Play size={15} fill="currentColor"/>{playing ? 'Sedang preview' : 'Putar preview'}</button><button type="button" onClick={stopPreview} disabled={!playing} title="Stop preview" aria-label="Stop preview" style={{display:'inline-flex',alignItems:'center',gap:6,opacity:playing?1:0.45,cursor:playing?'pointer':'not-allowed'}}><Square size={14} fill="currentColor"/>Stop</button></div><span><span className="live-dot"/> {playing ? 'LIVE' : 'SIAP'}</span></div>
                <div className="preview-audio">{creationMode === 'subtitle_only' ? <><Captions size={15}/><div><strong>Audio dari video MP4</strong><span>Audio asli dipertahankan</span></div></> : audioUrl ? <><Music2 size={15}/><div><strong>{audioFile?.name}</strong><span>{audioDuration ? formatTime(audioDuration) : 'Membaca durasi'}</span></div></> : <><Music2 size={15}/><div><strong>Belum ada musik</strong><span>Unggah MP3 untuk preview penuh</span></div></>}</div>
              </div>

            </aside>
          </div>
          <div className="output-card output-card-wide"><div className="output-heading"><Sparkles size={16}/><strong>Spesifikasi output</strong></div><div className="output-spec-grid"><div className="output-line"><span>Resolusi</span><b>{creationMode === 'subtitle_only' ? 'Mengikuti MP4 sumber' : '1920 × 1080'}</b></div><div className="output-line"><span>Format</span><b>MP4 · H.264</b></div><div className="output-line"><span>Frame rate</span><b>30 FPS</b></div><div className="output-line"><span>Durasi</span><b>{creationMode === 'subtitle_only' ? (videoDuration ? formatTime(videoDuration) : 'Mengikuti MP4') : (audioDuration ? formatTime(audioDuration) : 'Mengikuti MP3')}</b></div><div className="output-line"><span>Loop video</span><b>{creationMode === 'subtitle_only' ? 'Tidak di-loop' : 'Seamless adaptif'}</b></div><div className="output-line"><span>Audio</span><b>{creationMode === 'subtitle_only' ? 'Audio asli' : 'Track kontinu'}</b></div></div><div className="output-foot"><Gauge size={14}/> Mesin render akan memvalidasi kualitas loop sebelum ekspor.</div></div>
          {(activeNav === 'Hasil Video' || activeNav === 'Video OK') && <section className="panel standalone-history" id="render-output">
            <div className="panel-heading">
              <div className="step-number"><Film size={16}/></div>
              <div><h2>{activeNav === 'Video OK' ? 'Video OK' : 'Video hasil saya'}</h2><p>{activeNav === 'Video OK' ? 'Video yang Anda pindahkan secara manual ke folder Video OK.' : 'Semua video hasil render. Pindahkan video pilihan Anda ke Video OK.'}</p></div>
              {activeNav === 'Video OK' && <div className="video-ok-download-actions">
                <button type="button" className="button-secondary" onClick={() => downloadAllVideoOk('video')} disabled={Boolean(bulkDownloadBusy) || !renderHistory.some(item => item.is_video_ok && item.status === 'completed' && item.signedUrl)}>
                  <Download size={15}/>{bulkDownloadBusy === 'video' ? 'Mengunduh video…' : 'Download Semua MP4'}
                </button>
                <button type="button" className="button-secondary" onClick={() => downloadAllVideoOk('thumbnail')} disabled={Boolean(bulkDownloadBusy) || !renderHistory.some(item => item.is_video_ok && item.status === 'completed' && item.thumbnailDownloadUrl)}>
                  <Download size={15}/>{bulkDownloadBusy === 'thumbnail' ? 'Mengunduh thumbnail…' : 'Download Semua Thumbnail'}
                </button>
              </div>}
              {activeNav === 'Video OK' && <button type="button" className="button-primary" onClick={generateAllYoutubeMetadata} disabled={Boolean(youtubeMetadataBusy) || !renderHistory.some(item => item.is_video_ok && item.status === 'completed' && item.youtube_metadata_status !== 'ready')}><WandSparkles size={15}/>{youtubeMetadataBusy === 'bulk' ? 'Membuat semua instrumen…' : 'Buat semua Instrumen YouTube'}</button>}
              {activeNav === 'Hasil Video' && <button type="button" className="button-secondary" onClick={deleteAllHasilVideo} disabled={bulkDeleteBusy || historyLoading || !renderHistory.some(item => !item.is_video_ok)} style={{color:'#dc2626',borderColor:'rgba(220,38,38,.35)'}}><Trash2 size={15}/>{bulkDeleteBusy ? 'Menghapus semua…' : 'Hapus Semua'}</button>}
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
                    <div className="video-result-title-row"><strong title={item.project_settings?.display_title || item.quote_text || 'Video tanpa judul'}>{item.project_settings?.display_title || item.quote_text || 'Video tanpa judul'}</strong><button type="button" className="video-title-edit-button" title="Ubah judul video" aria-label="Ubah judul video" onClick={() => renameProjectTitle(item)} disabled={projectActionBusy === item.id}><Pencil size={14}/></button></div>
                    <span>{item.output_duration_seconds ? formatTime(Number(item.output_duration_seconds)) : '—'} · {new Date(item.created_at).toLocaleDateString('id-ID')}</span>
                    {item.thumbnail_usage && <span title="Pemakaian token AI untuk thumbnail terakhir">AI Thumbnail: {Number(item.thumbnail_usage.total_tokens || 0).toLocaleString('id-ID')} token · US${Number(item.thumbnail_cost_usd || 0).toFixed(6)}</span>}
                    {(item.render_error || item.linkError) && <span className="video-result-error">{item.render_error || item.linkError}</span>}

                    <button type="button" className="button-secondary video-result-edit-button" onClick={() => editProject(item)} disabled={projectActionBusy === item.id}><Pencil size={15}/><span>{projectActionBusy === item.id ? 'Membuka editor…' : 'Edit Video'}</span></button>
                    <button type="button" className="button-secondary video-result-edit-button video-result-subtitle-button" onClick={() => editProject(item, { focusSubtitle: true })} disabled={projectActionBusy === item.id}><Captions size={15}/><span>{projectActionBusy === item.id ? 'Membuka editor…' : 'Edit Subtitle'}</span></button>
                    {activeNav === 'Hasil Video' && <button type="button" className="button-secondary video-result-edit-button" onClick={() => moveProject(item, true)} disabled={projectActionBusy === item.id || item.status !== 'completed'}><FolderInput size={15}/><span>{projectActionBusy === item.id ? 'Memindahkan…' : 'Pindah ke Video OK'}</span></button>}
                    {activeNav === 'Video OK' && <button type="button" className="button-primary video-result-edit-button" onClick={() => generateYoutubeMetadata(item)} disabled={youtubeMetadataBusy === item.id || item.status !== 'completed'}><WandSparkles size={15}/><span>{youtubeMetadataBusy === item.id ? 'Membuat instrumen…' : item.youtube_metadata_status === 'ready' ? 'Buat Ulang Instrumen YouTube' : 'Buat Instrumen YouTube'}</span></button>}
                    {activeNav === 'Video OK' && item.youtube_metadata_status === 'ready' && <div className="youtube-metadata-mini" style={{marginTop:8,padding:10,border:'1px solid var(--border-color, #d8dce2)',borderRadius:8,fontSize:12}}><strong>Instrumen YouTube siap</strong><div style={{marginTop:4}}>Judul: {item.youtube_title}</div><div>Playlist: {item.category}</div><div>Tag: {(item.youtube_tags || []).length} kata kunci</div><div style={{color:'var(--muted)',marginTop:4}}>Deskripsi tersimpan. Buka menu YouTube untuk memeriksa dan mengedit seluruh metadata sebelum upload.</div></div>}
                    {activeNav === 'Hasil Video' && <button type="button" className="button-secondary video-result-edit-button" onClick={() => deleteProject(item)} disabled={projectActionBusy === item.id} style={{color:'#dc2626',borderColor:'rgba(220,38,38,.35)'}}><Trash2 size={15}/><span>{projectActionBusy === item.id ? 'Menghapus…' : 'Hapus Video'}</span></button>}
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
