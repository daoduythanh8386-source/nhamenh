import { createECDH, randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { b64url, encrypt, generateVapidKeys, unb64url, vapidHeader } from '../../supabase/functions/nhac-thuoc/webpush';
import { runOnce, type Db } from '../../supabase/functions/nhac-thuoc/core';

// http_ece: thư viện giải mã chuẩn (vai trò trình duyệt nhận), chỉ dùng trong kiểm thử.
const ece = createRequire(import.meta.url)('http_ece') as { decrypt(b: Buffer, o: object): Buffer };
// Một "trình duyệt" giả: có cặp khoá ECDH và auth secret như PushSubscription thật.
function browser() {
  const ecdh = createECDH('prime256v1'); ecdh.generateKeys();
  const auth = randomBytes(16);
  return { ecdh, auth, sub: { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys: { p256dh: b64url(ecdh.getPublicKey()), auth: b64url(auth) } } };
}
const decrypt = (b: ReturnType<typeof browser>, body: Uint8Array) =>
  ece.decrypt(Buffer.from(body), { version: 'aes128gcm', privateKey: b.ecdh, authSecret: b.auth }).toString('utf8');

describe('Web Push (RFC 8291/8292) bằng Web Crypto', () => {
  it('trình duyệt giải mã được đúng nội dung (tiếng Việt có dấu)', async () => {
    const b = browser();
    const msg = 'Đến giờ dùng thuốc: Bà nội – Paracetamol 0,5 viên';
    expect(decrypt(b, await encrypt(b.sub, new TextEncoder().encode(msg)))).toBe(msg);
  });
  it('mỗi lần mã hoá khác nhau (khoá tạm, salt ngẫu nhiên)', async () => {
    const b = browser();
    const x = await encrypt(b.sub, new Uint8Array([1, 2, 3])), y = await encrypt(b.sub, new Uint8Array([1, 2, 3]));
    expect(b64url(x)).not.toBe(b64url(y));
  });
  it('máy khác (sai khoá) không giải mã được', async () => {
    const a = browser(), other = browser();
    const body = await encrypt(a.sub, new TextEncoder().encode('bí mật'));
    expect(() => decrypt(other, body)).toThrow();
  });
  it('chữ ký VAPID hợp lệ, đúng aud và hạn 12 giờ', async () => {
    const keys = await generateVapidKeys();
    const now = Date.UTC(2026, 11, 22, 1, 0, 0);
    const h = await vapidHeader('https://fcm.googleapis.com/fcm/send/abc', keys, 'https://nhamenh.vercel.app/tu-thuoc/', now);
    const [, jwt, k] = /^vapid t=([^,]+), k=(.+)$/.exec(h)!;
    expect(k).toBe(keys.publicKey);
    const [hd, pl, sig] = jwt.split('.');
    const payload = JSON.parse(new TextDecoder().decode(unb64url(pl)));
    expect(payload).toEqual({ aud: 'https://fcm.googleapis.com', exp: now / 1000 + 43200, sub: 'https://nhamenh.vercel.app/tu-thuoc/' });
    const pub = await crypto.subtle.importKey('raw', unb64url(keys.publicKey), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    expect(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pub, unb64url(sig), new TextEncoder().encode(`${hd}.${pl}`))).toBe(true);
  });
});

describe('một lượt chạy của bộ gửi', () => {
  function fakeDb(pending: unknown[]) {
    const secrets = new Map<string, string>([['cron_secret', 'x']]);
    const calls: { fn: string; args: Record<string, unknown> }[] = [];
    const db: Db = {
      async secret(n) { return secrets.get(n) ?? null; },
      async rpc(fn, args = {}) {
        calls.push({ fn, args });
        if (fn === 'init_push_keys') {
          if (!secrets.has('vapid_public')) { secrets.set('vapid_public', args.p_public as string); secrets.set('vapid_private', args.p_private as string); }
          return secrets.get('vapid_public') as never;
        }
        if (fn === 'run_scheduler') return { overdue: 0, generated: 3, collected: pending.length } as never;
        if (fn === 'pending_pushes') return pending as never;
        return null as never;
      },
    };
    return { db, calls, secrets };
  }

  it('tự tạo khoá lần đầu, gửi, ghi kết quả: thành công / máy không còn (410) / lỗi tạm (500)', async () => {
    const ok = browser(), goneB = browser(), err = browser();
    const pending = [
      { log_id: 'L1', device_id: 'D1', subscription: { ...ok.sub, endpoint: 'https://push.test/ok' }, title: 'Đến giờ dùng thuốc', body: 'Bà: thuốc E', url: '/tu-thuoc/#/hom-nay', kind: 'dose' },
      { log_id: 'L2', device_id: 'D2', subscription: { ...goneB.sub, endpoint: 'https://push.test/gone' }, title: 't', body: 'b', url: '/', kind: 'dose' },
      { log_id: 'L3', device_id: 'D3', subscription: { ...err.sub, endpoint: 'https://push.test/err' }, title: 't', body: 'b', url: '/', kind: 'low_stock' },
    ];
    const { db, calls, secrets } = fakeDb(pending);
    const seen: { url: string; headers: Record<string, string>; body: Uint8Array }[] = [];
    const fetchFn = (async (url: string, init: RequestInit) => {
      seen.push({ url, headers: init.headers as Record<string, string>, body: init.body as Uint8Array });
      const status = url.endsWith('/ok') ? 201 : url.endsWith('/gone') ? 410 : 500;
      return new Response(status === 201 ? null : 'lỗi', { status });
    }) as unknown as typeof fetch;

    const r = await runOnce(db, fetchFn);
    expect(r).toMatchObject({ pending: 3, sent: 1, failed: 1, gone: 1 });
    expect(secrets.get('vapid_public')).toBeTruthy();
    expect(calls.filter((c) => c.fn === 'init_push_keys')).toHaveLength(1);
    expect(calls.find((c) => c.fn === 'record_push_results')!.args).toEqual({
      p_sent: ['L1'], p_failed: [{ log_id: 'L3', error: '500 lỗi' }], p_gone_devices: ['D2'],
    });
    expect(seen[0].headers['Content-Encoding']).toBe('aes128gcm');
    expect(seen[0].headers.Authorization).toMatch(/^vapid t=.+, k=/);
    expect(JSON.parse(decrypt(ok, seen[0].body))).toEqual({ title: 'Đến giờ dùng thuốc', body: 'Bà: thuốc E', url: '/tu-thuoc/#/hom-nay', kind: 'dose', tag: 'L1' });

    // Lượt sau: dùng lại khoá cũ, không tạo khoá mới.
    const before = secrets.get('vapid_private');
    await runOnce(db, fetchFn);
    expect(secrets.get('vapid_private')).toBe(before);
    expect(calls.filter((c) => c.fn === 'init_push_keys')).toHaveLength(1);
  });

  it('mất mạng khi gửi: ghi lỗi để lần sau thử lại, không đánh dấu đã gửi', async () => {
    const b = browser();
    const { db, calls } = fakeDb([{ log_id: 'L9', device_id: 'D9', subscription: b.sub, title: 't', body: 'b', url: '/', kind: 'test' }]);
    const r = await runOnce(db, (async () => { throw new TypeError('fetch failed'); }) as unknown as typeof fetch);
    expect(r).toMatchObject({ sent: 0, failed: 1 });
    expect(calls.at(-1)!.args).toEqual({ p_sent: [], p_failed: [{ log_id: 'L9', error: 'fetch failed' }], p_gone_devices: [] });
  });
});
