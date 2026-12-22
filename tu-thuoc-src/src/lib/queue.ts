import { useEffect, useState } from 'react';
import { db, isNetworkError } from './cache';
import { recordAdhoc, recordDose, type AdhocArgs, type RecordDoseArgs, type WriteResult } from './api';
import { friendlyError } from './errors';

// Hàng đợi ghi nhận khi mất mạng. Mỗi mục giữ nguyên mã giao dịch (tx): gửi lại bao nhiêu lần
// máy chủ cũng chỉ xử lý một lần, nên không bao giờ trừ kho hai lần.
// Chỉ ghi liều và dùng lẻ được xếp hàng; các thay đổi khác (nhập kho, sửa thuốc...) vẫn cần có mạng.
export type QueueItem =
  | { tx: string; user: string; kind: 'dose'; args: RecordDoseArgs; label: string; created: number; state: 'pending' | 'failed' | 'conflict'; error?: string }
  | { tx: string; user: string; kind: 'adhoc'; args: AdhocArgs; label: string; created: number; state: 'pending' | 'failed' | 'conflict'; error?: string };

const listeners = new Set<() => void>();
const notify = () => listeners.forEach((f) => f());

export async function queueList(user: string): Promise<QueueItem[]> {
  try { return ((await (await db()).getAll('queue')) as QueueItem[]).filter((q) => q.user === user).sort((a, b) => a.created - b.created); }
  catch { return []; }
}
async function put(item: QueueItem) { await (await db()).put('queue', item); notify(); }
export async function queueRemove(tx: string) { await (await db()).delete('queue', tx); notify(); }

async function send(item: QueueItem): Promise<WriteResult> {
  return item.kind === 'dose' ? recordDose(item.tx, item.args) : recordAdhoc(item.tx, item.args);
}

// Gửi ngay nếu được; nếu mất mạng thì lưu vào hàng đợi. Trả về 'sent' kèm kết quả, hoặc 'queued'.
export async function submit(item: Omit<QueueItem, 'created' | 'state'>): Promise<{ status: 'sent'; result: WriteResult } | { status: 'queued' }> {
  const full = { ...item, created: Date.now(), state: 'pending' } as QueueItem;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) { await put(full); return { status: 'queued' }; }
  try {
    return { status: 'sent', result: await send(full) };
  } catch (e) {
    if (isNetworkError(e)) { await put(full); return { status: 'queued' }; }
    throw e;
  }
}

let flushing = false;
// Gửi lần lượt các mục đang chờ. Lỗi mạng: dừng, để lần sau. Lỗi nghiệp vụ: đánh dấu để người dùng xem.
export async function flush(user: string): Promise<{ sent: number; failed: number }> {
  if (flushing) return { sent: 0, failed: 0 };
  flushing = true;
  let sent = 0, failed = 0;
  try {
    for (const item of await queueList(user)) {
      if (item.state !== 'pending') continue;
      try {
        const r = await send(item);
        if (r && r.ok === false && r.code === 'conflict_already_recorded') {
          await put({ ...item, state: 'conflict', error: friendlyError('conflict_already_recorded') }); failed++;
        } else { await queueRemove(item.tx); sent++; }
      } catch (e) {
        if (isNetworkError(e)) break;
        await put({ ...item, state: 'failed', error: friendlyError(e) }); failed++;
      }
    }
  } finally { flushing = false; }
  return { sent, failed };
}

export function useQueue(user: string) {
  const [items, setItems] = useState<QueueItem[]>([]);
  useEffect(() => {
    let alive = true;
    const load = () => queueList(user).then((x) => alive && setItems(x));
    load();
    listeners.add(load);
    return () => { alive = false; listeners.delete(load); };
  }, [user]);
  return items;
}

// Tự gửi khi có mạng lại, khi mở app và mỗi 60 giây nếu còn mục chờ.
export function useAutoFlush(user: string, onSent: (n: number) => void) {
  useEffect(() => {
    const run = () => { if (navigator.onLine) flush(user).then((r) => r.sent && onSent(r.sent)); };
    run();
    window.addEventListener('online', run);
    const h = setInterval(run, 60000);
    return () => { window.removeEventListener('online', run); clearInterval(h); };
  }, [user, onSent]);
}
