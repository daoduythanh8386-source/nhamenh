-- TỦ THUỐC – nối với gia đình bên app Nhà Tôi (public.families / public.users / public.family_members).
set search_path = medicine, public;

-- Bật Tủ thuốc cho gia đình của người đang đăng nhập (chỉ chủ/quản trị bên Nhà Tôi).
-- Tạo households (cùng id với families) và một hồ sơ members cho MỖI tài khoản đã vào gia đình.
-- Gọi lại nhiều lần an toàn: chỉ thêm tài khoản mới, không đổi quyền đã chỉnh trong Tủ thuốc.
create or replace function enable_cabinet() returns uuid
language plpgsql security definer set search_path = medicine, public as $$
declare fid uuid := public.my_family(); r text := public.my_family_role();
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if fid is null then raise exception 'no_family'; end if;
  if not exists (select 1 from households where id = fid) then
    if r not in ('owner','admin') then raise exception 'forbidden'; end if;
    insert into households (id, name) select id, name from public.families where id = fid;
    insert into cabinets (household_id, kind, name) values (fid, 'shared', 'Kho chung'), (fid, 'reserve', 'Kho dự phòng');
  end if;
  insert into members (household_id, user_id, display_name, role)
  select fid, u.id, coalesce(split_part(u.email, '@', 1), 'Thành viên'),
         case when u.role in ('owner','admin') then 'admin' else 'member' end
    from public.users u
   where u.family_id = fid
     and not exists (select 1 from members m where m.household_id = fid and m.user_id = u.id);
  return fid;
end $$;

-- Thêm hồ sơ không có tài khoản (ông bà, trẻ nhỏ), có thể lấy từ hồ sơ gia phả sẵn có.
create or replace function add_profile(p_display_name text, p_family_member_id text default null) returns uuid
language plpgsql security definer set search_path = medicine, public as $$
declare fid uuid := public.my_family(); nid uuid; nm text := nullif(trim(p_display_name), '');
begin
  if fid is null or not is_admin(fid) then raise exception 'forbidden'; end if;
  if nm is null and p_family_member_id is not null then
    select full_name into nm from public.family_members where family_id = fid and id = p_family_member_id;
  end if;
  if nm is null then raise exception 'display_name_required'; end if;
  insert into members (household_id, display_name, family_member_id) values (fid, nm, p_family_member_id)
  returning id into nid;
  return nid;
end $$;

-- Thông tin khởi động cho app: tài khoản, gia đình, đã bật Tủ thuốc chưa, hồ sơ của mình.
create or replace function my_context() returns jsonb
language sql stable security definer set search_path = medicine, public as $$
  select jsonb_build_object(
    'user_id', auth.uid(),
    'email', (select email from auth.users where id = auth.uid()),
    'family_id', u.family_id,
    'family_name', f.name,
    'family_role', u.role,
    'cabinet_enabled', h.id is not null,
    'member_id', m.id,
    'display_name', m.display_name,
    'is_admin', coalesce(m.role = 'admin' and m.active, false),
    'settings', case when h.id is null then null else jsonb_build_object(
        'timezone', h.timezone, 'low_stock_days', h.low_stock_days,
        'alert_times', h.alert_times, 'expiry_warn_days', h.expiry_warn_days) end)
  from (select auth.uid() as uid) x
  left join public.users u on u.id = x.uid
  left join public.families f on f.id = u.family_id
  left join households h on h.id = u.family_id
  left join members m on m.household_id = h.id and m.user_id = x.uid
$$;

-- Admin đổi cài đặt cảnh báo của gia đình.
create or replace function update_household_settings(p_low_stock_days int, p_alert_times time[], p_expiry_warn_days int)
returns void language plpgsql security definer set search_path = medicine, public as $$
declare fid uuid := public.my_family();
begin
  perform require(fid is not null and is_admin(fid), 'forbidden');
  perform require(p_alert_times is not null and cardinality(p_alert_times) between 1 and 6, 'invalid_alert_times');
  update households set low_stock_days = p_low_stock_days, alert_times = p_alert_times,
         expiry_warn_days = p_expiry_warn_days where id = fid;
end $$;

grant execute on function enable_cabinet(), add_profile(text, text), my_context(),
  update_household_settings(int, time[], int) to authenticated;
