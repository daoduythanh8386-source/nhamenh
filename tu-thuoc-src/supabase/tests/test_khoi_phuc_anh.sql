-- KIỂM THỬ KHÔI PHỤC ẢNH THUỐC (chạy sau test_anh.sql). Dữ liệu thử nghiệm, không phải dữ liệu thật.
\set ON_ERROR_STOP 1
set client_min_messages = warning;
truncate t.results restart identity;
\o /dev/null
\set BO '\'00000000-0000-0000-0000-0000000000b0\''
\set ME '\'00000000-0000-0000-0000-0000000000a0\''
\set HH '\'10000000-0000-0000-0000-000000000001\''
\set E '\'40000000-0000-0000-0000-0000000000e0\''
-- Một ảnh có sẵn của thuốc E.
insert into medicine.medicine_photos (id, household_id, medicine_id, kind, storage_path, thumb_path, width, height, created_by)
values ('70000000-0000-0000-0000-000000000001', :HH, :E, 'box', '10000000-0000-0000-0000-000000000001/40000000-0000-0000-0000-0000000000e0/k.jpg',
        '10000000-0000-0000-0000-000000000001/40000000-0000-0000-0000-0000000000e0/k-nho.jpg', 2000, 1500, null);
select t.login(:BO); set role authenticated;
select medicine.download_backup(:HH)::text as bk \gset
select t.ok('K1.1 Bản sao lưu có danh sách ảnh', jsonb_array_length((:'bk'::jsonb)->'data'->'medicine_photos') = 1);
select t.ok('K1.2 Không thiếu gì: không thêm ảnh nào', (medicine.restore_household(:HH, :'bk'::jsonb, true)->'added'->>'medicine_photos')::int = 0);
reset role;
delete from medicine.medicine_photos where id = '70000000-0000-0000-0000-000000000001';
select t.login(:BO); set role authenticated;
select t.ok('K1.3 Xem trước: báo 1 ảnh sẽ thêm lại, chưa ghi gì',
  (medicine.restore_household(:HH, :'bk'::jsonb, false)->'added'->>'medicine_photos')::int = 1
  and not exists (select 1 from medicine.medicine_photos where id = '70000000-0000-0000-0000-000000000001'));
select (medicine.restore_household(:HH, :'bk'::jsonb, true)->'added'->>'medicine_photos')::int as n \gset
select t.ok('K1.4 Khôi phục thật: ảnh quay lại, giữ nguyên đường dẫn tệp', :n = 1 and
  (select storage_path from medicine.medicine_photos where id = '70000000-0000-0000-0000-000000000001') = '10000000-0000-0000-0000-000000000001/40000000-0000-0000-0000-0000000000e0/k.jpg');
reset role;
delete from medicine.medicine_photos where id = '70000000-0000-0000-0000-000000000001';
-- File bị sửa tay: đường dẫn ảnh lạ phải bị từ chối, không ghi gì.
select t.login(:BO); set role authenticated;
select jsonb_set(:'bk'::jsonb, '{data,medicine_photos,0,storage_path}', '"10000000-0000-0000-0000-000000000001/40000000-0000-0000-0000-0000000000e0/../../x.jpg"')::text as b1 \gset
select jsonb_set(:'bk'::jsonb, '{data,medicine_photos,0,storage_path}', '"10000000-0000-0000-0000-000000000002/40000000-0000-0000-0000-0000000000e0/x.jpg"')::text as b2 \gset
select jsonb_set(:'bk'::jsonb, '{data,medicine_photos,0,thumb_path}', '"10000000-0000-0000-0000-000000000001/40000000-0000-0000-0000-00000000000f/x.jpg"')::text as b3 \gset
select t.err('K2.1 Đường dẫn có ".." bị từ chối', format('select medicine.restore_household(%L, %L, true)', :HH, :'b1'), 'invalid_backup');
select t.err('K2.2 Đường dẫn sang thư mục gia đình khác bị từ chối', format('select medicine.restore_household(%L, %L, true)', :HH, :'b2'), 'invalid_backup');
select t.err('K2.3 Ảnh nhỏ trỏ sang thuốc khác bị từ chối', format('select medicine.restore_household(%L, %L, true)', :HH, :'b3'), 'invalid_backup');
select t.ok('K2.4 Không ảnh nào bị chèn khi file bị từ chối', not exists (select 1 from medicine.medicine_photos where id = '70000000-0000-0000-0000-000000000001'));
reset role;
-- Khôi phục sang gia đình mới (ví dụ lập lại tài khoản): mọi mã đổi mới như bản của một gia đình đã mất.
create function pg_temp.remap(s text) returns text language plpgsql as $f$
declare u text; begin
  for u in select distinct m[1] from regexp_matches(s, '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}', 'g') m loop
    s := replace(s, u, 'aaaa' || substr(md5(u), 5, 4) || '-' || substr(md5(u), 9, 4) || '-4' || substr(md5(u), 14, 3) || '-8' || substr(md5(u), 18, 3) || '-' || substr(md5(u), 21, 12));
  end loop; return s; end $f$;
select pg_temp.remap(:'bk') as bk3 \gset
insert into public.families (id, name) values ('10000000-0000-0000-0000-000000000003', 'Gia đình mới');
insert into medicine.households (id, name) values ('10000000-0000-0000-0000-000000000003', 'Gia đình mới');
insert into auth.users values ('00000000-0000-0000-0000-0000000000d3', 'moi@test');
insert into public.users (id, family_id, email, role) values ('00000000-0000-0000-0000-0000000000d3', '10000000-0000-0000-0000-000000000003', 'moi@test', 'owner');
insert into medicine.members (household_id, user_id, display_name, role) values ('10000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-0000000000d3', 'Chủ mới', 'admin');
select t.login('00000000-0000-0000-0000-0000000000d3'); set role authenticated;
select (medicine.restore_household('10000000-0000-0000-0000-000000000003', :'bk3'::jsonb, true)->'added'->>'medicine_photos')::int as n3 \gset
select t.ok('K3.1 Sang gia đình mới: ảnh được khôi phục', :n3 = 1);
reset role;
select t.ok('K3.0 Khôi phục toàn bộ sang gia đình mới: mọi bảng đủ số dòng như bản sao lưu (kể cả nhập/xuất kho gắn với lần uống)',
  true
  and (select count(*) from medicine.stock_movements where household_id = '10000000-0000-0000-0000-000000000003')
      = jsonb_array_length((:'bk3'::jsonb)->'data'->'stock_movements')
  and (select count(*) from medicine.dose_logs where household_id = '10000000-0000-0000-0000-000000000003')
      = jsonb_array_length((:'bk3'::jsonb)->'data'->'dose_logs')
  and (select count(*) from medicine.medicines where household_id = '10000000-0000-0000-0000-000000000003')
      = jsonb_array_length((:'bk3'::jsonb)->'data'->'medicines')
  and jsonb_array_length((:'bk3'::jsonb)->'data'->'dose_logs') > 0);
select t.ok('K3.0b Tồn kho ở gia đình mới bằng đúng tồn trong bản sao lưu (không trừ/cộng thêm)',
  (select coalesce(sum(qty), 0) from medicine.stock_movements where household_id = '10000000-0000-0000-0000-000000000003')
  = (select coalesce(sum((x->>'qty')::numeric), 0) from jsonb_array_elements((:'bk3'::jsonb)->'data'->'stock_movements') x));
select t.login('00000000-0000-0000-0000-0000000000d3'); set role authenticated;
select t.ok('K3.2 Đường dẫn ảnh đổi sang thư mục của gia đình mới, đúng thuốc',
  (select bool_and(p.storage_path like '10000000-0000-0000-0000-000000000003/' || p.medicine_id || '/%'
                   and p.thumb_path like '10000000-0000-0000-0000-000000000003/' || p.medicine_id || '/%')
   from medicine.medicine_photos p where p.household_id = '10000000-0000-0000-0000-000000000003'));
select t.ok('K3.3 Thuốc của ảnh thuộc gia đình mới',
  (select bool_and(m.household_id = p.household_id) from medicine.medicine_photos p join medicine.medicines m on m.id = p.medicine_id
   where p.household_id = '10000000-0000-0000-0000-000000000003'));
-- Tệp ảnh tải lại theo đường dẫn mới được phép (đúng quy tắc kho ảnh).
insert into storage.objects (bucket_id, name, owner_id)
select 'tu-thuoc', storage_path, '00000000-0000-0000-0000-0000000000d3' from medicine.medicine_photos where household_id = '10000000-0000-0000-0000-000000000003';
select t.ok('K3.4 Tải lại tệp ảnh vào thư mục mới được phép', (select count(*) from storage.objects where name like '10000000-0000-0000-0000-000000000003/%') = 1);
reset role;

\o
\pset tuples_only on
select case when pass then 'ĐẠT ' else 'LỖI ' end || name || coalesce('  [' || detail || ']', '') from t.results order by n;
select '';
select format('TỔNG (khôi phục ảnh): %s kiểm thử, %s đạt, %s lỗi', count(*), count(*) filter (where pass), count(*) filter (where not pass)) from t.results;
