import React, { useState } from 'react';
import { Sparkles, X } from 'lucide-react';
import { supabase } from './lib/supabase';

export default function AuthDialog({ onClose, onSuccess }) {
  const [mode, setMode] = useState('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true); setError(''); setMessage('');
    try {
      if (!supabase) throw new Error('Koneksi Supabase belum dikonfigurasi.');
      if (mode === 'signup') {
        const { data, error: authError } = await supabase.auth.signUp({ email: email.trim(), password, options: { emailRedirectTo: window.location.origin } });
        if (authError) throw authError;
        if (data.session) onSuccess(data.session);
        else setMessage('Pendaftaran berhasil. Periksa email Anda untuk mengonfirmasi akun sebelum masuk.');
      } else {
        const { data, error: authError } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
        if (authError) throw authError;
        onSuccess(data.session);
      }
    } catch (err) {
      setError(err.message || 'Terjadi kesalahan. Silakan coba lagi.');
    } finally { setBusy(false); }
  };

  return (
    <div className="auth-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <section className="auth-dialog" role="dialog" aria-modal="true" aria-labelledby="auth-title">
        <button className="auth-close" onClick={onClose} aria-label="Tutup"><X size={18}/></button>
        <div className="auth-mark"><Sparkles size={21}/></div>
        <div className="eyebrow">KUBANGKATA ACCOUNT</div>
        <h2 id="auth-title">{mode === 'signin' ? 'Selamat datang kembali.' : 'Mulai perjalanan kreatif.'}</h2>
        <p className="auth-subtitle">{mode === 'signin' ? 'Masuk untuk menyimpan dan mengelola proyek video Anda.' : 'Buat akun untuk menyimpan koleksi kata dan proyek Anda.'}</p>
        <form onSubmit={submit} className="auth-form">
          <label htmlFor="auth-email">EMAIL</label>
          <input id="auth-email" type="email" autoComplete="email" required value={email} onChange={e => setEmail(e.target.value)} placeholder="nama@email.com"/>
          <label htmlFor="auth-password">KATA SANDI</label>
          <input id="auth-password" type="password" autoComplete={mode === 'signin' ? 'current-password' : 'new-password'} minLength={6} required value={password} onChange={e => setPassword(e.target.value)} placeholder="Minimal 6 karakter"/>
          {error && <div className="auth-message error">{error}</div>}
          {message && <div className="auth-message success">{message}</div>}
          <button className="button-primary auth-submit" type="submit" disabled={busy}>{busy ? 'Memproses…' : mode === 'signin' ? 'Masuk ke akun' : 'Buat akun'}</button>
        </form>
        <div className="auth-switch">{mode === 'signin' ? 'Belum punya akun?' : 'Sudah punya akun?'} <button onClick={() => { setMode(mode === 'signin' ? 'signup' : 'signin'); setError(''); setMessage(''); }}>{mode === 'signin' ? 'Daftar sekarang' : 'Masuk'}</button></div>
        <div className="auth-security">Akun dan data proyek dilindungi oleh Supabase Auth.</div>
      </section>
    </div>
  );
}
