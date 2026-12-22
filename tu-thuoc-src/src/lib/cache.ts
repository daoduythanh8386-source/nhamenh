import { openDB, type IDBPDatabase } from 'idb';

// Bản sao dữ liệu đã xem để mở được khi mất mạng. Lưu theo từng tài khoản, xoá khi đăng xuất.
// Ghi liều / dùng lẻ khi mất mạng nằm ở hàng đợi riêng (queue.ts, cùng CSDL, kho 'queue').
interface Entry { key: string; data: unknown; at: number }
let dbp: Promise<IDBPDatabase> | null = null;
// Một thẻ khác đang mở Tủ thuốc bằng bản cũ có thể giữ CSDL trình duyệt ở phiên bản cũ, làm bản mới chờ mãi
// (trước đây gây ra màn hình "Đang tải…" đứng yên). Nay: chờ tối đa 3 giây rồi chạy tiếp không dùng bộ nhớ tạm,
// và báo người dùng đóng thẻ cũ. Thẻ nào đang giữ CSDL mà có bản mới hơn cần nâng cấp thì tự nhả ra.
export let dbBlocked = false;
const blockedListeners = new Set<() => void>();
export function onDbBlocked(f: () => void) { blockedListeners.add(f); return () => { blockedListeners.delete(f); }; }
const DB_WAIT_MS = 3000;
let opening: Promise<IDBPDatabase> | null = null;
function openNow(): Promise<IDBPDatabase> {
  const p = openDB('tu-thuoc', 2, {
    upgrade(d, old) {
      if (old < 1) d.createObjectStore('cache', { keyPath: 'key' });
      if (old < 2) d.createObjectStore('queue', { keyPath: 'tx' });
    },
    blocked() { dbBlocked = true; blockedListeners.forEach((f) => f()); },
    blocking() { void p.then((d) => d.close()); if (dbp) dbp = null; opening = null; },
    terminated() { dbp = null; opening = null; },
  });
  p.then((d) => {
    dbp = Promise.resolve(d);
    if (dbBlocked) { dbBlocked = false; blockedListeners.forEach((f) => f()); }
  }, () => { opening = null; dbp = null; });
  return p;
}
export const db = (): Promise<IDBPDatabase> => {
  if (dbp) return dbp;
  // Đang bị thẻ cũ chặn: không bắt mỗi lần đọc/ghi phải chờ lại 3 giây.
  if (opening && dbBlocked) return Promise.reject(new Error('db_blocked'));
  opening ??= openNow();
  const o = opening;
  return new Promise<IDBPDatabase>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('db_blocked')), DB_WAIT_MS);
    o.then((d) => { clearTimeout(t); resolve(d); }, (e) => { clearTimeout(t); reject(e); });
  });
};

export async function cacheGet<T>(key: string): Promise<{ data: T; at: number } | null> {
  try {
    const e = (await (await db()).get('cache', key)) as Entry | undefined;
    return e ? { data: e.data as T, at: e.at } : null;
  } catch { return null; }
}
export async function cachePut(key: string, data: unknown): Promise<void> {
  try { await (await db()).put('cache', { key, data, at: Date.now() } satisfies Entry); } catch { /* bộ nhớ đầy hoặc chế độ riêng tư */ }
}
export async function cacheClear(): Promise<void> {
  try { await (await db()).clear('cache'); } catch { /* bỏ qua */ }
}

export function isNetworkError(e: unknown): boolean {
  const m = e instanceof Error ? e.message : String(e);
  return /Failed to fetch|NetworkError|Load failed|fetch failed|ERR_INTERNET|network/i.test(m) || (typeof navigator !== 'undefined' && navigator.onLine === false);
}

// Lấy từ mạng; nếu lỗi mạng thì trả bản đã lưu (kèm cờ offline).
// Thư viện Supabase tự thử lại các yêu cầu đọc khi lỗi mạng (mất vài giây), nên:
// máy báo mất mạng thì dùng ngay bản lưu; mạng chập chờn quá TIMEOUT thì cũng dùng bản lưu.
const TIMEOUT_MS = 8000;
function withTimeout<T>(p: Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const h = setTimeout(() => reject(new TypeError('Failed to fetch (timeout)')), TIMEOUT_MS);
    p.then((v) => { clearTimeout(h); resolve(v); }, (e) => { clearTimeout(h); reject(e); });
  });
}

export async function cachedFetch<T>(key: string, fetcher: () => Promise<T>): Promise<{ data: T; offline: boolean; at: number }> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    const hit = await cacheGet<T>(key);
    if (hit) return { data: hit.data, offline: true, at: hit.at };
  }
  try {
    const data = await withTimeout(fetcher());
    await cachePut(key, data);
    return { data, offline: false, at: Date.now() };
  } catch (e) {
    if (isNetworkError(e)) {
      const hit = await cacheGet<T>(key);
      if (hit) return { data: hit.data, offline: true, at: hit.at };
    }
    throw e;
  }
}
