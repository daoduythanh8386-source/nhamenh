// Supabase Edge Function "tro-ly-ai": màn Trợ lý AI của app Nhà Tôi gọi vào đây.
// Khoá AI nằm trong secret ANTHROPIC_API_KEY của Supabase, không nằm trong mã hay trong app.
// Không dùng service_role: mọi truy vấn chạy bằng token của người hỏi nên RLS vẫn áp dụng.
import { createClient } from 'jsr:@supabase/supabase-js@2';
import Anthropic from 'npm:@anthropic-ai/sdk@1.25.0';
import { claudeAsk } from './claude.ts';
import { handle } from './core.ts';

const client = new Anthropic({ timeout: 45_000, maxRetries: 1 });
const ask = claudeAsk(client, Deno.env.get('AI_MODEL') ?? 'claude-haiku-5-5');
const dailyLimit = Number(Deno.env.get('AI_DAILY_LIMIT') ?? 60);

Deno.serve((req) => handle(req, {
  ask, dailyLimit,
  userClient: (token) => createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: `Bearer ${token}` } },
  }) as any,
}));
