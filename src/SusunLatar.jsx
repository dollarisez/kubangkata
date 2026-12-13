import React, { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, AudioLines, Download, Film, Music2, Pause, Play, Scissors, Trash2, Upload, Wand2 } from 'lucide-react';

const formatTime = value => {
  const n = Math.max(0, Number(value) || 0);
  return `${Math.floor(n / 60)}:${String(Math.floor(n % 60)).padStart(2, '0')}.${String(Math.floor((n % 1) * 10)).padStart(1, '0')}`;
};
const card = { background: 'var(--panel, #fff)', border: '1px solid var(--border, #e2e8f0)', borderRadius: 14, padding: 16 };
const field = { width: '100%', accentColor: 'var(--accent, #0ea5e9)' };
const button = { border: '1px solid var(--border, #dbe2ea)', borderRadius: 9, padding: '9px 12px', background: 'var(--panel-soft, #f8fafc)', color: 'var(--text, #172033)', cursor: 'pointer', display: 'inline-flex', gap: 7, alignItems: 'center', fontWeight: 600 };

function detectBeats(buffer) {
  const data = buffer.getChannelData(0);
  const step = Math.max(1, Math.floor(buffer.sampleRate * 0.05));
  const energy = [];
  for (let i = 0; i < data.length; i += step) {
    let sum = 0;
    const end = Math.min(data.length, i + step);
    for (let j = i; j < end; j += 4) sum += data[j] * data[j];
    energy.push(Math.sqrt(sum / Math.max(1, Math.ceil((end - i) / 4))));
  }
  const sorted = [...energy].sort((a, b) => a - b);
  const baseline = sorted[Math.floor(sorted.length * 0.58)] || 0.01;
  const beats = [0];
  let last = -1;
  for (let i = 2; i < energy.length - 2; i++) {
    if (energy[i] > baseline * 1.22 && energy[i] >= energy[i - 1] && energy[i] > energy[i + 1] && i - last >= 5) {
      beats.push(i * 0.05);
      last = i;
    }
  }
  return beats.filter(t => t < buffer.duration);
}

export default function SusunLatar() {
  const [clips, setClips] = useState([]);
  const [music, setMusic] = useState(null);
  const [musicUrl, setMusicUrl] = useState('');
  const [musicDuration, setMusicDuration] = useState(0);
  const [beats, setBeats] = useState([]);
  const [beatEvery, setBeatEvery] = useState(4);
  const [syncMode, setSyncMode] = useState('beat');
  const [autoSynced, setAutoSynced] = useState(false);
  const [arrangedClips, setArrangedClips] = useState([]);
  const [detecting, setDetecting] = useState(false);
  const [notice, setNotice] = useState('Tambahkan video latar dan musik untuk mulai menyusun.');
  const [exporting, setExporting] = useState(false);
  const [exportUrl, setExportUrl] = useState('');
  const [previewing, setPreviewing] = useState(false);
  const previewVideo = useRef(null);
  const previewAudio = useRef(null);
  const fileInput = useRef(null);
  const audioInput = useRef(null);
  const clipUrls = useRef([]);

  useEffect(() => () => { clipUrls.current.forEach(URL.revokeObjectURL); }, []);
  useEffect(() => () => { if (musicUrl) URL.revokeObjectURL(musicUrl); }, [musicUrl]);
  useEffect(() => () => { if (exportUrl) URL.revokeObjectURL(exportUrl); }, [exportUrl]);

  const addClips = files => {
    const accepted = Array.from(files || []).filter(file => file.type.startsWith('video/'));
    if (!accepted.length) { setNotice('Pilih file video yang valid.'); return; }
    setAutoSynced(false);
    setArrangedClips([]);
    const added = accepted.map(file => {
      const url = URL.createObjectURL(file);
      clipUrls.current.push(url);
      return { id: crypto.randomUUID(), file, url, duration: 0, start: 0, end: 0, speed: 1 };
    });
    setClips(current => [...current, ...added]);
    setNotice(accepted.length + ' video ditambahkan. Menyiapkan durasi klip…');
  };

  const updateClip = (id, patch) => { setAutoSynced(false); setArrangedClips([]); setClips(current => current.map(item => item.id === id ? { ...item, ...patch } : item)); };
  const moveClip = (index, direction) => { setAutoSynced(false); setArrangedClips([]); return setClips(current => {
    const next = [...current], target = index + direction;
    if (target < 0 || target >= next.length) return current;
    [next[index], next[target]] = [next[target], next[index]];
    return next;
  }); };
  const removeClip = id => { setAutoSynced(false); setArrangedClips([]); return setClips(current => {
    const item = current.find(clip => clip.id === id);
    if (item) { URL.revokeObjectURL(item.url); clipUrls.current = clipUrls.current.filter(url => url !== item.url); }
    return current.filter(clip => clip.id !== id);
  }); };

  const chooseMusic = file => {
    if (!file) return;
    if (musicUrl) URL.revokeObjectURL(musicUrl);
    setAutoSynced(false);
    setArrangedClips([]);
    setMusic(file);
    setMusicUrl(URL.createObjectURL(file));
    setMusicDuration(0);
    setBeats([]);
    setNotice('Musik dimuat. Jalankan deteksi ketukan otomatis.');
  };

  const analyzeMusic = async () => {
    if (!music) { setNotice('Pilih musik terlebih dahulu.'); return; }
    setDetecting(true);
    try {
      const Context = window.AudioContext || window.webkitAudioContext;
      if (!Context) throw new Error('Browser tidak mendukung analisis audio.');
      const context = new Context();
      const buffer = await context.decodeAudioData(await music.arrayBuffer());
      const detected = detectBeats(buffer);
      await context.close();
      setMusicDuration(buffer.duration);
      setBeats(detected);
      setNotice(`Analisis selesai: ${detected.length} titik ketukan terdeteksi. Pergantian video disusun otomatis.`);
    } catch (error) {
      setNotice('Deteksi ketukan gagal: ' + (error.message || 'Format audio tidak terbaca.'));
    } finally { setDetecting(false); }
  };

  const transitionTimes = syncMode === 'beat'
    ? beats.filter((_, index) => index > 0 && index % beatEvery === 0)
    : Array.from({ length: Math.max(0, Math.ceil(musicDuration / 8) - 1) }, (_, index) => (index + 1) * 8).filter(time => time < musicDuration);

  const autoArrange = () => {
    if (!clips.length) { setNotice('Tambahkan video latar terlebih dahulu.'); return; }
    if (!music || !musicDuration || !beats.length) { setNotice('Pilih musik lalu jalankan deteksi ketukan terlebih dahulu.'); return; }
    const slots = Math.max(1, transitionTimes.length + 1);
    const shuffled = [];
    let pool = [];
    for (let i = 0; i < slots; i++) {
      if (!pool.length) {
        pool = [...clips];
        for (let j = pool.length - 1; j > 0; j--) { const k = Math.floor(Math.random() * (j + 1)); [pool[j], pool[k]] = [pool[k], pool[j]]; }
        if (pool.length > 1 && shuffled.length && pool[0].id === shuffled[shuffled.length - 1].id) [pool[0], pool[1]] = [pool[1], pool[0]];
      }
      shuffled.push(pool.shift());
    }
    setArrangedClips(shuffled);
    setAutoSynced(true);
    const count = transitionTimes.length;
    setNotice(`Selesai menyusun otomatis: sistem memilih urutan ${shuffled.length} segmen dari ${clips.length} video, ${count} titik pergantian ${syncMode === 'beat' ? 'mengikuti ketukan musik' : 'dengan interval natural sekitar 8 detik'}. Urutan dipilih otomatis dan video diacak ulang jika perlu pengulangan.`);
  };
  const renderPreview = async () => {
    if (!clips.length || !musicUrl) { setNotice('Tambahkan video dan musik terlebih dahulu.'); return; }
    const audio = previewAudio.current;
    const video = previewVideo.current;
    if (previewing) {
      audio?.pause(); video?.pause(); setPreviewing(false); return;
    }
    if (!audio || !video) return;
    audio.currentTime = 0;
    audio.play().catch(() => {});
    setPreviewing(true);
    let lastIndex = -1;
    const tick = () => {
      if (!previewAudio.current || previewAudio.current.paused) { setPreviewing(false); return; }
      const t = audio.currentTime;
      let index = Math.min(arrangedClips.length - 1, transitionTimes.filter(point => point <= t).length);
      if (index !== lastIndex) {
        lastIndex = index;
        const clip = arrangedClips[index];
        video.src = clip.url;
        video.playbackRate = clip.speed;
        video.onloadedmetadata = () => { video.currentTime = clip.start; video.play().catch(() => {}); };
      }
      const clip = arrangedClips[index];
      if (video.duration && video.currentTime >= (clip.end || clip.duration || video.duration) - 0.05) video.currentTime = clip.start;
      if (!audio.paused) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  };

  const exportVideo = async () => {
    if (!clips.length || clips.some(item => !item.duration || item.end <= item.start) || !music || !musicDuration) { setNotice('Pastikan semua durasi video terbaca, titik potong valid, dan musik sudah dianalisis.'); return; }
    if (!window.MediaRecorder || !HTMLCanvasElement.prototype.captureStream) { setNotice('Browser ini belum mendukung ekspor video langsung.'); return; }
    setExporting(true); setNotice('Menyiapkan render video…');
    let context;
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 1920; canvas.height = 1080;
      const ctx = canvas.getContext('2d');
      const stream = canvas.captureStream(30);
      const audio = new Audio(musicUrl);
      audio.crossOrigin = 'anonymous';
      audio.preload = 'auto';
      const video = document.createElement('video');
      video.muted = true; video.playsInline = true; video.preload = 'auto';
      context = new (window.AudioContext || window.webkitAudioContext)();
      const source = context.createMediaElementSource(audio);
      const destination = context.createMediaStreamDestination();
      source.connect(destination); source.connect(context.destination);
      destination.stream.getAudioTracks().forEach(track => stream.addTrack(track));
      const mime = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2','video/mp4','video/webm;codecs=vp9,opus','video/webm'].find(type => MediaRecorder.isTypeSupported(type));
      if (!mime) throw new Error('Browser tidak menyediakan encoder video yang didukung.');
      const recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 8000000 });
      const chunks = [];
      recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
      const stopped = new Promise(resolve => { recorder.onstop = resolve; });
      let lastIndex = -1, clip = arrangedClips[0], lastSource = '';
      const drawFrame = () => {
        const time = audio.currentTime;
        const index = Math.min(arrangedClips.length - 1, transitionTimes.filter(point => point <= time).length);
        clip = arrangedClips[index];
        if (index !== lastIndex) {
          lastIndex = index; lastSource = clip.url;
          video.pause(); video.src = lastSource; video.playbackRate = clip.speed;
          video.onloadedmetadata = () => { video.currentTime = clip.start; video.play().catch(() => {}); };
        }
        if (video.readyState >= 2) {
          if (video.duration && video.currentTime >= (clip.end || clip.duration || video.duration) - 0.04) video.pause();
          const vw = video.videoWidth || 16, vh = video.videoHeight || 9;
          const scale = Math.max(canvas.width / vw, canvas.height / vh);
          const w = vw * scale, h = vh * scale;
          ctx.fillStyle = '#080b12'; ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(video, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);
        }
        if (!audio.paused && !audio.ended) requestAnimationFrame(drawFrame);
      };
      await context.resume();
      if (audio.readyState < 1) await new Promise(resolve => { audio.onloadedmetadata = resolve; audio.onerror = resolve; audio.load(); });
      recorder.start(250);
      await audio.play();
      drawFrame();
      await new Promise(resolve => { audio.onended = resolve; });
      recorder.stop();
      await stopped;
      stream.getTracks().forEach(track => track.stop());
      await context.close();
      const blob = new Blob(chunks, { type: mime.split(';')[0] });
      const url = URL.createObjectURL(blob);
      if (exportUrl) URL.revokeObjectURL(exportUrl);
      setExportUrl(url);
      const extension = mime.includes('mp4') ? 'mp4' : 'webm';
      setNotice(`Ekspor selesai (${extension.toUpperCase()}). Pergantian ${transitionTimes.length} kali mengikuti ketukan musik.`);
      const link = document.createElement('a');
      link.href = url; link.download = `kubangkata-susun-latar.${extension}`; link.click();
    } catch (error) {
      if (context && context.state !== 'closed') await context.close().catch(() => {});
      setNotice('Ekspor gagal: ' + (error.message || 'Kesalahan tidak diketahui.'));
    } finally { setExporting(false); }
  };

  return <section style={{ display: 'grid', gap: 16 }}>
    <div style={{ ...card, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
      <div><div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 800, fontSize: 18 }}><Film size={20}/> Susun Latar</div><p style={{ margin: '6px 0 0', color: 'var(--muted)' }}>Potong, perlambat, susun video, dan sinkronkan pergantian klip secara otomatis mengikuti ketukan musik.</p></div>
      <span style={{ fontSize: 11, padding: '6px 9px', borderRadius: 20, background: 'var(--panel-soft, #f1f5f9)' }}>EDITOR LATAR 16:9</span>
    </div>
    <div style={{ ...card, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', border: '2px solid var(--accent, #0ea5e9)' }}>
      <div><strong style={{ display: 'block', fontSize: 15 }}>Susun video latar secara otomatis</strong><span style={{ color: 'var(--muted)', fontSize: 12 }}>Upload musik dan beberapa video, lalu sistem yang menentukan urutannya.</span></div>
      <button style={{ ...button, background: 'var(--accent, #0ea5e9)', color: '#fff', border: 'none', padding: '12px 18px', fontSize: 14 }} onClick={autoArrange}><Wand2 size={17}/> Susun otomatis</button>
    </div>
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(260px,1fr))', gap: 16 }}>
      <div style={card}>
        <h3 style={{ marginTop: 0 }}><Upload size={16} style={{ verticalAlign: 'middle' }}/> Video latar</h3>
        <input ref={fileInput} type="file" accept="video/*" multiple hidden onChange={e => { addClips(e.target.files); e.target.value = ''; }}/>
        <button style={button} onClick={() => fileInput.current?.click()}><PlusIcon/> Tambah video</button>
        {autoSynced && arrangedClips.length > 0 && <div style={{ marginTop: 12, padding: 10, borderRadius: 8, background: 'var(--soft, #f1f5f9)' }}><strong style={{ fontSize: 12 }}>Urutan pilihan sistem</strong><ol style={{ margin: '6px 0 0', paddingLeft: 20, fontSize: 12 }}>{arrangedClips.map((clip, i) => <li key={`${clip.id}-${i}`}>{clip.file.name}</li>)}</ol></div>}
        <div style={{ display: 'grid', gap: 10, marginTop: 14 }}>
          {clips.map((clip, index) => <div key={clip.id} style={{ border: '1px solid var(--border, #e2e8f0)', borderRadius: 10, padding: 10 }}>
            <div style={{ display: 'flex', gap: 9, alignItems: 'center' }}>
              <video src={clip.url} muted playsInline preload="metadata" onLoadedMetadata={e => updateClip(clip.id, { duration: e.currentTarget.duration, end: e.currentTarget.duration })} style={{ width: 58, height: 48, objectFit: 'cover', borderRadius: 6 }}/>
              <div style={{ minWidth: 0, flex: 1 }}><strong style={{ fontSize: 12, display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{index + 1}. {clip.file.name}</strong><small style={{ color: 'var(--muted)' }}>{clip.duration ? formatTime(clip.duration) : 'Membaca durasi…'}</small></div>
              <button style={button} title="Naikkan" onClick={() => moveClip(index, -1)} disabled={!index}><ArrowUp size={14}/></button>
              <button style={button} title="Turunkan" onClick={() => moveClip(index, 1)} disabled={index === clips.length - 1}><ArrowDown size={14}/></button>
              <button style={{ ...button, color: '#dc2626' }} title="Hapus" onClick={() => removeClip(clip.id)}><Trash2 size={14}/></button>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginTop: 10 }}>
              <label style={{ fontSize: 11 }}>Potong mulai (detik)<input style={field} type="number" min="0" max={Math.max(0, clip.duration - .1)} step=".1" value={clip.start} onChange={e => updateClip(clip.id, { start: Math.min(Math.max(0, Number(e.target.value)), Math.max(0, clip.end - .1)) })}/></label>
              <label style={{ fontSize: 11 }}>Potong akhir (detik)<input style={field} type="number" min={clip.start + .1} max={clip.duration || undefined} step=".1" value={clip.end} onChange={e => updateClip(clip.id, { end: Math.min(clip.duration || Infinity, Math.max(clip.start + .1, Number(e.target.value))) })}/></label>
            </div>
            <label style={{ display: 'block', fontSize: 11, marginTop: 9 }}>Kecepatan gerak: {clip.speed.toFixed(2)}x
              <input style={field} type="range" min=".25" max="1.5" step=".05" value={clip.speed} onChange={e => updateClip(clip.id, { speed: Number(e.target.value) })}/>
            </label>
            <small style={{ color: 'var(--muted)' }}>Durasi setelah perlambatan: {clip.duration ? formatTime((clip.end - clip.start) / clip.speed) : '—'}</small>
          </div>)}
          {!clips.length && <p style={{ color: 'var(--muted)', fontSize: 13 }}>Belum ada video yang dipilih.</p>}
        </div>
      </div>
      <div style={card}>
        <h3 style={{ marginTop: 0 }}><Music2 size={16} style={{ verticalAlign: 'middle' }}/> Musik & ketukan otomatis</h3>
        <input ref={audioInput} type="file" accept="audio/*" hidden onChange={e => chooseMusic(e.target.files?.[0])}/>
        <button style={button} onClick={() => audioInput.current?.click()}><Upload size={15}/> Pilih musik</button>
        {music && <div style={{ marginTop: 12, fontSize: 13 }}><strong>{music.name}</strong><div style={{ color: 'var(--muted)' }}>{musicDuration ? formatTime(musicDuration) : 'Durasi akan dibaca saat analisis'}</div></div>}
        <button style={{ ...button, marginTop: 12 }} onClick={analyzeMusic} disabled={!music || detecting}><Wand2 size={15}/>{detecting ? 'Menganalisis…' : 'Deteksi ketukan otomatis'}</button>
        <div style={{ marginTop: 14 }}>
          <label style={{ fontSize: 12, fontWeight: 700 }}>Pola penyusunan otomatis
            <select value={syncMode} onChange={e => { setSyncMode(e.target.value); setAutoSynced(false); }} style={{ ...field, padding: 9, marginTop: 6, borderRadius: 8 }}>
              <option value="beat">Ikuti ketukan musik</option>
              <option value="natural">Natural — pergantian lebih tenang</option>
            </select>
          </label>
          <div style={{ marginTop: 10, fontSize: 12, color: 'var(--muted)' }}>Gunakan tombol <strong>Susun otomatis</strong> di bagian atas setelah musik dianalisis dan video ditambahkan.</div>
          {autoSynced && <div style={{ marginTop: 8, fontSize: 12, color: '#16a34a', fontWeight: 700 }}>Susunan otomatis aktif untuk preview dan ekspor.</div>}
        </div>
        <div style={{ marginTop: 16 }}>
          <label style={{ fontSize: 12, fontWeight: 700 }}>Ganti video setiap
            <select value={beatEvery} onChange={e => setBeatEvery(Number(e.target.value))} style={{ ...field, padding: 9, marginTop: 6, borderRadius: 8 }}>
              <option value="1">1 ketukan</option><option value="2">2 ketukan</option><option value="4">4 ketukan</option><option value="8">8 ketukan</option>
            </select>
          </label>
          <div style={{ marginTop: 10, padding: 10, borderRadius: 9, background: 'var(--panel-soft, #f8fafc)', fontSize: 12 }}>
            <strong>{beats.length ? beats.length + ' titik ketukan terdeteksi' : 'Belum ada analisis ketukan'}</strong>
            <div style={{ color: 'var(--muted)', marginTop: 4 }}>{transitionTimes.length} titik pergantian video akan digunakan.</div>
          </div>
        </div>
      </div>
    </div>
    <div style={card}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}><h3 style={{ margin: 0 }}>Preview & hasil</h3><div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}><button style={button} onClick={renderPreview}><Play size={14}/>{previewing ? 'Hentikan preview' : 'Putar preview'}</button><button style={{ ...button, background: 'var(--accent, #0ea5e9)', color: '#fff' }} onClick={exportVideo} disabled={exporting || !beats.length || !autoSynced}><Download size={14}/>{exporting ? 'Mengekspor…' : 'Ekspor video'}</button></div></div>
      <div style={{ marginTop: 12, background: '#080b12', borderRadius: 12, overflow: 'hidden', aspectRatio: '16 / 9', display: 'grid', placeItems: 'center' }}>
        {clips.length ? <video ref={previewVideo} muted playsInline style={{ width: '100%', height: '100%', objectFit: 'contain' }}/> : <div style={{ color: '#fff', textAlign: 'center' }}><Film size={28}/><p>Preview video latar</p></div>}
      </div>
      <audio ref={previewAudio} src={musicUrl || undefined} onEnded={() => setPreviewing(false)} style={{ display: 'none' }}/>
      {exportUrl && <div style={{ marginTop: 12 }}><a href={exportUrl} download="kubangkata-susun-latar" style={{ color: 'var(--accent, #0284c7)', fontWeight: 700 }}><Download size={14} style={{ verticalAlign: 'middle' }}/> Unduh hasil terakhir</a></div>}
      {notice && <p role="status" style={{ margin: '12px 0 0', fontSize: 13, color: 'var(--muted)' }}>{notice}</p>}
      <p style={{ fontSize: 11, color: 'var(--muted)', marginBottom: 0 }}>Ekspor menggunakan encoder yang tersedia di browser. Format MP4 dipilih bila didukung; jika tidak, hasil berupa WebM.</p>
    </div>
  </section>;
}

function PlusIcon() { return <span aria-hidden="true" style={{ fontSize: 17, lineHeight: 1 }}>＋</span>; }
