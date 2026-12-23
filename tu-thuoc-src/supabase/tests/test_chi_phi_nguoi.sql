-- KIỂM THỬ CHI PHÍ THEO NGƯỜI (chạy sau test_thong_bao.sql). Dữ liệu thử nghiệm, không phải dữ liệu thật.
\set ON_ERROR_STOP 1
set client_min_messages = warning;
truncate t.results restart identity;
\o /dev/null
\set BO '\'00000000-0000-0000-0000-0000000000b0\''
\set CON '\'00000000-0000-0000-0000-0000000000c0\''
\set HH '\'10000000-0000-0000-0000-000000000001\''
select (current_date - 300)::text as f, current_date::text as t0 \gset
select t.login(:BO); set role authenticated;
create temp table r as select * from medicine.member_cost_report(:HH, :'f'::date, :'t0'::date);
select t.ok('C1.1 Có dữ liệu để kiểm', (select count(*) from r) > 0 and (select sum(used_count) from r) > 0);
select t.ok('C1.2 Tổng tiền mua theo người = tổng tiền mua của báo cáo chi tiêu',
  (select sum(bought) from r) = (select coalesce(sum(spent), 0) from medicine.spending_report(:HH, :'f'::date, :'t0'::date)));
select t.ok('C1.3 Số lần dùng = số lần xuất dùng trong kho (không sót, không đếm trùng)',
  (select sum(used_count) from r) = (select count(*) from medicine.stock_movements where household_id = :HH and kind = 'consume'
     and created_at::date between :'f'::date and :'t0'::date));
select t.ok('C1.4 Giá trị đã dùng = lượng dùng × đơn giá của đúng lô',
  (select round(sum(used_value), 2) from r) = (select round(coalesce(sum(-m.qty * p.unit), 0), 2) from medicine.stock_movements m
     join (select batch_id, sum(total_price) / sum(quantity) unit from medicine.purchases group by 1) p on p.batch_id = m.batch_id
     where m.household_id = :HH and m.kind = 'consume' and m.created_at::date between :'f'::date and :'t0'::date));
select t.ok('C1.5 Quản trị viên thấy tên từng người, không có nhóm "Người nhà khác"', not exists (select 1 from r where member_name = 'Người nhà khác'));
select t.ok('C1.6 Lần dùng có người dùng được gán đúng người',
  (select coalesce(sum(used_count), 0) from r where member_id is not null) = (select count(*) from medicine.stock_movements m join medicine.dose_logs l on l.id = m.dose_log_id
     where m.household_id = :HH and m.kind = 'consume' and m.created_at::date between :'f'::date and :'t0'::date));
select t.ok('C1.7 Khoảng thời gian quá 1 năm: không trả gì', not exists (select 1 from medicine.member_cost_report(:HH, current_date - 400, current_date)));
reset role;
-- Người chỉ được xem một phần: tên người mình không được xem bị gom vào "Người nhà khác".
select t.login(:CON); set role authenticated;
create temp table r2 as select * from medicine.member_cost_report(:HH, :'f'::date, :'t0'::date);
select t.ok('C2.1 Không lộ tên người mình không được xem',
  not exists (select 1 from r2 where member_id is not null and not medicine.can_member(member_id, 'view')));
reset role;
set role anon;
select t.err('C3.1 Người chưa đăng nhập không gọi được', format('select * from medicine.member_cost_report(%L, current_date - 7, current_date)', :HH), 'permission denied');
reset role;
\o
\pset tuples_only on
select case when pass then 'ĐẠT ' else 'LỖI ' end || name || coalesce('  [' || detail || ']', '') from t.results order by n;
select '';
select format('TỔNG (chi phí theo người): %s kiểm thử, %s đạt, %s lỗi', count(*), count(*) filter (where pass), count(*) filter (where not pass)) from t.results;
