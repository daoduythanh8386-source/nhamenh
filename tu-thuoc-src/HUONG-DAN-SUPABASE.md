# Hướng dẫn tạo Supabase cho Tủ thuốc (làm một lần)

1. Vào https://supabase.com, đăng nhập, bấm **New project**.
   - Tên: `nha-toi`. Region: **Southeast Asia (Singapore)**. Plan: **Free**.
   - Đặt mật khẩu database và **tự giữ**, không gửi cho ai.
2. Khi project chạy xong, mở **SQL Editor** > New query, dán toàn bộ nội dung `supabase/setup-all.sql`, bấm **Run**.
   (Hoặc nhờ mình chạy nếu anh/chị cấp quyền phù hợp.)
3. Mở **Project Settings > Data API** (trang API settings), mục **Exposed schemas**: thêm `medicine`, bấm Save.
4. Mở **Authentication > URL Configuration**: Site URL = `https://nhamenh.vercel.app/tu-thuoc/`.
   Giữ bật xác nhận email (Confirm email) để tránh người lạ đăng ký bằng email người khác.
5. Mở **Project Settings > API**: chép **Project URL** và khoá **anon / publishable** gửi cho mình.
   **Không** gửi `service_role` / `secret` key và mật khẩu database.

Lưu ý gói Free: project tạm dừng nếu 1 tuần không ai dùng (bật lại trong trang Supabase, dữ liệu không mất);
không có sao lưu tự động, nên Tủ thuốc sẽ có chức năng xuất sao lưu hằng tuần (đợt D).
