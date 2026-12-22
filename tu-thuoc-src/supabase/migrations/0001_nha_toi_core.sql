-- NHÀ TÔI – Schema Supabase cho các chức năng CŨ của app (gia phả, công việc, lịch học, tài chính...)
-- Dựng lại từ bản build assets/app-69bcf6160c.js (repo nhamenh, commit 940e7dd), vì repo không có mã nguồn.
-- Căn cứ trong bản build:
--   * bảng ánh xạ Rc (tên bảng) và d2 (danh sách cột từng bảng) – app chỉ gửi đúng các cột này;
--   * app gọi: users?id=eq.<uid>&select=family_id, rpc/create_family {family_name}, families?id=eq...,
--     <bảng>?family_id=eq..., user_settings (user_id, settings), upsert với Prefer: resolution=merge-duplicates,
--     DELETE family_members trả về rỗng => app báo "chỉ chủ/quản trị gia đình được xoá",
--     PATCH families trả về rỗng => app báo "chỉ chủ/quản trị được đổi tên".
--   * id do app tự sinh dạng chữ, ví dụ "m_lx2k9_ab12cd34"; dữ liệu mẫu dùng "m1", "tk1"... nên id là TEXT
--     và khoá chính là (family_id, id) để dữ liệu nhập từ nhiều máy không đụng nhau.
--   * ngày/giờ lưu dạng TEXT (app gửi "2026-12-09", "07:30", có thể gửi chuỗi rỗng từ ô nhập trống);
--     nếu dùng kiểu date/time, Postgres sẽ trả "07:30:00" hoặc từ chối "", làm lệch hoặc mất dữ liệu.
--   * created_at, read_at: app gửi chuỗi ISO => timestamptz.
-- Bổ sung so với bản build (bản build không có cách mời người vào chung gia đình):
--   * cột users.role (owner/admin/member) và bảng family_invites + trigger: ai đăng ký bằng email đã được mời
--     sẽ vào thẳng gia đình đó, không bị create_family tạo gia đình mới.

set search_path = public;
create extension if not exists pgcrypto;

create table if not exists families (
  id         uuid primary key default gen_random_uuid(),
  name       text not null default 'Gia đình',
  created_at timestamptz not null default now()
);

create table if not exists users (
  id         uuid primary key references auth.users(id) on delete cascade,
  family_id  uuid references families(id) on delete set null,
  email      text,
  role       text not null default 'member' check (role in ('owner','admin','member')),
  created_at timestamptz not null default now()
);
create index if not exists users_family_idx on users(family_id);

create table if not exists user_settings (
  user_id  uuid primary key references auth.users(id) on delete cascade,
  settings jsonb not null default '{}'::jsonb
);

create table if not exists family_invites (
  family_id  uuid not null references families(id) on delete cascade,
  email      text not null,
  role       text not null default 'member' check (role in ('admin','member')),
  invited_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  used_at    timestamptz,
  primary key (family_id, email),
  check (email = lower(trim(email)))
);
create unique index if not exists family_invites_open_email on family_invites(email) where used_at is null;

-- ---------- 15 bảng dữ liệu, cột đúng theo d2 trong bản build ----------
create table if not exists announcements (
  id text not null, family_id uuid not null references families(id) on delete cascade,
  kind text, title text, body text, pinned boolean, image text, created_at timestamptz default now(),
  advertiser text, offer text, distance_km numeric, phone text, sample boolean,
  primary key (family_id, id));
create table if not exists budgets (
  id text not null, family_id uuid not null references families(id) on delete cascade,
  category_id text, limit_amount numeric,
  primary key (family_id, id));
create table if not exists class_schedules (
  id text not null, family_id uuid not null references families(id) on delete cascade,
  student_id text, subject_id text, weekday int, start_time text, end_time text, room text, teacher text,
  primary key (family_id, id));
create table if not exists exams (
  id text not null, family_id uuid not null references families(id) on delete cascade,
  student_id text, subject_id text, title text, date text, time text, topic text,
  primary key (family_id, id));
create table if not exists family_events (
  id text not null, family_id uuid not null references families(id) on delete cascade,
  title text, type text, date text, time text, lunar boolean, yearly boolean, note text, remind_days_before int,
  primary key (family_id, id));
create table if not exists family_funds (
  id text not null, family_id uuid not null references families(id) on delete cascade,
  name text, target numeric, description text,
  primary key (family_id, id));
create table if not exists family_members (
  id text not null, family_id uuid not null references families(id) on delete cascade,
  full_name text, gender text, birth_date text, death_date text, hometown text, occupation text,
  phone text, email text, branch text, avatar text, notes text, role text,
  primary key (family_id, id));
create table if not exists family_relationships (
  id text not null, family_id uuid not null references families(id) on delete cascade,
  from_id text, to_id text, type text,
  primary key (family_id, id));
create table if not exists finance_categories (
  id text not null, family_id uuid not null references families(id) on delete cascade,
  name text, kind text, color text,
  primary key (family_id, id));
create table if not exists notifications (
  id text not null, family_id uuid not null references families(id) on delete cascade,
  title text, body text, kind text, link text, created_at timestamptz default now(), read_at timestamptz,
  primary key (family_id, id));
create table if not exists students (
  id text not null, family_id uuid not null references families(id) on delete cascade,
  member_id text, class_name text, school text, grade text,
  primary key (family_id, id));
create table if not exists study_results (
  id text not null, family_id uuid not null references families(id) on delete cascade,
  student_id text, subject_id text, term text, type text, score numeric, date text, note text,
  primary key (family_id, id));
create table if not exists subjects (
  id text not null, family_id uuid not null references families(id) on delete cascade,
  name text, color text,
  primary key (family_id, id));
create table if not exists tasks (
  id text not null, family_id uuid not null references families(id) on delete cascade,
  title text, description text, assignee_id text, due_date text, due_time text, priority text,
  status text, progress int, created_at timestamptz default now(),
  primary key (family_id, id));
create table if not exists transactions (
  id text not null, family_id uuid not null references families(id) on delete cascade,
  kind text, amount numeric, category_id text, member_id text, fund_id text, date text, note text,
  primary key (family_id, id));

-- ---------- Hàm hỗ trợ ----------
create or replace function my_family() returns uuid
language sql stable security definer set search_path = public as $$
  select family_id from users where id = auth.uid()
$$;

create or replace function my_family_role() returns text
language sql stable security definer set search_path = public as $$
  select role from users where id = auth.uid()
$$;

-- Nhận lời mời nếu có; trả về family_id hoặc null.
create or replace function accept_invite_for(p_user uuid, p_email text) returns uuid
language plpgsql security definer set search_path = public as $$
declare inv family_invites;
begin
  select * into inv from family_invites
   where email = lower(trim(p_email)) and used_at is null
   for update;
  if not found then return null; end if;
  insert into users (id, family_id, email, role) values (p_user, inv.family_id, lower(trim(p_email)), inv.role)
  on conflict (id) do update set family_id = excluded.family_id, role = excluded.role
    where users.family_id is null;
  update family_invites set used_at = now() where family_id = inv.family_id and email = inv.email;
  return inv.family_id;
end $$;

-- App gọi khi người dùng chưa có family_id. Không bao giờ chuyển người đã có gia đình sang gia đình khác.
create or replace function create_family(family_name text default 'Gia đình của tôi') returns uuid
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); fid uuid; em text;
begin
  if uid is null then raise exception 'not_authenticated'; end if;
  select family_id into fid from users where id = uid;
  if fid is not null then return fid; end if;
  select email into em from auth.users where id = uid;
  fid := accept_invite_for(uid, em);
  if fid is not null then return fid; end if;
  insert into families (name) values (coalesce(nullif(trim(family_name), ''), 'Gia đình của tôi')) returning id into fid;
  insert into users (id, family_id, email, role) values (uid, fid, lower(em), 'owner')
  on conflict (id) do update set family_id = excluded.family_id, role = 'owner';
  return fid;
end $$;

-- Chủ/quản trị mời người vào gia đình bằng email (gọi từ màn hình quản trị của Tủ thuốc hoặc SQL editor).
create or replace function invite_member(p_email text, p_role text default 'member') returns void
language plpgsql security definer set search_path = public as $$
declare fid uuid := my_family(); e text := lower(trim(p_email)); existing uuid;
begin
  if fid is null or my_family_role() not in ('owner','admin') then raise exception 'forbidden'; end if;
  if e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'invalid_email'; end if;
  if p_role not in ('admin','member') then raise exception 'invalid_role'; end if;
  select u.family_id into existing from users u join auth.users a on a.id = u.id where lower(a.email) = e;
  if existing is not null then raise exception 'already_in_a_family'; end if;
  insert into family_invites (family_id, email, role, invited_by) values (fid, e, p_role, auth.uid())
  on conflict (family_id, email) do update set role = excluded.role, used_at = null, invited_by = excluded.invited_by;
end $$;

-- Khi có tài khoản mới: nếu email đã được mời thì cho vào gia đình ngay.
create or replace function on_auth_user_created() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform accept_invite_for(new.id, new.email);
  return new;
end $$;
drop trigger if exists nha_toi_on_auth_user_created on auth.users;
create trigger nha_toi_on_auth_user_created after insert on auth.users
  for each row execute function on_auth_user_created();

-- ---------- RLS ----------
alter table families enable row level security;
alter table users enable row level security;
alter table user_settings enable row level security;
alter table family_invites enable row level security;

drop policy if exists fam_read on families;
create policy fam_read on families for select to authenticated using (id = my_family());
drop policy if exists fam_rename on families;
create policy fam_rename on families for update to authenticated
  using (id = my_family() and my_family_role() in ('owner','admin'))
  with check (id = my_family());

drop policy if exists users_read on users;
create policy users_read on users for select to authenticated
  using (id = auth.uid() or family_id = my_family());

drop policy if exists settings_own on user_settings;
create policy settings_own on user_settings for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists invites_admin_read on family_invites;
create policy invites_admin_read on family_invites for select to authenticated
  using (family_id = my_family() and my_family_role() in ('owner','admin'));
drop policy if exists invites_admin_delete on family_invites;
create policy invites_admin_delete on family_invites for delete to authenticated
  using (family_id = my_family() and my_family_role() in ('owner','admin'));

do $$
declare t text;
begin
  foreach t in array array['announcements','budgets','class_schedules','exams','family_events','family_funds',
    'family_members','family_relationships','finance_categories','notifications','students','study_results',
    'subjects','tasks','transactions'] loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists fam_select on %I', t);
    execute format('create policy fam_select on %I for select to authenticated using (family_id = my_family())', t);
    execute format('drop policy if exists fam_insert on %I', t);
    execute format('create policy fam_insert on %I for insert to authenticated with check (family_id = my_family())', t);
    execute format('drop policy if exists fam_update on %I', t);
    execute format('create policy fam_update on %I for update to authenticated using (family_id = my_family()) with check (family_id = my_family())', t);
    execute format('drop policy if exists fam_delete on %I', t);
    if t = 'family_members' then
      execute format('create policy fam_delete on %I for delete to authenticated using (family_id = my_family() and my_family_role() in (''owner'',''admin''))', t);
    else
      execute format('create policy fam_delete on %I for delete to authenticated using (family_id = my_family())', t);
    end if;
    execute format('grant select, insert, update, delete on %I to authenticated', t);
    execute format('revoke all on %I from anon', t);
  end loop;
end $$;

grant select, update on families to authenticated;
grant select on users to authenticated;
grant select, insert, update, delete on user_settings to authenticated;
grant select, delete on family_invites to authenticated;
revoke all on families, users, user_settings, family_invites from anon;
revoke execute on function accept_invite_for(uuid, text) from public, anon, authenticated;
revoke execute on function on_auth_user_created() from public, anon, authenticated;
revoke execute on function create_family(text) from public, anon;
revoke execute on function invite_member(text, text) from public, anon;
grant execute on function create_family(text), invite_member(text, text), my_family(), my_family_role() to authenticated;
