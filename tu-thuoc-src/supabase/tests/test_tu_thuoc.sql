-- KIỂM THỬ TỦ THUỐC GIA ĐÌNH – chạy trên Postgres 16 cục bộ, dữ liệu thử nghiệm (không phải dữ liệu thật)
-- Mỗi kiểm thử ghi 1 dòng vào t.results: tên, đạt/không, chi tiết.
\set ON_ERROR_STOP 1
set client_min_messages = warning;
create schema t;
create table t.results (n serial, name text, pass boolean, detail text);
create function t.ok(p_name text, p_pass boolean, p_detail text default null) returns void
language sql security definer as $$ insert into t.results (name, pass, detail) values (p_name, coalesce(p_pass,false), p_detail) $$;
-- Kỳ vọng câu lệnh báo lỗi có mã p_code (chạy với quyền người đang đăng nhập).
create function t.err(p_name text, p_sql text, p_code text) returns void language plpgsql as $$
begin
  execute p_sql;
  perform t.ok(p_name, false, 'Không báo lỗi, mong đợi ' || p_code);
exception when others then
  perform t.ok(p_name, sqlerrm = p_code or sqlerrm like '%' || p_code || '%', 'Lỗi nhận được: ' || sqlerrm);
end $$;
create function t.login(p_user uuid) returns void language sql as $$
  select set_config('request.jwt.claim.sub', coalesce(p_user::text, ''), false) $$;
grant usage on schema t to authenticated;
grant execute on all functions in schema t to authenticated;

-- ---------- Dữ liệu thử ----------
-- Tài khoản: Bố (admin), Mẹ, Con; Bà không có tài khoản; Khách ở gia đình khác.
insert into auth.users values
 ('00000000-0000-0000-0000-0000000000b0','bo@test'),('00000000-0000-0000-0000-0000000000a0','me@test'),
 ('00000000-0000-0000-0000-0000000000c0','con@test'),('00000000-0000-0000-0000-0000000000f0','khach@test');
insert into public.families (id, name) values
 ('10000000-0000-0000-0000-000000000001','Nhà thử nghiệm'),('10000000-0000-0000-0000-000000000002','Nhà khác');
insert into public.users (id, family_id, email, role) values
 ('00000000-0000-0000-0000-0000000000b0','10000000-0000-0000-0000-000000000001','bo@test','owner'),
 ('00000000-0000-0000-0000-0000000000a0','10000000-0000-0000-0000-000000000001','me@test','member'),
 ('00000000-0000-0000-0000-0000000000c0','10000000-0000-0000-0000-000000000001','con@test','member'),
 ('00000000-0000-0000-0000-0000000000f0','10000000-0000-0000-0000-000000000002','khach@test','owner');
insert into medicine.households (id, name) values
 ('10000000-0000-0000-0000-000000000001','Nhà thử nghiệm'),('10000000-0000-0000-0000-000000000002','Nhà khác');
insert into medicine.members (id, household_id, user_id, display_name, role) values
 ('20000000-0000-0000-0000-0000000000b0','10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000b0','Bố','admin'),
 ('20000000-0000-0000-0000-0000000000a0','10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000a0','Mẹ','member'),
 ('20000000-0000-0000-0000-0000000000c0','10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000c0','Con','member'),
 ('20000000-0000-0000-0000-0000000000d0','10000000-0000-0000-0000-000000000001',null,'Bà','member'),
 ('20000000-0000-0000-0000-0000000000f0','10000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-0000000000f0','Khách','admin');
insert into medicine.health_profiles (member_id, household_id, allergies) values
 ('20000000-0000-0000-0000-0000000000a0','10000000-0000-0000-0000-000000000001','Dị ứng thử nghiệm X (đã xác nhận)');
insert into medicine.cabinets (id, household_id, kind, owner_member_id, name) values
 ('30000000-0000-0000-0000-0000000000a0','10000000-0000-0000-0000-000000000001','personal','20000000-0000-0000-0000-0000000000a0','Ngăn của Mẹ'),
 ('30000000-0000-0000-0000-000000000005','10000000-0000-0000-0000-000000000001','shared',null,'Kho chung'),
 ('30000000-0000-0000-0000-000000000009','10000000-0000-0000-0000-000000000001','reserve',null,'Kho dự phòng');
insert into medicine.medicines (id, household_id, name, base_unit, min_step, min_stock) values
 ('40000000-0000-0000-0000-00000000000a','10000000-0000-0000-0000-000000000001','Thuốc A','viên',0.5,null),
 ('40000000-0000-0000-0000-00000000000b','10000000-0000-0000-0000-000000000001','Thuốc B','viên',1,null),
 ('40000000-0000-0000-0000-00000000000c','10000000-0000-0000-0000-000000000001','Hạ sốt C (dùng khi cần)','viên',1,10),
 ('40000000-0000-0000-0000-00000000000d','10000000-0000-0000-0000-000000000001','Siro D','ml',0.5,null);
insert into medicine.unit_conversions values
 ('40000000-0000-0000-0000-00000000000a','vỉ',10),('40000000-0000-0000-0000-00000000000a','hộp',30);
-- Lần uống dự kiến của 1 thành viên / khung giờ / ngày (tính từ hôm nay)
create function t.ev(p_member text, p_label text, p_day int, p_med text default 'Thuốc A') returns uuid
language sql security definer as $$
  select e.id from medicine.dose_events e join medicine.regimen_slots s on s.id = e.regimen_slot_id
  join medicine.regimens r on r.id = s.regimen_id join medicine.members m on m.id = e.member_id
  join medicine.medicines md on md.id = r.medicine_id
  where m.display_name = p_member and s.label = p_label and e.scheduled_date = current_date + p_day - 3 and md.name = p_med $$;
-- t.ev(…, ngày 0..3) trỏ tới 3 ngày trước..hôm nay: từ đợt B không được ghi trước liều của ngày chưa tới.
create function t.stock(p_med text, p_cab text) returns numeric language sql security definer as $$
  select medicine.available_qty(m.id, c.id, current_date, true) from medicine.medicines m, medicine.cabinets c
  where m.name = p_med and c.name = p_cab $$;
grant execute on all functions in schema t to authenticated;

\set BO   '\'00000000-0000-0000-0000-0000000000b0\''
\set ME   '\'00000000-0000-0000-0000-0000000000a0\''
\set CON  '\'00000000-0000-0000-0000-0000000000c0\''
\set KHACH '\'00000000-0000-0000-0000-0000000000f0\''
\set mME  '\'20000000-0000-0000-0000-0000000000a0\''
\set mCON '\'20000000-0000-0000-0000-0000000000c0\''
\set mBA  '\'20000000-0000-0000-0000-0000000000d0\''
\set cME  '\'30000000-0000-0000-0000-0000000000a0\''
\set cCHUNG '\'30000000-0000-0000-0000-000000000005\''
\set cDP  '\'30000000-0000-0000-0000-000000000009\''
\set A '\'40000000-0000-0000-0000-00000000000a\''
\set B '\'40000000-0000-0000-0000-00000000000b\''
\set C '\'40000000-0000-0000-0000-00000000000c\''
\set D '\'40000000-0000-0000-0000-00000000000d\''

-- ========== 3 + 17: Ba loại kho, nhập kho có quy đổi, nhiều lô ==========
select t.login(:BO); set role authenticated;
select medicine.receive_stock('a0000000-0000-0000-0000-000000000001', :A, :cDP, '{"hộp":2}', current_date + 200, 120000, current_date, 'Nhà thuốc 1', 'LO-1');
select medicine.receive_stock('a0000000-0000-0000-0000-000000000002', :A, :cDP, '{"hộp":1}', current_date + 60, 45000, current_date, 'Nhà thuốc 2', 'LO-2');
reset role;
select t.ok('03.1 Nhập 2 hộp × 3 vỉ × 10 viên = 60 viên vào kho dự phòng (lô 1)',
  (select available from medicine.batch_stock where lot_no='LO-1' and cabinet_id=:cDP) = 60);
select t.ok('17.1 Một thuốc có 2 lô, hạn khác nhau, tổng 90 viên', t.stock('Thuốc A','Kho dự phòng') = 90,
  (select string_agg(lot_no||': '||available||' viên, hạn '||expiry_date, '; ') from medicine.batch_stock where cabinet_id=:cDP));
select t.ok('13.1 Lịch sử mua lưu đơn giá: lô 2 = 1.500 đ/viên',
  (select unit_price from medicine.purchases p join medicine.batches b on b.id=p.batch_id where b.lot_no='LO-2') = 1500);

-- ========== 4: Chuyển kho không tính là tiêu thụ ==========
select t.login(:BO); set role authenticated;
select medicine.transfer_stock('a0000000-0000-0000-0000-000000000003', (select id from medicine.batches where lot_no='LO-2' and cabinet_id=:cDP), :cME, 30);
select medicine.transfer_stock('a0000000-0000-0000-0000-000000000004', (select id from medicine.batches where lot_no='LO-1' and cabinet_id=:cDP), :cME, 20);
select medicine.transfer_stock('a0000000-0000-0000-0000-000000000005', (select id from medicine.batches where lot_no='LO-1' and cabinet_id=:cDP), :cCHUNG, 20);
reset role;
select t.ok('04.1 Sau chuyển kho: dự phòng 20, ngăn Mẹ 50, kho chung 20',
  t.stock('Thuốc A','Kho dự phòng') = 20 and t.stock('Thuốc A','Ngăn của Mẹ') = 50 and t.stock('Thuốc A','Kho chung') = 20,
  format('dự phòng %s, Mẹ %s, chung %s', t.stock('Thuốc A','Kho dự phòng'), t.stock('Thuốc A','Ngăn của Mẹ'), t.stock('Thuốc A','Kho chung')));
select t.ok('04.2 Chuyển kho không sinh dòng tiêu thụ; tổng tồn gia đình vẫn 90',
  (select count(*) from medicine.stock_movements where kind='consume') = 0
  and (select sum(qty) from medicine.stock_movements) = 90);
select t.ok('04.3 Lô ở kho đích giữ nguyên hạn dùng và số lô gốc',
  (select bool_and(c.expiry_date = p.expiry_date and c.lot_no = p.lot_no) from medicine.batches c join medicine.batches p on p.id = c.parent_batch_id));
select t.login(:CON); set role authenticated;
select t.err('04.4 Thành viên thường không được chuyển thuốc ra khỏi kho dự phòng',
  format($$select medicine.transfer_stock(gen_random_uuid(), %L, %L, 1)$$, (select id from medicine.batches where lot_no='LO-1' and cabinet_id='30000000-0000-0000-0000-000000000009'), '30000000-0000-0000-0000-000000000005'), 'forbidden');
reset role;

-- ========== 6 + 7: Đợt dùng, dùng lại cấu hình cũ ==========
select t.login(:ME); set role authenticated;
select t.err('07.0 Không cho tạo đợt dùng khi chưa có nguồn liều đã xác nhận',
  $$select medicine.create_regimen(gen_random_uuid(), '20000000-0000-0000-0000-0000000000a0', '40000000-0000-0000-0000-00000000000a', '30000000-0000-0000-0000-0000000000a0', current_date - 30, current_date - 10, '[{"label":"Sáng","at":"07:00","qty":1}]', null, null)$$, 'dose_source_required');
select medicine.create_regimen('a0000000-0000-0000-0000-000000000010', :mME, :A, :cME, current_date - 30, current_date - 10,
  '[{"label":"Sáng","at":"07:00","qty":1},{"label":"Tối","at":"20:00","qty":1}]', 'prescription', 'Đơn khám tháng trước (dữ liệu thử)');
reset role;
update medicine.regimens set status = 'ended' where member_id = :mME;
select t.login(:ME); set role authenticated;
select t.ok('07.1 Hiển thị cấu hình đợt trước (2 khung giờ) để người dùng kiểm tra',
  jsonb_array_length(medicine.previous_regimen_config(:mME, :A)->'slots') = 2, medicine.previous_regimen_config(:mME, :A)::text);
select t.err('07.2 Chế độ "dùng lại" bắt buộc chỉ rõ đợt gốc',
  $$select medicine.create_regimen(gen_random_uuid(), '20000000-0000-0000-0000-0000000000a0', '40000000-0000-0000-0000-00000000000a', '30000000-0000-0000-0000-0000000000a0', current_date, null, '[{"label":"Sáng","at":"07:00","qty":1}]', 'prescription', 'x', 'reuse', null)$$, 'copied_from_required');
select medicine.create_regimen('a0000000-0000-0000-0000-000000000011', :mME, :A, :cME, current_date, null,
  (medicine.previous_regimen_config(:mME, :A)->'slots'), 'prescription', 'Tái khám, bác sĩ giữ nguyên liều (dữ liệu thử)',
  'reuse', (medicine.previous_regimen_config(:mME, :A)->>'regimen_id')::uuid);
reset role;
select t.ok('06.1 Một thuốc có 2 đợt dùng cho cùng người; đợt mới ghi rõ sao chép từ đợt cũ và người xác nhận liều',
  (select count(*) from medicine.regimens where member_id=:mME and medicine_id=:A) = 2
  and (select copy_mode='reuse' and copied_from_regimen_id is not null and dose_confirmed_by=:mME from medicine.regimens where member_id=:mME and status='active'));
-- Hai người cùng dùng một thuốc từ kho chung (Bà: lịch theo thứ; Con: hằng ngày)
select t.login(:BO); set role authenticated;
select medicine.create_regimen('a0000000-0000-0000-0000-000000000012', :mBA, :A, :cCHUNG, current_date, null,
  '[{"label":"Sáng","at":"08:00","qty":1,"weekdays":[1,3,5]},{"label":"Sáng","at":"08:00","qty":2,"weekdays":[2,4,6,7]}]', 'doctor_instruction', 'Lịch A/B theo thứ (dữ liệu thử)');
select medicine.create_regimen('a0000000-0000-0000-0000-000000000013', :mCON, :A, :cCHUNG, current_date, null,
  '[{"label":"Tối","at":"21:00","qty":1}]', 'label', 'Theo nhãn (dữ liệu thử)');
reset role;
select medicine.generate_dose_events('10000000-0000-0000-0000-000000000001', current_date, current_date + 6);
select t.ok('06.2 Sinh lịch 7 ngày: Mẹ 14 lần, Con 7 lần, Bà 7 lần (lịch theo thứ)',
  (select count(*) from medicine.dose_events where member_id=:mME) = 14 and (select count(*) from medicine.dose_events where member_id=:mCON) = 7
  and (select count(*) from medicine.dose_events where member_id=:mBA) = 7);
select t.ok('06.3 Sinh lịch lần 2 không tạo trùng', medicine.generate_dose_events('10000000-0000-0000-0000-000000000001', current_date, current_date + 6) = 0);
-- Dời lịch thử nghiệm lùi 3 ngày (quyền quản trị CSDL) để các lần 'ngày 0..3' đều đã tới.
update medicine.dose_events set scheduled_date = scheduled_date - 3, scheduled_at = scheduled_at - interval '3 days';
select t.ok('05.1 Hai người dùng chung một thuốc ở kho chung: mức dùng/ngày cộng dồn',
  medicine.daily_usage(:A, :cCHUNG) = (select (3*1 + 4*2)/7.0 + 1), 'mức dùng = ' || round(medicine.daily_usage(:A, :cCHUNG), 3));

-- ========== 8 + 10: Tự trừ tồn kho, FEFO, chống trừ hai lần ==========
select t.ok('08.0 Đến giờ uống KHÔNG tự trừ kho', t.stock('Thuốc A','Ngăn của Mẹ') = 50
  and (select count(*) from medicine.dose_logs) = 0);
select t.login(:ME); set role authenticated;
select medicine.record_dose('b0000000-0000-0000-0000-000000000001', t.ev('Mẹ','Sáng',0), 'taken');
reset role;
select t.ok('08.1 Ghi nhận "Đã uống" 1 viên: ngăn Mẹ 50 → 49', t.stock('Thuốc A','Ngăn của Mẹ') = 49);
select t.ok('17.2 FEFO: lấy từ lô hết hạn sớm hơn (LO-2), không lấy LO-1',
  (select b.lot_no from medicine.stock_movements m join medicine.batches b on b.id=m.batch_id where m.kind='consume' limit 1) = 'LO-2');
select t.login(:ME); set role authenticated;
select t.ok('10.1 Gửi lại cùng mã giao dịch (máy mất mạng gửi lại) => trả kết quả cũ, không trừ thêm',
  (medicine.record_dose('b0000000-0000-0000-0000-000000000001', t.ev('Mẹ','Sáng',0), 'taken')->>'replayed')::boolean);
reset role;
select t.login(:BO); set role authenticated;
select t.ok('10.2 Máy thứ hai ghi cùng lần uống với mã khác => báo xung đột, không trừ',
  medicine.record_dose('b0000000-0000-0000-0000-000000000002', t.ev('Mẹ','Sáng',0), 'given')->>'code' = 'conflict_already_recorded');
reset role;
select t.ok('10.3 Tồn vẫn 49 và có 1 xung đột chờ admin xử lý', t.stock('Thuốc A','Ngăn của Mẹ') = 49
  and (select count(*) from medicine.sync_conflicts where status='open') = 1);

-- ========== 9: Ghi nhận bỏ qua; khác liều phải có lý do ==========
select t.login(:ME); set role authenticated;
select medicine.record_dose('b0000000-0000-0000-0000-000000000003', t.ev('Mẹ','Tối',0), 'skipped', null, 'Quên mang thuốc');
reset role;
select t.ok('09.1 "Bỏ qua" không trừ kho', t.stock('Thuốc A','Ngăn của Mẹ') = 49
  and (select status from medicine.dose_events where id = t.ev('Mẹ','Tối',0)) = 'skipped');
select t.login(:ME); set role authenticated;
select t.err('09.2 Ghi 2 viên khác liều 1 viên mà không có lý do => bị chặn',
  format($$select medicine.record_dose(gen_random_uuid(), %L, 'taken', 2)$$, t.ev('Mẹ','Sáng',1)), 'reason_required');
select medicine.record_dose('b0000000-0000-0000-0000-000000000004', t.ev('Mẹ','Sáng',1), 'taken', 2, 'Bác sĩ dặn tăng liều hôm nay (dữ liệu thử)');
select t.err('09.3 Liều 0,3 viên không đúng bước 0,5 => bị chặn',
  format($$select medicine.record_dose(gen_random_uuid(), %L, 'taken', 0.3, 'thử')$$, t.ev('Mẹ','Tối',1)), 'qty_not_multiple_of_step');
reset role;
select t.ok('09.4 Ghi 2 viên có lý do => trạng thái "Đã điều chỉnh", tồn 49 → 47',
  t.stock('Thuốc A','Ngăn của Mẹ') = 47 and (select status from medicine.dose_logs where client_tx_id='b0000000-0000-0000-0000-000000000004') = 'adjusted');
select t.login(:ME); set role authenticated;
select medicine.record_dose('b0000000-0000-0000-0000-000000000005', t.ev('Mẹ','Tối',1), 'taken', 0.5, 'Bẻ nửa viên theo dặn dò (dữ liệu thử)');
reset role;
select t.ok('09.5 Liều lẻ nửa viên được trừ đúng: 47 → 46,5', t.stock('Thuốc A','Ngăn của Mẹ') = 46.5);

-- ========== 1 + 2 + an toàn: nhiều tài khoản, quyền riêng tư ==========
select t.login(:CON); set role authenticated;
select t.ok('01.1 Con KHÔNG thấy đợt dùng, lịch uống, hồ sơ sức khỏe của Mẹ khi chưa được cấp quyền',
  (select count(*) from medicine.regimens where member_id=:mME) = 0 and (select count(*) from medicine.dose_events where member_id=:mME) = 0
  and (select count(*) from medicine.health_profiles) = 0 and (select count(*) from medicine.batches where cabinet_id=:cME) = 0);
select t.ok('01.2 Con thấy lịch của chính mình và kho chung', (select count(*) from medicine.dose_events where member_id=:mCON) = 7
  and (select count(*) from medicine.cabinets where id=:cCHUNG) = 1);
select t.err('01.3 Con không ghi nhận thay cho Mẹ khi chưa được cấp quyền',
  format($$select medicine.record_dose(gen_random_uuid(), %L, 'given')$$, t.ev('Mẹ','Sáng',2)), 'forbidden');
reset role;
insert into medicine.member_permissions (household_id, grantee_member_id, subject_member_id, level)
values ('10000000-0000-0000-0000-000000000001', :mCON, :mME, 'view');
select t.login(:CON); set role authenticated;
select t.ok('01.4 Được cấp quyền "xem" => thấy lịch của Mẹ nhưng vẫn không thấy hồ sơ sức khỏe',
  (select count(*) from medicine.dose_events where member_id=:mME) = 14 and (select count(*) from medicine.health_profiles) = 0);
select t.err('01.5 Con không được tự cấp quyền cho mình', $$insert into medicine.member_permissions (household_id, grantee_member_id, subject_member_id, level) values ('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-0000000000c0','20000000-0000-0000-0000-0000000000a0','manage')$$, 'row-level security');
select t.err('01.6 Không ghi thẳng vào sổ cái tồn kho, phải qua hàm', $$insert into medicine.stock_movements (household_id, batch_id, kind, qty, client_tx_id) select household_id, id, 'receive', 100, gen_random_uuid() from medicine.batches limit 1$$, 'permission denied');
reset role;
select t.login(:BO); set role authenticated;
select t.ok('01.7 Admin (Bố) thấy hồ sơ sức khỏe của Mẹ', (select count(*) from medicine.health_profiles) = 1);
reset role;
select t.login(:KHACH); set role authenticated;
select t.ok('02.1 Tài khoản gia đình khác không thấy bất kỳ thuốc, kho, thành viên nào',
  (select count(*) from medicine.medicines) = 0 and (select count(*) from medicine.cabinets) = 0
  and (select count(*) from medicine.members where household_id='10000000-0000-0000-0000-000000000001') = 0);
reset role;
select t.login(null); set role authenticated;
select t.ok('02.2 Chưa đăng nhập không đọc được gì', (select count(*) from medicine.medicines) = 0);
reset role;

-- ========== 11 + 12: Giao nhiệm vụ, chuyển nhiệm vụ, quá giờ, hủy ==========
select t.login(:BO); set role authenticated;
select medicine.assign_task('c0000000-0000-0000-0000-000000000001', t.ev('Mẹ','Sáng',2), :mCON);
select t.ok('11.1 Giao lần 2 cùng liều cho người khác => phát hiện trùng, yêu cầu chọn người chính',
  medicine.assign_task('c0000000-0000-0000-0000-000000000002', t.ev('Mẹ','Sáng',2), :mME)->>'code' = 'duplicate_primary_task');
reset role;
select t.login(:CON); set role authenticated;
select t.err('11.2 Chưa nhận nhiệm vụ thì không xác nhận đã cho uống được',
  format($$select medicine.record_dose(gen_random_uuid(), %L, 'given', null, null, %L)$$, t.ev('Mẹ','Sáng',2),
         (select id from medicine.tasks where dose_event_id = t.ev('Mẹ','Sáng',2))), 'task_not_active');
select medicine.transition_task('c0000000-0000-0000-0000-000000000003', (select id from medicine.tasks where dose_event_id = t.ev('Mẹ','Sáng',2)), 'accepted');
reset role;
select t.ok('11.3 "Đã nhận" không trừ kho', t.stock('Thuốc A','Ngăn của Mẹ') = 46.5);
select t.login(:BO); set role authenticated;
select medicine.transition_task('c0000000-0000-0000-0000-000000000004', (select id from medicine.tasks where dose_event_id = t.ev('Mẹ','Sáng',2) and status='accepted'), 'transferred', 'Con đi học', :mME);
reset role;
select t.login(:CON); set role authenticated;
select t.err('12.1 Sau khi chuyển người, người cũ (Con) không xác nhận được nữa',
  format($$select medicine.record_dose(gen_random_uuid(), %L, 'given', null, null, %L)$$, t.ev('Mẹ','Sáng',2),
         (select id from medicine.tasks where dose_event_id = t.ev('Mẹ','Sáng',2) and status='transferred')), 'task_not_active');
reset role;
select t.login(:ME); set role authenticated;
select medicine.transition_task('c0000000-0000-0000-0000-000000000005', (select id from medicine.tasks where dose_event_id = t.ev('Mẹ','Sáng',2) and status='pending'), 'accepted');
select medicine.record_dose('c0000000-0000-0000-0000-000000000006', t.ev('Mẹ','Sáng',2), 'taken', null, null,
  (select id from medicine.tasks where dose_event_id = t.ev('Mẹ','Sáng',2) and status='accepted'));
reset role;
select t.ok('12.2 Người mới xác nhận => nhiệm vụ hoàn thành, trừ kho 46,5 → 45,5, lịch sử chuyển trạng thái đầy đủ',
  t.stock('Thuốc A','Ngăn của Mẹ') = 45.5
  and (select string_agg(tt.to_status, '>' order by tt.at, tt.id) from medicine.task_transitions tt join medicine.tasks k on k.id=tt.task_id where k.dose_event_id = t.ev('Mẹ','Sáng',2)) is not null
  and (select count(*) from medicine.tasks where dose_event_id = t.ev('Mẹ','Sáng',2) and status='completed') = 1,
  (select string_agg(k.status, ', ') from medicine.tasks k where k.dose_event_id = t.ev('Mẹ','Sáng',2)));
select t.login(:BO); set role authenticated;
select medicine.assign_task('c0000000-0000-0000-0000-000000000007', t.ev('Mẹ','Tối',2), :mCON);
reset role;
select t.ok('11.4a Trước giờ uống + 30 phút, bộ lập lịch không đánh dấu quá giờ',
  medicine.mark_overdue_tasks((select scheduled_at from medicine.dose_events where id = t.ev('Mẹ','Tối',2)) + interval '29 minutes') = 0);
select medicine.mark_overdue_tasks((select scheduled_at from medicine.dose_events where id = t.ev('Mẹ','Tối',2)) + interval '31 minutes');
select t.ok('11.4 Bộ lập lịch đánh dấu "Quá giờ" khi qua giờ uống 30 phút chưa xác nhận',
  (select status from medicine.tasks where dose_event_id = t.ev('Mẹ','Tối',2)) = 'overdue');
select t.login(:CON); set role authenticated;
select t.err('11.5 Quá giờ và chưa từng nhận => chưa được xác nhận đã cho uống',
  format($$select medicine.record_dose(gen_random_uuid(), %L, 'given', null, null, %L)$$, t.ev('Mẹ','Tối',2), (select id from medicine.tasks where dose_event_id = t.ev('Mẹ','Tối',2))), 'task_not_active');
select medicine.transition_task('c0000000-0000-0000-0000-000000000009', (select id from medicine.tasks where dose_event_id = t.ev('Mẹ','Tối',2)), 'accepted');
reset role;
select t.ok('11.5b Nhận muộn được phép, nhiệm vụ chuyển sang "Đã nhận"', (select status from medicine.tasks where dose_event_id = t.ev('Mẹ','Tối',2)) = 'accepted');
select t.login(:BO); set role authenticated;
select medicine.transition_task('c0000000-0000-0000-0000-000000000008', (select id from medicine.tasks where dose_event_id = t.ev('Mẹ','Tối',2)), 'cancelled', 'Mẹ tự uống');
reset role;
select t.login(:CON); set role authenticated;
select t.err('11.6 Người giao hủy nhiệm vụ => người nhận không xác nhận được nữa',
  format($$select medicine.record_dose(gen_random_uuid(), %L, 'given', null, null, %L)$$, t.ev('Mẹ','Tối',2), (select id from medicine.tasks where dose_event_id = t.ev('Mẹ','Tối',2))), 'task_not_active');
reset role;

select t.login(:BO); set role authenticated;
select medicine.assign_task('c0000000-0000-0000-0000-000000000010', t.ev('Mẹ','Sáng',3), :mCON);
reset role;
select t.login(:CON); set role authenticated;
select medicine.transition_task('c0000000-0000-0000-0000-000000000011', (select id from medicine.tasks where dose_event_id = t.ev('Mẹ','Sáng',3)), 'accepted');
reset role;
select medicine.mark_overdue_tasks((select scheduled_at from medicine.dose_events where id = t.ev('Mẹ','Sáng',3)) + interval '45 minutes');
select t.login(:CON); set role authenticated;
select medicine.record_dose('c0000000-0000-0000-0000-000000000012', t.ev('Mẹ','Sáng',3), 'given', null, null,
  (select id from medicine.tasks where dose_event_id = t.ev('Mẹ','Sáng',3)));
reset role;
select t.ok('11.7 Đã nhận, bị quá giờ, sau đó xác nhận muộn => hoàn thành và trừ kho 45,5 → 44,5',
  (select status from medicine.tasks where dose_event_id = t.ev('Mẹ','Sáng',3)) = 'completed' and t.stock('Thuốc A','Ngăn của Mẹ') = 44.5,
  (select string_agg(coalesce(from_status,'∅') || '→' || to_status, ', ' order by x.at, x.id) from medicine.task_transitions x join medicine.tasks k on k.id = x.task_id where k.dose_event_id = t.ev('Mẹ','Sáng',3)));

-- ========== 15 + 16: Cảnh báo sắp hết trước 3 ngày, đúng khung 08h/12h/20h ==========
select t.login(:BO); set role authenticated;
select medicine.adjust_stock('d0000000-0000-0000-0000-000000000001', (select id from medicine.batches where cabinet_id=:cCHUNG and medicine_id=:A), 6, 'Kiểm kê: đếm thực tế còn 6 viên (dữ liệu thử)');
reset role;
select t.ok('15.0 Kiểm kê ghi dòng điều chỉnh có lý do, không sửa thẳng số tồn',
  t.stock('Thuốc A','Kho chung') = 6 and (select qty from medicine.stock_movements where kind='adjust') = -14);
select t.ok('15.1 Kho chung còn 6 viên, Bà + Con dùng ~2,57 viên/ngày => còn ≤ 3 ngày',
  medicine.days_left(:A, :cCHUNG) <= 3, 'còn ' || medicine.days_left(:A, :cCHUNG) || ' ngày');
select t.ok('16.1 Lúc 08:00 giờ VN có cảnh báo Thuốc A ở kho chung',
  exists (select 1 from medicine.due_low_stock_alerts('10000000-0000-0000-0000-000000000001', (current_date + time '08:05') at time zone 'Asia/Ho_Chi_Minh') where medicine_name='Thuốc A' and cabinet_id=:cCHUNG),
  (select message from medicine.due_low_stock_alerts('10000000-0000-0000-0000-000000000001', (current_date + time '08:05') at time zone 'Asia/Ho_Chi_Minh') where medicine_name='Thuốc A' limit 1));
select t.ok('16.2 Lúc 12:00 và 20:00 có cảnh báo; lúc 09:30 và 15:00 thì không',
  exists (select 1 from medicine.due_low_stock_alerts('10000000-0000-0000-0000-000000000001', (current_date + time '12:00') at time zone 'Asia/Ho_Chi_Minh'))
  and exists (select 1 from medicine.due_low_stock_alerts('10000000-0000-0000-0000-000000000001', (current_date + time '20:10') at time zone 'Asia/Ho_Chi_Minh'))
  and not exists (select 1 from medicine.due_low_stock_alerts('10000000-0000-0000-0000-000000000001', (current_date + time '09:30') at time zone 'Asia/Ho_Chi_Minh'))
  and not exists (select 1 from medicine.due_low_stock_alerts('10000000-0000-0000-0000-000000000001', (current_date + time '15:00') at time zone 'Asia/Ho_Chi_Minh')));
select t.ok('15.2 Ngăn của Mẹ còn 44,5 viên / 2 viên/ngày ≈ 22 ngày => không cảnh báo',
  not exists (select 1 from medicine.due_low_stock_alerts('10000000-0000-0000-0000-000000000001', (current_date + time '08:00') at time zone 'Asia/Ho_Chi_Minh') where cabinet_id=:cME));
insert into medicine.alert_settings (household_id, medicine_id, cabinet_id, snoozed_until)
values ('10000000-0000-0000-0000-000000000001', :A, :cCHUNG, (current_date + 1 + time '00:00') at time zone 'Asia/Ho_Chi_Minh');
select t.ok('15.3 Tạm hoãn đến hết hôm nay => 12:00 không nhắc Thuốc A nữa',
  not exists (select 1 from medicine.due_low_stock_alerts('10000000-0000-0000-0000-000000000001', (current_date + time '12:00') at time zone 'Asia/Ho_Chi_Minh') where medicine_name='Thuốc A'));
select t.login(:BO); set role authenticated;
select medicine.receive_stock('d0000000-0000-0000-0000-000000000002', :A, :cCHUNG, '{"vỉ":3}', current_date + 150, 50000);
reset role;
select t.ok('15.4 Nhập thêm 3 vỉ => tự tính lại (≈14 ngày) và dừng nhắc',
  not exists (select 1 from medicine.due_low_stock_alerts('10000000-0000-0000-0000-000000000001', (current_date + 1 + time '08:00') at time zone 'Asia/Ho_Chi_Minh') where medicine_name='Thuốc A'),
  'còn ' || medicine.days_left(:A, :cCHUNG) || ' ngày');
select t.login(:BO); set role authenticated;
select medicine.receive_stock('d0000000-0000-0000-0000-000000000003', :C, :cCHUNG, '{"viên":8}', current_date + 300, 16000);
reset role;
select t.ok('15.5 Thuốc dùng khi cần (không có lịch): còn 8 < ngưỡng 10 => cảnh báo',
  exists (select 1 from medicine.due_low_stock_alerts('10000000-0000-0000-0000-000000000001', (current_date + time '20:00') at time zone 'Asia/Ho_Chi_Minh') where medicine_name like 'Hạ sốt C%'));
update medicine.medicines set low_stock_alert_enabled = false where id = :C;
select t.ok('15.6 Tắt cảnh báo riêng thuốc này => không nhắc nữa',
  not exists (select 1 from medicine.due_low_stock_alerts('10000000-0000-0000-0000-000000000001', (current_date + time '20:00') at time zone 'Asia/Ho_Chi_Minh') where medicine_name like 'Hạ sốt C%'));

-- ========== 18: Hạn sử dụng ==========
select t.login(:BO); set role authenticated;
select t.err('18.0 Không nhập được thuốc đã hết hạn vào kho',
  $$select medicine.receive_stock(gen_random_uuid(), '40000000-0000-0000-0000-00000000000b', '30000000-0000-0000-0000-000000000005', '{"viên":10}', current_date - 1, 20000)$$, 'expired_on_receive');
select medicine.receive_stock('e0000000-0000-0000-0000-000000000001', :B, :cCHUNG, '{"viên":10}', current_date + 10, 20000);
reset role;
update medicine.batches set expiry_date = current_date - 1 where id = (select (result->>'batch_id')::uuid from medicine.client_transactions where client_tx_id = 'e0000000-0000-0000-0000-000000000001');
select t.login(:BO); set role authenticated;
select t.err('18.1 Chỉ còn lô đã hết hạn => không cho ghi nhận sử dụng',
  $$select medicine.record_adhoc_use(gen_random_uuid(), '40000000-0000-0000-0000-00000000000b', '30000000-0000-0000-0000-000000000005', '20000000-0000-0000-0000-0000000000c0', 1, '20000000-0000-0000-0000-0000000000b0')$$, 'only_expired_stock');
select medicine.receive_stock('e0000000-0000-0000-0000-000000000002', :D, :cCHUNG, '{"ml":100}', current_date + 300, 35000);
reset role;
update medicine.batches set opened_on = current_date - 20, use_within_days_after_open = 14 where medicine_id = :D;
select t.login(:BO); set role authenticated;
select t.err('18.2 Siro hạn in còn 300 ngày nhưng đã mở 20 ngày (dùng trong 14 ngày) => coi là hết hạn',
  $$select medicine.record_adhoc_use(gen_random_uuid(), '40000000-0000-0000-0000-00000000000d', '30000000-0000-0000-0000-000000000005', '20000000-0000-0000-0000-0000000000c0', 5, '20000000-0000-0000-0000-0000000000b0')$$, 'only_expired_stock');
reset role;
select t.ok('18.3 Danh sách cảnh báo hạn: 2 lô đã hết hạn (Thuốc B, Siro D đã mở) và lô LO-2 sắp hết hạn trong 60 ngày không nằm trong ngưỡng 30 ngày',
  (select count(*) from medicine.expiry_alerts('10000000-0000-0000-0000-000000000001') where state='expired') = 2
  and not exists (select 1 from medicine.expiry_alerts('10000000-0000-0000-0000-000000000001') x join medicine.batches b on b.id = x.batch_id where b.lot_no='LO-2'));
select t.login(:BO); set role authenticated;
select medicine.dispose_stock('e0000000-0000-0000-0000-000000000003', (select id from medicine.batches where medicine_id=:B), 10, 'Hết hạn, đem hủy (dữ liệu thử)');
reset role;
select t.ok('18.4 Xuất hủy lô hết hạn: tồn về 0, không tính là tiêu thụ', t.stock('Thuốc B','Kho chung') = 0
  and (select count(*) from medicine.stock_movements m join medicine.batches b on b.id=m.batch_id where b.medicine_id=:B and m.kind='consume') = 0);

-- ========== 4.2: Dùng lẻ từ kho chung ghi rõ ai lấy, ai dùng, ai xác nhận ==========
select t.login(:BO); set role authenticated;
select medicine.record_adhoc_use('f0000000-0000-0000-0000-000000000001', :A, :cCHUNG, :mBA, 1, '20000000-0000-0000-0000-0000000000b0', 'Bà đau đầu (dữ liệu thử)');
reset role;
select t.ok('05.2 Kho chung: ghi người dùng (Bà), người lấy (Bố), người xác nhận, số lượng, thời gian',
  (select member_id = :mBA and performed_by = '20000000-0000-0000-0000-0000000000b0' and confirmed_by is not null and qty = 1 and recorded_at is not null
   from medicine.dose_logs where client_tx_id = 'f0000000-0000-0000-0000-000000000001'));

-- ========== 13 (giá) ==========
select t.ok('13.2 Giá Thuốc A: gần nhất, trung bình, tổng chi',
  (select last_unit_price = round(50000/30.0, 4) and total_spent = 215000 from medicine.medicine_price_stats where name='Thuốc A'),
  (select format('gần nhất %s đ/viên, trung bình %s đ/viên, tổng %s đ', round(last_unit_price), round(avg_unit_price), total_spent) from medicine.medicine_price_stats where name='Thuốc A'));

-- ========== Nhật ký, không xóa lịch sử ==========
select t.ok('16a Nhật ký hoạt động ghi đủ nhập, chuyển, tiêu thụ, điều chỉnh, hủy kèm người thực hiện',
  (select count(distinct after->>'kind') from medicine.audit_log where table_name='stock_movements') = 6);
select t.err('16b Không xóa được lịch sử ghi nhận đã hoàn thành (kể cả quyền cao nhất)', $$delete from medicine.dose_logs$$, 'append_only');
select t.err('16c Không sửa được sổ cái', $$update medicine.stock_movements set qty = 999 where kind = 'receive'$$, 'append_only');

-- ========== 19: Sao lưu (xuất) ==========
select t.login(:BO); set role authenticated;
select t.ok('19.1 Admin xuất được bản sao lưu JSON đủ 18 nhóm dữ liệu (thêm danh sách ảnh)',
  (select count(*) from jsonb_object_keys(medicine.export_household('10000000-0000-0000-0000-000000000001')->'data')) = 18,
  'kích thước ' || length(medicine.export_household('10000000-0000-0000-0000-000000000001')::text) || ' ký tự');
reset role;
select t.login(:CON); set role authenticated;
select t.err('19.2 Thành viên thường không xuất được sao lưu', $$select medicine.export_household('10000000-0000-0000-0000-000000000001')$$, 'forbidden');
reset role;

\pset format unaligned
\pset fieldsep ' | '
\pset tuples_only on
select case when pass then 'ĐẠT ' else 'LỖI ' end || name || coalesce('  [' || detail || ']', '') from t.results order by n;
select '';
select format('TỔNG: %s kiểm thử, %s đạt, %s lỗi', count(*), count(*) filter (where pass), count(*) filter (where not pass)) from t.results;
