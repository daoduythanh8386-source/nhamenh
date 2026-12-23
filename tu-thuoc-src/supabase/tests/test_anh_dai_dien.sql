-- KIỂM THỬ ẢNH ĐẠI DIỆN (chạy sau test_chi_phi_nguoi.sql). Dữ liệu thử nghiệm, không phải dữ liệu thật.
\set ON_ERROR_STOP 1
set client_min_messages = warning;
truncate t.results restart identity;
\o /dev/null
\set BO '\'00000000-0000-0000-0000-0000000000b0\''
\set ME '\'00000000-0000-0000-0000-0000000000a0\''
\set CON '\'00000000-0000-0000-0000-0000000000c0\''
\set KHACH '\'00000000-0000-0000-0000-0000000000f0\''
\set HH '\'10000000-0000-0000-0000-000000000001\''
select id as me_mid from medicine.members where household_id = :HH and user_id = :ME \gset
select id as bo_mid from medicine.members where household_id = :HH and user_id = :BO \gset
select :HH || '/anh-dai-dien/' || :'me_mid' || '/a1.jpg' as p_me, :HH || '/anh-dai-dien/' || :'bo_mid' || '/a2.jpg' as p_bo \gset
select t.login(:ME); set role authenticated;
insert into storage.objects (bucket_id, name, owner_id) values ('tu-thuoc', :'p_me', :ME);
select t.ok('V1.1 Tự tải ảnh đại diện của mình', true);
select medicine.set_member_avatar(:'me_mid', :'p_me');
select t.ok('V1.2 Đặt ảnh đại diện cho mình', (select avatar_path from medicine.members where id = :'me_mid') = :'p_me');
select t.err('V1.3 Thành viên thường không tải ảnh cho người khác', format($$insert into storage.objects (bucket_id, name) values ('tu-thuoc', %L)$$, :'p_bo'), 'row-level security');
select t.err('V1.4 Thành viên thường không đổi ảnh người khác', format('select medicine.set_member_avatar(%L, %L)', :'bo_mid', :'p_bo'), 'forbidden');
select t.err('V1.5 Đường dẫn ảnh sai thư mục bị từ chối', format('select medicine.set_member_avatar(%L, %L)', :'me_mid', :HH || '/anh-dai-dien/' || :'bo_mid' || '/x.jpg'), 'invalid_path');
select t.err('V1.6 Đường dẫn có ký tự lạ bị từ chối', format('select medicine.set_member_avatar(%L, %L)', :'me_mid', :HH || '/anh-dai-dien/' || :'me_mid' || '/../x.jpg'), 'invalid_path');
select t.err('V1.7 Thư mục ảnh đại diện của người không có thật bị chặn', format($$insert into storage.objects (bucket_id, name) values ('tu-thuoc', %L)$$, :HH || '/anh-dai-dien/khong-co/x.jpg'), 'row-level security');
reset role;
select t.login(:BO); set role authenticated;
insert into storage.objects (bucket_id, name, owner_id) values ('tu-thuoc', :HH || '/anh-dai-dien/' || :'me_mid' || '/a3.jpg', :BO);
select medicine.set_member_avatar(:'me_mid', :HH || '/anh-dai-dien/' || :'me_mid' || '/a3.jpg');
select t.ok('V2.1 Quản trị viên đổi được ảnh của người nhà', (select avatar_path from medicine.members where id = :'me_mid') like '%/a3.jpg');
select medicine.set_member_avatar(:'me_mid', null);
select t.ok('V2.2 Bỏ ảnh đại diện', (select avatar_path from medicine.members where id = :'me_mid') is null);
reset role;
select t.login(:KHACH); set role authenticated;
select t.err('V3.1 Người gia đình khác không đổi được', format('select medicine.set_member_avatar(%L, null)', :'me_mid'), 'forbidden');
select t.ok('V3.2 Người gia đình khác không thấy ảnh', not exists (select 1 from storage.objects where name like '%/anh-dai-dien/%'));
reset role;
select t.login(:CON); set role authenticated;
select t.ok('V3.3 Người cùng nhà xem được ảnh đại diện', exists (select 1 from storage.objects where name = :'p_me'));
reset role;
\o
\pset tuples_only on
select case when pass then 'ĐẠT ' else 'LỖI ' end || name || coalesce('  [' || detail || ']', '') from t.results order by n;
select '';
select format('TỔNG (ảnh đại diện): %s kiểm thử, %s đạt, %s lỗi', count(*), count(*) filter (where pass), count(*) filter (where not pass)) from t.results;
