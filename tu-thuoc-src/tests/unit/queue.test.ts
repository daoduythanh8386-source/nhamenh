import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// Giả lập máy chủ: ghi nhận theo mã giao dịch, gửi lại cùng mã chỉ xử lý 1 lần.
const server = { calls: [] as string[], processed: new Set<string>(), mode: 'ok' as 'ok' | 'down' | 'conflict' | 'stock' };
vi.mock('../../src/lib/api', () => {
  const handle = async (tx: string) => {
    server.calls.push(tx);
    if (server.mode === 'down') throw new TypeError('Failed to fetch');
    if (server.mode === 'stock') throw new Error('insufficient_stock');
    if (server.mode === 'conflict') return { ok: false, code: 'conflict_already_recorded' };
    const replayed = server.processed.has(tx);
    server.processed.add(tx);
    return { ok: true, replayed };
  };
  return { recordDose: (tx: string) => handle(tx), recordAdhoc: (tx: string) => handle(tx) };
});
const { flush, queueList, queueRemove, submit } = await import('../../src/lib/queue');

const dose = (tx: string, user = 'u1') => ({ tx, user, kind: 'dose' as const, label: 'Bà: Thuốc E (Sáng)',
  args: { dose_event: 'e1', status: 'given' as const, qty: null, reason: null, device_time: new Date().toISOString() } });
const setOnline = (v: boolean) => Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => v });

beforeEach(async () => {
  server.calls = []; server.processed.clear(); server.mode = 'ok'; setOnline(true);
  for (const u of ['u1', 'u2']) for (const q of await queueList(u)) await queueRemove(q.tx);
});

describe('hàng đợi ghi nhận khi mất mạng', () => {
  it('có mạng: gửi ngay, không lưu hàng đợi', async () => {
    const r = await submit(dose('t1'));
    expect(r.status).toBe('sent');
    expect(await queueList('u1')).toHaveLength(0);
  });
  it('máy báo mất mạng: lưu hàng đợi, không gọi máy chủ', async () => {
    setOnline(false);
    expect((await submit(dose('t2'))).status).toBe('queued');
    expect(server.calls).toHaveLength(0);
    expect(await queueList('u1')).toHaveLength(1);
  });
  it('mạng rớt giữa chừng: lưu hàng đợi; có mạng lại thì gửi đúng 1 lần với cùng mã', async () => {
    server.mode = 'down';
    expect((await submit(dose('t3'))).status).toBe('queued');
    server.mode = 'ok';
    expect(await flush('u1')).toEqual({ sent: 1, failed: 0 });
    expect(await flush('u1')).toEqual({ sent: 0, failed: 0 });
    expect(server.calls).toEqual(['t3', 't3']);
    expect(server.processed.size).toBe(1);
  });
  it('máy chủ đã xử lý nhưng máy không nhận được trả lời: gửi lại báo "replayed", không trừ kho thêm', async () => {
    server.processed.add('t4');
    setOnline(false); await submit(dose('t4')); setOnline(true);
    await flush('u1');
    expect(server.processed.size).toBe(1);
    expect(await queueList('u1')).toHaveLength(0);
  });
  it('người khác đã ghi liều đó: đánh dấu xung đột để người dùng xem, không xoá âm thầm', async () => {
    setOnline(false); await submit(dose('t5')); setOnline(true);
    server.mode = 'conflict';
    expect(await flush('u1')).toEqual({ sent: 0, failed: 1 });
    const [q] = await queueList('u1');
    expect(q.state).toBe('conflict');
    expect(await flush('u1')).toEqual({ sent: 0, failed: 0 });
  });
  it('hết thuốc khi gửi: đánh dấu lỗi kèm lý do', async () => {
    setOnline(false); await submit(dose('t6')); setOnline(true);
    server.mode = 'stock';
    await flush('u1');
    const [q] = await queueList('u1');
    expect(q).toMatchObject({ state: 'failed', error: 'Không đủ thuốc trong kho.' });
  });
  it('vẫn mất mạng khi thử gửi: giữ nguyên trong hàng đợi', async () => {
    setOnline(false); await submit(dose('t7')); setOnline(true);
    server.mode = 'down';
    expect(await flush('u1')).toEqual({ sent: 0, failed: 0 });
    expect((await queueList('u1'))[0].state).toBe('pending');
  });
  it('chỉ gửi ghi nhận của đúng tài khoản đang đăng nhập', async () => {
    setOnline(false); await submit(dose('t8', 'u2')); setOnline(true);
    expect(await flush('u1')).toEqual({ sent: 0, failed: 0 });
    expect(await queueList('u2')).toHaveLength(1);
  });
  it('lỗi nghiệp vụ khi gửi ngay: báo lỗi cho người dùng, không lưu hàng đợi', async () => {
    server.mode = 'stock';
    await expect(submit(dose('t9'))).rejects.toThrow('insufficient_stock');
    expect(await queueList('u1')).toHaveLength(0);
  });
});
