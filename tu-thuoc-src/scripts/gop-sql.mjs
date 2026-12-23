// Gộp supabase/migrations/*.sql thành supabase/setup-all.sql để dán một lần vào Supabase > SQL Editor (cài mới).
// Bỏ dòng trống: trình soạn thảo của Supabase có lúc chèn ký tự ẩn vào dòng trống khi sao chép, gây lỗi cú pháp.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
const dir = new URL('../supabase/migrations/', import.meta.url);
const files = readdirSync(dir).filter((f) => /^\d{4}_.*\.sql$/.test(f)).sort();
const out = ['-- TỦ THUỐC + NHÀ TÔI: toàn bộ SQL, chạy MỘT LẦN trong Supabase > SQL Editor của project mới.',
  '-- Tạo tự động từ supabase/migrations/*.sql bằng: node scripts/gop-sql.mjs. Không sửa tay file này.',
  `-- Gồm ${files.length} tệp: ${files[0]} … ${files[files.length - 1]}. Chỉ chạy trên project MỚI; project đang dùng thì chạy các tệp cập nhật theo từng đợt.`];
for (const f of files) {
  out.push(`-- ===== ${f} =====`);
  out.push(...readFileSync(new URL(f, dir), 'utf8').split('\n').filter((l) => l.trim() !== ''));
}
writeFileSync(new URL('../supabase/setup-all.sql', import.meta.url), out.join('\n') + '\n');
console.log(`Đã gộp ${files.length} tệp vào supabase/setup-all.sql`);
