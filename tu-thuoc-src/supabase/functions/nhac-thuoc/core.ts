// Một lượt chạy của bộ gửi: (1) bảo đảm có khoá VAPID, (2) chạy bộ lập lịch trên CSDL,
// (3) gửi các thông báo đang chờ tới từng máy, (4) ghi kết quả. Không đánh dấu ai đã uống thuốc.
import { generateVapidKeys, sendPush, type PushSubscription, type VapidKeys } from './webpush.ts';

export interface Db {
  secret(name: string): Promise<string | null>;
  rpc<T>(fn: string, args?: Record<string, unknown>): Promise<T>;
}
interface Pending { log_id: string; device_id: string; subscription: PushSubscription; title: string; body: string; url: string; kind: string }

export const SUBJECT = 'https://nhamenh.vercel.app/tu-thuoc/';

export async function ensureKeys(db: Db): Promise<VapidKeys> {
  let pub = await db.secret('vapid_public');
  let priv = await db.secret('vapid_private');
  if (!pub || !priv) {
    const k = await generateVapidKeys();
    // Chỉ ghi khi chưa có (hai lượt chạy cùng lúc vẫn giữ một cặp khoá duy nhất).
    await db.rpc('init_push_keys', { p_public: k.publicKey, p_private: k.privateJwk });
    pub = await db.secret('vapid_public');
    priv = await db.secret('vapid_private');
  }
  return { publicKey: pub!, privateJwk: priv! };
}

export async function runOnce(db: Db, fetchFn: typeof fetch = fetch) {
  const keys = await ensureKeys(db);
  const scheduler = await db.rpc<Record<string, number>>('run_scheduler', {});
  const pending = await db.rpc<Pending[]>('pending_pushes', { p_limit: 200 });
  const sentLogs = new Set<string>(), gone: string[] = [];
  const failed = new Map<string, string>();
  for (const p of pending) {
    try {
      const r = await sendPush(p.subscription, { title: p.title, body: p.body, url: p.url, kind: p.kind, tag: p.log_id }, keys, SUBJECT, fetchFn);
      if (r.status >= 200 && r.status < 300) sentLogs.add(p.log_id);
      else if (r.status === 404 || r.status === 410) gone.push(p.device_id);
      else failed.set(p.log_id, `${r.status} ${r.text}`);
    } catch (e) {
      failed.set(p.log_id, String(e instanceof Error ? e.message : e));
    }
  }
  for (const id of sentLogs) failed.delete(id);
  await db.rpc('record_push_results', {
    p_sent: [...sentLogs], p_failed: [...failed].map(([log_id, error]) => ({ log_id, error })), p_gone_devices: gone,
  });
  return { scheduler, pending: pending.length, sent: sentLogs.size, failed: failed.size, gone: gone.length };
}
