// Supabase Edge Function "tro-ly-ai": màn Trợ lý AI của app Nhà Tôi gọi vào đây.
// Khoá AI nằm trong secret GEMINI_API_KEY của Supabase, không nằm trong mã hay trong app.
// Không dùng service_role: mọi truy vấn chạy bằng token của người hỏi nên RLS vẫn áp dụng.
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { GoogleGenAI } from 'npm:@google/genai@3.12.0';
import { geminiAsk } from './gemini.ts';
import { handle } from './core.ts';

const client = new GoogleGenAI({ apiKey: Deno.env.get('GEMINI_API_KEY'), httpOptions: { timeout: 45_000 } });
const ask = geminiAsk(client, Deno.env.get('AI_MODEL') ?? 'gemini-3.5-flash-lite');
const dailyLimit = Number(Deno.env.get('AI_DAILY_LIMIT') ?? 60);

Deno.serve((req) => handle(req, {
  ask, dailyLimit,
  userClient: (token) => createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: `Bearer ${token}` } },
  }) as any,
}));
