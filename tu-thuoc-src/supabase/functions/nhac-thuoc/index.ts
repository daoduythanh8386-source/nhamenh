// Supabase Edge Function "nhac-thuoc": bộ lập lịch gọi mỗi 5 phút (pg_cron + pg_net).
// Chỉ chạy khi có đúng mã x-cron-secret (mã do CSDL tự tạo, lưu ở medicine.app_secrets).
// Dùng SUPABASE_URL và SUPABASE_SERVICE_ROLE_KEY mà Supabase tự cấp cho Edge Function; không có khoá nào nằm trong mã.
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { runOnce, type Db } from './core.ts';

const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false }, db: { schema: 'medicine' },
});
const db: Db = {
  async secret(name) {
    const { data, error } = await sb.from('app_secrets').select('value').eq('name', name).maybeSingle();
    if (error) throw error;
    return data?.value ?? null;
  },
  async rpc(fn, args = {}) {
    const { data, error } = await sb.rpc(fn, args);
    if (error) throw error;
    return data;
  },
};

Deno.serve(async (req) => {
  const expected = await db.secret('cron_secret');
  if (!expected || req.headers.get('x-cron-secret') !== expected) return new Response('forbidden', { status: 403 });
  try {
    const r = await runOnce(db);
    return Response.json(r);
  } catch (e) {
    console.error(e);
    return Response.json({ error: String(e instanceof Error ? e.message : e) }, { status: 500 });
  }
});
