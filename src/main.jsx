import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  AudioLines, Clapperboard, Download, FileAudio, FileVideo, Film, FolderOpen,
  Gauge, LayoutDashboard, Music2, Play, Plus, Settings2, Sparkles, Upload,
  Video, WandSparkles, X, CheckCircle2, AlertCircle, Type, Clock3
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
  const [activeNav, setActiveNav] = useState('Buat Video');
  const [session, setSession] = useState(null);
  const [authOpen, setAuthOpen] = useState(false);
  const [authNotice, setAuthNotice] = useState('');
  const [savedQuotes, setSavedQuotes] = useState([]);
  const [quotesLoading, setQuotesLoading] = useState(false);
  const [renderHistory, setRenderHistory] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState('');
  const [historyRefresh, setHistoryRefresh] = useState(0);
  const [thumbnailBusy, setThumbnailBusy] = useState('');
  const [thumbnailNotice, setThumbnailNotice] = useState('');
  const [quoteSaving, setQuoteSaving] = useState(false);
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
    let active = true;
    const loadQuotes = async () => {
      if (!session?.user?.id || !supabase) { setSavedQuotes([]); return; }
      setQuotesLoading(true);
      const { data, error } = await supabase.from('quotes').select('id, category, content, created_at').order('created_at', { ascending: false });
      if (active) {
        if (error) setNotice('Gagal memuat koleksi kata: ' + error.message);
        else setSavedQuotes(data || []);
        setQuotesLoading(false);
      }
    };
    loadQuotes();
    return () => { active = false; };
  }, [session?.user?.id]);

  const saveQuote = async () => {
    const content = quote.trim();
    if (!session?.user?.id) { setAuthOpen(true); setNotice('Silakan masuk terlebih dahulu untuk menyimpan kata-kata.'); return; }
    if (!content) { setNotice('Tulis kata-kata terlebih dahulu sebelum menyimpan.'); return; }
    setQuoteSaving(true); setNotice('');
    const { data, error } = await supabase.from('quotes').insert({
      user_id: session.user.id, category, content
    }).select('id, category, content, created_at').single();
    if (error) setNotice('Gagal menyimpan: ' + error.message);
    else { setSavedQuotes(current => [data, ...current]); setNotice('Kata-kata berhasil disimpan ke Koleksi Kata.'); }
    setQuoteSaving(false);
  };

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
        .select('id, category, quote_text, status, output_bucket, output_path, output_duration_seconds, created_at, render_error, thumbnail_path')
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
        return { ...project, signedUrl: signedError ? '' : signed?.signedUrl || '', thumbnailUrl: thumb?.signedUrl || '', linkError: signedError?.message || '' };
      }));
      if (active) {
        setRenderHistory(projects);
        setHistoryLoading(false);
      }
    };
    loadRenderHistory();
    return () => { active = false; };
  }, [session?.user?.id, renderSubmission?.projectId, historyRefresh]);

  const generateThumbnail = async (project) => {
    if (!session?.user?.id) { setAuthOpen(true); return; }
    setThumbnailBusy(project.id); setThumbnailNotice('');
    try {
      const { data, error } = await supabase.functions.invoke('generate-thumbnail', { body: { project_id: project.id } });
      if (error) throw new Error(error.message || 'Gagal memanggil generator thumbnail.');
      if (!data?.thumbnail_path) throw new Error(data?.error || 'Generator tidak mengembalikan file thumbnail.');
      setThumbnailNotice('Thumbnail YouTube berhasil dibuat.');
      setHistoryRefresh(value => value + 1);
    } catch (error) {
      setThumbnailNotice('Gagal membuat thumbnail: ' + (error.message || 'Kesalahan tidak diketahui.'));
    } finally { setThumbnailBusy(''); }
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
    { label: 'Koleksi Kata', icon: Type },
    { label: 'Musik', icon: Music2 },
    { label: 'Video Latar', icon: Film },
    { label: 'Hasil Video', icon: FolderOpen },
    { label: 'Pengaturan', icon: Settings2 },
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
                'Dashboard': 'page-top',
                'Buat Video': 'quote-editor',
                'Koleksi Kata': 'quote-collection',
                'Musik': 'media-upload',
                'Video Latar': 'media-upload',
                'Hasil Video': 'render-output',
                'Pengaturan': 'text-settings'
              };
              if (label === 'Hasil Video') return;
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
            <div><div className="eyebrow"><span className="eyebrow-line"/> VIDEO WORKSHOP</div><h1>Buat video <em>bermakna.</em></h1><p>Ubah satu kata-kata bijak menjadi YouTube Shorts dengan sentuhan sinematik.</p></div>
            <button className="button-quiet" onClick={resetProject}><Plus size={16}/> Proyek baru</button>
          </section>

          <div className={`stats-row ${activeNav === "Hasil Video" ? "history-mode-hidden" : ""}`}>
            <div className="stat-card"><div className="stat-icon purple"><Clapperboard size={17}/></div><div><span>FORMAT OUTPUT</span><strong>Shorts 9:16</strong></div></div>
            <div className="stat-card"><div className="stat-icon blue"><Clock3 size={17}/></div><div><span>DURASI MUSIK</span><strong>40–60 detik</strong></div></div>
            <div className="stat-card"><div className="stat-icon amber"><AudioLines size={17}/></div><div><span>EFEK TULISAN</span><strong>Typewriter</strong></div></div>
          </div>

          <div className={`workspace-grid ${activeNav === "Hasil Video" ? "history-mode-hidden" : ""}`}>
            <section className="editor-column">
              <div className="panel" id="quote-editor">
                <div className="panel-heading"><div className="step-number">01</div><div><h2>Kata-kata bijak</h2><p>Satu video berisi satu kutipan.</p></div><span className="panel-tag">WAJIB</span></div>
                <label className="field-label">KATEGORI KONTEN</label>
                <div className="category-tabs">{CATEGORIES.map(item => <button key={item} className={category === item ? 'selected' : ''} onClick={() => setCategory(item)}>{item}</button>)}</div>
                <label className="field-label quote-label" htmlFor="quote">TULIS KATA-KATA ANDA <span>{quote.length}/500</span></label>
                <textarea id="quote" maxLength={500} value={quote} onChange={e => setQuote(e.target.value)} placeholder="Tuliskan satu kata-kata bijak di sini..." />
                <div className="field-foot"><span>{quoteWords} karakter</span><span>Disarankan 80–180 karakter</span></div>
                <div className="quote-save-row"><span>{session ? 'Simpan kutipan ke akun Anda' : 'Masuk untuk menyimpan kutipan'}</span><button className="button-primary quote-save-button" onClick={saveQuote} disabled={quoteSaving}>{quoteSaving ? 'Menyimpan…' : 'Simpan kata'}</button></div>
              </div>

              <div className="panel saved-quotes-panel" id="quote-collection">
                <div className="panel-heading"><div className="step-number">★</div><div><h2>Koleksi kata saya</h2><p>Kutipan tersimpan di akun Anda.</p></div><span className="panel-tag">{savedQuotes.length} KATA</span></div>
                {!session ? <div className="quotes-empty">Masuk ke akun untuk melihat koleksi kata pribadi.</div> : quotesLoading ? <div className="quotes-empty">Memuat koleksi kata…</div> : savedQuotes.length === 0 ? <div className="quotes-empty">Belum ada kata tersimpan. Simpan kutipan pertama Anda di atas.</div> : <div className="saved-quotes-list">{savedQuotes.map(item => <button className="saved-quote-item" key={item.id} onClick={() => { setQuote(item.content); setCategory(item.category); setNotice('Kutipan dimuat ke editor.'); }}><span className="saved-quote-category">{item.category}</span><span className="saved-quote-content">{item.content}</span><span className="saved-quote-date">{new Date(item.created_at).toLocaleDateString('id-ID')}</span></button>)}</div>}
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

              <div className="panel render-history-panel" id="render-output">
                <div className="panel-heading">
                  <div className="step-number"><Film size={16}/></div>
                  <div><h2>Hasil video saya</h2><p>Semua video yang sudah dibuat tersimpan di sini.</p></div>
                  <button className="history-refresh-button" onClick={() => setHistoryRefresh(value => value + 1)}>Muat ulang</button>
                </div>
                {!session ? <div className="quotes-empty">Masuk ke akun untuk melihat hasil video Anda.</div>
                  : historyLoading ? <div className="quotes-empty">Memuat hasil video…</div>
                  : historyError ? <div className="quotes-empty">{historyError}</div>
                  : renderHistory.length === 0 ? <div className="quotes-empty">Belum ada video yang selesai dibuat.</div>
                  : <div className="render-history-list">{renderHistory.map(item => <div className="render-history-item" key={item.id}>
                      <div className="render-history-copy">
                        <span className="saved-quote-category">{item.category || 'Video Shorts'} · {String(item.status || '').toUpperCase()}</span>
                        <strong>{item.quote_text || 'Video tanpa judul'}</strong>
                        <span>{new Date(item.created_at).toLocaleString('id-ID')} {item.output_duration_seconds ? '· ' + formatTime(Number(item.output_duration_seconds)) : ''}</span>
                        {item.render_error && <span className="render-error-text">{item.render_error}</span>}
                        {item.linkError && <span className="render-error-text">Tautan video gagal dibuat: {item.linkError}</span>}
                      </div>
                      {item.signedUrl ? <div className="render-history-actions">
                        <a className="render-download-button" href={item.signedUrl} target="_blank" rel="noreferrer"><Play size={14}/> Tonton video</a>
                        <a className="render-download-button" href={item.signedUrl} download="kubangkata-short.mp4"><Download size={14}/> Download MP4</a>
                      </div> : <span className="queue-pill">{String(item.status || 'UNKNOWN').toUpperCase()}</span>}
                    </div>)}</div>}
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
          {activeNav === 'Hasil Video' && <section className="panel standalone-history" id="render-output">
            <div className="panel-heading">
              <div className="step-number"><Film size={16}/></div>
              <div><h2>Video hasil saya</h2><p>Semua video yang selesai dibuat dan thumbnail YouTube Anda.</p></div>
              <button className="history-refresh-button" onClick={() => setHistoryRefresh(value => value + 1)}>Muat ulang</button>
            </div>
            {thumbnailNotice && <div className="inline-notice thumbnail-notice">{thumbnailNotice}</div>}
            {!session ? <div className="quotes-empty">Masuk ke akun untuk melihat hasil video Anda.</div>
              : historyLoading ? <div className="quotes-empty">Memuat hasil video…</div>
              : historyError ? <div className="quotes-empty">{historyError}</div>
              : renderHistory.length === 0 ? <div className="quotes-empty">Belum ada video yang selesai dibuat.</div>
              : <div className="render-history-list">{renderHistory.map(item => <div className="render-history-item" key={item.id}>
                  <div className="render-history-copy">
                    <span className="saved-quote-category">{item.category || 'Video Shorts'} · {String(item.status || '').toUpperCase()}</span>
                    <strong>{item.quote_text || 'Video tanpa judul'}</strong>
                    <span>{new Date(item.created_at).toLocaleString('id-ID')} {item.output_duration_seconds ? '· ' + formatTime(Number(item.output_duration_seconds)) : ''}</span>
                    {item.render_error && <span className="render-error-text">{item.render_error}</span>}
                    {item.linkError && <span className="render-error-text">Tautan video gagal dibuat: {item.linkError}</span>}
                    {item.thumbnailUrl && <a className="thumbnail-preview-link" href={item.thumbnailUrl} target="_blank" rel="noreferrer"><img className="thumbnail-preview" src={item.thumbnailUrl} alt="Thumbnail YouTube"/></a>}
                  </div>
                  <div className="render-history-actions">
                    {item.signedUrl && <><a className="render-download-button" href={item.signedUrl} target="_blank" rel="noreferrer"><Play size={14}/> Tonton video</a><a className="render-download-button" href={item.signedUrl} download="kubangkata-short.mp4"><Download size={14}/> Download MP4</a></>}
                    {item.status === 'completed' && <button className="thumbnail-generate-button" onClick={() => generateThumbnail(item)} disabled={thumbnailBusy === item.id}><Sparkles size={14}/>{thumbnailBusy === item.id ? 'Membuat…' : item.thumbnailUrl ? 'Buat ulang thumbnail' : 'Buat Thumbnail YouTube'}</button>}
                    {item.status !== 'completed' && <span className="queue-pill">{String(item.status || 'UNKNOWN').toUpperCase()}</span>}
                  </div>
                </div>)}</div>}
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
