-- 0013: Trung tâm thông báo trong app. Mỗi người xem lại các nhắc nhở gửi cho mình (kể cả khi máy
-- không nhận được thông báo đẩy), đánh dấu đã đọc. Chỉ thêm 1 cột và 3 hàm; không sửa dữ liệu đang có.
set search_path = medicine, public;
alter table notification_log add column if not exists read_at timestamptz;
create index if not exists notification_log_member on notification_log (member_id, created_at desc);
-- Danh sách thông báo của chính mình, mới nhất trước, trang theo thời gian (p_before).
create or replace function my_notifications(p_household uuid, p_before timestamptz default null, p_limit int default 30, p_kind text default null)
returns table (id uuid, kind text, title text, body text, url text, created_at timestamptz, read_at timestamptz)
language sql stable security definer set search_path = medicine, public as $$
  select l.id, l.kind, l.title, l.body, l.url, l.created_at, l.read_at
  from notification_log l
  where l.household_id = p_household and l.member_id = me(p_household)
    and (p_before is null or l.created_at < p_before)
    and (p_kind is null or l.kind = p_kind)
  order by l.created_at desc, l.id
  limit least(greatest(coalesce(p_limit, 30), 1), 100)
$$;
-- Số thông báo chưa đọc (hiện trên chuông).
create or replace function unread_notifications(p_household uuid) returns int
language sql stable security definer set search_path = medicine, public as $$
  select count(*)::int from notification_log
  where household_id = p_household and member_id = me(p_household) and read_at is null
$$;
-- Đánh dấu đã đọc: một số thông báo (p_ids) hoặc tất cả (p_ids = null). Chỉ thông báo của chính mình.
create or replace function mark_notifications_read(p_household uuid, p_ids uuid[] default null) returns int
language plpgsql security definer set search_path = medicine, public as $$
declare n int; mid uuid := me(p_household);
begin
  perform require(mid is not null, 'forbidden');
  update notification_log set read_at = now()
  where household_id = p_household and member_id = mid and read_at is null and (p_ids is null or id = any (p_ids));
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function my_notifications(uuid, timestamptz, int, text), unread_notifications(uuid), mark_notifications_read(uuid, uuid[]) from public, anon;
grant execute on function my_notifications(uuid, timestamptz, int, text), unread_notifications(uuid), mark_notifications_read(uuid, uuid[]) to authenticated;
grant execute on function my_notifications(uuid, timestamptz, int, text), unread_notifications(uuid), mark_notifications_read(uuid, uuid[]) to service_role;
