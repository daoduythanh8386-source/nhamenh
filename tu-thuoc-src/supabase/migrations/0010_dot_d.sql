-- TỦ THUỐC – Đợt D: báo cáo, nhật ký dễ đọc, sao lưu hằng tuần, siết địa chỉ nhận thông báo.
-- Chỉ thêm bảng/hàm mới và thay hàm; không xoá, không sửa dữ liệu đang có. Chạy lại an toàn.
set search_path = medicine, public;

-- ---------- Chỉ nhận địa chỉ của các dịch vụ thông báo chính thức (tránh bị lợi dụng gọi tới địa chỉ lạ) ----------
create or replace function is_push_endpoint(p text) returns boolean language sql immutable as $$
  select p ~ '^https://(fcm\.googleapis\.com|android\.googleapis\.com|[a-z0-9.-]+\.push\.apple\.com|updates\.push\.services\.mozilla\.com|[a-z0-9.-]+\.notify\.windows\.com)/'
$$;

create or replace function register_web_push(p_household uuid, p_subscription jsonb, p_user_agent text default null)
returns uuid language plpgsql security definer set search_path = medicine, public as $$
declare mid uuid := me(p_household); ep text := p_subscription->>'endpoint'; did uuid;
begin
  perform require(mid is not null, 'forbidden');
  perform require(is_push_endpoint(ep) and p_subscription->'keys'->>'p256dh' is not null and p_subscription->'keys'->>'auth' is not null,
                  'invalid_subscription');
  delete from notification_devices where platform = 'web' and push_token = ep and member_id <> mid;
  insert into notification_devices (household_id, member_id, platform, push_token, subscription, user_agent, notifications_ok, last_seen_at)
  values (p_household, mid, 'web', ep, p_subscription, left(p_user_agent, 300), true, now())
  on conflict (platform, push_token) do update set subscription = excluded.subscription, user_agent = excluded.user_agent,
    notifications_ok = true, last_seen_at = now()
  returning id into did;
  return did;
end $$;

-- Bộ gửi chỉ lấy máy có địa chỉ hợp lệ (phòng khi có bản ghi cũ).
create or replace function pending_pushes(p_limit int default 200)
returns table (log_id uuid, device_id uuid, subscription jsonb, title text, body text, url text, kind text)
language sql stable security definer set search_path = medicine, public as $$
  select l.id, d.id, d.subscription, l.title, l.body, l.url, l.kind
  from notification_log l join notification_devices d on d.member_id = l.member_id and d.platform = 'web' and d.subscription is not null
  where l.sent_at is null and l.attempts < 5 and l.created_at > now() - interval '1 day' and is_push_endpoint(d.push_token)
  order by l.created_at limit p_limit
$$;

-- ---------- Báo cáo tuân thủ: theo người và thuốc, trong khoảng ngày ----------
create or replace function adherence_report(p_household uuid, p_from date, p_to date)
returns table (member_id uuid, member_name text, medicine_id uuid, medicine_name text, base_unit text,
               planned int, done int, adjusted int, skipped int, missed int, waiting int, qty_used numeric)
language sql stable security definer set search_path = medicine, public as $$
  select e.member_id, mb.display_name, r.medicine_id, md.name, md.base_unit,
         count(*)::int,
         count(*) filter (where e.status in ('taken','given'))::int,
         count(*) filter (where e.status = 'adjusted')::int,
         count(*) filter (where e.status = 'skipped')::int,
         -- Bỏ lỡ: đã qua ngày mà chưa ghi nhận. Hôm nay chưa ghi thì tính "đang chờ", không tính bỏ lỡ.
         count(*) filter (where e.status = 'pending' and e.scheduled_date < (now() at time zone h.timezone)::date)::int,
         count(*) filter (where e.status = 'pending' and e.scheduled_date >= (now() at time zone h.timezone)::date)::int,
         coalesce(sum(l.qty), 0)
  from dose_events e
  join households h on h.id = e.household_id
  join regimen_slots s on s.id = e.regimen_slot_id join regimens r on r.id = s.regimen_id
  join medicines md on md.id = r.medicine_id join members mb on mb.id = e.member_id
  left join dose_logs l on l.dose_event_id = e.id
  where e.household_id = p_household and e.status <> 'cancelled'
    and e.scheduled_date between p_from and least(p_to, (now() at time zone h.timezone)::date)
    and p_to - p_from <= 366 and can_member(e.member_id, 'view')
  group by e.member_id, mb.display_name, r.medicine_id, md.name, md.base_unit
  order by mb.display_name, md.name
$$;

-- ---------- Báo cáo chi tiêu và tiêu thụ theo tháng (chỉ các kho mình xem được) ----------
create or replace function spending_report(p_household uuid, p_from date, p_to date)
returns table (month text, medicine_id uuid, medicine_name text, base_unit text,
               bought_qty numeric, spent numeric, used_qty numeric, disposed_qty numeric)
language sql stable security definer set search_path = medicine, public as $$
  with mv as (
    select to_char(m.created_at at time zone h.timezone, 'YYYY-MM') mon, b.medicine_id,
           sum(-m.qty) filter (where m.kind = 'consume') used, sum(-m.qty) filter (where m.kind = 'dispose') disp
    from stock_movements m join batches b on b.id = m.batch_id join households h on h.id = m.household_id
    where m.household_id = p_household and can_cabinet(b.cabinet_id, 'view')
      and (m.created_at at time zone h.timezone)::date between p_from and p_to
    group by 1, 2
  ), pu as (
    select to_char(p.purchased_on, 'YYYY-MM') mon, b.medicine_id, sum(p.quantity) qty, sum(p.total_price) spent
    from purchases p join batches b on b.id = p.batch_id
    where p.household_id = p_household and can_cabinet(b.cabinet_id, 'view') and p.purchased_on between p_from and p_to
    group by 1, 2
  )
  select coalesce(pu.mon, mv.mon), md.id, md.name, md.base_unit,
         coalesce(pu.qty, 0), coalesce(pu.spent, 0), coalesce(mv.used, 0), coalesce(mv.disp, 0)
  from pu full join mv on mv.mon = pu.mon and mv.medicine_id = pu.medicine_id
  join medicines md on md.id = coalesce(pu.medicine_id, mv.medicine_id)
  where is_member_of(p_household) and p_to - p_from <= 366
  order by 1 desc, md.name
$$;

-- ---------- Nhật ký dễ đọc (chỉ quản trị viên) ----------
create or replace function audit_feed(p_household uuid, p_before bigint default null, p_limit int default 50)
returns table (id bigint, at timestamptz, actor_name text, table_name text, op text, summary text)
language sql stable security definer set search_path = medicine, public as $$
  select a.id, a.at,
         coalesce((select m.display_name from members m where m.household_id = p_household and m.user_id = a.actor_user), case when a.actor_user is null then 'Hệ thống' else 'Tài khoản khác' end),
         a.table_name, a.op,
         case a.table_name
           when 'medicines' then coalesce(a.after, a.before)->>'name'
           when 'cabinets' then coalesce(a.after, a.before)->>'name'
           when 'members' then coalesce(a.after, a.before)->>'display_name'
             || case when a.op = 'UPDATE' and a.before->>'role' is distinct from a.after->>'role' then ' · vai trò: ' || (a.after->>'role') else '' end
             || case when a.op = 'UPDATE' and a.before->>'active' is distinct from a.after->>'active' then case when (a.after->>'active')::boolean then ' · mở khoá' else ' · khoá' end else '' end
           when 'stock_movements' then (a.after->>'kind') || ' ' || trim_scale((a.after->>'qty')::numeric)::text
             || coalesce(' · ' || (select md.name from batches b join medicines md on md.id = b.medicine_id where b.id = (a.after->>'batch_id')::uuid), '')
             || coalesce(' · lý do: ' || (a.after->>'reason'), '')
           when 'dose_logs' then (a.after->>'status') || ' ' || trim_scale((a.after->>'qty')::numeric)::text
             || coalesce(' · ' || (select md.name from medicines md where md.id = (a.after->>'medicine_id')::uuid), '')
             || coalesce(' · cho ' || (select m.display_name from members m where m.id = (a.after->>'member_id')::uuid), '')
           when 'regimens' then coalesce((select md.name from medicines md where md.id = (coalesce(a.after, a.before)->>'medicine_id')::uuid), '')
             || coalesce(' · ' || (select m.display_name from members m where m.id = (coalesce(a.after, a.before)->>'member_id')::uuid), '')
             || ' · ' || (coalesce(a.after, a.before)->>'status')
           when 'tasks' then (coalesce(a.after, a.before)->>'status')
             || coalesce(' · giao cho ' || (select m.display_name from members m where m.id = (coalesce(a.after, a.before)->>'assignee_member_id')::uuid), '')
           when 'member_permissions' then coalesce(a.after, a.before)->>'level'
             || coalesce(' · cho ' || (select m.display_name from members m where m.id = (coalesce(a.after, a.before)->>'grantee_member_id')::uuid), '')
           when 'health_profiles' then 'hồ sơ sức khoẻ của ' || coalesce((select m.display_name from members m where m.id = (coalesce(a.after, a.before)->>'member_id')::uuid), '')
           else null end
  from audit_log a
  where a.household_id = p_household and is_admin(p_household)
    and (p_before is null or a.id < p_before)
  order by a.id desc
  limit least(greatest(p_limit, 1), 200)
$$;

-- ---------- Sao lưu ----------
-- Bản chụp hằng tuần lưu ngay trong CSDL (giữ 8 bản gần nhất): giúp khôi phục khi lỡ tay sửa/xoá trong app.
-- KHÔNG thay được việc tải bản sao lưu về máy: nếu mất cả project Supabase thì bản chụp này cũng mất.
create table if not exists backup_files (
  backup_id uuid primary key references backups(id),
  content   jsonb not null
);
alter table backup_files enable row level security;
alter table backup_files force row level security;
revoke all on backup_files from public, anon, authenticated;
grant all on backup_files to service_role;

-- Ghi lại mỗi lần quản trị viên tải bản sao lưu về máy, để nhắc khi quá 7 ngày chưa tải.
create or replace function download_backup(p_household uuid) returns jsonb
language plpgsql security definer set search_path = medicine, public as $$
declare j jsonb;
begin
  perform require(is_admin(p_household), 'forbidden');
  j := export_household(p_household);
  insert into backups (household_id, kind, storage_path, created_by) values (p_household, 'manual', 'tải về máy', me(p_household));
  return j;
end $$;

create or replace function backup_status(p_household uuid)
returns table (last_download timestamptz, last_auto timestamptz, auto_count int)
language sql stable security definer set search_path = medicine, public as $$
  select (select max(created_at) from backups where household_id = p_household and kind = 'manual'),
         (select max(created_at) from backups where household_id = p_household and kind = 'auto'),
         (select count(*)::int from backups b join backup_files f on f.backup_id = b.id where b.household_id = p_household)
  where is_admin(p_household)
$$;

create or replace function list_auto_backups(p_household uuid)
returns table (id uuid, created_at timestamptz, bytes int)
language sql stable security definer set search_path = medicine, public as $$
  select b.id, b.created_at, octet_length(f.content::text)
  from backups b join backup_files f on f.backup_id = b.id
  where b.household_id = p_household and is_admin(p_household)
  order by b.created_at desc
$$;

create or replace function get_auto_backup(p_backup uuid) returns jsonb
language sql stable security definer set search_path = medicine, public as $$
  select f.content from backups b join backup_files f on f.backup_id = b.id
  where b.id = p_backup and is_admin(b.household_id)
$$;

-- Bộ lập lịch: mỗi tuần một bản cho mỗi gia đình (vào đêm Chủ nhật theo giờ gia đình), giữ 8 bản.
create or replace function run_weekly_backups(p_now timestamptz default now()) returns int
language plpgsql security definer set search_path = medicine, public as $$
declare h households; bid uuid; n int := 0; j jsonb; local_ts timestamp;
begin
  for h in select * from households loop
    local_ts := p_now at time zone h.timezone;
    continue when extract(isodow from local_ts) <> 7 or local_ts::time < time '02:00';
    continue when exists (select 1 from backups where household_id = h.id and kind = 'auto' and created_at > p_now - interval '6 days');
    -- Bộ lập lịch không có người đăng nhập nên dùng export_tables (không kiểm quyền), chỉ service_role gọi được.
    j := jsonb_build_object('format', 'tu-thuoc-backup-v1', 'exported_at', p_now, 'data', export_tables(h.id));
    insert into backups (household_id, kind, storage_path, created_at) values (h.id, 'auto', 'trong CSDL', p_now) returning id into bid;
    insert into backup_files values (bid, j);
    n := n + 1;
    delete from backup_files f using backups b
    where b.id = f.backup_id and b.household_id = h.id and b.kind = 'auto'
      and b.id not in (select id from backups where household_id = h.id and kind = 'auto' order by created_at desc, id limit 8);
  end loop;
  return n;
end $$;

-- Xuất các bảng của một gia đình (dùng chung cho tải về và sao lưu tự động).
create or replace function export_tables(p_household uuid) returns jsonb
language plpgsql stable security definer set search_path = medicine, public as $$
declare out jsonb := '{}'; t text; j jsonb;
begin
  foreach t in array array['households','members','member_permissions','health_profiles','cabinets','medicines',
                           'unit_conversions','batches','purchases','stock_movements','regimens','regimen_slots',
                           'dose_events','dose_logs','tasks','task_transitions','alert_settings'] loop
    execute format($q$select coalesce(jsonb_agg(to_jsonb(x)), '[]') from medicine.%I x where %s$q$, t,
      case t when 'households' then 'x.id = $1'
             when 'unit_conversions' then 'x.medicine_id in (select id from medicine.medicines where household_id = $1)'
             when 'regimen_slots' then 'x.regimen_id in (select id from medicine.regimens where household_id = $1)'
             when 'task_transitions' then 'x.task_id in (select id from medicine.tasks where household_id = $1)'
             else 'x.household_id = $1' end)
      into strict j using p_household;
    out := out || jsonb_build_object(t, j);
  end loop;
  return out;
end $$;

create or replace function export_household(p_household uuid) returns jsonb
language plpgsql stable security definer set search_path = medicine, public as $$
begin
  perform require(is_admin(p_household), 'forbidden');
  return jsonb_build_object('format', 'tu-thuoc-backup-v1', 'exported_at', now(), 'data', export_tables(p_household));
end $$;

-- Bộ lập lịch: thêm bước sao lưu hằng tuần.
create or replace function run_scheduler(p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = medicine, public as $$
declare h households; g int := 0; k int; o int; c int; b int;
begin
  o := mark_overdue_tasks(p_now);
  for h in select * from households loop
    k := generate_dose_events(h.id, (p_now at time zone h.timezone)::date, (p_now at time zone h.timezone)::date + 2);
    g := g + k;
  end loop;
  c := collect_notifications(p_now);
  b := run_weekly_backups(p_now);
  return jsonb_build_object('overdue', o, 'generated', g, 'collected', c, 'backups', b);
end $$;


-- ---------- Khôi phục từ bản sao lưu ----------
-- Nguyên tắc: CHỈ THÊM những dòng đang thiếu, không sửa, không xoá dòng nào đang có.
-- Dùng được cho: (1) chính gia đình đó, (2) một gia đình mới tạo chưa có thuốc nào (ví dụ sau khi phải tạo lại project).
-- p_apply = false: chỉ đếm xem sẽ thêm bao nhiêu dòng mỗi bảng (xem trước), không ghi gì.
create or replace function restore_household(p_household uuid, p_backup jsonb, p_apply boolean default false)
returns jsonb language plpgsql security definer set search_path = medicine, public as $$
declare
  src uuid; d jsonb := p_backup->'data'; t text; n int; res jsonb := '{}'; total int := 0; bad int;
  same boolean; mid uuid := me(p_household); r record; pk text; cols text;
  tabs text[] := array['members','member_permissions','health_profiles','cabinets','medicines','unit_conversions','batches',
                       'purchases','stock_movements','regimens','regimen_slots','dose_events','dose_logs','tasks',
                       'task_transitions','alert_settings'];
begin
  perform require(is_admin(p_household), 'forbidden');
  perform require(p_backup->>'format' = 'tu-thuoc-backup-v1' and jsonb_typeof(d) = 'object', 'invalid_backup');
  src := (d->'households'->0->>'id')::uuid;
  perform require(src is not null, 'invalid_backup');
  same := src = p_household;
  perform require(same or not exists (select 1 from medicines where household_id = p_household), 'restore_target_not_empty');

  create temp table if not exists _rs (tbl text, row jsonb) on commit drop;
  truncate _rs;
  foreach t in array tabs loop
    insert into _rs select t, x from jsonb_array_elements(coalesce(d->t, '[]')) x;
  end loop;
  -- Mọi dòng có household_id phải thuộc đúng gia đình trong bản sao lưu.
  perform require(not exists (select 1 from _rs where row ? 'household_id' and (row->>'household_id')::uuid <> src), 'invalid_backup');
  update _rs set row = row || jsonb_build_object('household_id', p_household) where row ? 'household_id';
  -- Thành viên khôi phục chỉ giữ tài khoản nếu người đó hiện vẫn trong gia đình và chưa gắn với hồ sơ khác.
  update _rs set row = row || jsonb_build_object(
      'user_id', case when exists (select 1 from public.users u where u.id = (row->>'user_id')::uuid and u.family_id = p_household)
                       and not exists (select 1 from members m where m.household_id = p_household and m.user_id = (row->>'user_id')::uuid)
                      then row->'user_id' end,
      'family_member_id', case when exists (select 1 from public.family_members f where f.family_id = p_household and f.id = row->>'family_member_id')
                       and not exists (select 1 from members m where m.household_id = p_household and m.family_member_id = row->>'family_member_id')
                      then row->'family_member_id' end)
  where tbl = 'members';
  update _rs set row = row || '{"role":"member"}' where tbl = 'members' and row->'user_id' = 'null';

  -- Bảng con không có household_id: cha phải thuộc gia đình này (đang có, hoặc nằm trong chính bản sao lưu).
  perform require(not exists (select 1 from _rs c where c.tbl = 'unit_conversions'
      and not exists (select 1 from medicines m where m.id = (c.row->>'medicine_id')::uuid and m.household_id = p_household)
      and not exists (select 1 from _rs p where p.tbl = 'medicines' and p.row->>'id' = c.row->>'medicine_id'
                      and not exists (select 1 from medicines m2 where m2.id = (p.row->>'id')::uuid and m2.household_id <> p_household))), 'invalid_backup');
  perform require(not exists (select 1 from _rs c where c.tbl = 'regimen_slots'
      and not exists (select 1 from regimens m where m.id = (c.row->>'regimen_id')::uuid and m.household_id = p_household)
      and not exists (select 1 from _rs p where p.tbl = 'regimens' and p.row->>'id' = c.row->>'regimen_id'
                      and not exists (select 1 from regimens m2 where m2.id = (p.row->>'id')::uuid and m2.household_id <> p_household))), 'invalid_backup');
  perform require(not exists (select 1 from _rs c where c.tbl = 'task_transitions'
      and not exists (select 1 from tasks m where m.id = (c.row->>'task_id')::uuid and m.household_id = p_household)
      and not exists (select 1 from _rs p where p.tbl = 'tasks' and p.row->>'id' = c.row->>'task_id'
                      and not exists (select 1 from tasks m2 where m2.id = (p.row->>'id')::uuid and m2.household_id <> p_household))), 'invalid_backup');

  foreach t in array tabs loop
    select string_agg(format('x.%1$I = c.%1$I', a.attname), ' and ') into pk
    from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any(i.indkey)
    where i.indrelid = ('medicine.' || t)::regclass and i.indisprimary;
    execute format($q$
      with cand as (select (jsonb_populate_record(null::medicine.%1$I, row)).* from _rs where tbl = %1$L)
      select count(*) from cand c where not exists (select 1 from medicine.%1$I x where %2$s)$q$, t, pk) into n;
    if p_apply and n > 0 then
      select string_agg(quote_ident(attname), ', ' order by attnum) into cols from pg_attribute
      where attrelid = ('medicine.' || t)::regclass and attnum > 0 and not attisdropped and attgenerated = '';
      execute format($q$
        insert into medicine.%1$I (%2$s) select %2$s from (select (jsonb_populate_record(null::medicine.%1$I, row)).* from _rs where tbl = %1$L) z
        on conflict do nothing$q$, t, cols);
      get diagnostics n = row_count;
    end if;
    res := res || jsonb_build_object(t, n); total := total + n;
  end loop;

  if p_apply then
    -- Kiểm tra không có dòng nào trỏ sang dữ liệu của gia đình khác (chặn file bị sửa tay).
    for r in
      select c.conrelid::regclass::text tb, a.attname col, c.confrelid::regclass::text rt
      from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
      where c.contype = 'f' and c.connamespace = 'medicine'::regnamespace and array_length(c.conkey, 1) = 1
        and exists (select 1 from pg_attribute where attrelid = c.confrelid and attname = 'household_id' and not attisdropped)
    loop
      if exists (select 1 from pg_attribute where attrelid = r.tb::regclass and attname = 'household_id' and not attisdropped) then
        execute format('select count(*) from %s x join %s y on y.id = x.%I where x.household_id = $1 and y.household_id <> $1', r.tb, r.rt, r.col)
          into bad using p_household;
      else
        bad := 0;
      end if;
      perform require(bad = 0, 'invalid_backup');
    end loop;
    insert into backups (household_id, kind, storage_path, created_by)
    values (p_household, 'manual', 'khôi phục: thêm ' || total || ' dòng', mid);
  end if;
  return jsonb_build_object('added', res, 'total', total, 'applied', p_apply, 'same_household', same,
                            'exported_at', p_backup->>'exported_at');
end $$;

revoke all on function run_weekly_backups(timestamptz), export_tables(uuid), run_scheduler(timestamptz), pending_pushes(int)
  from public, anon, authenticated;
grant execute on function adherence_report(uuid, date, date), spending_report(uuid, date, date), audit_feed(uuid, bigint, int),
  download_backup(uuid), backup_status(uuid), restore_household(uuid, jsonb, boolean), list_auto_backups(uuid), get_auto_backup(uuid), register_web_push(uuid, jsonb, text),
  is_push_endpoint(text) to authenticated;
grant execute on all functions in schema medicine to service_role;
