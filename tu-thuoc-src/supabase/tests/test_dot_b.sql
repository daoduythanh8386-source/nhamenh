-- KIỂM THỬ ĐỢT B (chạy sau test_dot_a.sql, cùng CSDL, dữ liệu thử nghiệm, không phải dữ liệu thật).
\set ON_ERROR_STOP 1
set client_min_messages = warning;
truncate t.results restart identity;
\o /dev/null
\set BO '\'00000000-0000-0000-0000-0000000000b0\''
\set ME '\'00000000-0000-0000-0000-0000000000a0\''
\set CON '\'00000000-0000-0000-0000-0000000000c0\''
\set KHACH '\'00000000-0000-0000-0000-0000000000f0\''
\set HH '\'10000000-0000-0000-0000-000000000001\''
\set mBA '\'20000000-0000-0000-0000-0000000000d0\''
\set mME '\'20000000-0000-0000-0000-0000000000a0\''
\set mCON '\'20000000-0000-0000-0000-0000000000c0\''
\set cCHUNG '\'30000000-0000-0000-0000-000000000005\''
\set cDP '\'30000000-0000-0000-0000-000000000009\''
\set cME '\'30000000-0000-0000-0000-0000000000a0\''
\set E '\'40000000-0000-0000-0000-0000000000e0\''

create function t.reg_e() returns uuid language sql security definer as $$
  select id from medicine.regimens where medicine_id = '40000000-0000-0000-0000-0000000000e0' order by created_at limit 1 $$;
create function t.eve(p_label text, p_day int) returns uuid language sql security definer as $$
  select e.id from medicine.dose_events e join medicine.regimen_slots s on s.id = e.regimen_slot_id
  join medicine.regimens r on r.id = s.regimen_id
  where r.medicine_id = '40000000-0000-0000-0000-0000000000e0' and s.label = p_label and e.scheduled_date = current_date + p_day $$;
grant execute on function t.reg_e(), t.eve(text, int) to authenticated;
-- Dữ liệu: thuốc E (bước 0,5 viên), nhập 30 viên vào Kho chung.
select t.login(:BO); set role authenticated;
insert into medicine.medicines (id, household_id, name, base_unit, min_step) values (:E, :HH, 'Thuốc E', 'viên', 0.5);
select medicine.receive_stock('bb000000-0000-0000-0000-000000000001', :E, :cCHUNG, '{"viên":30}', current_date + 300);

-- B1: kiểm bước khi chuyển / huỷ
select t.err('B1.1 Chuyển 0,3 viên khi bước là 0,5 bị chặn',
  $$select medicine.transfer_stock(gen_random_uuid(), (select id from medicine.batches where medicine_id = '40000000-0000-0000-0000-0000000000e0' limit 1), '30000000-0000-0000-0000-000000000009', 0.3)$$, 'qty_not_multiple_of_step');
select t.err('B1.2 Huỷ 0,2 viên bị chặn',
  $$select medicine.dispose_stock(gen_random_uuid(), (select id from medicine.batches where medicine_id = '40000000-0000-0000-0000-0000000000e0' limit 1), 0.2, 'vỡ')$$, 'qty_not_multiple_of_step');
select medicine.transfer_stock(gen_random_uuid(), (select id from medicine.batches where medicine_id = :E and cabinet_id = :cCHUNG limit 1), :cDP, 2.5);
select t.ok('B1.3 Chuyển 2,5 viên (đúng bước) được', t.stock('Thuốc E', 'Kho dự phòng') = 2.5);

-- B2: tạo đợt dùng
select t.err('B2.1 Thiếu nguồn liều bị chặn',
  $$select medicine.create_regimen(gen_random_uuid(), '20000000-0000-0000-0000-0000000000d0', '40000000-0000-0000-0000-0000000000e0', '30000000-0000-0000-0000-000000000005', current_date, current_date + 3, '[{"label":"Sáng","at":"07:00","qty":1}]', null, null)$$, 'dose_source_required');
select t.err('B2.2 Liều 0,3 viên (sai bước) bị chặn',
  $$select medicine.create_regimen(gen_random_uuid(), '20000000-0000-0000-0000-0000000000d0', '40000000-0000-0000-0000-0000000000e0', '30000000-0000-0000-0000-000000000005', current_date, current_date + 3, '[{"label":"Sáng","at":"07:00","qty":0.3}]', 'prescription', 'Đơn BS')$$, 'qty_not_multiple_of_step');
select t.err('B2.3 Ngày kết thúc trước ngày bắt đầu bị chặn',
  $$select medicine.create_regimen(gen_random_uuid(), '20000000-0000-0000-0000-0000000000d0', '40000000-0000-0000-0000-0000000000e0', '30000000-0000-0000-0000-000000000005', current_date, current_date - 1, '[{"label":"Sáng","at":"07:00","qty":1}]', 'prescription', null)$$, 'invalid_dates');
select medicine.create_regimen('bb000000-0000-0000-0000-000000000002', :mBA, :E, :cCHUNG, current_date, current_date + 3,
  '[{"label":"Sáng","at":"07:00","qty":1},{"label":"Tối","at":"20:00","qty":0.5}]', 'prescription', 'Đơn bác sĩ ngày hôm nay');
select medicine.create_regimen('bb000000-0000-0000-0000-000000000002', :mBA, :E, :cCHUNG, current_date, current_date + 3,
  '[{"label":"Sáng","at":"07:00","qty":1}]', 'prescription', 'gửi lại');
select t.ok('B2.4 Gửi lại cùng mã giao dịch không tạo đợt thứ hai', (select count(*) from medicine.regimens where medicine_id = :E) = 1);
select t.ok('B2.5 Tạo đợt sinh sẵn lịch 4 ngày x 2 khung = 8 lần, tất cả "chưa ghi"',
  (select count(*) filter (where e.status = 'pending') from medicine.dose_events e join medicine.regimen_slots s on s.id = e.regimen_slot_id
   join medicine.regimens r on r.id = s.regimen_id where r.medicine_id = :E) = 8
  and not exists (select 1 from medicine.dose_logs where medicine_id = :E));
select t.ok('B2.6 Tồn kho KHÔNG bị trừ khi chỉ tạo lịch', t.stock('Thuốc E', 'Kho chung') = 27.5);
reset role;

-- B3: thành viên khác / gia đình khác
select t.login(:CON); set role authenticated;
select t.err('B3.1 Con không tạo đợt cho Bà khi chưa được cấp quyền',
  $$select medicine.create_regimen(gen_random_uuid(), '20000000-0000-0000-0000-0000000000d0', '40000000-0000-0000-0000-0000000000e0', '30000000-0000-0000-0000-000000000005', current_date, null, '[{"label":"Sáng","at":"07:00","qty":1}]', 'label', null)$$, 'forbidden');
select t.ok('B3.2 Con không thấy liều của Bà trong day_doses', not exists (select 1 from medicine.day_doses(:HH, current_date) where member_id = :mBA));
reset role;
select t.login(:KHACH); set role authenticated;
select t.err('B3.3 Người gia đình khác không sinh lịch cho gia đình này được',
  $$select medicine.ensure_dose_events('10000000-0000-0000-0000-000000000001', current_date, current_date + 1)$$, 'forbidden');
select t.ok('B3.4 Người gia đình khác không thấy liều nào', (select count(*) from medicine.day_doses(:HH, current_date)) = 0);
select t.err('B3.5 Người gia đình khác dùng lẻ thuốc của gia đình này bị chặn',
  $$select medicine.record_adhoc_use(gen_random_uuid(), '40000000-0000-0000-0000-0000000000e0', '30000000-0000-0000-0000-000000000005', '20000000-0000-0000-0000-0000000000d0', 1, null)$$, 'forbidden');
reset role;

-- B4: ghi liều (chỉ khi bấm), chống trùng, ngày chưa tới
select t.login(:BO); set role authenticated;
select t.ok('B4.1 Admin thấy 2 liều hôm nay của Bà, kèm tồn kho',
  (select count(*) from medicine.day_doses(:HH, current_date) where member_id = :mBA and medicine_name = 'Thuốc E' and available = 27.5) = 2);
select medicine.record_dose('bb000000-0000-0000-0000-000000000010', t.eve('Sáng', 0), 'given');
select medicine.record_dose('bb000000-0000-0000-0000-000000000010', t.eve('Sáng', 0), 'given');
select t.ok('B4.2 Bấm "đã cho uống" 2 lần (cùng mã) chỉ trừ 1 viên', t.stock('Thuốc E', 'Kho chung') = 26.5);
select t.ok('B4.3 Máy thứ hai ghi lại cùng liều: báo xung đột, không trừ kho',
  (medicine.record_dose(gen_random_uuid(), t.eve('Sáng', 0), 'given'))->>'code' = 'conflict_already_recorded'
  and t.stock('Thuốc E', 'Kho chung') = 26.5);
select t.err('B4.4 Không ghi trước liều của ngày mai',
  $$select medicine.record_dose(gen_random_uuid(), t.eve('Sáng', 1), 'given')$$, 'dose_in_future');
select t.err('B4.5 Uống khác liều mà không có lý do bị chặn',
  $$select medicine.record_dose(gen_random_uuid(), t.eve('Tối', 0), 'given', 1)$$, 'reason_required');
select medicine.record_dose(gen_random_uuid(), t.eve('Tối', 0), 'skipped', null, 'Bà ngủ sớm');
select t.ok('B4.6 Bỏ qua liều: ghi nhận, không trừ kho', t.stock('Thuốc E', 'Kho chung') = 26.5
  and exists (select 1 from medicine.day_doses(:HH, current_date) where slot_label = 'Tối' and medicine_name = 'Thuốc E' and log_status = 'skipped'));
select t.ok('B4.7 Lịch ngày mai vẫn "chưa ghi" (không tự đánh dấu)',
  (select bool_and(status = 'pending') from medicine.day_doses(:HH, current_date + 1) where medicine_name = 'Thuốc E'));

-- B5: dùng lẻ
select t.err('B5.1 Dùng lẻ 0,25 viên (sai bước) bị chặn',
  $$select medicine.record_adhoc_use(gen_random_uuid(), '40000000-0000-0000-0000-0000000000e0', '30000000-0000-0000-0000-000000000005', '20000000-0000-0000-0000-0000000000d0', 0.25, null)$$, 'qty_not_multiple_of_step');
select medicine.record_adhoc_use(gen_random_uuid(), :E, :cCHUNG, :mBA, 1.5, null, 'Đau đầu');
select t.ok('B5.2 Dùng lẻ 1,5 viên trừ đúng kho', t.stock('Thuốc E', 'Kho chung') = 25);
select t.err('B5.3 Người thực hiện ở gia đình khác bị chặn',
  $$select medicine.record_adhoc_use(gen_random_uuid(), '40000000-0000-0000-0000-0000000000e0', '30000000-0000-0000-0000-000000000005', '20000000-0000-0000-0000-0000000000d0', 1, '20000000-0000-0000-0000-0000000000f0')$$, 'household_mismatch');

-- B6: dùng lại cấu hình cũ, kết thúc đợt
select t.ok('B6.1 Xem cấu hình đợt trước (2 khung giờ, nguồn liều)',
  (medicine.previous_regimen_config(:mBA, :E))->>'dose_source' = 'prescription'
  and jsonb_array_length((medicine.previous_regimen_config(:mBA, :E))->'slots') = 2);
select t.err('B6.2 Sao chép từ đợt của người khác bị chặn',
  $$select medicine.create_regimen(gen_random_uuid(), '20000000-0000-0000-0000-0000000000a0', '40000000-0000-0000-0000-0000000000e0', '30000000-0000-0000-0000-000000000005', current_date + 10, null, '[{"label":"Sáng","at":"07:00","qty":1}]', 'prescription', null, 'reuse', (select id from medicine.regimens where medicine_id = '40000000-0000-0000-0000-0000000000e0' limit 1))$$, 'copied_from_mismatch');
select t.ok('B6.3 Kết thúc đợt hôm nay: huỷ các lần chưa ghi từ ngày mai (3 ngày x 2 = 6)',
  ((medicine.end_regimen(gen_random_uuid(), (select id from medicine.regimens where medicine_id = :E limit 1), 'ended'))->>'cancelled_events')::int = 6);
select t.ok('B6.4 Lịch sử hôm nay giữ nguyên sau khi kết thúc', (select count(*) from medicine.dose_logs where medicine_id = :E and dose_event_id is not null) = 2);
select t.err('B6.5 Không ghi được lần đã huỷ',
  $$select medicine.record_dose(gen_random_uuid(), (select e.id from medicine.dose_events e join medicine.regimen_slots s on s.id = e.regimen_slot_id join medicine.regimens r on r.id = s.regimen_id where r.medicine_id = '40000000-0000-0000-0000-0000000000e0' and e.status = 'cancelled' limit 1), 'given')$$, 'dose_cancelled');
select t.ok('B6.6 Ngày mai không còn liều của đợt đã kết thúc', not exists (select 1 from medicine.day_doses(:HH, current_date + 1) where medicine_name = 'Thuốc E'));
select t.err('B6.7 Kết thúc lần nữa bị chặn',
  $$select medicine.end_regimen(gen_random_uuid(), (select id from medicine.regimens where medicine_id = '40000000-0000-0000-0000-0000000000e0' limit 1), 'ended')$$, 'regimen_not_active');
reset role;
select t.login(:CON); set role authenticated;
select t.err('B6.8 Con không kết thúc đợt của người khác',
  $$select medicine.end_regimen(gen_random_uuid(), t.reg_e(), 'cancelled')$$, 'forbidden');
reset role;

\o
\pset fieldsep ' | '
\pset tuples_only on
select case when pass then 'ĐẠT ' else 'LỖI ' end || name || coalesce('  [' || detail || ']', '') from t.results order by n;
select '';
select format('TỔNG (Đợt B): %s kiểm thử, %s đạt, %s lỗi', count(*), count(*) filter (where pass), count(*) filter (where not pass)) from t.results;
