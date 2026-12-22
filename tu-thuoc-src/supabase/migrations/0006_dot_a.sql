-- Đợt A: bổ sung nhỏ cho giao diện.
set search_path = medicine, public;

-- Admin thu hồi quyền đã cấp; sửa sai quy đổi đơn vị (chính sách "for all" đã giới hạn đúng người).
grant delete on member_permissions, unit_conversions to authenticated;

-- Mỗi người tự đổi tên hiển thị của mình trong Tủ thuốc.
create or replace function set_my_display_name(p_name text) returns void
language plpgsql security definer set search_path = medicine, public as $$
declare fid uuid := public.my_family(); nm text := nullif(trim(p_name), '');
begin
  perform require(fid is not null and me(fid) is not null, 'forbidden');
  perform require(nm is not null and length(nm) <= 60, 'display_name_required');
  update members set display_name = nm where household_id = fid and user_id = auth.uid();
end $$;

-- Không để gia đình mất admin cuối cùng (tự hạ quyền hoặc khoá nhầm).
create or replace function keep_one_admin() returns trigger
language plpgsql security definer set search_path = medicine, public as $$
begin
  if (old.role = 'admin' and old.active) and not (new.role = 'admin' and new.active) and not exists
     (select 1 from members where household_id = old.household_id and id <> old.id and role = 'admin' and active) then
    raise exception 'last_admin';
  end if;
  return new;
end $$;
drop trigger if exists members_keep_one_admin on members;
create trigger members_keep_one_admin before update of role, active on members
  for each row execute function keep_one_admin();

-- SỬA LỖI BẢO MẬT: expiry_alerts (security definer) trước đây không kiểm tra người gọi thuộc gia đình,
-- và không lọc kho riêng. Nay: người dùng chỉ thấy lô trong kho mình được xem; bộ lập lịch
-- (service_role, không có auth.uid()) vẫn thấy hết để gửi cảnh báo.
create or replace function expiry_alerts(p_household uuid, p_on date default current_date)
returns table (batch_id uuid, medicine_name text, cabinet_name text, available numeric,
               effective_expiry date, state text)
language sql stable security definer set search_path = medicine, public as $$
  select bs.id, m.name, c.name, bs.available, bs.effective_expiry_date,
         case when bs.effective_expiry_date < p_on then 'expired' else 'expiring' end
  from batch_stock bs join medicines m on m.id = bs.medicine_id join cabinets c on c.id = bs.cabinet_id
  join households h on h.id = bs.household_id
  where bs.household_id = p_household and bs.available > 0
    and bs.effective_expiry_date <= p_on + h.expiry_warn_days
    and (auth.uid() is null or can_cabinet(bs.cabinet_id, 'view'))
  order by bs.effective_expiry_date
$$;

-- Ghi ngày mở nắp/mở hộp (để tính hạn sau khi mở). Cần quyền ghi nhận trên kho.
create or replace function mark_batch_opened(p_batch uuid, p_opened_on date, p_use_within_days int)
returns void language plpgsql security definer set search_path = medicine, public as $$
declare cab uuid;
begin
  select cabinet_id into cab from batches where id = p_batch;
  perform require(cab is not null and can_cabinet(cab, 'log'), 'forbidden');
  perform require(p_opened_on is not null and p_opened_on <= current_date, 'invalid_date');
  perform require(p_use_within_days is null or p_use_within_days > 0, 'invalid_qty');
  update batches set opened_on = p_opened_on, use_within_days_after_open = p_use_within_days where id = p_batch;
end $$;

grant execute on function set_my_display_name(text), mark_batch_opened(uuid, date, int) to authenticated;
