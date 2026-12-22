-- KIỂM THỬ BỔ SUNG ĐỢT A (chạy sau test_tu_thuoc.sql và test_nha_toi_core.sql, cùng CSDL, dữ liệu thử).
\set ON_ERROR_STOP 1
set client_min_messages = warning;
truncate t.results restart identity;
\o /dev/null
\set BO '\'00000000-0000-0000-0000-0000000000b0\''
\set ME '\'00000000-0000-0000-0000-0000000000a0\''
\set CON '\'00000000-0000-0000-0000-0000000000c0\''
\set KHACH '\'00000000-0000-0000-0000-0000000000f0\''
\set HH '\'10000000-0000-0000-0000-000000000001\''

-- expiry_alerts không lộ dữ liệu sang gia đình khác / kho riêng
select t.login(:BO); set role authenticated;
select t.ok('A1.1 Admin thấy cảnh báo hạn dùng của gia đình', (select count(*) from medicine.expiry_alerts(:HH)) > 0);
reset role;
select t.login(:KHACH); set role authenticated;
select t.ok('A1.2 Người gia đình khác gọi expiry_alerts với id gia đình này: không thấy gì', (select count(*) from medicine.expiry_alerts(:HH)) = 0);
reset role;
select t.login(:CON); set role authenticated;
select t.ok('A1.3 Con không thấy lô trong ngăn riêng của Mẹ qua expiry_alerts',
  not exists (select 1 from medicine.expiry_alerts(:HH) where cabinet_name = 'Ngăn của Mẹ'));
reset role;

-- Ngày mở nắp
select t.login(:CON); set role authenticated;
select t.err('A2.1 Không có quyền ghi kho thì không ghi được ngày mở',
  $$select medicine.mark_batch_opened((select id from medicine.batches where cabinet_id = '30000000-0000-0000-0000-0000000000a0' limit 1), current_date, 30)$$, 'forbidden');
reset role;
select t.login(:BO); set role authenticated;
select t.err('A2.2 Ngày mở ở tương lai bị từ chối',
  $$select medicine.mark_batch_opened((select id from medicine.batches limit 1), current_date + 1, 30)$$, 'invalid_date');
select medicine.mark_batch_opened((select id from medicine.batches where cabinet_id = '30000000-0000-0000-0000-000000000005' order by created_at limit 1), current_date - 40, 30);
select t.ok('A2.3 Mở nắp quá hạn dùng sau mở => hạn thực tế sớm hơn hạn in trên hộp',
  exists (select 1 from medicine.batch_stock where opened_on = current_date - 40 and effective_expiry_date = current_date - 10));
reset role;

-- Admin cuối cùng, đổi tên, thu hồi quyền
select t.login(:BO); set role authenticated;
select t.err('A3.1 Admin duy nhất không tự hạ quyền được',
  $$update medicine.members set role = 'member' where user_id = '00000000-0000-0000-0000-0000000000b0'$$, 'last_admin');
select medicine.set_my_display_name('  Bố Thanh ');
select t.ok('A3.2 Tự đổi tên hiển thị (bỏ khoảng trắng)', exists (select 1 from medicine.members where user_id = auth.uid() and display_name = 'Bố Thanh'));
with d as (delete from medicine.member_permissions where id = (select id from medicine.member_permissions limit 1) returning 1)
select t.ok('A3.3 Admin thu hồi được một quyền đã cấp', (select count(*) from d) = 1);
reset role;
select t.login(:CON); set role authenticated;
with d as (delete from medicine.member_permissions returning 1)
select t.ok('A3.4 Thành viên thường không xoá được quyền nào', (select count(*) from d) = 0);
reset role;

\o
\pset fieldsep ' | '
\pset tuples_only on
select case when pass then 'ĐẠT ' else 'LỖI ' end || name || coalesce('  [' || detail || ']', '') from t.results order by n;
select '';
select format('TỔNG (Đợt A): %s kiểm thử, %s đạt, %s lỗi', count(*), count(*) filter (where pass), count(*) filter (where not pass)) from t.results;
