import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';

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
export function Page({ title, back, actions, children }: { title: string; back?: string; actions?: ReactNode; children: ReactNode }) {
  useEffect(() => { document.title = `${title} – Tủ thuốc`; }, [title]);
  return (
    <>
      <header className="topbar">
        {back !== undefined && <button className="back" aria-label="Quay lại" onClick={() => (back ? go(back) : history.back())}>‹</button>}
        <h1>{title}</h1>
        {actions}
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
