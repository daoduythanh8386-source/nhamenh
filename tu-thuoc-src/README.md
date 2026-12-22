# Tủ thuốc gia đình (mô-đun của Nhà Tôi)

Mô-đun chạy ở `https://nhamenh.vercel.app/tu-thuoc/`. App Nhà Tôi cũ (thư mục gốc repo) **không bị sửa**,
trừ một dòng `<script src="./tu-thuoc/loi-vao.js" defer>` trong `index.html` và `404.html` để hiện nút "Tủ thuốc".
Gỡ nút: xoá dòng đó.

## Cấu trúc
| Đường dẫn | Vai trò |
|---|---|
| `src/` | Mã nguồn React + TypeScript |
| `public/` | Manifest, biểu tượng, service worker riêng (phạm vi `/tu-thuoc/`), `loi-vao.js` |
| `supabase/migrations/` | SQL theo thứ tự; `supabase/setup-all.sql` là bản gộp để dán vào SQL Editor |
| `supabase/tests/` | Kiểm thử SQL (chạy trên Postgres cục bộ) |
| `dev-server/` | Máy chủ giả lập Supabase CHỈ dùng khi phát triển/kiểm thử. Không triển khai |
| `tests/unit/`, `tests/e2e/` | Kiểm thử logic (Vitest) và đầu cuối (Playwright, Chrome) |
| `../tu-thuoc/` | Bản build để Vercel phục vụ (tạo bằng `npm run build`) |

## Build bản thật
```bash
cp .env.example .env.local   # điền VITE_SUPABASE_URL và VITE_SUPABASE_ANON_KEY (anon key, KHÔNG phải service_role)
npm ci
npm run build                # ghi ra ../tu-thuoc
```
Vercel đang để chế độ "Other" (không tự build), nên commit cả thư mục `tu-thuoc/`.

## Kiểm thử
Cần Postgres 16 cục bộ ở socket `/tmp/pg`, cổng 54329, và Google Chrome.
```bash
bash supabase/tests/run_all.sh     # kiểm thử SQL
npx vitest run                     # logic
bash tests/e2e/prepare.sh && npx playwright test   # đầu cuối (dựng trang thử ở /tmp/e2e-site)
```

## An toàn
- Phiên đăng nhập lưu ở khoá `tu-thuoc.auth`; dữ liệu đã xem lưu trong IndexedDB `tu-thuoc`; đăng xuất xoá cả hai.
  Không đụng các khoá `nhaminh.*` của app Nhà Tôi.
- Mọi thay đổi tồn kho đi qua hàm máy chủ có mã giao dịch (chống trùng). Quyền kiểm tra bằng RLS trên máy chủ;
  giao diện chỉ ẩn/hiện nút.
- App không kê đơn, không gợi ý liều, không tự đánh dấu đã uống.
