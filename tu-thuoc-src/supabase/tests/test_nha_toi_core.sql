-- KIỂM THỬ SCHEMA NHÀ TÔI (bảng cũ của app khi bật Supabase) + liên kết Tủ thuốc.
-- Chạy sau test_tu_thuoc.sql trong cùng CSDL (dùng lại t.ok, t.err, t.login). Dữ liệu thử nghiệm.
\set ON_ERROR_STOP 1
set client_min_messages = warning;
truncate t.results restart identity;
grant usage on schema t to anon; grant execute on all functions in schema t to anon;
\o /dev/null
\set O '\'00000000-0000-0000-0000-00000000a001\''
\set M '\'00000000-0000-0000-0000-00000000a002\''
\set S '\'00000000-0000-0000-0000-00000000a003\''

create table t.ctx (k text primary key, v text);
grant all on t.ctx to authenticated;

-- 1. Người đầu tiên đăng ký, chưa được mời => tạo gia đình mới, làm chủ
insert into auth.users values (:O, 'chu@test');
select t.ok('1.1 Đăng ký không có lời mời: chưa có gia đình', not exists (select 1 from public.users where id = :O));
select t.login(null); set role authenticated;
select t.err('1.2 Chưa đăng nhập thì không tạo được gia đình', $$select public.create_family('X')$$, 'not_authenticated');
select t.login(:O);
insert into t.ctx values ('fid', public.create_family('Nhà Đào')::text);
select t.ok('1.3 App gọi rpc/create_family rồi đọc users?select=family_id thấy gia đình',
  (select family_id::text from public.users where id = auth.uid()) = (select v from t.ctx where k = 'fid'));
select t.ok('1.4 Người tạo là chủ (owner)', public.my_family_role() = 'owner');
select t.ok('1.5 Gọi create_family lần nữa không tạo gia đình thứ hai',
  public.create_family('Khác')::text = (select v from t.ctx where k = 'fid'));
reset role;
select t.ok('1.6 Chỉ có 1 gia đình mang tên "Nhà Đào"', (select count(*) from public.families where name = 'Nhà Đào') = 1);

-- 2. Mời thành viên
select t.login(:O); set role authenticated;
select public.invite_member('  Me2@Test.vn ', 'member');
select t.ok('2.1 Lời mời lưu email chữ thường, bỏ khoảng trắng',
  exists (select 1 from public.family_invites where email = 'me2@test.vn' and used_at is null));
select t.err('2.2 Email sai định dạng bị từ chối', $$select public.invite_member('khong-phai-email')$$, 'invalid_email');
select t.err('2.3 Không mời với vai trò owner', $$select public.invite_member('a@b.vn','owner')$$, 'invalid_role');
reset role;
insert into auth.users values (:M, 'me2@test.vn');
select t.ok('2.4 Đăng ký bằng email được mời: vào thẳng gia đình, vai trò member',
  (select family_id::text || role from public.users where id = :M) = (select v from t.ctx where k = 'fid') || 'member');
select t.ok('2.5 Lời mời được đánh dấu đã dùng', exists (select 1 from public.family_invites where email = 'me2@test.vn' and used_at is not null));
select t.login(:M); set role authenticated;
select t.ok('2.6 App của người được mời gọi create_family không tạo gia đình mới',
  public.create_family('Gia đình của tôi')::text = (select v from t.ctx where k = 'fid'));
select t.err('2.7 Thành viên thường không mời được người khác', $$select public.invite_member('x@y.vn')$$, 'forbidden');
reset role;
insert into auth.users values (:S, 'nguoila@test.vn');
select t.login(:S); set role authenticated;
insert into t.ctx values ('sfid', public.create_family('Nhà người lạ')::text);
select t.ok('2.8 Người không được mời có gia đình riêng', (select v from t.ctx where k = 'sfid') <> (select v from t.ctx where k = 'fid'));
reset role;
select t.login(:O); set role authenticated;
select t.err('2.9 Không mời được người đã ở gia đình khác', $$select public.invite_member('nguoila@test.vn')$$, 'already_in_a_family');
reset role;

-- 3. Đọc/ghi dữ liệu như app (upsert merge-duplicates, xoá, đổi tên)
select t.login(:M); set role authenticated;
-- Giống PostgREST: INSERT ... ON CONFLICT (khoá chính) DO UPDATE, dữ liệu qua json_populate_record
insert into public.tasks select * from json_populate_record(null::public.tasks,
  json_build_object('id','tk1','family_id',public.my_family(),'title','Đón con','due_date','','due_time','16:30',
                    'priority','high','status','todo','progress','0','created_at','2026-12-09T02:00:00.000Z'))
on conflict (family_id, id) do update set title = excluded.title, status = excluded.status;
insert into public.tasks select * from json_populate_record(null::public.tasks,
  json_build_object('id','tk1','family_id',public.my_family(),'title','Đón con','status','doing'))
on conflict (family_id, id) do update set title = excluded.title, status = excluded.status;
select t.ok('3.1 Upsert ghi đè đúng dòng, ngày rỗng "" và số dạng chuỗi được nhận',
  (select status || '|' || due_date || '|' || progress from public.tasks where id = 'tk1') = 'doing||0');
insert into public.transactions select * from json_populate_record(null::public.transactions,
  json_build_object('id','tx1','family_id',public.my_family(),'kind','expense','amount','150000','date','2026-12-09'));
insert into public.family_members (id, family_id, full_name) values ('gm1', public.my_family(), 'Bà Nội'), ('gm2', public.my_family(), 'Ông Nội');
reset role;
select t.login(:O); set role authenticated;
select t.ok('3.2 Chủ gia đình thấy dữ liệu thành viên vừa ghi', (select count(*) from public.tasks) = 1
  and (select amount from public.transactions where id = 'tx1') = 150000);
reset role;
select t.login(:S); set role authenticated;
select t.ok('3.3 Người gia đình khác không thấy gì', (select count(*) from public.tasks) = 0
  and (select count(*) from public.family_members) = 0 and (select count(*) from public.users) = 1);
select t.err('3.4 Người gia đình khác không ghi được vào gia đình này',
  format($$insert into public.tasks (id, family_id, title) values ('x', %L, 'chen')$$, (select v from t.ctx where k = 'fid')),
  'row-level security');
insert into public.tasks (id, family_id, title) values ('tk1', public.my_family(), 'Việc nhà người lạ');
reset role;
select t.ok('3.5 Trùng id "tk1" ở hai gia đình không ghi đè nhau',
  (select title from public.tasks where id = 'tk1' and family_id::text = (select v from t.ctx where k = 'fid')) = 'Đón con');
select t.login(:M); set role authenticated;
with d as (delete from public.family_members where id = 'gm2' returning 1) select t.ok('3.6 Thành viên thường xoá hồ sơ gia phả: 0 dòng (app báo "chỉ chủ/quản trị")', (select count(*) from d) = 0);
with u as (update public.families set name = 'Đổi tên' where id = public.my_family() returning 1) select t.ok('3.7 Thành viên thường đổi tên gia đình: 0 dòng', (select count(*) from u) = 0);
insert into public.user_settings values (auth.uid(), '{"theme":"dark"}') on conflict (user_id) do update set settings = excluded.settings;
reset role;
select t.login(:O); set role authenticated;
with d as (delete from public.family_members where id = 'gm2' returning 1) select t.ok('3.8 Chủ gia đình xoá được hồ sơ gia phả', (select count(*) from d) = 1);
with u as (update public.families set name = 'Nhà Đào Duy' where id = public.my_family() returning 1) select t.ok('3.9 Chủ gia đình đổi tên được', (select count(*) from u) = 1);
select t.ok('3.10 Không đọc được cài đặt riêng của người khác', (select count(*) from public.user_settings) = 0);
select t.err('3.11 Không tự sửa vai trò của mình trong users', $$update public.users set role = 'owner' where id = auth.uid()$$, 'permission denied');
reset role;
set role anon;
select t.err('3.12 Khách chưa đăng nhập (anon) không đọc được bảng nào', $$select count(*) from public.tasks$$, 'permission denied');
reset role;

-- 4. Liên kết Tủ thuốc
select t.login(:M); set role authenticated;
select t.err('4.1 Thành viên thường không bật được Tủ thuốc lần đầu', $$select medicine.enable_cabinet()$$, 'forbidden');
reset role;
select t.login(:O); set role authenticated;
select medicine.enable_cabinet();
select t.ok('4.2 Bật Tủ thuốc: tạo hồ sơ cho 2 tài khoản, chủ gia đình là admin',
  (select string_agg(role, ',' order by role) from medicine.members where household_id = public.my_family()) = 'admin,member');
select medicine.enable_cabinet();
select t.ok('4.3 Bật lại không tạo trùng hồ sơ', (select count(*) from medicine.members where household_id = public.my_family()) = 2);
select medicine.add_profile('', 'gm1');
select t.ok('4.4 Thêm hồ sơ không tài khoản lấy tên từ gia phả', exists (select 1 from medicine.members where family_member_id = 'gm1' and display_name = 'Bà Nội' and user_id is null));
select t.err('4.5 Không gắn tài khoản của gia đình khác vào Tủ thuốc',
  format($$insert into medicine.members (household_id, user_id, display_name) values (public.my_family(), %L, 'X')$$, :S), 'user_not_in_family');
select t.err('4.6 Không gắn hồ sơ gia phả không tồn tại', $$select medicine.add_profile('Y', 'khong-co')$$, 'family_member_not_found');
reset role;
select t.login(:S); set role authenticated;
select t.ok('4.7 Người gia đình khác không thấy hồ sơ Tủ thuốc', (select count(*) from medicine.members) = 0);
reset role;

\o
\pset fieldsep ' | '
\pset tuples_only on
select case when pass then 'ĐẠT ' else 'LỖI ' end || name || coalesce('  [' || detail || ']', '') from t.results order by n;
select '';
select format('TỔNG (Nhà Tôi): %s kiểm thử, %s đạt, %s lỗi', count(*), count(*) filter (where pass), count(*) filter (where not pass)) from t.results;
