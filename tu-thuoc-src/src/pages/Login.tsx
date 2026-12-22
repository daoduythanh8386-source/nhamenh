import { useState, type FormEvent } from 'react';
import { supabase } from '../lib/supabase';
import { friendlyError } from '../lib/errors';
import { Field } from '../components/ui';

export default function Login() {
  const [mode, setMode] = useState<'in' | 'up'>('in');
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setErr(null); setInfo(null); setBusy(true);
    try {
      const em = email.trim().toLowerCase();
      if (mode === 'in') {
        const { error } = await supabase.auth.signInWithPassword({ email: em, password: pw });
        if (error) throw error;
      } else {
        if (pw.length < 8) throw new Error('Mật khẩu cần ít nhất 8 ký tự.');
        const { data, error } = await supabase.auth.signUp({ email: em, password: pw });
        if (error) throw error;
        if (!data.session) setInfo('Đã tạo tài khoản. Hãy mở email để xác nhận, rồi quay lại đăng nhập.');
      }
    } catch (e) {
      setErr(friendlyError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="center">
      <form className="card" onSubmit={submit} aria-label={mode === 'in' ? 'Đăng nhập' : 'Tạo tài khoản'}>
        <div className="row">
          <img className="logo" src="./icons/icon-192.png" alt="" />
          <div><h1>Tủ thuốc gia đình</h1><p className="muted">Một phần của Nhà Tôi</p></div>
        </div>
        <div className="row" role="tablist">
          <button type="button" role="tab" aria-selected={mode === 'in'} className={`btn sm ${mode === 'in' ? 'primary' : ''}`} onClick={() => setMode('in')}>Đăng nhập</button>
          <button type="button" role="tab" aria-selected={mode === 'up'} className={`btn sm ${mode === 'up' ? 'primary' : ''}`} onClick={() => setMode('up')}>Tạo tài khoản</button>
        </div>
        <Field label="Email"><input className="input" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
        <Field label="Mật khẩu" hint={mode === 'up' ? 'Ít nhất 8 ký tự. Mỗi người dùng một tài khoản riêng.' : undefined}>
          <input className="input" type="password" autoComplete={mode === 'in' ? 'current-password' : 'new-password'} required value={pw} onChange={(e) => setPw(e.target.value)} />
        </Field>
        {err && <div className="alert error" role="alert">{err}</div>}
        {info && <div className="alert ok" role="status">{info}</div>}
        <button className="btn primary block" disabled={busy}>{busy ? 'Đang xử lý…' : mode === 'in' ? 'Đăng nhập' : 'Tạo tài khoản'}</button>
        <p className="muted small">Dữ liệu sức khoẻ chỉ người được cấp quyền mới xem được. App không kê đơn và không thay lời khuyên của bác sĩ.</p>
      </form>
    </div>
  );
}
