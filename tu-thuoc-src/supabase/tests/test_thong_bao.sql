-- KIỂM THỬ TRUNG TÂM THÔNG BÁO (chạy sau test_khoi_phuc_anh.sql). Dữ liệu thử nghiệm, không phải dữ liệu thật.
\set ON_ERROR_STOP 1
set client_min_messages = warning;
truncate t.results restart identity;
\o /dev/null
\set BO '\'00000000-0000-0000-0000-0000000000b0\''
\set ME '\'00000000-0000-0000-0000-0000000000a0\''
\set KHACH '\'00000000-0000-0000-0000-0000000000f0\''
\set HH '\'10000000-0000-0000-0000-000000000001\''
select id as me_mid from medicine.members where household_id = :HH and user_id = :ME \gset
select id as bo_mid from medicine.members where household_id = :HH and user_id = :BO \gset
-- Bắt đầu từ hộp thư trống (các đợt trước có tạo thông báo thử).
delete from medicine.notification_log where household_id = :HH;
insert into medicine.notification_log (household_id, member_id, kind, dedupe_key, title, body, url, created_at)
select :HH, :'me_mid', k, 'tb-me-' || i, 'Thông báo ' || i, 'Nội dung ' || i, '/tu-thuoc/#/hom-nay', now() - (i || ' minutes')::interval
from generate_series(1, 35) i, lateral (select (array['dose','low_stock','task','expiry','overdue'])[1 + i % 5] k) x;
insert into medicine.notification_log (household_id, member_id, kind, dedupe_key, title, body)
values (:HH, :'bo_mid', 'dose', 'tb-bo-1', 'Riêng của Bố', 'x');
select id as bo_note from medicine.notification_log where dedupe_key = 'tb-bo-1' \gset
select t.login(:ME); set role authenticated;
select t.ok('T1.1 Thấy đúng số chưa đọc của mình (không tính của người khác)', medicine.unread_notifications(:HH) = 35);
select t.ok('T1.2 Trang đầu 30 thông báo, mới nhất trước', (select count(*) from medicine.my_notifications(:HH)) = 30
  and (select title from medicine.my_notifications(:HH) limit 1) = 'Thông báo 1');
select min(created_at) as last_at from medicine.my_notifications(:HH) \gset
select t.ok('T1.3 Trang sau lấy tiếp 5 cái còn lại, không trùng', (select count(*) from medicine.my_notifications(:HH, :'last_at')) = 5);
select t.ok('T1.4 Lọc theo loại', (select bool_and(kind = 'low_stock') and count(*) = 7 from medicine.my_notifications(:HH, null, 100, 'low_stock')));
select t.ok('T1.5 Không thấy thông báo gửi cho người khác', not exists (select 1 from medicine.my_notifications(:HH, null, 100) where title = 'Riêng của Bố'));
select id as one from medicine.my_notifications(:HH) limit 1 \gset
select medicine.mark_notifications_read(:HH, array[:'one'::uuid]) as m1 \gset
select t.ok('T2.1 Đánh dấu đã đọc một thông báo', :m1 = 1 and medicine.unread_notifications(:HH) = 34);
select t.ok('T2.2 Đánh dấu lại cái đã đọc không đổi gì', medicine.mark_notifications_read(:HH, array[:'one'::uuid]) = 0);
select t.ok('T2.3 Không đánh dấu được thông báo của người khác', medicine.mark_notifications_read(:HH, array[:'bo_note'::uuid]) = 0);
select medicine.mark_notifications_read(:HH) as m2 \gset
select t.ok('T2.4 Đọc tất cả', :m2 = 34 and medicine.unread_notifications(:HH) = 0);
select t.err('T2.5 Không sửa thẳng bảng thông báo được', $$update medicine.notification_log set read_at = null$$, 'permission denied');
reset role;
select t.ok('T2.6 Thông báo của Bố vẫn chưa đọc', (select read_at is null from medicine.notification_log where dedupe_key = 'tb-bo-1'));
select t.login(:KHACH); set role authenticated;
select t.ok('T3.1 Người gia đình khác: 0 thông báo, 0 chưa đọc', medicine.unread_notifications(:HH) = 0 and not exists (select 1 from medicine.my_notifications(:HH)));
select t.err('T3.2 Người gia đình khác không đánh dấu được', format('select medicine.mark_notifications_read(%L)', :HH), 'forbidden');
reset role;
set role anon;
select t.err('T3.3 Người chưa đăng nhập không gọi được', format('select medicine.unread_notifications(%L)', :HH), 'permission denied');
reset role;
\o
\pset tuples_only on
select case when pass then 'ĐẠT ' else 'LỖI ' end || name || coalesce('  [' || detail || ']', '') from t.results order by n;
select '';
select format('TỔNG (thông báo): %s kiểm thử, %s đạt, %s lỗi', count(*), count(*) filter (where pass), count(*) filter (where not pass)) from t.results;
