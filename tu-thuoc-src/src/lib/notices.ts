import { useEffect, useSyncExternalStore } from 'react';
import { unreadNotifications } from './api';

// Số thông báo chưa đọc, dùng chung cho chuông trên mọi trang. Cập nhật mỗi phút, khi mở lại app và khi có mạng lại.
let count = 0;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
export function setUnread(n: number) { if (n !== count) { count = n; emit(); } }
export async function refreshUnread(h: string) {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;
  try { setUnread(await unreadNotifications(h)); } catch { /* giữ số cũ khi lỗi mạng */ }
}
export function useUnread(): number {
  return useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => count);
}
export function useUnreadPolling(h: string | null) {
  useEffect(() => {
    if (!h) return;
    void refreshUnread(h);
    const t = setInterval(() => void refreshUnread(h), 60_000);
    const on = () => { if (document.visibilityState === 'visible') void refreshUnread(h); };
    document.addEventListener('visibilitychange', on); window.addEventListener('online', on);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', on); window.removeEventListener('online', on); };
  }, [h]);
}
// Đường dẫn trong thông báo (/tu-thuoc/#/viec) -> đường dẫn trong app (#/viec). Chỉ nhận đường dẫn của chính Tủ thuốc.
export function noticeHref(url: string): string {
  const m = /^\/tu-thuoc\/(#\/[a-z0-9/-]*)?$/i.exec(url);
  return m ? (m[1] ?? '#/') : '#/';
}
