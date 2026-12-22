-- KIỂM THỬ ĐỢT D (chạy sau test_dot_c.sql, cùng CSDL, dữ liệu thử nghiệm, không phải dữ liệu thật).
\set ON_ERROR_STOP 1
set client_min_messages = warning;
truncate t.results restart identity;
\o /dev/null
\set BO '\'00000000-0000-0000-0000-0000000000b0\''
\set ME '\'00000000-0000-0000-0000-0000000000a0\''
\set CON '\'00000000-0000-0000-0000-0000000000c0\''
\set KHACH '\'00000000-0000-0000-0000-0000000000f0\''
\set HH '\'10000000-0000-0000-0000-000000000001\''
\set HH2 '\'10000000-0000-0000-0000-000000000002\''
\set mBA '\'20000000-0000-0000-0000-0000000000d0\''
create function t.sunday(p_weeks int default 0) returns timestamptz language sql as $$
  select ((current_date + (7 - extract(isodow from current_date))::int + 7 * p_weeks) + time '03:00') at time zone 'Asia/Ho_Chi_Minh' $$;

-- D1 chỉ nhận địa chỉ của dịch vụ thông báo chính thức
select t.login(:ME); set role authenticated;
select t.err('D1.1 Địa chỉ lạ (có thể bị lợi dụng) bị từ chối',
  $$select medicine.register_web_push('10000000-0000-0000-0000-000000000001', '{"endpoint":"https://evil.example/x","keys":{"p256dh":"k","auth":"a"}}')$$, 'invalid_subscription');
select t.err('D1.2 Giả tên miền (fcm.googleapis.com.evil.vn) bị từ chối',
  $$select medicine.register_web_push('10000000-0000-0000-0000-000000000001', '{"endpoint":"https://fcm.googleapis.com.evil.vn/x","keys":{"p256dh":"k","auth":"a"}}')$$, 'invalid_subscription');
select medicine.register_web_push(:HH, '{"endpoint":"https://web.push.apple.com/abc","keys":{"p256dh":"k","auth":"a"}}');
select medicine.register_web_push(:HH, '{"endpoint":"https://updates.push.services.mozilla.com/wpush/v2/abc","keys":{"p256dh":"k","auth":"a"}}');
select t.ok('D1.3 Apple và Mozilla được nhận', (select count(*) from medicine.notification_devices where push_token like '%apple.com%' or push_token like '%mozilla.com%') = 2);
reset role;
insert into medicine.notification_devices (household_id, member_id, platform, push_token, subscription)
values (:HH, '20000000-0000-0000-0000-0000000000a0', 'web', 'https://old.example/x', '{"endpoint":"https://old.example/x","keys":{"p256dh":"k","auth":"a"}}');
select t.ok('D1.4 Bản ghi cũ có địa chỉ lạ không bao giờ được gửi tới', not exists (select 1 from medicine.pending_pushes() p join medicine.notification_devices d on d.id = p.device_id where d.push_token like '%old.example%'));

-- D2 báo cáo tuân thủ
select t.login(:BO); set role authenticated;
select t.ok('D2.1 Báo cáo có dòng Bà / Thuốc E, cộng đủ các trạng thái',
  exists (select 1 from medicine.adherence_report(:HH, current_date - 30, current_date) where member_name = 'Bà' and medicine_name = 'Thuốc E'
          and planned = done + adjusted + skipped + missed + waiting and planned > 0));
select t.ok('D2.2 Liều đã cho uống được đếm, lượng dùng khớp sổ ghi nhận',
  (select done >= 1 and qty_used = (select coalesce(sum(l.qty), 0) from medicine.dose_logs l join medicine.dose_events e on e.id = l.dose_event_id
     join medicine.regimen_slots s on s.id = e.regimen_slot_id join medicine.regimens r on r.id = s.regimen_id
     where e.member_id = '20000000-0000-0000-0000-0000000000d0' and r.medicine_id = '40000000-0000-0000-0000-0000000000e0'
       and e.scheduled_date between current_date - 30 and current_date and e.status <> 'cancelled')
   from medicine.adherence_report(:HH, current_date - 30, current_date) where member_name = 'Bà' and medicine_name = 'Thuốc E'));
select t.ok('D2.3 Liều ngày mai không tính vào báo cáo', not exists (select 1 from medicine.adherence_report(:HH, current_date + 1, current_date + 5)));
reset role;
select t.login(:CON); set role authenticated;
select t.ok('D2.4 Con không thấy báo cáo của Bà (chưa được cấp quyền)', not exists (select 1 from medicine.adherence_report(:HH, current_date - 30, current_date) where member_id = :mBA));
reset role;
select t.login(:KHACH); set role authenticated;
select t.ok('D2.5 Người gia đình khác không thấy gì', (select count(*) from medicine.adherence_report(:HH, current_date - 30, current_date)) = 0
  and (select count(*) from medicine.spending_report(:HH, current_date - 30, current_date)) = 0);
reset role;

-- D3 chi tiêu theo tháng
select t.login(:BO); set role authenticated;
select t.ok('D3.1 Chi tiêu tháng này của Thuốc A = tổng giá các lần mua',
  (select sum(spent) from medicine.spending_report(:HH, date_trunc('month', current_date)::date, current_date) where medicine_name = 'Thuốc A')
  = (select sum(p.total_price) from medicine.purchases p join medicine.batches b on b.id = p.batch_id join medicine.medicines m on m.id = b.medicine_id
     where m.name = 'Thuốc A' and p.purchased_on >= date_trunc('month', current_date)));
select t.ok('D3.2 Có số lượng đã dùng và đã huỷ', exists (select 1 from medicine.spending_report(:HH, current_date - 30, current_date) where used_qty > 0)
  and exists (select 1 from medicine.spending_report(:HH, current_date - 30, current_date) where disposed_qty > 0));

-- D4 nhật ký dễ đọc
select t.ok('D4.1 Quản trị viên xem nhật ký có tên người làm và mô tả', exists (select 1 from medicine.audit_feed(:HH) where actor_name = 'Bố Thanh' and summary is not null));
select t.ok('D4.2 Phân trang theo id', (select count(*) from medicine.audit_feed(:HH, (select id from medicine.audit_log where household_id = :HH order by id offset 3 limit 1), 50)) = 3);
reset role;
select t.login(:ME); set role authenticated;
select t.ok('D4.3 Thành viên thường không xem được nhật ký', (select count(*) from medicine.audit_feed(:HH)) = 0);
reset role;

-- D5 tải bản sao lưu
select t.login(:BO); set role authenticated;
select t.ok('D5.1 Tải bản sao lưu: đủ định dạng và dữ liệu thuốc',
  (select j->>'format' = 'tu-thuoc-backup-v1' and jsonb_array_length(j->'data'->'medicines') >= 5 from (select medicine.download_backup(:HH) j) x));
select t.ok('D5.2 Ghi lại lần tải để nhắc', (select last_download is not null from medicine.backup_status(:HH)));
reset role;
select t.login(:ME); set role authenticated;
select t.err('D5.3 Thành viên thường không tải được', $$select medicine.download_backup('10000000-0000-0000-0000-000000000001')$$, 'forbidden');
reset role;

-- D6 sao lưu tự động hằng tuần
select t.ok('D6.1 Không phải đêm Chủ nhật: không sao lưu', medicine.run_weekly_backups(t.sunday() - interval '1 day') = 0);
select t.ok('D6.2 Đêm Chủ nhật: mỗi gia đình 1 bản', medicine.run_weekly_backups(t.sunday()) = (select count(*) from medicine.households));
select t.ok('D6.3 Chạy lại cùng tuần: không thêm', medicine.run_weekly_backups(t.sunday() + interval '1 hour') = 0);
select medicine.run_weekly_backups(t.sunday(w)) from generate_series(1, 9) w;
select t.ok('D6.4 Giữ 8 bản gần nhất', (select count(*) from medicine.backup_files f join medicine.backups b on b.id = f.backup_id where b.household_id = :HH) = 8);
select t.ok('D6.5 Bộ lập lịch có bước sao lưu', medicine.run_scheduler(t.sunday(20)) ? 'backups');
select t.login(:BO); set role authenticated;
select t.ok('D6.6 Quản trị viên xem và mở được bản tự động',
  (select count(*) from medicine.list_auto_backups(:HH)) = 8
  and (medicine.get_auto_backup((select id from medicine.list_auto_backups(:HH) limit 1)))->'data' ? 'dose_logs');
select t.err('D6.7 Không đọc thẳng bảng bản sao lưu', $$select * from medicine.backup_files$$, 'permission denied');
reset role;
select id as bkid from medicine.backups where household_id = :HH and kind = 'auto' order by created_at desc limit 1 \gset
select t.login(:KHACH); set role authenticated;
select t.ok('D6.8 Người gia đình khác dùng đúng mã bản sao lưu cũng không mở được', medicine.get_auto_backup(:'bkid') is null
  and (select count(*) from medicine.list_auto_backups(:HH)) = 0);
reset role;


-- D7 khôi phục
insert into medicine.member_permissions (household_id, grantee_member_id, subject_member_id, level)
values (:HH, '20000000-0000-0000-0000-0000000000a0', '20000000-0000-0000-0000-0000000000c0', 'view');
select id as other_cab from medicine.cabinets where household_id <> :HH limit 1 \gset
select t.login(:BO); set role authenticated;
select medicine.download_backup(:HH)::text as bk \gset
select t.ok('D7.1 Khôi phục vào chính gia đình khi không thiếu gì: 0 dòng thêm', (medicine.restore_household(:HH, :'bk'::jsonb, true)->>'total')::int = 0);
reset role;
-- Giả lập mất dữ liệu: xoá 1 quyền chia sẻ và 1 khung giờ uống (2 bảng duy nhất cho phép xoá trực tiếp).
create temp table gone as select id from medicine.member_permissions where household_id = :HH limit 1;
delete from medicine.member_permissions where id in (select id from gone);
grant select on gone to authenticated;
select t.login(:BO); set role authenticated;
select t.ok('D7.2 Xem trước: báo đúng 1 dòng sẽ thêm, chưa ghi gì',
  (medicine.restore_household(:HH, :'bk'::jsonb, false)->'added'->>'member_permissions')::int = 1
  and not exists (select 1 from medicine.member_permissions where id in (select id from gone)));
select (medicine.restore_household(:HH, :'bk'::jsonb, true)->>'total')::int as restored \gset
select t.ok('D7.3 Khôi phục thật: thêm đúng 1 dòng, dòng đã mất quay lại', :restored = 1
  and exists (select 1 from medicine.member_permissions where id in (select id from gone)));
select t.ok('D7.4 Tồn kho không đổi sau khôi phục (không trừ/cộng trùng)',
  (select sum(qty) from medicine.stock_movements where household_id = :HH) = (select sum((x->>'qty')::numeric) from jsonb_array_elements((:'bk'::jsonb)->'data'->'stock_movements') x));
select t.err('D7.5 File không đúng định dạng bị từ chối', $$select medicine.restore_household('10000000-0000-0000-0000-000000000001', '{"format":"khac"}', false)$$, 'invalid_backup');
select t.err('D7.6 Không khôi phục đè lên gia đình khác đang có thuốc', $$select medicine.restore_household('10000000-0000-0000-0000-000000000001', '{"format":"tu-thuoc-backup-v1","data":{"households":[{"id":"10000000-0000-0000-0000-000000000002"}]}}', false)$$, 'restore_target_not_empty');
reset role;
select t.login(:ME); set role authenticated;
select t.err('D7.7 Thành viên thường không khôi phục được', $$select medicine.restore_household('10000000-0000-0000-0000-000000000001', '{}', false)$$, 'forbidden');
reset role;
-- File bị sửa tay để chèn lô thuốc trỏ vào kho của gia đình khác => từ chối, không ghi gì.
select t.login(:BO); set role authenticated;
select jsonb_set(:'bk'::jsonb, '{data,batches}', ((:'bk'::jsonb)->'data'->'batches') || jsonb_build_array(
  ((:'bk'::jsonb)->'data'->'batches'->0) || jsonb_build_object('id', gen_random_uuid(),
     'cabinet_id', :'other_cab')))::text as bad \gset
reset role;
select t.login(:BO); set role authenticated;
select t.err('D7.8 File bị sửa trỏ sang kho gia đình khác: từ chối', format('select medicine.restore_household(%L, %L, true)', :HH, :'bad'), 'invalid_backup');
select t.ok('D7.9 Không có lô nào bị chèn vào', (select count(*) from medicine.batches where household_id = :HH) = jsonb_array_length((:'bk'::jsonb)->'data'->'batches'));
reset role;

\o
\pset fieldsep ' | '
\pset tuples_only on
select case when pass then 'ĐẠT ' else 'LỖI ' end || name || coalesce('  [' || detail || ']', '') from t.results order by n;
select '';
select format('TỔNG (Đợt D): %s kiểm thử, %s đạt, %s lỗi', count(*), count(*) filter (where pass), count(*) filter (where not pass)) from t.results;
