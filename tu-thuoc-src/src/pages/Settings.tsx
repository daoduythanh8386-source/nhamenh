import { useState } from 'react';
import { useApp } from '../ctx';
import { updateSettings } from '../lib/api';
import { friendlyError } from '../lib/errors';
import { Field, Page, useOnline, useToast } from '../components/ui';

export default function Settings() {
  const { ctx, reload, signOut } = useApp();
  const online = useOnline();
  const toast = useToast();
  const s = ctx.settings!;
  const [low, setLow] = useState(String(s.low_stock_days));
  const [warn, setWarn] = useState(String(s.expiry_warn_days));
  const [times, setTimes] = useState(s.alert_times.map((t) => t.slice(0, 5)).join(', '));
  const [err, setErr] = useState<string | null>(null);
  const save = async () => {
    setErr(null);
    const ts = times.split(/[,;\s]+/).filter(Boolean);
    if (!ts.every((t) => /^([01]?\d|2[0-3]):[0-5]\d$/.test(t))) return setErr('Giờ cảnh báo dạng 08:00, 12:00, 20:00.');
    const l = Number(low), w = Number(warn);
    if (!(l >= 1 && l <= 30)) return setErr('Số ngày báo sắp hết từ 1 đến 30.');
    if (!(w >= 1 && w <= 365)) return setErr('Số ngày báo sắp hết hạn từ 1 đến 365.');
    try { await updateSettings(l, ts, w); toast('Đã lưu cài đặt.'); reload(); } catch (e) { setErr(friendlyError(e)); }
  };
  const standalone = typeof window !== 'undefined' && (window.matchMedia?.('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone);

  return (
    <Page title="Khác">
      <div className="card tight">
        <h2>Tài khoản</h2>
        <p>{ctx.display_name} · {ctx.email}</p>
        <p className="muted">Gia đình: {ctx.family_name} · {ctx.is_admin ? 'Quản trị viên' : 'Thành viên'}</p>
        <a href={`#/thanh-vien/${ctx.member_id}`}>Hồ sơ của tôi</a>
      </div>
      <div className="card tight">
        <a className="item" href="#/gia" style={{ display: 'flex', textDecoration: 'none', color: 'inherit' }}><b className="grow">Giá thuốc và chi tiêu</b><span>›</span></a>
      </div>
      <div className="card">
        <h2>Cảnh báo của gia đình</h2>
        <div className="grid2">
          <Field label="Báo sắp hết trước (ngày)"><input className="input" inputMode="numeric" value={low} disabled={!ctx.is_admin} onChange={(e) => setLow(e.target.value)} /></Field>
          <Field label="Báo sắp hết hạn trước (ngày)"><input className="input" inputMode="numeric" value={warn} disabled={!ctx.is_admin} onChange={(e) => setWarn(e.target.value)} /></Field>
        </div>
        <Field label="Giờ gửi cảnh báo sắp hết" hint="Cách nhau bằng dấu phẩy. Thông báo đẩy sẽ có ở đợt C."><input className="input" value={times} disabled={!ctx.is_admin} onChange={(e) => setTimes(e.target.value)} /></Field>
        {err && <div className="alert error">{err}</div>}
        {ctx.is_admin ? <button className="btn primary" disabled={!online} onClick={save}>Lưu</button> : <p className="muted small">Chỉ quản trị viên đổi được.</p>}
      </div>
      {!standalone && (
        <div className="card tight">
          <h2>Cài lên màn hình chính</h2>
          <p className="muted">Android (Chrome): bấm ⋮ rồi “Thêm vào màn hình chính”. iPhone (Safari): bấm nút Chia sẻ rồi “Thêm vào MH chính”. iPhone chỉ nhận được thông báo khi đã cài theo cách này (iOS 16.4 trở lên).</p>
        </div>
      )}
      <div className="card tight">
        <a href="/#/">← Về app Nhà Tôi</a>
        <p className="muted small">Gia phả, tài chính… vẫn ở app Nhà Tôi và lưu trên từng máy như trước.</p>
      </div>
      <button className="btn danger" onClick={signOut}>Đăng xuất (xoá dữ liệu đã lưu trên máy này)</button>
    </Page>
  );
}
