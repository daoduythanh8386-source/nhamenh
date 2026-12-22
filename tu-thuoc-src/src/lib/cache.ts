import { openDB, type IDBPDatabase } from 'idb';

// Bản sao dữ liệu đã xem để mở được khi mất mạng. Lưu theo từng tài khoản, xoá khi đăng xuất.
// Ghi liều / dùng lẻ khi mất mạng nằm ở hàng đợi riêng (queue.ts, cùng CSDL, kho 'queue').
interface Entry { key: string; data: unknown; at: number }
let dbp: Promise<IDBPDatabase> | null = null;
export const db = () => (dbp ??= openDB('tu-thuoc', 2, {
  upgrade(d, old) {
    if (old < 1) d.createObjectStore('cache', { keyPath: 'key' });
    if (old < 2) d.createObjectStore('queue', { keyPath: 'tx' });
  },
}));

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
