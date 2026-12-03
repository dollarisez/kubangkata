import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarClock, CheckCircle2, Save, Youtube, RefreshCw } from 'lucide-react';

const CATEGORIES = ['Motivasi', 'Kehidupan', 'Renungan'];
const TIMES = { Motivasi: '06:00', Kehidupan: '12:00', Renungan: '19:00' };
const ACTIVE_UPLOAD_STATUSES = ['approved', 'uploading', 'scheduled', 'published'];

function jakartaDate(date) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}
function addDays(dateText, amount) {
  const date = new Date(dateText + 'T00:00:00Z');
  date.setUTCDate(date.getUTCDate() + amount);
  return date.toISOString().slice(0, 10);
}
function formatDate(dateText) {
  return new Intl.DateTimeFormat('id-ID', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(dateText + 'T00:00:00Z'));
}

export default function YoutubeReview({ session, supabase, connectYouTube, youtubeConnecting }) {
  const [projects, setProjects] = useState([]);
  const [uploads, setUploads] = useState([]);
  const [settings, setSettings] = useState(null);
  const [filter, setFilter] = useState('Semua');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [saving, setSaving] = useState('');
  const [approving, setApproving] = useState('');

  const load = useCallback(async () => {
    if (!session?.user?.id || !supabase) { setProjects([]); setLoading(false); return; }
    setLoading(true); setError('');
    const [projectResult, uploadResult, settingResult] = await Promise.all([
      supabase.from('video_projects')
        .select('id, category, quote_text, status, output_bucket, output_path, output_duration_seconds, created_at, youtube_title, youtube_description, youtube_tags, youtube_metadata_status')
        .eq('user_id', session.user.id).eq('status', 'completed')
        .not('output_path', 'is', null).order('created_at', { ascending: true }),
      supabase.from('youtube_uploads')
        .select('id, project_id, category, scheduled_publish_at, status, youtube_url, title, youtube_playlist_title, playlist_error')
        .eq('user_id', session.user.id).order('scheduled_publish_at', { ascending: true }),
      supabase.from('youtube_schedule_settings')
        .select('timezone, start_date, motivation_time, kehidupan_time, renungan_time')
        .eq('user_id', session.user.id).maybeSingle()
    ]);
    if (projectResult.error || uploadResult.error || settingResult.error) {
      setError('Gagal memuat data YouTube: ' + (projectResult.error || uploadResult.error || settingResult.error).message);
      setLoading(false); return;
    }
    const projectsWithPreview = await Promise.all((projectResult.data || []).map(async project => {
      if (!project.output_bucket || !project.output_path) return { ...project, previewUrl: '' };
      const { data: signed, error: signedError } = await supabase.storage.from(project.output_bucket).createSignedUrl(project.output_path, 60 * 60);
      return { ...project, previewUrl: signedError ? '' : signed?.signedUrl || '' };
    }));
    setProjects(projectsWithPreview);
    setUploads(uploadResult.data || []);
    setSettings(settingResult.data);
    setLoading(false);
  }, [session?.user?.id, supabase]);

  useEffect(() => { load(); }, [load]);

  const assignments = useMemo(() => {
    const result = {};
    const start = settings?.start_date || '2026-12-04';
    const now = Date.now();
    for (const category of CATEGORIES) {
      const time = (settings?.[category === 'Motivasi' ? 'motivation_time' : category === 'Kehidupan' ? 'kehidupan_time' : 'renungan_time'] || TIMES[category]).slice(0, 5);
      const booked = new Set(uploads.filter(u => u.category === category && ACTIVE_UPLOAD_STATUSES.includes(u.status)).map(u => jakartaDate(new Date(u.scheduled_publish_at))));
      let cursor = start;
      for (const project of projects.filter(p => p.category === category)) {
        const existing = uploads.find(u => u.project_id === project.id);
        if (existing && ACTIVE_UPLOAD_STATUSES.includes(existing.status)) { result[project.id] = { existing, date: jakartaDate(new Date(existing.scheduled_publish_at)), time }; continue; }
        let slot = new Date(cursor + 'T' + time + ':00+07:00');
        while (slot.getTime() <= now || booked.has(cursor)) {
          cursor = addDays(cursor, 1);
          slot = new Date(cursor + 'T' + time + ':00+07:00');
        }
        result[project.id] = { existing: existing || null, date: cursor, time };
        booked.add(cursor);
        cursor = addDays(cursor, 1);
      }
    }
    return result;
  }, [projects, uploads, settings]);

  const updateField = (id, field, value) => setProjects(rows => rows.map(row => row.id === id ? { ...row, [field]: value } : row));
  const save = async (project) => {
    if (!session?.user?.id) return;
    const title = (project.youtube_title || '').trim();
    const description = (project.youtube_description || '').trim();
    const tags = (Array.isArray(project.youtube_tags) ? project.youtube_tags : []).map(t => String(t).trim()).filter(Boolean);
    if (!title || title.length > 100) { setNotice('Judul wajib diisi dan maksimal 100 karakter.'); return; }
    if (!description) { setNotice('Deskripsi wajib diisi.'); return; }
    if (!tags.length) { setNotice('Isi minimal satu tag.'); return; }
    setSaving(project.id); setNotice('');
    const { error: saveError } = await supabase.from('video_projects').update({
      youtube_title: title,
      youtube_description: description,
      youtube_tags: tags,
      youtube_metadata_status: 'ready'
    }).eq('id', project.id).eq('user_id', session.user.id);
    if (saveError) setNotice('Gagal menyimpan metadata: ' + saveError.message);
    else {
      setProjects(rows => rows.map(row => row.id === project.id ? { ...row, youtube_title: title, youtube_description: description, youtube_tags: tags, youtube_metadata_status: 'ready' } : row));
      setNotice('Metadata video berhasil disimpan.');
    }
    setSaving('');
  };

  const approveAndUpload = async (project) => {
    if (!session?.user?.id) return;
    const title = (project.youtube_title || '').trim();
    const description = (project.youtube_description || '').trim();
    const tags = (Array.isArray(project.youtube_tags) ? project.youtube_tags : []).map(t => String(t).trim()).filter(Boolean);
    if (!title || title.length > 100 || !description || !tags.length) {
      setNotice('Lengkapi judul, deskripsi, dan minimal satu tag sebelum menyetujui upload.');
      return;
    }
    const slot = assignments[project.id];
    if (!slot) { setNotice('Belum ada slot tayang yang tersedia.'); return; }
    const slotText = slot.existing ? formatDate(slot.date) + ' pukul ' + slot.time + ' WIB' : formatDate(slot.date) + ' pukul ' + slot.time + ' WIB';
    const approved = window.confirm('SETUJUI UPLOAD VIDEO INI?\n\nKategori: ' + project.category + '\nJudul: ' + title + '\nJadwal tayang: ' + slotText + '\n\nVideo akan diunggah sebagai PRIVATE dan dijadwalkan untuk tayang pada waktu tersebut. Thumbnail khusus tidak dikirim. Lanjutkan?');
    if (!approved) return;
    setApproving(project.id); setNotice('');
    try {
      const { error: metadataError } = await supabase.from('video_projects').update({
        youtube_title: title, youtube_description: description, youtube_tags: tags, youtube_metadata_status: 'ready'
      }).eq('id', project.id).eq('user_id', session.user.id);
      if (metadataError) throw metadataError;
      const selectedSlot = new Date(slot.date + 'T' + slot.time + ':00+07:00').toISOString();
      const { data, error: uploadError } = await supabase.functions.invoke('youtube-upload-approved', { body: { project_id: project.id, scheduled_publish_at: selectedSlot } });
      if (uploadError) {
        let detail = uploadError.message || 'Upload YouTube gagal.';
        try {
          const response = uploadError.context;
          if (response && typeof response.clone === 'function') {
            const payload = await response.clone().json();
            if (payload?.error) detail = payload.error;
          }
        } catch {}
        throw new Error(detail);
      }
      if (!data?.success) throw new Error(data?.error || 'YouTube belum mengonfirmasi upload.');
      setNotice(data.playlist_error ? 'Video berhasil diunggah dan dijadwalkan, tetapi belum masuk playlist ' + data.category + ': ' + data.playlist_error + ' Video: ' + data.youtube_url : 'Berhasil diunggah, dijadwalkan, dan dimasukkan ke playlist ' + data.playlist_title + '. Jadwal: ' + formatDate(jakartaDate(new Date(data.scheduled_publish_at))) + ' pukul ' + slot.time + ' WIB. Video: ' + data.youtube_url);
      await load();
    } catch (err) {
      setNotice('Gagal mengunggah video: ' + (err.message || 'Kesalahan tidak diketahui.'));
    } finally { setApproving(''); }
  };

  const visible = projects.filter(p => filter === 'Semua' || p.category === filter);
  const readyCount = projects.filter(p => (p.youtube_title || '').trim() && (p.youtube_description || '').trim() && (p.youtube_tags || []).length).length;

  return <section className="panel youtube-connect-panel">
    <div className="panel-heading">
      <div className="step-number"><Youtube size={17}/></div>
      <div><h2>Video siap ditinjau</h2><p>Periksa video, judul, deskripsi, tag, dan slot tayang. Tidak ada video yang diunggah sebelum Anda menyetujuinya.</p></div>
      <div className="youtube-header-actions">
        <button type="button" className="history-refresh-button" onClick={load} disabled={loading}><RefreshCw size={14}/> Muat ulang</button>
        <button type="button" className="button-primary" onClick={connectYouTube} disabled={!session || youtubeConnecting}><Youtube size={14}/>{youtubeConnecting ? 'Menghubungkan…' : 'Perbarui izin Google'}</button>
      </div>
    </div>
    <div className="youtube-schedule-note">
      <strong><CalendarClock size={15}/> Jadwal publikasi — Asia/Jakarta</strong>
      <span>06.00 WIB — Motivasi</span><span>12.00 WIB — Kehidupan</span><span>19.00 WIB — Renungan</span>
      <small>Mulai {formatDate(settings?.start_date || '2026-12-04')}. Maksimal satu video per kategori per hari. Slot kategori yang kosong tidak dialihkan. Setiap video otomatis masuk playlist YouTube dengan nama kategori yang sama. Thumbnail khusus tidak dikirim.</small>
    </div>
    {notice && <div className="inline-notice youtube-notice">{notice}</div>}
    {error && <div className="inline-notice youtube-notice">{error}</div>}
    {!session ? <div className="quotes-empty">Masuk ke akun KUBANGKATA terlebih dahulu.</div>
      : loading ? <div className="quotes-empty">Memuat video dan jadwal…</div>
      : <><div className="history-category-tabs" role="tablist" aria-label="Filter kategori YouTube">
        {['Semua', ...CATEGORIES].map(name => <button key={name} type="button" role="tab" aria-selected={filter === name} className={filter === name ? 'active' : ''} onClick={() => setFilter(name)}>{name}</button>)}
      </div>
      <div className="youtube-review-summary"><strong>{projects.length} video selesai</strong><span>{readyCount} metadata siap</span><span>{projects.length - readyCount} perlu dilengkapi</span></div>
      {visible.length === 0 ? <div className="quotes-empty">Belum ada video selesai pada kategori ini.</div>
        : <div className="youtube-review-list">{visible.map(project => {
          const slot = assignments[project.id];
          const existing = slot?.existing;
          return <details className="youtube-review-card" key={project.id}>
            <summary><span className="youtube-review-category">{project.category}</span><strong>{project.youtube_title || project.quote_text}</strong><span>{existing ? existing.status === 'scheduled' ? 'Sudah dijadwalkan' : existing.status : slot ? formatDate(slot.date) + ' · ' + slot.time + ' WIB' : 'Slot belum tersedia'}</span></summary>
            <div className="youtube-review-fields">
              {project.previewUrl ? <video className="youtube-review-video" src={project.previewUrl} controls playsInline preload="metadata"/> : <div className="render-hint">Pratinjau MP4 belum tersedia.</div>}
              <label>Judul YouTube<input maxLength={100} value={project.youtube_title || ''} onChange={e => updateField(project.id, 'youtube_title', e.target.value)} /></label>
              <label>Deskripsi<textarea rows={4} value={project.youtube_description || ''} onChange={e => updateField(project.id, 'youtube_description', e.target.value)} /></label>
              <label>Tag (pisahkan dengan koma)<input value={(project.youtube_tags || []).join(', ')} onChange={e => updateField(project.id, 'youtube_tags', e.target.value.split(',').map(t => t.trim()).filter(Boolean))} /></label>
              <div className="youtube-review-slot"><CalendarClock size={15}/>{existing ? <>{existing.status === 'scheduled' ? 'Sudah dijadwalkan' : 'Status: ' + existing.status} · {formatDate(slot.date)} pukul {slot.time} WIB</> : slot ? <>Rencana tayang: {formatDate(slot.date)} pukul {slot.time} WIB</> : 'Slot belum tersedia'}</div>
              <div className="youtube-review-slot"><Youtube size={15}/>Playlist tujuan: <strong>{existing?.youtube_playlist_title || project.category}</strong></div>
              {existing?.playlist_error && <div className="inline-notice youtube-notice">Video sudah terunggah, tetapi belum masuk playlist: {existing.playlist_error}</div>}
              <div className="youtube-review-actions">
                <button type="button" className="button-secondary" onClick={() => save(project)} disabled={saving === project.id || Boolean(existing && ACTIVE_UPLOAD_STATUSES.includes(existing.status))}><Save size={15}/>{saving === project.id ? 'Menyimpan…' : 'Simpan metadata'}</button>
                <button type="button" className="button-primary" onClick={() => approveAndUpload(project)} disabled={approving === project.id || Boolean(existing && ACTIVE_UPLOAD_STATUSES.includes(existing.status))}><Youtube size={15}/>{approving === project.id ? 'Mengunggah…' : existing && ACTIVE_UPLOAD_STATUSES.includes(existing.status) ? 'Sudah dijadwalkan' : 'Setujui & Upload'}</button>
              </div>
            </div>
          </details>;
        })}</div>}
      </>}
  </section>;
}
