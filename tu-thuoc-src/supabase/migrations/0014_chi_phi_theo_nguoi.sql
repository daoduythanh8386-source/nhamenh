-- 0014: Báo cáo chi phí theo từng người nhà. Chỉ thêm 1 hàm đọc; không đổi bảng, không sửa dữ liệu.
--  - Tiền đã mua: tổng tiền các lần nhập kho có ghi giá, theo người ghi là người mua.
--  - Giá trị thuốc đã dùng: lượng đã dùng của mỗi người × đơn giá trung bình của chính lô đó (lô không ghi giá thì không tính tiền,
--    chỉ đếm số lần dùng chưa có giá). Lần dùng không gắn với người dùng (ghi kho thủ công) gom vào "Không rõ người".
-- Chỉ tính kho mình được xem, và chỉ hiện tên người mình được xem thông tin (người khác gom vào "Người nhà khác").
set search_path = medicine, public;
create or replace function member_cost_report(p_household uuid, p_from date, p_to date)
returns table (member_id uuid, member_name text, bought numeric, used_value numeric, used_count int, unpriced_count int)
language sql stable security definer set search_path = medicine, public as $$
  with h as (select timezone from households where id = p_household),
  price as (
    select p.batch_id, sum(p.total_price) / nullif(sum(p.quantity), 0) unit
    from purchases p where p.household_id = p_household group by p.batch_id
  ),
  used as (
    select l.member_id mid, -m.qty * pr.unit val, pr.unit is null unpriced
    from stock_movements m join batches b on b.id = m.batch_id
    left join dose_logs l on l.id = m.dose_log_id
    left join price pr on pr.batch_id = m.batch_id
    where m.household_id = p_household and m.kind = 'consume' and can_cabinet(b.cabinet_id, 'view')
      and (m.created_at at time zone (select timezone from h))::date between p_from and p_to
  ),
  bought as (
    select p.purchased_by mid, sum(p.total_price) amt
    from purchases p join batches b on b.id = p.batch_id
    where p.household_id = p_household and can_cabinet(b.cabinet_id, 'view') and p.purchased_on between p_from and p_to
    group by 1
  ),
  allm as (
    select mid from used union select mid from bought
  ),
  rows as (
    select case when a.mid is not null and can_member(a.mid, 'view') then a.mid end vis, a.mid
    from allm a
  )
  select r.vis,
         case when r.mid is null then 'Không rõ người' when r.vis is null then 'Người nhà khác'
              else (select display_name from members where id = r.vis) end,
         coalesce(sum((select amt from bought b where b.mid is not distinct from r.mid)), 0),
         coalesce(sum((select sum(val) from used u where u.mid is not distinct from r.mid)), 0),
         coalesce(sum((select count(*) from used u where u.mid is not distinct from r.mid)), 0)::int,
         coalesce(sum((select count(*) filter (where unpriced) from used u where u.mid is not distinct from r.mid)), 0)::int
  from rows r
  where is_member_of(p_household) and p_to - p_from <= 366
  group by r.vis, (r.mid is null), (r.vis is null)
  order by (r.mid is null), (r.vis is null), 2
$$;
revoke all on function member_cost_report(uuid, date, date) from public, anon;
grant execute on function member_cost_report(uuid, date, date) to authenticated, service_role;
