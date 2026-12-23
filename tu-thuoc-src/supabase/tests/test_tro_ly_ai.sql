-- KIỂM THỬ ĐẾM LƯỢT HỎI AI (chạy sau test_anh_dai_dien.sql). Dữ liệu thử nghiệm, không phải dữ liệu thật.
\set ON_ERROR_STOP 1
set client_min_messages = warning;
truncate t.results restart identity;
\o /dev/null
\set BO '\'00000000-0000-0000-0000-0000000000b0\''
\set ME '\'00000000-0000-0000-0000-0000000000a0\''
\set KHACH '\'00000000-0000-0000-0000-0000000000f0\''
select t.login(:ME); set role authenticated;
select t.ok('A1 Lượt đầu tiên là 1', public.ai_take_turn() = 1);
select t.err('A2 Không đọc thẳng được bảng đếm', 'select * from public.ai_usage', 'permission denied');
select t.err('A3 Không tự đặt lại được số lượt', 'update public.ai_usage set turns = 0', 'permission denied');
reset role;
select t.login(:BO); set role authenticated;
select t.ok('A4 Người cùng nhà dùng chung số đếm', public.ai_take_turn() = 2);
reset role;
insert into public.ai_usage values ((select family_id from public.users where id = :BO), (now() at time zone 'Asia/Ho_Chi_Minh')::date - 1, 99);
select t.login(:BO); set role authenticated;
select t.ok('A5 Sang ngày mới đếm riêng', public.ai_take_turn() = 3);
reset role;
insert into auth.users (id, email) values ('00000000-0000-0000-0000-00000000a1a1', 'chua-co-nha@example.com');
update public.users set family_id = null where id = '00000000-0000-0000-0000-00000000a1a1';
select t.login('00000000-0000-0000-0000-00000000a1a1'); set role authenticated;
select t.err('A6 Chưa có gia đình thì bị từ chối', 'select public.ai_take_turn()', 'no_family');
reset role;
set role anon;
select t.err('A7 Chưa đăng nhập thì không gọi được', 'select public.ai_take_turn()', 'permission denied');
reset role;
\o
\pset tuples_only on
select case when pass then 'ĐẠT ' else 'LỖI ' end || name || coalesce('  [' || detail || ']', '') from t.results order by n;
select '';
select format('TỔNG (trợ lý AI): %s kiểm thử, %s đạt, %s lỗi', count(*), count(*) filter (where pass), count(*) filter (where not pass)) from t.results;
