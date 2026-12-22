-- KIỂM THỬ ẢNH THUỐC (chạy sau test_dot_d.sql). Dữ liệu thử nghiệm, không phải dữ liệu thật.
\set ON_ERROR_STOP 1
set client_min_messages = warning;
truncate t.results restart identity;
\o /dev/null
\set BO '\'00000000-0000-0000-0000-0000000000b0\''
\set ME '\'00000000-0000-0000-0000-0000000000a0\''
\set CON '\'00000000-0000-0000-0000-0000000000c0\''
\set KHACH '\'00000000-0000-0000-0000-0000000000f0\''
\set HH '\'10000000-0000-0000-0000-000000000001\''
\set E '\'40000000-0000-0000-0000-0000000000e0\''
select '10000000-0000-0000-0000-000000000002' as hh2, '40000000-0000-0000-0000-0000000000e0' as med2 \gset

-- A1 kho ảnh
select t.login(:ME); set role authenticated;
insert into storage.objects (bucket_id, name, owner_id) values ('tu-thuoc', '10000000-0000-0000-0000-000000000001/40000000-0000-0000-0000-0000000000e0/a1.jpg', '00000000-0000-0000-0000-0000000000a0');
select t.ok('A1.1 Thành viên tải ảnh vào đúng thư mục thuốc của gia đình', true);
select t.err('A1.2 Không tải vào thư mục gia đình khác', format($$insert into storage.objects (bucket_id, name) values ('tu-thuoc', '%s/%s/x.jpg')$$, :'hh2', :'med2'), 'row-level security');
select t.err('A1.3 Không tải vào thư mục không phải thuốc của gia đình', $$insert into storage.objects (bucket_id, name) values ('tu-thuoc', '10000000-0000-0000-0000-000000000001/khong-phai-thuoc/x.jpg')$$, 'row-level security');
select t.err('A1.4 Đường dẫn sai dạng bị chặn, không báo lỗi lạ', $$insert into storage.objects (bucket_id, name) values ('tu-thuoc', '../x.jpg')$$, 'row-level security');
reset role;
select t.login(:KHACH); set role authenticated;
select t.ok('A1.5 Người gia đình khác không thấy ảnh', not exists (select 1 from storage.objects where name like '10000000-0000-0000-0000-000000000001/%'));
delete from storage.objects where name like '10000000-0000-0000-0000-000000000001/%';
reset role;
select t.ok('A1.6 Người gia đình khác không xoá được', exists (select 1 from storage.objects where name like '%/a1.jpg'));
select t.login(:CON); set role authenticated;
delete from storage.objects where name like '%/a1.jpg';
reset role;
select t.ok('A1.7 Thành viên khác (không phải người tải, không phải quản trị) không xoá được', exists (select 1 from storage.objects where name like '%/a1.jpg'));
select t.login(:BO); set role authenticated;
delete from storage.objects where name like '%/a1.jpg';
reset role;
select t.ok('A1.8 Quản trị viên xoá được', not exists (select 1 from storage.objects where name like '%/a1.jpg'));

-- A2 bảng thông tin ảnh
select t.login(:ME); set role authenticated;
insert into medicine.medicine_photos (household_id, medicine_id, kind, storage_path, thumb_path, width, height, created_by)
values (:HH, :E, 'box', '10000000-0000-0000-0000-000000000001/40000000-0000-0000-0000-0000000000e0/p.jpg',
        '10000000-0000-0000-0000-000000000001/40000000-0000-0000-0000-0000000000e0/p-nho.jpg', 2000, 1500, medicine.me(:HH));
select t.ok('A2.1 Thêm thông tin ảnh hợp lệ', (select count(*) from medicine.medicine_photos where storage_path like '%/p.jpg') = 1);
select t.err('A2.2 Đường dẫn trỏ sang thuốc khác bị chặn', $$insert into medicine.medicine_photos (household_id, medicine_id, kind, storage_path, created_by)
  values ('10000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-0000000000e0', 'box', '10000000-0000-0000-0000-000000000001/khac/p.jpg', medicine.me('10000000-0000-0000-0000-000000000001'))$$, 'row-level security');
select t.err('A2.3 Không ghi tên người khác là người thêm', $$insert into medicine.medicine_photos (household_id, medicine_id, kind, storage_path, created_by)
  values ('10000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-0000000000e0', 'box', '10000000-0000-0000-0000-000000000001/40000000-0000-0000-0000-0000000000e0/q.jpg', '20000000-0000-0000-0000-0000000000b0')$$, 'row-level security');
select t.err('A2.4 Không ai sửa được thông tin ảnh', $$update medicine.medicine_photos set storage_path = 'x'$$, 'permission denied');
reset role;
select t.login(:CON); set role authenticated;
delete from medicine.medicine_photos where storage_path like '%/p.jpg';
reset role;
select t.ok('A2.5 Người không thêm, không phải quản trị không xoá được', (select count(*) from medicine.medicine_photos where storage_path like '%/p.jpg') = 1);
select t.login(:ME); set role authenticated;
delete from medicine.medicine_photos where storage_path like '%/p.jpg';
reset role;
select t.ok('A2.6 Người thêm tự xoá được', (select count(*) from medicine.medicine_photos where storage_path like '%/p.jpg') = 0);

\o
\pset tuples_only on
select case when pass then 'ĐẠT ' else 'LỖI ' end || name || coalesce('  [' || detail || ']', '') from t.results order by n;
select '';
select format('TỔNG (Ảnh): %s kiểm thử, %s đạt, %s lỗi', count(*), count(*) filter (where pass), count(*) filter (where not pass)) from t.results;
