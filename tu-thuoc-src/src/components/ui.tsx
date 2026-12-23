import { dbBlocked, onDbBlocked } from '../lib/cache';
import { Icon, type IconName } from './icons';
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode, Component } from 'react';

// ---------- Định tuyến theo dấu # (giống app Nhà Tôi) ----------
export function useRoute(): string[] {
  const parse = () => (window.location.hash.replace(/^#\/?/, '').split('?')[0] || '').split('/').filter(Boolean);
  const [r, setR] = useState(parse);
  useEffect(() => {
    const on = () => { setR(parse()); window.scrollTo(0, 0); };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return r;
}
export const go = (path: string) => { window.location.hash = '#/' + path.replace(/^\//, ''); };

// ---------- Thông báo nhanh ----------
type ToastFn = (msg: string, kind?: 'ok' | 'error') => void;
const ToastCtx = createContext<ToastFn>(() => {});
export const useToast = () => useContext(ToastCtx);
export function ToastProvider({ children }: { children: ReactNode }) {
  const [t, setT] = useState<{ msg: string; kind: string; id: number } | null>(null);
  const show = useCallback<ToastFn>((msg, kind = 'ok') => setT({ msg, kind, id: Date.now() }), []);
  useEffect(() => { if (!t) return; const h = setTimeout(() => setT(null), t.kind === 'error' ? 6000 : 3000); return () => clearTimeout(h); }, [t]);
  return (
    <ToastCtx.Provider value={show}>
      {children}
      {t && <div role="status" aria-live="polite" className={`toast ${t.kind}`}>{t.msg}</div>}
    </ToastCtx.Provider>
  );
}

// ---------- Khung trang ----------
// Nút chuông (do khung app cung cấp) hiện ở góc phải mọi trang.
export const TopbarExtra = createContext<ReactNode>(null);

export function Page({ title, sub, back, actions, children }: { title: string; sub?: string; back?: string; actions?: ReactNode; children: ReactNode }) {
  useEffect(() => { document.title = `${title} – Tủ thuốc`; }, [title]);
  return (
    <>
      <header className="topbar">
        {back !== undefined && <button className="back" aria-label="Quay lại" onClick={() => (back ? go(back) : history.back())}><Icon name="back" /></button>}
        <div className="ttl"><h1>{title}</h1>{sub && <span className="sub">{sub}</span>}</div>
        {actions}
        {useContext(TopbarExtra)}
      </header>
      <OfflineBanner />
      <main className="main">{children}</main>
    </>
  );
}

export function useOnline(): boolean {
  const [on, setOn] = useState(typeof navigator === 'undefined' ? true : navigator.onLine);
  useEffect(() => {
    const a = () => setOn(true), b = () => setOn(false);
    window.addEventListener('online', a); window.addEventListener('offline', b);
    return () => { window.removeEventListener('online', a); window.removeEventListener('offline', b); };
  }, []);
  return on;
}
export function OfflineBanner() {
  const on = useOnline();
  return on ? null : <div className="offline" role="status">Đang mất mạng: đang xem dữ liệu đã lưu. Ghi nhận liều vẫn làm được (tự gửi khi có mạng); các thay đổi khác cần có mạng.</div>;
}

// Một thẻ khác mở Tủ thuốc bằng bản cũ đang giữ bộ nhớ trên máy: app vẫn chạy nhưng không lưu được dữ liệu để xem khi mất mạng.
export function DbBlockedBanner() {
  const [b, setB] = useState(dbBlocked);
  useEffect(() => onDbBlocked(() => setB(dbBlocked)), []);
  return b ? <div className="alert warn" role="status">Tủ thuốc đang mở ở một thẻ khác bằng bản cũ. Hãy đóng các thẻ Tủ thuốc khác rồi tải lại trang này. Trong lúc đó app vẫn dùng được nhưng chưa lưu được dữ liệu để xem khi mất mạng.</div> : null;
}

// Lỗi bất ngờ khi hiển thị: không để trang trắng, mà hiện lỗi và cách thoát.
export class ErrorBoundary extends Component<{ children: ReactNode }, { err: Error | null }> {
  state = { err: null as Error | null };
  static getDerivedStateFromError(err: Error) { return { err }; }
  componentDidCatch(err: Error) { console.error('Tủ thuốc gặp lỗi:', err); }
  render() {
    if (!this.state.err) return this.props.children;
    return (
      <div className="center"><div className="card" role="alert">
        <h2>Tủ thuốc gặp lỗi khi hiển thị</h2>
        <p className="muted">Dữ liệu trên máy chủ không bị ảnh hưởng. Hãy chụp màn hình này gửi người cài đặt, rồi thử tải lại.</p>
        <pre className="err-detail">{String(this.state.err.message || this.state.err)}</pre>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <button className="btn primary" onClick={() => location.reload()}>Tải lại</button>
          <a className="btn" href="#/" onClick={() => setTimeout(() => location.reload(), 0)}>Về trang đầu</a>
        </div>
      </div></div>
    );
  }
}

// Tiêu đề mục có biểu tượng, dùng chung cho mọi thẻ.
export function SecTitle({ icon, tone, children, id, right }: { icon: IconName; tone?: 'red' | 'amber' | 'blue'; children: ReactNode; id?: string; right?: ReactNode }) {
  return <div className="sec-title"><span className={`ic ${tone ?? ''}`}><Icon name={icon} size={18} /></span><h2 id={id} className="grow">{children}</h2>{right}</div>;
}

export function Loading() { return <p className="muted" role="status">Đang tải…</p>; }
export function ErrorBox({ msg, retry }: { msg: string; retry?: () => void }) {
  return (
    <div className="alert error" role="alert">
      {msg} {retry && <button className="btn sm" onClick={retry} style={{ marginLeft: 8 }}>Thử lại</button>}
    </div>
  );
}
export function Stale({ offline, at }: { offline: boolean; at: number | null }) {
  if (!offline || !at) return null;
  return <div className="alert warn">Đang xem bản lưu lúc {new Date(at).toLocaleString('vi-VN')}.</div>;
}

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="modal-bg" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={title}>
        <div className="row between"><h2>{title}</h2><button className="btn ghost sm" onClick={onClose} aria-label="Đóng">Đóng</button></div>
        {children}
      </div>
    </div>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return <label className="field">{label}{children}{hint && <span className="hint">{hint}</span>}</label>;
}

export const KIND_LABEL: Record<string, string> = { personal: 'Kho riêng', shared: 'Kho chung', reserve: 'Kho dự phòng' };
export const LEVEL_LABEL: Record<string, string> = { view: 'Xem', log: 'Ghi nhận', manage: 'Quản lý' };

export function hashQuery(): URLSearchParams {
  const q = window.location.hash.split('?')[1] ?? '';
  return new URLSearchParams(q);
}
