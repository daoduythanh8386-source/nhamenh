-- TỦ THUỐC – Đợt C: giao việc cho uống, cảnh báo sắp hết, thông báo đẩy (Web Push).
-- Chỉ thêm bảng/cột/hàm mới và thay hàm; không xoá, không sửa dữ liệu đang có. Chạy lại an toàn.
set search_path = medicine, public;

-- ---------- Giao việc: thêm kiểm tra ----------
create or replace function assign_task(p_tx uuid, p_dose_event uuid, p_assignee uuid, p_primary boolean default true)
returns jsonb language plpgsql security definer set search_path = medicine, public as $$
declare e dose_events; actor uuid; tid uuid; dup uuid; res jsonb;
begin
  res := replay(p_tx); if res is not null then return res; end if;
  select * into e from dose_events where id = p_dose_event for update;
  perform require(found, 'not_found');
  actor := me(e.household_id);
  perform require(actor is not null and can_member(e.member_id, 'log'), 'forbidden');
  perform require(e.status = 'pending', 'dose_not_pending', e.status);
  perform require(exists (select 1 from members where id = p_assignee and household_id = e.household_id and active),
                  'household_mismatch');
  perform require(exists (select 1 from members where id = p_assignee and user_id is not null), 'assignee_no_account',
                  'Người được giao cần có tài khoản để nhận việc');
  if p_primary then
    select id into dup from tasks where dose_event_id = e.id and is_primary
      and status in ('pending','accepted','in_progress','overdue');
    if dup is not null then
      return jsonb_build_object('ok', false, 'code', 'duplicate_primary_task', 'existing_task_id', dup);
    end if;
  end if;
  insert into tasks (household_id, dose_event_id, patient_member_id, assignee_member_id, assigned_by, is_primary, due_at)
  values (e.household_id, e.id, e.member_id, p_assignee, actor, p_primary, e.scheduled_at) returning id into tid;
  insert into task_transitions (task_id, from_status, to_status, actor) values (tid, null, 'pending', actor);
  res := jsonb_build_object('ok', true, 'task_id', tid);
  insert into client_transactions values (p_tx, e.household_id, 'assign_task', actor, res);
  return res;
end $$;

create or replace function transition_task(p_tx uuid, p_task uuid, p_to text, p_reason text default null,
  p_new_assignee uuid default null)
returns jsonb language plpgsql security definer set search_path = medicine, public as $$
declare t tasks; actor uuid; nt uuid; res jsonb;
begin
  res := replay(p_tx); if res is not null then return res; end if;
  select * into t from tasks where id = p_task for update;
  perform require(found, 'not_found');
  actor := me(t.household_id);
  perform require(actor is not null, 'forbidden');
  perform require(task_transition_allowed(t.status, p_to, t.assignee_member_id = actor,
                  t.assigned_by = actor or is_admin(t.household_id)), 'invalid_transition',
                  format('%s -> %s', t.status, p_to));
  if p_to = 'rejected' then perform require(nullif(trim(p_reason), '') is not null, 'reason_required'); end if;
  if p_to = 'transferred' then
    perform require(p_new_assignee is not null and p_new_assignee <> t.assignee_member_id, 'new_assignee_required');
    perform require(exists (select 1 from members where id = p_new_assignee and household_id = t.household_id
                            and active and user_id is not null), 'household_mismatch');
  end if;
  update tasks set status = p_to, version = version + 1 where id = t.id;
  insert into task_transitions (task_id, from_status, to_status, actor, reason) values (t.id, t.status, p_to, actor, p_reason);
  if p_to = 'transferred' then
    insert into tasks (household_id, dose_event_id, patient_member_id, assignee_member_id, assigned_by, is_primary, due_at)
    values (t.household_id, t.dose_event_id, t.patient_member_id, p_new_assignee, actor, t.is_primary, t.due_at)
    returning id into nt;
    update tasks set transferred_to_task_id = nt where id = t.id;
    insert into task_transitions (task_id, from_status, to_status, actor, reason) values (nt, null, 'pending', actor, 'transferred');
  end if;
  res := jsonb_build_object('ok', true, 'status', p_to, 'new_task_id', nt);
  insert into client_transactions values (p_tx, t.household_id, 'transition_task', actor, res);
  return res;
end $$;

-- Danh sách việc: việc giao cho tôi, việc tôi giao, và việc của người tôi được xem (2 ngày gần đây trở đi).
create or replace function my_tasks(p_household uuid)
returns table (task_id uuid, status text, due_at timestamptz, is_primary boolean, dose_event_id uuid, dose_status text,
               patient_member_id uuid, patient_name text, assignee_member_id uuid, assignee_name text, assigned_by_name text,
               medicine_name text, planned_qty numeric, base_unit text, slot_label text, cabinet_name text,
               available numeric, last_reason text, mine boolean, assigned_by_me boolean)
language sql stable security definer set search_path = medicine, public as $$
  select t.id, t.status, t.due_at, t.is_primary, e.id, e.status, t.patient_member_id, p.display_name,
         t.assignee_member_id, a.display_name, b.display_name, md.name, e.planned_qty, md.base_unit, s.label, c.name,
         available_qty(r.medicine_id, r.cabinet_id),
         (select x.reason from task_transitions x where x.task_id = t.id and x.reason is not null order by x.at desc limit 1),
         t.assignee_member_id = me(p_household), t.assigned_by = me(p_household)
  from tasks t
  join dose_events e on e.id = t.dose_event_id
  join regimen_slots s on s.id = e.regimen_slot_id
  join regimens r on r.id = s.regimen_id
  join medicines md on md.id = r.medicine_id
  join members p on p.id = t.patient_member_id
  join members a on a.id = t.assignee_member_id
  join members b on b.id = t.assigned_by
  left join cabinets c on c.id = r.cabinet_id
  where t.household_id = p_household and me(p_household) is not null
    and (t.assignee_member_id = me(p_household) or t.assigned_by = me(p_household) or can_member(t.patient_member_id, 'view'))
    and t.due_at >= now() - interval '2 days'
  order by (t.status in ('pending','accepted','in_progress','overdue')) desc, t.due_at
$$;

-- ---------- Sắp hết thuốc: xem trong app (không phụ thuộc giờ gửi) ----------
create or replace function low_stock_status(p_household uuid)
returns table (medicine_id uuid, cabinet_id uuid, medicine_name text, cabinet_name text, base_unit text, member_names text,
               available numeric, daily numeric, days numeric, min_stock numeric, snoozed_until timestamptz)
language sql stable security definer set search_path = medicine, public as $$
  with h as (select * from households where id = p_household and is_member_of(p_household)),
  combos as (
    select distinct m.id mid, b.cabinet_id cid from medicines m join batches b on b.medicine_id = m.id
    where m.household_id = p_household and m.low_stock_alert_enabled
    union
    select distinct r.medicine_id, r.cabinet_id from regimens r join medicines m on m.id = r.medicine_id
    where r.household_id = p_household and r.status = 'active' and m.low_stock_alert_enabled
  ), calc as (
    select x.mid, x.cid, m.name, c.name cname, m.base_unit, m.min_stock,
           available_qty(x.mid, x.cid) avail, daily_usage(x.mid, x.cid) du, s.snoozed_until, coalesce(s.disabled, false) off
    from combos x join medicines m on m.id = x.mid join cabinets c on c.id = x.cid
    left join alert_settings s on s.medicine_id = x.mid and s.cabinet_id = x.cid
    where can_cabinet(x.cid, 'view')
  )
  select x.mid, x.cid, x.name, x.cname, x.base_unit,
         (select string_agg(distinct mb.display_name, ', ') from regimens r join members mb on mb.id = r.member_id
           where r.medicine_id = x.mid and r.cabinet_id = x.cid and r.status = 'active'),
         x.avail, round(x.du, 2), case when x.du > 0 then round(x.avail / x.du, 1) end, x.min_stock, x.snoozed_until
  from calc x, h
  where not x.off
    and ((x.du > 0 and x.avail / x.du <= h.low_stock_days) or (x.du = 0 and x.min_stock is not null and x.avail < x.min_stock))
  order by case when x.du > 0 then x.avail / x.du end nulls last, x.name
$$;

-- ---------- Thông báo đẩy ----------
-- Khoá bí mật do máy chủ tự tạo (khoá VAPID, mã bộ lập lịch). Không ai ngoài service_role đọc được.
create table if not exists app_secrets (name text primary key, value text not null, created_at timestamptz not null default now());
alter table app_secrets enable row level security;
alter table app_secrets force row level security;
revoke all on app_secrets from public, anon, authenticated;

create or replace function get_vapid_public_key() returns text
language sql stable security definer set search_path = medicine, public as $$
  select value from app_secrets where name = 'vapid_public'
$$;

alter table notification_devices add column if not exists subscription jsonb;
alter table notification_devices add column if not exists user_agent text;

-- Đăng ký máy này nhận thông báo. Một trình duyệt chỉ thuộc về một người: đăng nhập tài khoản khác thì chuyển sang người đó.
create or replace function register_web_push(p_household uuid, p_subscription jsonb, p_user_agent text default null)
returns uuid language plpgsql security definer set search_path = medicine, public as $$
declare mid uuid := me(p_household); ep text := p_subscription->>'endpoint'; did uuid;
begin
  perform require(mid is not null, 'forbidden');
  perform require(ep ~ '^https://' and p_subscription->'keys'->>'p256dh' is not null and p_subscription->'keys'->>'auth' is not null,
                  'invalid_subscription');
  delete from notification_devices where platform = 'web' and push_token = ep and member_id <> mid;
  insert into notification_devices (household_id, member_id, platform, push_token, subscription, user_agent, notifications_ok, last_seen_at)
  values (p_household, mid, 'web', ep, p_subscription, left(p_user_agent, 300), true, now())
  on conflict (platform, push_token) do update set subscription = excluded.subscription, user_agent = excluded.user_agent,
    notifications_ok = true, last_seen_at = now()
  returning id into did;
  return did;
end $$;

create or replace function unregister_web_push(p_endpoint text) returns void
language sql security definer set search_path = medicine, public as $$
  delete from notification_devices where platform = 'web' and push_token = p_endpoint
    and member_id in (select id from members where user_id = auth.uid())
$$;

-- Hộp thư đi: mỗi thông báo cho một người có khoá chống trùng (dedupe_key), bộ gửi đánh dấu đã gửi.
create table if not exists notification_log (
  id          uuid primary key default gen_random_uuid(),
  household_id uuid not null references households(id),
  member_id   uuid not null references members(id),
  kind        text not null check (kind in ('dose','task','overdue','low_stock','expiry','test')),
  dedupe_key  text not null unique,
  title       text not null,
  body        text not null,
  url         text not null default '/tu-thuoc/',
  created_at  timestamptz not null default now(),
  sent_at     timestamptz,
  attempts    int not null default 0,
  last_error  text
);
create index if not exists notification_log_unsent on notification_log (created_at) where sent_at is null;
alter table notification_log enable row level security;
alter table notification_log force row level security;
grant select on notification_log to authenticated;
drop policy if exists nlog_read on notification_log;
create policy nlog_read on notification_log for select using (member_id = me(household_id));

create or replace function request_test_push(p_household uuid) returns uuid
language plpgsql security definer set search_path = medicine, public as $$
declare mid uuid := me(p_household); nid uuid;
begin
  perform require(mid is not null, 'forbidden');
  perform require(exists (select 1 from notification_devices where member_id = mid), 'no_device', 'Máy này chưa bật thông báo');
  perform require(not exists (select 1 from notification_log where member_id = mid and kind = 'test' and created_at > now() - interval '1 minute'),
                  'too_many_requests', 'Đợi 1 phút rồi thử lại');
  insert into notification_log (household_id, member_id, kind, dedupe_key, title, body, url)
  values (p_household, mid, 'test', 'test:' || gen_random_uuid(), 'Tủ thuốc gia đình', 'Thông báo thử: máy này đã nhận được thông báo.', '/tu-thuoc/#/cai-dat')
  returning id into nid;
  return nid;
end $$;

-- Thu thập các thông báo cần gửi tại thời điểm p_now (bộ lập lịch gọi mỗi 5 phút). Chỉ service_role.
create or replace function collect_notifications(p_now timestamptz default now()) returns int
language plpgsql security definer set search_path = medicine, public as $$
declare n int := 0; k int; h households; local_ts timestamp; first_slot time;
begin
  for h in select * from households loop
    local_ts := p_now at time zone h.timezone;

    -- 1) Đến giờ uống (trong 20 phút qua, chưa ghi nhận): người dùng thuốc nếu có tài khoản, người được giao việc;
    --    người không có tài khoản (ông bà, trẻ nhỏ) thì báo cho quản trị viên.
    insert into notification_log (household_id, member_id, kind, dedupe_key, title, body, url)
    select h.id, rcpt.id, 'dose', 'dose:' || e.id || ':' || rcpt.id,
           'Đến giờ dùng thuốc',
           format('%s: %s %s %s (%s). Bấm để ghi nhận sau khi đã dùng.', p.display_name, md.name,
                  replace(trim_scale(e.planned_qty)::text, '.', ','), md.base_unit, s.label),
           '/tu-thuoc/#/hom-nay'
    from dose_events e
    join regimen_slots s on s.id = e.regimen_slot_id join regimens r on r.id = s.regimen_id
    join medicines md on md.id = r.medicine_id join members p on p.id = e.member_id
    join lateral (
      select m.id from members m where m.id = e.member_id and m.user_id is not null and m.active
      union select t.assignee_member_id from tasks t where t.dose_event_id = e.id and t.status in ('pending','accepted','in_progress')
      union select m.id from members m where p.user_id is null and m.household_id = h.id and m.role = 'admin' and m.active and m.user_id is not null
    ) rcpt on true
    where e.household_id = h.id and e.status = 'pending' and e.scheduled_at <= p_now and e.scheduled_at > p_now - interval '20 minutes'
    on conflict (dedupe_key) do nothing;
    get diagnostics k = row_count; n := n + k;

    -- 2) Việc mới được giao (trong 1 ngày qua, còn chờ nhận): báo người được giao.
    insert into notification_log (household_id, member_id, kind, dedupe_key, title, body, url)
    select h.id, t.assignee_member_id, 'task', 'task:' || t.id,
           'Bạn được giao cho uống thuốc',
           format('%s nhờ bạn: %s dùng %s lúc %s. Mở app để nhận việc.', b.display_name, p.display_name, md.name,
                  to_char(t.due_at at time zone h.timezone, 'HH24:MI DD/MM')),
           '/tu-thuoc/#/viec'
    from tasks t join members b on b.id = t.assigned_by join members p on p.id = t.patient_member_id
    join dose_events e on e.id = t.dose_event_id join regimen_slots s on s.id = e.regimen_slot_id
    join regimens r on r.id = s.regimen_id join medicines md on md.id = r.medicine_id
    where t.household_id = h.id and t.status = 'pending' and t.created_at > p_now - interval '1 day'
    on conflict (dedupe_key) do nothing;
    get diagnostics k = row_count; n := n + k;

    -- 3) Việc quá giờ chưa xác nhận: báo người giao việc và quản trị viên.
    insert into notification_log (household_id, member_id, kind, dedupe_key, title, body, url)
    select distinct on (t.id, rc.id) h.id, rc.id, 'overdue', 'overdue:' || t.id || ':' || rc.id,
           'Việc cho uống thuốc bị quá giờ',
           format('%s chưa xác nhận cho %s dùng %s (hạn %s).', a.display_name, p.display_name, md.name,
                  to_char(t.due_at at time zone h.timezone, 'HH24:MI DD/MM')),
           '/tu-thuoc/#/viec'
    from tasks t join members a on a.id = t.assignee_member_id join members p on p.id = t.patient_member_id
    join dose_events e on e.id = t.dose_event_id join regimen_slots s on s.id = e.regimen_slot_id
    join regimens r on r.id = s.regimen_id join medicines md on md.id = r.medicine_id
    join members rc on rc.household_id = h.id and rc.active and rc.user_id is not null
                   and (rc.id = t.assigned_by or rc.role = 'admin') and rc.id <> t.assignee_member_id
    where t.household_id = h.id and t.status = 'overdue' and t.due_at > p_now - interval '1 day'
    on conflict (dedupe_key) do nothing;
    get diagnostics k = row_count; n := n + k;

    -- 4) Sắp hết thuốc, đúng các mốc giờ của gia đình (mặc định 08:00, 12:00, 20:00):
    --    quản trị viên và người đang dùng thuốc đó (có tài khoản).
    insert into notification_log (household_id, member_id, kind, dedupe_key, title, body, url)
    select h.id, rc.id, 'low_stock',
           'low:' || a.medicine_id || ':' || a.cabinet_id || ':' || to_char(local_ts, 'YYYY-MM-DD-HH24') || ':' || rc.id,
           'Thuốc sắp hết', a.message, '/tu-thuoc/'
    from due_low_stock_alerts(h.id, p_now) a
    join members rc on rc.household_id = h.id and rc.active and rc.user_id is not null
      and (rc.role = 'admin' or exists (select 1 from regimens r where r.member_id = rc.id and r.medicine_id = a.medicine_id
                                         and r.cabinet_id = a.cabinet_id and r.status = 'active'))
    on conflict (dedupe_key) do nothing;
    get diagnostics k = row_count; n := n + k;

    -- 5) Hết hạn / sắp hết hạn: mỗi ngày một lần ở mốc giờ đầu tiên, gửi quản trị viên.
    select min(t) into first_slot from unnest(h.alert_times) t;
    if first_slot is not null and local_ts::time >= first_slot and local_ts::time < first_slot + interval '15 minutes' then
      insert into notification_log (household_id, member_id, kind, dedupe_key, title, body, url)
      select h.id, rc.id, 'expiry', 'exp:' || local_ts::date || ':' || rc.id,
             'Thuốc hết hạn / sắp hết hạn',
             format('%s lô đã hết hạn, %s lô sắp hết hạn trong %s ngày. Mở app để xem và xử lý.',
                    count(*) filter (where x.state = 'expired'), count(*) filter (where x.state = 'expiring'), h.expiry_warn_days),
             '/tu-thuoc/'
      from expiry_alerts(h.id, local_ts::date) x
      cross join members rc
      where rc.household_id = h.id and rc.role = 'admin' and rc.active and rc.user_id is not null
      group by rc.id
      on conflict (dedupe_key) do nothing;
      get diagnostics k = row_count; n := n + k;
    end if;
  end loop;
  return n;
end $$;

-- Việc định kỳ cho bộ lập lịch: đánh dấu việc quá giờ, sinh lịch 3 ngày tới, thu thập thông báo.
create or replace function run_scheduler(p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = medicine, public as $$
declare h households; g int := 0; k int; o int; c int;
begin
  o := mark_overdue_tasks(p_now);
  for h in select * from households loop
    k := generate_dose_events(h.id, (p_now at time zone h.timezone)::date, (p_now at time zone h.timezone)::date + 2);
    g := g + k;
  end loop;
  c := collect_notifications(p_now);
  return jsonb_build_object('overdue', o, 'generated', g, 'collected', c);
end $$;

-- Danh sách cần gửi (chưa gửi, trong 1 ngày, thử tối đa 5 lần) kèm máy nhận.
create or replace function pending_pushes(p_limit int default 200)
returns table (log_id uuid, device_id uuid, subscription jsonb, title text, body text, url text, kind text)
language sql stable security definer set search_path = medicine, public as $$
  select l.id, d.id, d.subscription, l.title, l.body, l.url, l.kind
  from notification_log l join notification_devices d on d.member_id = l.member_id and d.platform = 'web' and d.subscription is not null
  where l.sent_at is null and l.attempts < 5 and l.created_at > now() - interval '1 day'
  order by l.created_at limit p_limit
$$;

-- Ghi kết quả gửi: đã tới ít nhất một máy thì coi là đã gửi; máy báo "không còn" (404/410) thì xoá máy đó.
create or replace function record_push_results(p_sent uuid[], p_failed jsonb, p_gone_devices uuid[]) returns void
language plpgsql security definer set search_path = medicine, public as $$
begin
  update notification_log set sent_at = now(), attempts = attempts + 1 where id = any (coalesce(p_sent, '{}'));
  update notification_log l set attempts = attempts + 1, last_error = left(f->>'error', 300)
  from jsonb_array_elements(coalesce(p_failed, '[]')) f
  where l.id = (f->>'log_id')::uuid and l.sent_at is null;
  delete from notification_devices where id = any (coalesce(p_gone_devices, '{}'));
end $$;

-- Tạo khoá VAPID lần đầu (bộ gửi gọi; chỉ ghi khi chưa có, không bao giờ ghi đè).
create or replace function init_push_keys(p_public text, p_private text) returns text
language plpgsql security definer set search_path = medicine, public as $$
begin
  insert into app_secrets (name, value) values ('vapid_public', p_public) on conflict (name) do nothing;
  insert into app_secrets (name, value) values ('vapid_private', p_private) on conflict (name) do nothing;
  return (select value from app_secrets where name = 'vapid_public');
end $$;

revoke all on function collect_notifications(timestamptz), run_scheduler(timestamptz), pending_pushes(int),
  record_push_results(uuid[], jsonb, uuid[]), init_push_keys(text, text) from public, anon, authenticated;
grant execute on function my_tasks(uuid), low_stock_status(uuid), get_vapid_public_key(), register_web_push(uuid, jsonb, text),
  unregister_web_push(text), request_test_push(uuid) to authenticated;
grant all on app_secrets, notification_log to service_role;
grant execute on all functions in schema medicine to service_role;
-- Thêm cột mới vào bảng có sẵn: chính sách đọc cũ (dev_read) vẫn áp dụng.
