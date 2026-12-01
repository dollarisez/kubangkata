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
  const [quoteSaving, setQuoteSaving] = useState(false);
  const [category, setCategory] = useState('Kehidupan');
  const [quote, setQuote] = useState(SAMPLE_QUOTE);
  const [typingSpeed, setTypingSpeed] = useState(55);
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
            <button key={label} className={`nav-item ${activeNav === label ? 'active' : ''}`} onClick={() => { if (label === 'Buat Video') setActiveNav(label); }} disabled={label !== 'Buat Video'}>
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

        <div className="page-content">
          <section className="page-heading">
            <div><div className="eyebrow"><span className="eyebrow-line"/> VIDEO WORKSHOP</div><h1>Buat video <em>bermakna.</em></h1><p>Ubah satu kata-kata bijak menjadi YouTube Shorts dengan sentuhan sinematik.</p></div>
            <button className="button-quiet" onClick={resetProject}><Plus size={16}/> Proyek baru</button>
          </section>

          <div className="stats-row">
            <div className="stat-card"><div className="stat-icon purple"><Clapperboard size={17}/></div><div><span>FORMAT OUTPUT</span><strong>Shorts 9:16</strong></div></div>
            <div className="stat-card"><div className="stat-icon blue"><Clock3 size={17}/></div><div><span>DURASI MUSIK</span><strong>40–60 detik</strong></div></div>
            <div className="stat-card"><div className="stat-icon amber"><AudioLines size={17}/></div><div><span>EFEK TULISAN</span><strong>Typewriter</strong></div></div>
          </div>

          <div className="workspace-grid">
            <section className="editor-column">
              <div className="panel">
                <div className="panel-heading"><div className="step-number">01</div><div><h2>Kata-kata bijak</h2><p>Satu video berisi satu kutipan.</p></div><span className="panel-tag">WAJIB</span></div>
                <label className="field-label">KATEGORI KONTEN</label>
                <div className="category-tabs">{CATEGORIES.map(item => <button key={item} className={category === item ? 'selected' : ''} onClick={() => setCategory(item)}>{item}</button>)}</div>
                <label className="field-label quote-label" htmlFor="quote">TULIS KATA-KATA ANDA <span>{quote.length}/500</span></label>
                <textarea id="quote" maxLength={500} value={quote} onChange={e => setQuote(e.target.value)} placeholder="Tuliskan satu kata-kata bijak di sini..." />
                <div className="field-foot"><span>{quoteWords} karakter</span><span>Disarankan 80–180 karakter</span></div>
                <div className="quote-save-row"><span>{session ? 'Simpan kutipan ke akun Anda' : 'Masuk untuk menyimpan kutipan'}</span><button className="button-primary quote-save-button" onClick={saveQuote} disabled={quoteSaving}>{quoteSaving ? 'Menyimpan…' : 'Simpan kata'}</button></div>
              </div>

              <div className="panel saved-quotes-panel">
                <div className="panel-heading"><div className="step-number">★</div><div><h2>Koleksi kata saya</h2><p>Kutipan tersimpan di akun Anda.</p></div><span className="panel-tag">{savedQuotes.length} KATA</span></div>
                {!session ? <div className="quotes-empty">Masuk ke akun untuk melihat koleksi kata pribadi.</div> : quotesLoading ? <div className="quotes-empty">Memuat koleksi kata…</div> : savedQuotes.length === 0 ? <div className="quotes-empty">Belum ada kata tersimpan. Simpan kutipan pertama Anda di atas.</div> : <div className="saved-quotes-list">{savedQuotes.map(item => <button className="saved-quote-item" key={item.id} onClick={() => { setQuote(item.content); setCategory(item.category); setNotice('Kutipan dimuat ke editor.'); }}><span className="saved-quote-category">{item.category}</span><span className="saved-quote-content">{item.content}</span><span className="saved-quote-date">{new Date(item.created_at).toLocaleDateString('id-ID')}</span></button>)}</div>}
              </div>

              <div className="panel">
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
              </div>

              <div className="panel">
                <div className="panel-heading"><div className="step-number">03</div><div><h2>Gaya tulisan</h2><p>Atur karakter teks yang tampil di video.</p></div></div>
                <div className="style-preview"><div className="style-preview-icon"><Type size={19}/></div><div><strong>Mesin ketik · Typewriter</strong><span>Huruf muncul satu per satu, lalu tetap tampil sampai musik selesai.</span></div><span className="active-pill">AKTIF</span></div>
                <div className="range-row"><label htmlFor="speed">Kecepatan mengetik</label><span>{typingSpeed} ms / huruf</span></div>
                <input id="speed" className="range-input" type="range" min="25" max="100" step="5" value={typingSpeed} onChange={e => setTypingSpeed(Number(e.target.value))}/>
                <div className="range-labels"><span>Cepat</span><span>Perlahan</span></div>
                <div className="setting-chips"><span>Putih + bayangan</span><span>Posisi tengah</span><span>Kursor berkedip</span></div>
              </div>

              <div className="notice-box"><AlertCircle size={17}/><p><strong>Preview tahap awal.</strong> File diproses lokal di browser untuk pemeriksaan dan preview. Render MP4 final, penyimpanan cloud, dan analisis seamless loop akan diaktifkan pada tahap mesin render.</p></div>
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
                    <div className="quote-overlay">
                      <div className="quote-category">{category.toUpperCase()}</div>
                      <p>{playing ? typed : quote || 'Kata-kata bijak Anda akan tampil di sini.'}<span className={playing && typed.length < quote.length ? 'type-cursor visible' : 'type-cursor'}>|</span></p>
                      <div className="quote-brand">KUBANGKATA</div>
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
          {authNotice && <div className="inline-notice">{authNotice}</div>}
          <footer className="footer"><span>© 2026 KUBANGKATA STUDIO</span><span>CREATE SOMETHING MEANINGFUL.</span></footer>
        </div>
      </main>
      {authOpen && <AuthDialog onClose={() => setAuthOpen(false)} onSuccess={() => { setAuthOpen(false); setAuthNotice("Berhasil masuk. Akun siap digunakan."); }} />}
    </div>
  );
}

createRoot(document.getElementById('root')).render(<App />);
