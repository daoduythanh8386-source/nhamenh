import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { configured, supabase } from './lib/supabase';
import { enableCabinet, getContext, type Ctx } from './lib/api';
import { cacheClear, cachedFetch } from './lib/cache';
import { friendlyError } from './lib/errors';
import { AppContext, useApp } from './ctx';
import { DbBlockedBanner, ErrorBoundary, ErrorBox, Loading, ToastProvider, TopbarExtra, useRoute, useToast } from './components/ui';
import { Icon, type IconName } from './components/icons';
import Login from './pages/Login';
import Setup from './pages/Setup';
import Home from './pages/Home';
import Cabinets from './pages/Cabinets';
import CabinetDetail from './pages/CabinetDetail';
import Medicines from './pages/Medicines';
import MedicineDetail from './pages/MedicineDetail';
import Receive from './pages/Receive';
import Members from './pages/Members';
import MemberDetail from './pages/MemberDetail';
import Prices from './pages/Prices';
import Settings from './pages/Settings';
import Today from './pages/Today';
import Regimens from './pages/Regimens';
import Tasks from './pages/Tasks';
import Reports from './pages/Reports';
import Audit from './pages/Audit';
import Backup from './pages/Backup';
import Guide from './pages/Guide';
import Notifications from './pages/Notifications';
import { useUnread, useUnreadPolling } from './lib/notices';
import { queueList, useAutoFlush, useQueue } from './lib/queue';

export default function App() {
  return <ErrorBoundary><ToastProvider><DbBlockedBanner /><Gate /></ToastProvider></ErrorBoundary>;
}

function Gate() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  useEffect(() => {
    if (!configured) return;
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  if (!configured) {
    return <div className="center"><div className="card"><h2>Chưa cấu hình máy chủ</h2>
      <p className="muted">Bản này chưa có địa chỉ Supabase (VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY). Xem README trong tu-thuoc-src.</p></div></div>;
  }
  if (session === undefined) return <div className="center"><Loading /></div>;
  if (!session) return <Login />;
  return <WithContext key={session.user.id} userId={session.user.id} />;
}

function WithContext({ userId }: { userId: string }) {
  const [ctx, setCtx] = useState<Ctx | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [n, setN] = useState(0);
  const reload = useCallback(() => setN((x) => x + 1), []);
  const signOut = useCallback(async () => {
    // Còn ghi nhận chưa gửi (mất mạng): cảnh báo trước khi đăng xuất, vì đăng xuất sẽ xoá dữ liệu trên máy.
    const pending = await queueList(userId);
    if (pending.length && !window.confirm(`Còn ${pending.length} ghi nhận chưa gửi lên máy chủ. Đăng xuất bây giờ thì các ghi nhận này giữ trên máy và chỉ gửi khi đăng nhập lại đúng tài khoản này. Vẫn đăng xuất?`)) return;
    await cacheClear(); await supabase.auth.signOut();
  }, [userId]);

  useEffect(() => {
    let alive = true;
    setErr(null);
    (async () => {
      let r = await cachedFetch(`ctx:${userId}`, getContext);
      // Tủ thuốc đã bật nhưng mình chưa có hồ sơ (mới vào gia đình): tự thêm hồ sơ của mình.
      if (!r.offline && r.data.cabinet_enabled && !r.data.member_id) {
        await enableCabinet();
        r = await cachedFetch(`ctx:${userId}`, getContext);
      }
      if (alive) setCtx(r.data);
    })().catch((e) => alive && setErr(friendlyError(e)));
    return () => { alive = false; };
  }, [userId, n]);

  const value = useMemo(() => (ctx ? { ctx, reload, signOut } : null), [ctx, reload, signOut]);
  if (err) return <div className="center"><div className="card"><ErrorBox msg={err} retry={reload} /><button className="btn" onClick={signOut}>Đăng xuất</button></div></div>;
  if (!value) return <div className="center"><Loading /></div>;
  if (!value.ctx.family_id || !value.ctx.cabinet_enabled || !value.ctx.member_id) return <AppContext.Provider value={value}><Setup /></AppContext.Provider>;
  return <AppContext.Provider value={value}><Shell /></AppContext.Provider>;
}

const NAV: { path: string; label: string; ico: IconName }[] = [
  { path: '', label: 'Tổng quan', ico: 'home' },
  { path: 'hom-nay', label: 'Lịch uống', ico: 'clock' },
  { path: 'kho', label: 'Kho', ico: 'cabinet' },
  { path: 'thuoc', label: 'Thuốc', ico: 'pill' },
  { path: 'thanh-vien', label: 'Người nhà', ico: 'users' },
  { path: 'cai-dat', label: 'Khác', ico: 'more' },
];

function Shell() {
  const { ctx } = useApp();
  const r = useRoute();
  const [a, b, c] = r;
  const toast = useToast();
  const queue = useQueue(ctx.user_id);
  const onSent = useCallback((n: number) => toast(`Đã gửi ${n} ghi nhận lưu trên máy lên máy chủ.`), [toast]);
  useAutoFlush(ctx.user_id, onSent);
  const waiting = queue.filter((x) => x.state === 'pending').length;
  useUnreadPolling(ctx.family_id);
  let page;
  switch (a) {
    case undefined: page = <Home />; break;
    case 'kho': page = b ? <CabinetDetail id={b} /> : <Cabinets />; break;
    case 'thuoc': page = b ? <MedicineDetail id={b} /> : <Medicines />; break;
    case 'nhap-kho': page = <Receive />; break;
    case 'hom-nay': page = <Today />; break;
    case 'viec': page = <Tasks />; break;
    case 'thanh-vien': page = b ? (c === 'dot-dung' ? <Regimens memberId={b} /> : <MemberDetail id={b} />) : <Members />; break;
    case 'gia': page = <Prices />; break;
    case 'bao-cao': page = <Reports />; break;
    case 'nhat-ky': page = <Audit />; break;
    case 'sao-luu': page = <Backup />; break;
    case 'huong-dan': page = <Guide />; break;
    case 'thong-bao': page = <Notifications />; break;
    case 'cai-dat': page = <Settings />; break;
    default: page = <Home />;
  }
  const active = a === 'nhap-kho' ? 'kho' : ['gia', 'bao-cao', 'nhat-ky', 'sao-luu', 'huong-dan'].includes(a ?? '') ? 'cai-dat' : a === 'viec' ? 'hom-nay' : a ?? '';
  return (
    <TopbarExtra.Provider value={a === 'thong-bao' ? null : <Bell />}>
    <div className="app">
      {waiting > 0 && <a className="queue-pill" href="#/hom-nay" role="status">{waiting} ghi nhận đang chờ gửi</a>}
      {page}
      <nav className="nav" aria-label="Điều hướng chính"><div className="nav-inner">
        {NAV.map((n) => (
          <a key={n.path} href={`#/${n.path}`} className={active === n.path ? 'active' : ''} aria-current={active === n.path ? 'page' : undefined}>
            <span className="ico" aria-hidden="true"><Icon name={n.ico} size={22} /></span>{n.label}
          </a>
        ))}
      </div></nav>
    </div>
    </TopbarExtra.Provider>
  );
}

function Bell() {
  const n = useUnread();
  return (
    <a className="bell" href="#/thong-bao" aria-label={n ? `Thông báo, ${n} chưa đọc` : 'Thông báo'}>
      <Icon name="bell" size={20} />
      {n > 0 && <span className="badge" aria-hidden="true">{n > 99 ? '99+' : n}</span>}
    </a>
  );
}
