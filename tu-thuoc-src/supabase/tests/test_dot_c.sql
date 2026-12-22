-- KIỂM THỬ ĐỢT C (chạy sau test_dot_b.sql, cùng CSDL, dữ liệu thử nghiệm, không phải dữ liệu thật).
\set ON_ERROR_STOP 1
set client_min_messages = warning;
truncate t.results restart identity;
\o /dev/null
\set BO '\'00000000-0000-0000-0000-0000000000b0\''
\set ME '\'00000000-0000-0000-0000-0000000000a0\''
\set CON '\'00000000-0000-0000-0000-0000000000c0\''
\set KHACH '\'00000000-0000-0000-0000-0000000000f0\''
\set HH '\'10000000-0000-0000-0000-000000000001\''
\set mBO '\'20000000-0000-0000-0000-0000000000b0\''
\set mBA '\'20000000-0000-0000-0000-0000000000d0\''
\set mME '\'20000000-0000-0000-0000-0000000000a0\''
\set mCON '\'20000000-0000-0000-0000-0000000000c0\''
\set cCHUNG '\'30000000-0000-0000-0000-000000000005\''
\set E '\'40000000-0000-0000-0000-0000000000e0\''

create function t.evc(p_label text) returns uuid language sql security definer as $$
  select e.id from medicine.dose_events e join medicine.regimen_slots s on s.id = e.regimen_slot_id
  join medicine.regimens r on r.id = s.regimen_id
  where r.medicine_id = '40000000-0000-0000-0000-0000000000e0' and r.status = 'active' and s.label = p_label
    and e.scheduled_date = current_date $$;
create function t.task(p_label text, p_assignee uuid) returns uuid language sql security definer as $$
  select id from medicine.tasks where dose_event_id = t.evc(p_label) and assignee_member_id = p_assignee order by created_at desc limit 1 $$;
create function t.nlog(p_kind text) returns bigint language sql security definer as $$
  select count(*) from medicine.notification_log where kind = p_kind $$;
grant execute on function t.evc(text), t.task(text, uuid), t.nlog(text) to authenticated;

-- Đợt mới của Bà với Thuốc E: 2 khung giờ hôm nay (00:00 và 23:59), 1 viên mỗi lần.
select t.login(:BO); set role authenticated;
select medicine.create_regimen('cc000000-0000-0000-0000-000000000001', :mBA, :E, :cCHUNG, current_date, null,
  '[{"label":"Đêm","at":"00:00","qty":1},{"label":"Khuya","at":"23:59","qty":1}]', 'doctor_instruction', 'BS dặn (thử nghiệm)');

-- C1 giao việc
select medicine.assign_task('cc000000-0000-0000-0000-000000000002', t.evc('Đêm'), :mME);
select t.ok('C1.1 Quản trị viên giao cho Mẹ cho Bà uống', t.task('Đêm', :mME) is not null);
select t.ok('C1.2 Giao lần hai cho cùng liều (người chính): báo trùng, không tạo việc mới',
  (medicine.assign_task(gen_random_uuid(), t.evc('Đêm'), :mCON))->>'code' = 'duplicate_primary_task');
select t.err('C1.3 Không giao cho người không có tài khoản',
  $$select medicine.assign_task(gen_random_uuid(), t.evc('Khuya'), '20000000-0000-0000-0000-0000000000d0')$$, 'assignee_no_account');
select t.err('C1.4 Không giao cho người gia đình khác',
  $$select medicine.assign_task(gen_random_uuid(), t.evc('Khuya'), '20000000-0000-0000-0000-0000000000f0')$$, 'household_mismatch');
select medicine.assign_task('cc000000-0000-0000-0000-000000000003', t.evc('Khuya'), :mME);
reset role;
select t.login(:KHACH); set role authenticated;
select t.err('C1.5 Người gia đình khác không giao việc được',
  format($$select medicine.assign_task(gen_random_uuid(), %L, '20000000-0000-0000-0000-0000000000f0')$$, t.evc('Khuya')), 'forbidden');
select t.ok('C1.6 Người gia đình khác không thấy việc nào', (select count(*) from medicine.my_tasks(:HH)) = 0);
reset role;

-- C2 danh sách việc
select t.login(:ME); set role authenticated;
select t.ok('C2.1 Mẹ thấy 2 việc của mình, đủ tên thuốc và tồn kho',
  (select count(*) from medicine.my_tasks(:HH) where mine and medicine_name = 'Thuốc E' and patient_name = 'Bà' and available > 0) = 2);
reset role;
select t.login(:CON); set role authenticated;
select t.ok('C2.2 Con (không liên quan, không có quyền với Bà) không thấy việc nào của Bà', not exists (select 1 from medicine.my_tasks(:HH) where patient_member_id = :mBA));
select t.err('C2.3 Con không nhận việc của Mẹ được',
  format($$select medicine.transition_task(gen_random_uuid(), %L, 'accepted')$$, t.task('Đêm', '20000000-0000-0000-0000-0000000000a0')), 'invalid_transition');
reset role;

-- C3 nhận việc, cho uống: trừ kho đúng 1 lần, việc hoàn thành
select t.login(:ME); set role authenticated;
select t.err('C3.1 Chưa nhận việc thì chưa xác nhận đã cho uống',
  format($$select medicine.record_dose(gen_random_uuid(), %L, 'given', null, null, %L)$$, t.evc('Đêm'), t.task('Đêm', '20000000-0000-0000-0000-0000000000a0')), 'task_not_active');
select medicine.transition_task(gen_random_uuid(), t.task('Đêm', :mME), 'accepted');
select medicine.transition_task(gen_random_uuid(), t.task('Đêm', :mME), 'in_progress');
reset role;
create temp table s0 as select t.stock('Thuốc E', 'Kho chung') q;
select t.login(:ME); set role authenticated;
select medicine.record_dose('cc000000-0000-0000-0000-000000000010', t.evc('Đêm'), 'given', null, null, t.task('Đêm', :mME));
select medicine.record_dose('cc000000-0000-0000-0000-000000000010', t.evc('Đêm'), 'given', null, null, t.task('Đêm', :mME));
reset role;
select t.ok('C3.2 Cho uống qua việc được giao: trừ 1 viên (gửi lại không trừ thêm), việc "hoàn thành"',
  t.stock('Thuốc E', 'Kho chung') = (select q from s0) - 1
  and (select status from medicine.tasks where id = t.task('Đêm', :mME)) = 'completed');
select t.ok('C3.3 Người cho uống được ghi là Mẹ', (select performed_by from medicine.dose_logs where dose_event_id = t.evc('Đêm')) = :mME);

-- C4 từ chối cần lý do; chuyển việc
select t.login(:ME); set role authenticated;
select t.err('C4.1 Từ chối không lý do bị chặn',
  format($$select medicine.transition_task(gen_random_uuid(), %L, 'rejected')$$, t.task('Khuya', '20000000-0000-0000-0000-0000000000a0')), 'reason_required');
select medicine.transition_task(gen_random_uuid(), t.task('Khuya', :mME), 'transferred', 'Bận đi làm', :mCON);
reset role;
select t.ok('C4.2 Chuyển việc cho Con: việc cũ "đã chuyển", Con có việc mới chờ nhận',
  (select status from medicine.tasks where id = t.task('Khuya', :mME)) = 'transferred'
  and (select status from medicine.tasks where id = t.task('Khuya', :mCON)) = 'pending');
select t.login(:CON); set role authenticated;
select t.ok('C4.3 Con thấy việc được chuyển cho mình', exists (select 1 from medicine.my_tasks(:HH) where mine and status = 'pending'));
reset role;

-- C5 sắp hết thuốc (xem trong app)
select t.login(:BO); set role authenticated;
select t.ok('C5.1 Còn nhiều thuốc: chưa báo sắp hết', not exists (select 1 from medicine.low_stock_status(:HH) where medicine_name = 'Thuốc E'));
select medicine.dispose_stock(gen_random_uuid(), (select id from medicine.batch_stock where medicine_id = :E and cabinet_id = :cCHUNG and available > 0 order by effective_expiry_date limit 1),
  t.stock('Thuốc E', 'Kho chung') - 4, 'thử nghiệm: giảm tồn');
select t.ok('C5.2 Còn 4 viên, dùng 2 viên/ngày => 2 ngày, báo sắp hết, ghi tên Bà',
  exists (select 1 from medicine.low_stock_status(:HH) where medicine_name = 'Thuốc E' and days = 2 and member_names = 'Bà'));
reset role;
select t.login(:KHACH); set role authenticated;
select t.ok('C5.3 Người gia đình khác không thấy', (select count(*) from medicine.low_stock_status(:HH)) = 0);
reset role;

-- C6 khoá thông báo: chỉ máy chủ đọc được khoá bí mật
select t.ok('C6.1 Chưa có khoá VAPID', medicine.get_vapid_public_key() is null);
select medicine.init_push_keys('PUBLIC-KEY-THU', 'PRIVATE-KEY-THU');
select medicine.init_push_keys('KHAC', 'KHAC');
select t.ok('C6.2 Tạo khoá một lần, không ghi đè', medicine.get_vapid_public_key() = 'PUBLIC-KEY-THU'
  and (select value from medicine.app_secrets where name = 'vapid_private') = 'PRIVATE-KEY-THU');
select t.login(:ME); set role authenticated;
select t.ok('C6.3 Thành viên lấy được khoá công khai', medicine.get_vapid_public_key() = 'PUBLIC-KEY-THU');
select t.err('C6.4 Thành viên không đọc được bảng khoá bí mật', $$select value from medicine.app_secrets$$, 'permission denied');
select t.err('C6.5 Thành viên không gọi được hàm gửi', $$select * from medicine.pending_pushes()$$, 'permission denied');
select t.err('C6.6 Thành viên không tự chạy bộ lập lịch', $$select medicine.run_scheduler()$$, 'permission denied');
select t.err('C6.7 Thành viên không ghi đè khoá', $$select medicine.init_push_keys('x','y')$$, 'permission denied');

-- C7 đăng ký máy nhận thông báo
select t.err('C7.1 Đăng ký sai định dạng bị chặn',
  $$select medicine.register_web_push('10000000-0000-0000-0000-000000000001', '{"endpoint":"http://x"}')$$, 'invalid_subscription');
select medicine.register_web_push(:HH, '{"endpoint":"https://fcm.googleapis.com/fcm/send/me","keys":{"p256dh":"k1","auth":"a1"}}', 'Chrome thử');
select medicine.register_web_push(:HH, '{"endpoint":"https://fcm.googleapis.com/fcm/send/me","keys":{"p256dh":"k2","auth":"a2"}}', 'Chrome thử');
select t.ok('C7.2 Đăng ký lại cùng máy: cập nhật, không nhân đôi', (select count(*) from medicine.notification_devices where push_token = 'https://fcm.googleapis.com/fcm/send/me') = 1);
select medicine.request_test_push(:HH);
select t.err('C7.3 Gửi thử liên tục bị chặn (1 phút/lần)', $$select medicine.request_test_push('10000000-0000-0000-0000-000000000001')$$, 'too_many_requests');
reset role;
select t.login(:CON); set role authenticated;
select t.err('C7.4 Chưa bật thông báo thì không gửi thử được', $$select medicine.request_test_push('10000000-0000-0000-0000-000000000001')$$, 'no_device');
select medicine.register_web_push(:HH, '{"endpoint":"https://fcm.googleapis.com/fcm/send/con","keys":{"p256dh":"k","auth":"a"}}');
reset role;
select t.login(:KHACH); set role authenticated;
select t.err('C7.5 Người gia đình khác không đăng ký vào gia đình này', $$select medicine.register_web_push('10000000-0000-0000-0000-000000000001', '{"endpoint":"https://fcm.googleapis.com/fcm/send/k","keys":{"p256dh":"k","auth":"a"}}')$$, 'forbidden');
select t.ok('C7.6 Người gia đình khác không thấy máy của ai', (select count(*) from medicine.notification_devices) = 0);
reset role;

-- C8 thu thập thông báo
select medicine.collect_notifications((current_date + time '00:05') at time zone 'Asia/Ho_Chi_Minh');
select t.ok('C8.1 Liều 00:00 đã ghi nhận: không nhắc', not exists (select 1 from medicine.notification_log where dedupe_key like 'dose:' || t.evc('Đêm') || '%'));
select medicine.collect_notifications((current_date + time '23:59') at time zone 'Asia/Ho_Chi_Minh' + interval '5 minutes');
select t.ok('C8.2 Liều 23:59 của Bà (không có tài khoản): nhắc quản trị viên (Bố) và người được giao (Con)',
  (select array_agg(member_id::text order by member_id::text) from medicine.notification_log where dedupe_key like 'dose:' || t.evc('Khuya') || '%')
  = array['20000000-0000-0000-0000-0000000000b0','20000000-0000-0000-0000-0000000000c0']);
select medicine.collect_notifications((current_date + time '23:59') at time zone 'Asia/Ho_Chi_Minh' + interval '10 minutes');
select t.ok('C8.3 Chạy lại: không gửi trùng', (select count(*) from medicine.notification_log where dedupe_key like 'dose:' || t.evc('Khuya') || '%') = 2);
select t.ok('C8.4 Việc mới giao cho Con có thông báo', exists (select 1 from medicine.notification_log where kind = 'task' and member_id = :mCON));
select medicine.collect_notifications((current_date + time '08:05') at time zone 'Asia/Ho_Chi_Minh');
select t.ok('C8.5 Sắp hết thuốc lúc 08:05: báo quản trị viên, nội dung đúng mẫu',
  exists (select 1 from medicine.notification_log where kind = 'low_stock' and member_id = :mBO and body like '%Tên thuốc: Thuốc E.%Dự kiến hết: 2 ngày nữa.%'));
select medicine.collect_notifications((current_date + time '09:30') at time zone 'Asia/Ho_Chi_Minh');
select t.ok('C8.6 Ngoài các mốc giờ (09:30): không báo sắp hết thêm',
  (select count(*) from medicine.notification_log where kind = 'low_stock') = (select count(*) from medicine.notification_log where kind = 'low_stock' and dedupe_key like '%-08:%'));
select medicine.run_scheduler((current_date + time '23:59') at time zone 'Asia/Ho_Chi_Minh' + interval '31 minutes');
select t.ok('C8.7 Việc quá 30 phút chưa xác nhận => quá giờ, báo người giao (Mẹ) và quản trị viên (Bố)',
  (select status from medicine.tasks where id = t.task('Khuya', :mCON)) = 'overdue'
  and (select count(*) from medicine.notification_log where kind = 'overdue') = 2);
select t.ok('C8.8 Không bao giờ tự đánh dấu đã uống', (select status from medicine.dose_events where id = t.evc('Khuya')) = 'pending'
  and not exists (select 1 from medicine.dose_logs where dose_event_id = t.evc('Khuya')));

-- C9 gửi: chỉ người có máy; máy "không còn" bị xoá
select t.ok('C9.1 Danh sách cần gửi chỉ gồm người đã bật thông báo (Mẹ, Con)',
  (select bool_and(d.member_id in (:mME, :mCON)) from medicine.pending_pushes() p join medicine.notification_devices d on d.id = p.device_id)
  and exists (select 1 from medicine.pending_pushes() where kind = 'test'));
select medicine.record_push_results(array(select log_id from medicine.pending_pushes() where kind = 'test'),
  (select jsonb_agg(jsonb_build_object('log_id', log_id, 'error', '410 Gone')) from medicine.pending_pushes() where kind <> 'test'),
  array(select id from medicine.notification_devices where push_token = 'https://fcm.googleapis.com/fcm/send/con'));
select t.ok('C9.2 Đã gửi được đánh dấu; máy hết hiệu lực bị xoá',
  (select sent_at is not null from medicine.notification_log where kind = 'test')
  and not exists (select 1 from medicine.notification_devices where push_token = 'https://fcm.googleapis.com/fcm/send/con'));
select t.login(:ME); set role authenticated;
select t.ok('C9.3 Mỗi người chỉ thấy thông báo của chính mình', (select bool_and(member_id = :mME) from medicine.notification_log));
reset role;

\o
\pset fieldsep ' | '
\pset tuples_only on
select case when pass then 'ĐẠT ' else 'LỖI ' end || name || coalesce('  [' || detail || ']', '') from t.results order by n;
select '';
select format('TỔNG (Đợt C): %s kiểm thử, %s đạt, %s lỗi', count(*), count(*) filter (where pass), count(*) filter (where not pass)) from t.results;
