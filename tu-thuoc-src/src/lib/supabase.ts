import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const configured = Boolean(url && key);

// Phiên đăng nhập lưu riêng khoá "tu-thuoc.auth", không đụng các khoá "nhaminh.*" của app Nhà Tôi.
export const supabase: SupabaseClient = createClient(url || 'http://invalid.local', key || 'missing', {
  auth: { persistSession: true, autoRefreshToken: true, storageKey: 'tu-thuoc.auth', detectSessionInUrl: false },
});

export const med = () => supabase.schema('medicine');
