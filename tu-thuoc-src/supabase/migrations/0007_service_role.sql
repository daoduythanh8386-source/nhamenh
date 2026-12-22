-- Quyền cho service_role (chỉ dùng ở máy chủ: Edge Function, bộ lập lịch). Không bao giờ đưa key này vào app.
-- Supabase từ 30/10/2026 không còn tự cấp quyền cho bảng/hàm mới, nên cấp rõ ràng ở đây.
grant usage on schema public, medicine to service_role;
grant all on all tables in schema medicine to service_role;
grant all on all routines in schema medicine to service_role;
grant all on all sequences in schema medicine to service_role;
grant all on families, users, user_settings, family_invites to service_role;
