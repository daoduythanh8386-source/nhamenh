import { registerPush, unregisterPush, vapidPublicKey } from './api';

// Trạng thái thông báo trên máy này. Mỗi máy/trình duyệt bật riêng.
export type PushState = 'unsupported' | 'ios-needs-install' | 'denied' | 'off' | 'on';

const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = () => window.matchMedia?.('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true;

async function registration(): Promise<ServiceWorkerRegistration | null> {
  if (!('serviceWorker' in navigator)) return null;
  return (await navigator.serviceWorker.getRegistration('/tu-thuoc/')) ?? null;
}

export async function pushState(): Promise<PushState> {
  if (isIOS() && !standalone()) return 'ios-needs-install';
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  const reg = await registration();
  const sub = await reg?.pushManager.getSubscription();
  return sub && Notification.permission === 'granted' ? 'on' : 'off';
}

function keyBytes(b64: string): Uint8Array {
  const t = b64.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64.length + 3) % 4);
  return Uint8Array.from(atob(t), (c) => c.charCodeAt(0));
}

export async function enablePush(household: string): Promise<void> {
  const key = await vapidPublicKey();
  if (!key) throw new Error('Máy chủ chưa bật bộ gửi thông báo. Nhờ quản trị viên hoàn tất bước cài đặt thông báo.');
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error('Bạn chưa cho phép thông báo. Mở cài đặt trình duyệt để cho phép rồi thử lại.');
  const reg = (await registration()) ?? (await navigator.serviceWorker.register('/tu-thuoc/sw.js', { scope: '/tu-thuoc/' }));
  await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  // Khoá máy chủ đổi (hiếm) thì đăng ký lại.
  if (sub && sub.options.applicationServerKey) {
    const cur = new Uint8Array(sub.options.applicationServerKey);
    const want = keyBytes(key);
    if (cur.length !== want.length || cur.some((x, i) => x !== want[i])) { await sub.unsubscribe(); sub = null; }
  }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) as BufferSource });
  await registerPush(household, sub.toJSON());
}

export async function disablePush(): Promise<void> {
  const reg = await registration();
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return;
  try { await unregisterPush(sub.endpoint); } finally { await sub.unsubscribe(); }
}
