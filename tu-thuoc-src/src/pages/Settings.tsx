import { useEffect, useState } from 'react';
import { useApp } from '../ctx';
import { requestTestPush, updateSettings } from '../lib/api';
import { disablePush, enablePush, pushState, type PushState } from '../lib/push';
import { friendlyError } from '../lib/errors';
import { Field, Page, SecTitle, useOnline, useToast } from '../components/ui';
import { Icon, type IconName } from '../components/icons';

function LinkRow({ href, icon, children }: { href: string; icon: IconName; children: string }) {
  return <a className="item" href={href}><span className="sec-title"><span className="ic"><Icon name={icon} size={18} /></span></span><b className="grow">{children}</b><Icon name="chevron" size={18} style={{ color: 'var(--slate-400)' }} /></a>;
}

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
    <Page title="Khác" sub={ctx.family_name ?? undefined}>
      <div className="card tight">
        <SecTitle icon="user">Tài khoản</SecTitle>
        <p>{ctx.display_name} · {ctx.email}</p>
        <p className="muted">Gia đình: {ctx.family_name} · {ctx.is_admin ? 'Quản trị viên' : 'Thành viên'}</p>
        <a href={`#/thanh-vien/${ctx.member_id}`}>Hồ sơ của tôi</a>
      </div>
      <div className="card tight links">
        <LinkRow href="#/thong-bao" icon="bell">Trung tâm thông báo</LinkRow>
        <LinkRow href="#/bao-cao" icon="chart">Báo cáo uống thuốc và chi tiêu</LinkRow>
        <LinkRow href="#/gia" icon="tag">Giá thuốc</LinkRow>
        {ctx.is_admin && <LinkRow href="#/sao-luu" icon="shield">Sao lưu và khôi phục</LinkRow>}
        {ctx.is_admin && <LinkRow href="#/nhat-ky" icon="list">Nhật ký hoạt động</LinkRow>}
        <LinkRow href="#/huong-dan" icon="book">Hướng dẫn cài đặt và sử dụng</LinkRow>
      </div>
      <NotifyCard />
      <div className="card">
        <SecTitle icon="sliders">Cảnh báo của gia đình</SecTitle>
        <div className="grid2">
          <Field label="Báo sắp hết trước (ngày)"><input className="input" inputMode="numeric" value={low} disabled={!ctx.is_admin} onChange={(e) => setLow(e.target.value)} /></Field>
          <Field label="Báo sắp hết hạn trước (ngày)"><input className="input" inputMode="numeric" value={warn} disabled={!ctx.is_admin} onChange={(e) => setWarn(e.target.value)} /></Field>
        </div>
        <Field label="Giờ gửi cảnh báo sắp hết" hint="Cách nhau bằng dấu phẩy. Thông báo sắp hết thuốc gửi vào các giờ này."><input className="input" value={times} disabled={!ctx.is_admin} onChange={(e) => setTimes(e.target.value)} /></Field>
        {err && <div className="alert error">{err}</div>}
        {ctx.is_admin ? <button className="btn primary" disabled={!online} onClick={save}>Lưu</button> : <p className="muted small">Chỉ quản trị viên đổi được.</p>}
      </div>
      {!standalone && (
        <div className="card tight">
          <SecTitle icon="download">Cài lên màn hình chính</SecTitle>
          <p className="muted">Mở nhanh như một ứng dụng, và cần thiết để iPhone nhận thông báo. <a href="#/huong-dan">Xem cách cài</a>.</p>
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

const STATE_TEXT: Record<PushState, string> = {
  on: 'Đang bật trên máy này.',
  off: 'Chưa bật trên máy này.',
  denied: 'Trình duyệt đang CHẶN thông báo của trang này. Mở cài đặt trình duyệt (biểu tượng ổ khoá cạnh địa chỉ) để cho phép, rồi quay lại.',
  unsupported: 'Trình duyệt này không hỗ trợ thông báo đẩy. Hãy dùng Chrome (Android, máy tính) hoặc Safari trên iPhone đã cài lên màn hình chính.',
  'ios-needs-install': 'Trên iPhone/iPad, cần cài Tủ thuốc lên màn hình chính trước (Safari → Chia sẻ → Thêm vào MH chính, iOS 16.4 trở lên), rồi mở từ biểu tượng đó để bật thông báo.',
};

function NotifyCard() {
  const { ctx } = useApp();
  const online = useOnline();
  const toast = useToast();
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const refresh = () => pushState().then(setState, () => setState('unsupported'));
  useEffect(() => { refresh(); }, []);
  const run = async (f: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    try { await f(); toast(ok); } catch (e) { toast(friendlyError(e), 'error'); } finally { setBusy(false); refresh(); }
  };
  return (
    <div className="card tight" aria-labelledby="h-notify">
      <SecTitle icon="bell" id="h-notify">Thông báo trên máy này</SecTitle>
      <p className="muted small">Nhắc đến giờ dùng thuốc, việc được giao, việc quá giờ, thuốc sắp hết (vào giờ của gia đình) và thuốc hết hạn. Mỗi máy bật riêng. Thông báo có thể đến chậm tới khoảng 5 phút.</p>
      {state && <p className={state === 'on' ? 'alert ok' : state === 'off' ? '' : 'alert warn'}>{STATE_TEXT[state]}</p>}
      <div className="row wrap">
        {state === 'off' && <button className="btn primary" disabled={busy || !online} onClick={() => run(() => enablePush(ctx.family_id!), 'Đã bật thông báo trên máy này.')}>Bật thông báo</button>}
        {state === 'on' && <>
          <button className="btn" disabled={busy || !online} onClick={() => run(() => requestTestPush(ctx.family_id!), 'Đã gửi yêu cầu. Thông báo thử sẽ đến trong khoảng 5 phút.')}>Gửi thông báo thử</button>
          <button className="btn danger" disabled={busy || !online} onClick={() => run(disablePush, 'Đã tắt thông báo trên máy này.')}>Tắt</button>
        </>}
      </div>
      <p className="muted small">Thông báo chỉ để nhắc. App không tự ghi là đã uống: luôn cần mở app và bấm xác nhận.</p>
    </div>
  );
}
