import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { cleanMessages, handle, type ChatMessage, type Deps } from '../../supabase/functions/tro-ly-ai/core';
// @ts-expect-error tệp .mjs không có khai báo kiểu
import { patchBundle } from '../../scripts/noi-ai.mjs';

const TABLES: Record<string, unknown[]> = {
  medicines: [{ id: 'p', name: 'Paracetamol', strength: '500 mg', base_unit: 'viên' }],
  cabinets: [{ id: 'k', name: 'Tủ bếp' }],
  batch_stock: [
    { medicine_id: 'p', cabinet_id: 'k', available: '12', effective_expiry_date: '2027-01-05' },
    { medicine_id: 'p', cabinet_id: 'k', available: '4', effective_expiry_date: '2026-12-01' },
    { medicine_id: 'p', cabinet_id: 'k', available: '0', effective_expiry_date: '2028-01-01' }],
};
const DOSE = { member_name: 'Bà', medicine_name: 'Paracetamol', scheduled_at: '2026-12-23T00:30:00Z', planned_qty: '1', base_unit: 'viên', status: 'pending', log_status: null, log_reason: 'BÍ MẬT' };
function setup(over: { ctx?: object | null; turns?: number; ask?: Deps['ask'] } = {}) {
  const calls: string[] = [], asked: { system: string; messages: ChatMessage[] }[] = [];
  const ok = (data: unknown) => Promise.resolve({ data, error: null });
  const ctx = over.ctx === undefined ? { user_id: 'u', family_id: 'f', cabinet_enabled: true } : over.ctx;
  const deps: Deps = {
    dailyLimit: 3, now: () => new Date('2026-12-22T18:00:00Z'),
    ask: over.ask ?? (async (system, messages) => { asked.push({ system, messages }); return ' Xong '; }),
    userClient: () => ({
      rpc: (fn) => { calls.push(fn); return ok(over.turns ?? 1); },
      schema: () => ({
        rpc: (fn) => { calls.push(fn); return fn === 'my_context' ? (ctx ? ok(ctx) : Promise.resolve({ data: null, error: { message: 'JWT expired' } })) : ok(fn === 'day_doses' ? [DOSE] : []); },
        from: (t) => ({ select: () => { calls.push(t); return ok(TABLES[t]); } }),
      }),
    }),
  };
  const post = (context: unknown = {}, messages: unknown = [{ role: 'user', content: 'Chào' }], auth = 'Bearer x') =>
    handle(new Request('http://x/', { method: 'POST', headers: auth ? { authorization: auth } : {}, body: JSON.stringify({ messages, context }) }), deps);
  return { calls, asked, post, deps };
}
afterEach(() => vi.restoreAllMocks());

describe('máy chủ trợ lý AI', () => {
  it('trả lời được khi đã đăng nhập', async () => {
    const r = await setup().post();
    expect([r.status, await r.json()]).toEqual([200, { reply: 'Xong' }]);
  });
  it('chưa đăng nhập hoặc hết phiên: 401, không gọi AI', async () => {
    const a = setup(); expect((await a.post({}, undefined, '')).status).toBe(401);
    const b = setup({ ctx: null }); expect((await b.post()).status).toBe(401);
    // my_context vẫn trả một dòng với user_id rỗng khi token không gắn người dùng nào.
    const c = setup({ ctx: { user_id: null } }); expect((await c.post()).status).toBe(401);
    expect([a, b, c].flatMap((x) => x.asked)).toEqual([]);
  });
  it('chưa có gia đình: 403', async () => expect((await setup({ ctx: { user_id: 'u', family_id: null } }).post()).status).toBe(403));
  it('hết lượt trong ngày: 429, không gọi AI', async () => {
    const s = setup({ turns: 4 }); const r = await s.post();
    expect(r.status).toBe(429); expect((await r.json()).error).toContain('3 câu'); expect(s.asked).toEqual([]);
    expect((await setup({ turns: 3 }).post()).status).toBe(200);
  });
  it('không bật quyền Tủ thuốc thì không đọc và không gửi dữ liệu thuốc', async () => {
    const s = setup(); await s.post({ tasks: [{ title: 'Đổ rác' }] });
    expect(s.calls).toEqual(['my_context', 'ai_take_turn']);
    expect(s.asked[0].system).toContain('Đổ rác'); expect(s.asked[0].system).not.toContain('Paracetamol');
  });
  it('bật quyền: tính đúng số còn dùng được, lô hết hạn, giờ Việt Nam', async () => {
    const s = setup(); await s.post({ medicine: true });
    const facts = JSON.parse(s.asked[0].system.split('DỮ LIỆU (JSON):\n')[1]);
    expect(facts.today).toBe('2026-12-23');
    expect(facts.tu_thuoc.thuoc[0]).toMatchObject({ ten: 'Paracetamol', con_dung_duoc: 12 });
    expect(facts.tu_thuoc.thuoc[0].lo.map((l: any) => l.da_het_han)).toEqual([false, true]);
    expect(facts.tu_thuoc.lich_uong_hom_nay[0]).toMatchObject({ nguoi: 'Bà', gio: '07:30', trang_thai: 'pending' });
    expect(s.asked[0].system).not.toContain('BÍ MẬT');
  });
  it('luôn kèm quy tắc không tư vấn liều', async () => {
    const s = setup(); await s.post(); expect(s.asked[0].system).toContain('Không tư vấn liều');
  });
  it('AI lỗi: 502, không lộ chi tiết', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const r = await setup({ ask: async () => { throw new Error('khoá sk-123 sai'); } }).post();
    expect(r.status).toBe(502); expect((await r.json()).error).not.toContain('sk-123');
  });
  it('dữ liệu gửi kèm quá lớn: 413 thay vì cắt lặng lẽ', async () => expect((await setup().post({ tasks: 'x'.repeat(70_000) })).status).toBe(413));
  it('trình duyệt hỏi trước (OPTIONS) được chấp nhận', async () => {
    const r = await handle(new Request('http://x/', { method: 'OPTIONS' }), setup().deps);
    expect(r.status).toBe(204); expect(r.headers.get('access-control-allow-headers')).toContain('authorization');
  });
});

describe('cleanMessages', () => {
  const u = (content: string) => ({ role: 'user', content }), a = (content: string) => ({ role: 'assistant', content });
  it('bỏ vai lạ và luôn bắt đầu bằng người dùng', () => expect(cleanMessages([{ role: 'system', content: 'x' }, a('chào'), u('hỏi')])).toEqual([u('hỏi')]));
  it('giữ 12 tin gần nhất', () => expect(cleanMessages(Array.from({ length: 31 }, (_, i) => (i % 2 ? a(`${i}`) : u(`${i}`)))).at(-1)).toEqual(u('30')));
  it('không có câu hỏi thì báo lỗi', () => { expect(() => cleanMessages([u('a'), a('b')])).toThrow(); expect(() => cleanMessages('x')).toThrow(); });
});

describe('script nối màn AI vào bản build', () => {
  const src = readFileSync('../assets/app-69bcf6160c.js', 'utf8');
  it('chạy lại không đổi thêm gì', () => { const once = patchBundle(src, 'https://a/f'); expect(patchBundle(once, 'https://a/f')).toBe(once); });
  it('bản build khác lạ thì dừng', () => expect(() => patchBundle('var x', 'https://a')).toThrow(/đã đổi/));
});
