-- TỦ THUỐC + NHÀ TÔI: toàn bộ SQL, chạy MỘT LẦN trong Supabase > SQL Editor của project mới.
-- Tạo tự động từ supabase/migrations/*.sql bằng: node scripts/gop-sql.mjs. Không sửa tay file này.
-- Gồm 16 tệp: 0001_nha_toi_core.sql … 0016_tro_ly_ai.sql. Chỉ chạy trên project MỚI; project đang dùng thì chạy các tệp cập nhật theo từng đợt.
-- ===== 0001_nha_toi_core.sql =====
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
-- ===== 0002_medicine_schema.sql =====
-- TỦ THUỐC GIA ĐÌNH – Schema (Giai đoạn 2, bản thiết kế)
-- Mọi bảng nằm trong schema riêng "medicine", không sửa bảng cũ của app.
-- Số lượng luôn lưu theo ĐƠN VỊ CƠ SỞ của thuốc (viên, ml, giọt...), kiểu numeric(12,3)
-- để hỗ trợ liều lẻ (0,5 viên; 2,5 ml).
-- Nối với app Nhà Tôi (xem 00a_nha_toi_core.sql): mỗi households là phần cài đặt Tủ thuốc của MỘT
-- public.families (cùng id). members.user_id phải là tài khoản thuộc đúng gia đình đó (public.users),
-- members.family_member_id (tuỳ chọn) trỏ tới hồ sơ gia phả public.family_members cùng gia đình.
create schema if not exists medicine;
set search_path = medicine, public;
-- ---------- Gia đình, thành viên, quyền ----------
create table households (
  id               uuid primary key references public.families(id) on delete cascade,
  name             text not null,
  timezone         text not null default 'Asia/Ho_Chi_Minh',
  low_stock_days   int  not null default 3 check (low_stock_days between 1 and 30),
  alert_times      time[] not null default array['08:00','12:00','20:00']::time[],
  expiry_warn_days int  not null default 30 check (expiry_warn_days between 1 and 365),
  created_at       timestamptz not null default now()
);
create table members (
  id            uuid primary key default gen_random_uuid(),
  household_id  uuid not null references households(id),
  user_id       uuid references auth.users(id),          -- null = hồ sơ không có tài khoản (trẻ nhỏ, ông bà)
  display_name  text not null,
  avatar_path   text,
  birth_date    date,
  notes         text,
  role          text not null default 'member' check (role in ('admin','member')),
  active        boolean not null default true,
  family_member_id text,                                   -- id hồ sơ trong public.family_members (gia phả)
  created_at    timestamptz not null default now(),
  unique (household_id, user_id),
  unique (household_id, family_member_id)
);
-- Kiểm tra members khớp với gia đình bên app Nhà Tôi.
create or replace function check_member_family() returns trigger
language plpgsql security definer set search_path = medicine, public as $$
begin
  if new.user_id is not null and not exists
     (select 1 from public.users u where u.id = new.user_id and u.family_id = new.household_id) then
    raise exception 'user_not_in_family';
  end if;
  if new.family_member_id is not null and not exists
     (select 1 from public.family_members f where f.family_id = new.household_id and f.id = new.family_member_id) then
    raise exception 'family_member_not_found';
  end if;
  return new;
end $$;
create trigger members_check_family before insert or update of user_id, family_member_id, household_id
  on members for each row execute function check_member_family();
-- Quyền theo từng người. Một dòng = người được cấp (grantee) có quyền gì trên
-- MỘT đối tượng: một thành viên khác (subject_member_id) HOẶC một kho (cabinet_id).
-- Mặc định không có dòng nào = không xem được dữ liệu của người khác.
create table member_permissions (
  id                 uuid primary key default gen_random_uuid(),
  household_id       uuid not null references households(id),
  grantee_member_id  uuid not null references members(id),
  subject_member_id  uuid references members(id),
  cabinet_id         uuid,   -- FK thêm sau khi có bảng cabinets
  level              text not null check (level in ('view','log','manage')),
  can_view_health    boolean not null default false,
  created_at         timestamptz not null default now(),
  check ((subject_member_id is null) <> (cabinet_id is null))
);
create table health_profiles (
  member_id          uuid primary key references members(id),
  household_id       uuid not null references households(id),
  allergies          text,   -- chỉ dị ứng ĐÃ XÁC NHẬN
  caution_medicines  text,
  doctor_notes       text,
  emergency_contact  text,
  updated_at         timestamptz not null default now(),
  updated_by         uuid references members(id)
);
-- ---------- Kho và hồ sơ thuốc ----------
create table cabinets (
  id               uuid primary key default gen_random_uuid(),
  household_id     uuid not null references households(id),
  kind             text not null check (kind in ('personal','shared','reserve')),
  owner_member_id  uuid references members(id),
  name             text not null,
  check ((kind = 'personal') = (owner_member_id is not null))
);
alter table member_permissions
  add constraint member_permissions_cabinet_fk foreign key (cabinet_id) references cabinets(id);
create table medicines (
  id                  uuid primary key default gen_random_uuid(),
  household_id        uuid not null references households(id),
  name                text not null,
  active_ingredient   text,
  strength            text,          -- hàm lượng, ví dụ "500 mg"
  dosage_form         text,          -- dạng bào chế
  manufacturer        text,
  label_indications   text,          -- công dụng THEO NHÃN/TÀI LIỆU, không tự suy diễn
  storage_instructions text,
  notes               text,
  base_unit           text not null default 'viên',
  min_step            numeric(12,3) not null default 1 check (min_step > 0),   -- bước nhỏ nhất, ví dụ 0.5 viên
  min_stock           numeric(12,3) check (min_stock >= 0),                  -- ngưỡng cho thuốc dùng khi cần
  low_stock_alert_enabled boolean not null default true,
  created_by          uuid references members(id),
  created_at          timestamptz not null default now(),
  version             int not null default 1
);
create index on medicines (household_id, lower(name));
create index on medicines (household_id, lower(active_ingredient));
-- Quy đổi: 1 "vỉ" = 10 (viên), 1 "hộp" = 30 (viên)...
create table unit_conversions (
  medicine_id uuid not null references medicines(id),
  unit        text not null,
  base_qty    numeric(12,3) not null check (base_qty > 0),
  primary key (medicine_id, unit)
);
create table medicine_photos (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid not null references households(id),
  medicine_id  uuid not null references medicines(id),
  kind         text not null check (kind in ('box','blister','bottle','invoice','other')),
  storage_path text not null,     -- đường dẫn trong bucket riêng tư
  ocr_raw_text text,              -- kết quả OCR thô, chỉ để hỗ trợ nhập liệu
  created_by   uuid references members(id),
  created_at   timestamptz not null default now()
);
-- Lô thuốc. Mỗi lô thuộc đúng MỘT kho; chuyển kho tạo lô con ở kho đích.
create table batches (
  id                         uuid primary key default gen_random_uuid(),
  household_id               uuid not null references households(id),
  medicine_id                uuid not null references medicines(id),
  cabinet_id                 uuid not null references cabinets(id),
  parent_batch_id            uuid references batches(id),   -- lô gốc khi chuyển kho
  lot_no                     text,
  purchased_on               date,
  received_on                date not null default current_date,
  expiry_date                date not null,
  opened_on                  date,
  use_within_days_after_open int check (use_within_days_after_open > 0),
  place                      text,
  created_by                 uuid references members(id),
  created_at                 timestamptz not null default now()
);
create index on batches (medicine_id, cabinet_id);
-- Hạn thực tế = sớm hơn giữa hạn in trên bao bì và hạn sau khi mở nắp.
create or replace function effective_expiry(b batches) returns date
language sql immutable as $$
  select least(b.expiry_date,
               case when b.opened_on is not null and b.use_within_days_after_open is not null
                    then b.opened_on + b.use_within_days_after_open end)
$$;
-- Lịch sử mua: CHỈ THÊM, không sửa, không xóa.
create table purchases (
  id               uuid primary key default gen_random_uuid(),
  household_id     uuid not null references households(id),
  batch_id         uuid not null references batches(id),
  purchased_by     uuid references members(id),
  purchased_on     date not null,
  quantity         numeric(12,3) not null check (quantity > 0),   -- đơn vị cơ sở
  total_price      numeric(14,2) not null check (total_price >= 0),
  unit_price       numeric(14,4) generated always as (total_price / quantity) stored,
  place            text,
  invoice_photo_path text,
  created_at       timestamptz not null default now()
);
-- Sổ cái tồn kho: nguồn sự thật duy nhất. Tồn = SUM(qty).
create table stock_movements (
  id              uuid primary key default gen_random_uuid(),
  household_id    uuid not null references households(id),
  batch_id        uuid not null references batches(id),
  kind            text not null check (kind in ('receive','consume','transfer_out','transfer_in','adjust','dispose')),
  qty             numeric(12,3) not null check (qty <> 0),        -- dương = vào, âm = ra
  reason          text,
  transfer_id     uuid,
  dose_log_id     uuid,
  client_tx_id    uuid not null,
  actor_member_id uuid references members(id),
  created_at      timestamptz not null default now(),
  check (kind not in ('consume','transfer_out','dispose') or qty < 0),
  check (kind not in ('receive','transfer_in') or qty > 0),
  check (kind not in ('adjust','dispose') or reason is not null)
);
create index on stock_movements (batch_id);
create view batch_stock with (security_invoker = true) as
  select b.*, coalesce(sum(m.qty), 0)::numeric(12,3) as available,
         effective_expiry(b) as effective_expiry_date
  from batches b left join stock_movements m on m.batch_id = b.id
  group by b.id;
-- ---------- Đợt dùng, liều, ghi nhận ----------
create table regimens (
  id                    uuid primary key default gen_random_uuid(),
  household_id          uuid not null references households(id),
  member_id             uuid not null references members(id),     -- người dùng thuốc
  medicine_id           uuid not null references medicines(id),
  cabinet_id            uuid not null references cabinets(id),    -- lấy thuốc từ kho nào
  start_date            date not null,
  end_date              date,
  dose_source           text not null check (dose_source in ('prescription','label','doctor_instruction')),
  dose_source_note      text,
  dose_confirmed_by     uuid not null references members(id),     -- BẮT BUỘC: ai xác nhận liều hiện tại
  dose_confirmed_at     timestamptz not null default now(),
  copied_from_regimen_id uuid references regimens(id),
  copy_mode             text check (copy_mode in ('reuse','copy_edit','new')),
  notes                 text,
  status                text not null default 'active' check (status in ('active','ended','cancelled')),
  created_by            uuid references members(id),
  created_at            timestamptz not null default now(),
  check (end_date is null or end_date >= start_date)
);
create table regimen_slots (
  id          uuid primary key default gen_random_uuid(),
  regimen_id  uuid not null references regimens(id),
  label       text not null,                  -- 'Sáng','Trưa','Chiều','Tối' hoặc tùy chỉnh
  at_time     time not null,
  qty         numeric(12,3) not null check (qty > 0),
  weekdays    int[] not null default array[1,2,3,4,5,6,7],   -- ISO: 1 = Thứ 2 ... 7 = Chủ nhật
  check (weekdays <@ array[1,2,3,4,5,6,7] and cardinality(weekdays) > 0)
);
-- Mỗi lần uống dự kiến có một khóa cố định (slot + ngày) => chống ghi trùng giữa nhiều máy.
create table dose_events (
  id              uuid primary key default gen_random_uuid(),
  household_id    uuid not null references households(id),
  regimen_slot_id uuid not null references regimen_slots(id),
  member_id       uuid not null references members(id),
  scheduled_date  date not null,
  scheduled_at    timestamptz not null,
  planned_qty     numeric(12,3) not null,
  status          text not null default 'pending'
                  check (status in ('pending','taken','given','skipped','adjusted','awaiting_confirmation','cancelled')),
  unique (regimen_slot_id, scheduled_date)
);
create table dose_logs (
  id              uuid primary key default gen_random_uuid(),
  household_id    uuid not null references households(id),
  dose_event_id   uuid references dose_events(id),    -- null = dùng lẻ ngoài lịch (ví dụ kho chung)
  member_id       uuid not null references members(id),   -- người dùng thuốc
  medicine_id     uuid not null references medicines(id),
  cabinet_id      uuid references cabinets(id),
  status          text not null check (status in ('taken','given','skipped','adjusted')),
  qty             numeric(12,3) not null check (qty >= 0),
  reason          text,
  performed_by    uuid not null references members(id),   -- người lấy thuốc / cho uống
  confirmed_by    uuid not null references members(id),   -- người xác nhận
  task_id         uuid,
  client_tx_id    uuid not null unique,
  device_time     timestamptz,
  recorded_at     timestamptz not null default now(),
  check (status <> 'skipped' or qty = 0),
  check (status <> 'adjusted' or reason is not null)
);
-- Một lần uống dự kiến chỉ có MỘT ghi nhận hiệu lực.
create unique index dose_logs_one_per_event on dose_logs (dose_event_id) where dose_event_id is not null;
alter table stock_movements
  add constraint stock_movements_dose_log_fk foreign key (dose_log_id) references dose_logs(id);
-- ---------- Nhiệm vụ ----------
create table tasks (
  id                 uuid primary key default gen_random_uuid(),
  household_id       uuid not null references households(id),
  dose_event_id      uuid not null references dose_events(id),
  patient_member_id  uuid not null references members(id),
  assignee_member_id uuid not null references members(id),
  assigned_by        uuid not null references members(id),
  is_primary         boolean not null default true,
  status             text not null default 'pending'
                     check (status in ('pending','accepted','in_progress','completed','rejected','overdue','cancelled','transferred')),
  transferred_to_task_id uuid references tasks(id),
  due_at             timestamptz not null,
  created_at         timestamptz not null default now(),
  version            int not null default 1
);
-- Một liều chỉ có một người chịu trách nhiệm chính đang hoạt động.
create unique index tasks_one_primary_active on tasks (dose_event_id)
  where is_primary and status in ('pending','accepted','in_progress','overdue');
alter table dose_logs add constraint dose_logs_task_fk foreign key (task_id) references tasks(id);
create table task_transitions (
  id          uuid primary key default gen_random_uuid(),
  task_id     uuid not null references tasks(id),
  from_status text,
  to_status   text not null,
  actor       uuid references members(id),
  reason      text,
  at          timestamptz not null default now()
);
-- ---------- Cảnh báo, thiết bị, đồng bộ ----------
create table alert_settings (
  household_id   uuid not null references households(id),
  medicine_id    uuid not null references medicines(id),
  cabinet_id     uuid not null references cabinets(id),
  snoozed_until  timestamptz,
  disabled       boolean not null default false,
  marked_bought_at timestamptz,
  primary key (medicine_id, cabinet_id)
);
create table notification_devices (
  id            uuid primary key default gen_random_uuid(),
  household_id  uuid not null references households(id),
  member_id     uuid not null references members(id),
  platform      text not null check (platform in ('web','android','ios')),
  push_token    text not null,
  exact_alarm_ok boolean,
  notifications_ok boolean,
  local_schedule_until timestamptz,      -- lịch nhắc cục bộ còn đến khi nào (iOS ~64 thông báo)
  last_seen_at  timestamptz not null default now(),
  unique (platform, push_token)
);
-- Giao dịch từ máy khách: chống gửi lại (idempotency) và ghi xung đột.
create table client_transactions (
  client_tx_id  uuid primary key,
  household_id  uuid not null references households(id),
  kind          text not null,
  actor_member_id uuid references members(id),
  result        jsonb not null,
  created_at    timestamptz not null default now()
);
create table sync_conflicts (
  id            uuid primary key default gen_random_uuid(),
  household_id  uuid not null references households(id),
  client_tx_id  uuid not null,
  kind          text not null,
  payload       jsonb not null,
  existing_ref  uuid,
  status        text not null default 'open' check (status in ('open','resolved')),
  resolved_by   uuid references members(id),
  resolution    text,
  created_at    timestamptz not null default now()
);
-- ---------- Nhật ký hoạt động (chỉ thêm) ----------
create table audit_log (
  id           bigint generated always as identity primary key,
  household_id uuid,
  actor_user   uuid default auth.uid(),
  table_name   text not null,
  op           text not null,
  row_id       uuid,
  before       jsonb,
  after        jsonb,
  at           timestamptz not null default now()
);
create table backups (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid not null references households(id),
  kind         text not null check (kind in ('auto','manual')),
  storage_path text not null,
  created_by   uuid references members(id),
  created_at   timestamptz not null default now()
);
-- ===== 0003_medicine_functions.sql =====
-- TỦ THUỐC GIA ĐÌNH – Hàm nghiệp vụ (Giai đoạn 2, bản thiết kế)
-- Mọi thao tác làm thay đổi tồn kho, ghi nhận, nhiệm vụ ĐỀU đi qua các hàm dưới đây.
-- Mỗi hàm chạy trong MỘT giao dịch, nhận client_tx_id do máy khách tạo để gửi lại an toàn.
set search_path = medicine, public;
-- ---------- Hàm trợ giúp về danh tính và quyền ----------
create or replace function me(p_household uuid) returns uuid
language sql stable security definer set search_path = medicine, public as $$
  select id from members where household_id = p_household and user_id = auth.uid() and active
$$;
create or replace function is_admin(p_household uuid) returns boolean
language sql stable security definer set search_path = medicine, public as $$
  select exists (select 1 from members where household_id = p_household and user_id = auth.uid()
                 and active and role = 'admin')
$$;
create or replace function is_member_of(p_household uuid) returns boolean
language sql stable security definer set search_path = medicine, public as $$
  select me(p_household) is not null
$$;
-- level: 'view' < 'log' < 'manage'
create or replace function level_rank(l text) returns int language sql immutable as $$
  select case l when 'view' then 1 when 'log' then 2 when 'manage' then 3 else 0 end
$$;
-- Quyền trên dữ liệu của một thành viên: chính mình (manage), admin (manage), hoặc được cấp.
create or replace function can_member(p_subject uuid, p_level text) returns boolean
language sql stable security definer set search_path = medicine, public as $$
  select exists (
    select 1 from members s join members caller
      on caller.household_id = s.household_id and caller.user_id = auth.uid() and caller.active
    where s.id = p_subject
      and (caller.id = s.id or caller.role = 'admin'
           or exists (select 1 from member_permissions p
                      where p.grantee_member_id = caller.id and p.subject_member_id = s.id
                        and level_rank(p.level) >= level_rank(p_level))))
$$;
create or replace function can_view_health(p_subject uuid) returns boolean
language sql stable security definer set search_path = medicine, public as $$
  select exists (
    select 1 from members s join members caller
      on caller.household_id = s.household_id and caller.user_id = auth.uid() and caller.active
    where s.id = p_subject
      and (caller.id = s.id or caller.role = 'admin'
           or exists (select 1 from member_permissions p
                      where p.grantee_member_id = caller.id and p.subject_member_id = s.id
                        and p.can_view_health)))
$$;
-- Quyền trên một kho: kho chung/dự phòng = mọi thành viên xem và ghi nhận; quản lý = admin hoặc được cấp.
-- Kho cá nhân = theo quyền trên chủ kho, hoặc quyền cấp riêng cho kho.
create or replace function can_cabinet(p_cabinet uuid, p_level text) returns boolean
language sql stable security definer set search_path = medicine, public as $$
  select exists (
    select 1 from cabinets c join members caller
      on caller.household_id = c.household_id and caller.user_id = auth.uid() and caller.active
    where c.id = p_cabinet
      and (caller.role = 'admin'
           or (c.kind in ('shared','reserve') and level_rank(p_level) <= 2)
           or (c.kind = 'personal' and can_member(c.owner_member_id, p_level))
           or exists (select 1 from member_permissions p
                      where p.grantee_member_id = caller.id and p.cabinet_id = c.id
                        and level_rank(p.level) >= level_rank(p_level))))
$$;
create or replace function require(ok boolean, code text, detail text default null) returns void
language plpgsql as $$
begin
  if not coalesce(ok, false) then
    raise exception using errcode = 'P0001', message = code, detail = coalesce(detail, code);
  end if;
end $$;
-- Trả lại kết quả cũ nếu client_tx_id đã xử lý (gửi lại sau khi mất mạng).
create or replace function replay(p_tx uuid) returns jsonb
language sql stable as $$
  select result || jsonb_build_object('replayed', true) from medicine.client_transactions where client_tx_id = p_tx
$$;
-- ---------- Quy đổi đơn vị ----------
-- p_parts: {"hộp": 2, "vỉ": 1, "viên": 3}  =>  tổng theo đơn vị cơ sở.
create or replace function to_base_qty(p_medicine uuid, p_parts jsonb) returns numeric
language plpgsql stable set search_path = medicine, public as $$
declare k text; v numeric; total numeric := 0; f numeric; base text;
begin
  select base_unit into base from medicines where id = p_medicine;
  for k, v in select key, value::numeric from jsonb_each_text(p_parts) loop
    if k = base then f := 1;
    else select base_qty into f from unit_conversions where medicine_id = p_medicine and unit = k; end if;
    perform require(f is not null, 'unknown_unit', k);
    total := total + v * f;
  end loop;
  return total;
end $$;
-- ---------- Tồn kho và FEFO ----------
create or replace function available_qty(p_medicine uuid, p_cabinet uuid, p_on date default current_date,
                                         p_include_expired boolean default false) returns numeric
language sql stable set search_path = medicine, public as $$
  select coalesce(sum(available), 0) from batch_stock
  where medicine_id = p_medicine and cabinet_id = p_cabinet and available > 0
    and (p_include_expired or effective_expiry_date >= p_on)
$$;
-- Lấy thuốc theo FEFO: lô còn hạn, hết hạn sớm nhất trước, rồi nhập trước.
-- Khóa các lô để hai giao dịch đồng thời không lấy trùng. Không cho lấy một phần.
create or replace function fefo_take(p_household uuid, p_medicine uuid, p_cabinet uuid, p_qty numeric,
                                     p_kind text, p_tx uuid, p_actor uuid, p_dose_log uuid,
                                     p_reason text default null, p_on date default current_date)
returns jsonb language plpgsql set search_path = medicine, public as $$
declare r record; need numeric := p_qty; take numeric; parts jsonb := '[]';
begin
  perform 1 from batches where medicine_id = p_medicine and cabinet_id = p_cabinet for update;
  if available_qty(p_medicine, p_cabinet, p_on) < p_qty then
    if available_qty(p_medicine, p_cabinet, p_on, true) >= p_qty then
      perform require(false, 'only_expired_stock', 'Chỉ còn thuốc đã hết hạn, không được ghi nhận sử dụng');
    end if;
    perform require(false, 'insufficient_stock',
      format('Cần %s, còn %s', p_qty, available_qty(p_medicine, p_cabinet, p_on)));
  end if;
  for r in select id, available from batch_stock
           where medicine_id = p_medicine and cabinet_id = p_cabinet and available > 0
             and effective_expiry_date >= p_on
           order by effective_expiry_date, received_on, created_at loop
    exit when need <= 0;
    take := least(need, r.available);
    insert into stock_movements (household_id, batch_id, kind, qty, reason, dose_log_id, client_tx_id, actor_member_id)
    values (p_household, r.id, p_kind, -take, p_reason, p_dose_log, p_tx, p_actor);
    parts := parts || jsonb_build_object('batch_id', r.id, 'qty', take);
    need := need - take;
  end loop;
  return parts;
end $$;
-- ---------- Nhập kho ----------
create or replace function receive_stock(p_tx uuid, p_medicine uuid, p_cabinet uuid, p_parts jsonb,
  p_expiry date, p_total_price numeric default null, p_purchased_on date default current_date,
  p_place text default null, p_lot text default null, p_invoice_path text default null)
returns jsonb language plpgsql security definer set search_path = medicine, public as $$
declare hh uuid; actor uuid; qty numeric; bid uuid; res jsonb;
begin
  res := replay(p_tx); if res is not null then return res; end if;
  select household_id into hh from cabinets where id = p_cabinet;
  perform require(hh = (select household_id from medicines where id = p_medicine), 'household_mismatch');
  actor := me(hh);
  perform require(can_cabinet(p_cabinet, 'log'), 'forbidden', 'Không có quyền nhập vào kho này');
  perform require(p_expiry is not null and p_expiry >= current_date, 'expired_on_receive',
                  'Thuốc đã hết hạn, không nhập vào kho');
  qty := to_base_qty(p_medicine, p_parts);
  perform require(qty > 0, 'invalid_qty');
  insert into batches (household_id, medicine_id, cabinet_id, lot_no, purchased_on, expiry_date, place, created_by)
  values (hh, p_medicine, p_cabinet, p_lot, p_purchased_on, p_expiry, p_place, actor) returning id into bid;
  insert into stock_movements (household_id, batch_id, kind, qty, client_tx_id, actor_member_id)
  values (hh, bid, 'receive', qty, p_tx, actor);
  if p_total_price is not null then
    insert into purchases (household_id, batch_id, purchased_by, purchased_on, quantity, total_price, place, invoice_photo_path)
    values (hh, bid, actor, p_purchased_on, qty, p_total_price, p_place, p_invoice_path);
  end if;
  -- Nhập thêm => bỏ tạm hoãn/đánh dấu đã mua để hệ thống tự tính lại cảnh báo.
  update alert_settings set snoozed_until = null, marked_bought_at = null
  where medicine_id = p_medicine and cabinet_id = p_cabinet;
  res := jsonb_build_object('ok', true, 'batch_id', bid, 'qty', qty);
  insert into client_transactions values (p_tx, hh, 'receive', actor, res);
  return res;
end $$;
-- ---------- Chuyển kho (không phải tiêu thụ) ----------
create or replace function transfer_stock(p_tx uuid, p_batch uuid, p_to_cabinet uuid, p_qty numeric)
returns jsonb language plpgsql security definer set search_path = medicine, public as $$
declare b batches; hh uuid; actor uuid; avail numeric; nb uuid; tid uuid := gen_random_uuid(); res jsonb;
begin
  res := replay(p_tx); if res is not null then return res; end if;
  select * into b from batches where id = p_batch for update;
  hh := b.household_id; actor := me(hh);
  perform require(hh = (select household_id from cabinets where id = p_to_cabinet), 'household_mismatch');
  perform require(b.cabinet_id <> p_to_cabinet, 'same_cabinet');
  perform require(can_cabinet(b.cabinet_id, 'manage') and can_cabinet(p_to_cabinet, 'log'), 'forbidden');
  select available into avail from batch_stock where id = p_batch;
  perform require(p_qty > 0 and p_qty <= avail, 'insufficient_stock', format('Lô còn %s', avail));
  insert into batches (household_id, medicine_id, cabinet_id, parent_batch_id, lot_no, purchased_on, received_on,
                       expiry_date, opened_on, use_within_days_after_open, place, created_by)
  values (hh, b.medicine_id, p_to_cabinet, b.id, b.lot_no, b.purchased_on, b.received_on,
          b.expiry_date, b.opened_on, b.use_within_days_after_open, b.place, actor) returning id into nb;
  insert into stock_movements (household_id, batch_id, kind, qty, transfer_id, client_tx_id, actor_member_id)
  values (hh, b.id, 'transfer_out', -p_qty, tid, p_tx, actor),
         (hh, nb,   'transfer_in',   p_qty, tid, p_tx, actor);
  res := jsonb_build_object('ok', true, 'transfer_id', tid, 'new_batch_id', nb);
  insert into client_transactions values (p_tx, hh, 'transfer', actor, res);
  return res;
end $$;
-- ---------- Kiểm kê và xuất hủy ----------
create or replace function adjust_stock(p_tx uuid, p_batch uuid, p_counted numeric, p_reason text)
returns jsonb language plpgsql security definer set search_path = medicine, public as $$
declare hh uuid; cab uuid; actor uuid; avail numeric; res jsonb;
begin
  res := replay(p_tx); if res is not null then return res; end if;
  select household_id, cabinet_id into hh, cab from batches where id = p_batch for update;
  actor := me(hh);
  perform require(can_cabinet(cab, 'manage'), 'forbidden');
  perform require(nullif(trim(p_reason), '') is not null, 'reason_required');
  perform require(p_counted >= 0, 'invalid_qty');
  select available into avail from batch_stock where id = p_batch;
  if p_counted <> avail then
    insert into stock_movements (household_id, batch_id, kind, qty, reason, client_tx_id, actor_member_id)
    values (hh, p_batch, 'adjust', p_counted - avail, p_reason, p_tx, actor);
  end if;
  res := jsonb_build_object('ok', true, 'before', avail, 'after', p_counted);
  insert into client_transactions values (p_tx, hh, 'adjust', actor, res);
  return res;
end $$;
create or replace function dispose_stock(p_tx uuid, p_batch uuid, p_qty numeric, p_reason text)
returns jsonb language plpgsql security definer set search_path = medicine, public as $$
declare hh uuid; cab uuid; actor uuid; avail numeric; res jsonb;
begin
  res := replay(p_tx); if res is not null then return res; end if;
  select household_id, cabinet_id into hh, cab from batches where id = p_batch for update;
  actor := me(hh);
  perform require(can_cabinet(cab, 'manage'), 'forbidden');
  perform require(nullif(trim(p_reason), '') is not null, 'reason_required');
  select available into avail from batch_stock where id = p_batch;
  perform require(p_qty > 0 and p_qty <= avail, 'insufficient_stock');
  insert into stock_movements (household_id, batch_id, kind, qty, reason, client_tx_id, actor_member_id)
  values (hh, p_batch, 'dispose', -p_qty, p_reason, p_tx, actor);
  res := jsonb_build_object('ok', true);
  insert into client_transactions values (p_tx, hh, 'dispose', actor, res);
  return res;
end $$;
-- ---------- Đợt dùng: tạo mới, dùng lại, sao chép ----------
-- p_slots: [{"label":"Sáng","at":"07:00","qty":1,"weekdays":[1,2,3,4,5]}, ...]
-- Bắt buộc dose_source và người xác nhận liều. Với 'reuse'/'copy_edit', máy khách PHẢI hiển thị
-- cấu hình cũ trước; server chỉ lưu lại nguồn sao chép, không tự áp dụng liều cũ.
create or replace function create_regimen(p_tx uuid, p_member uuid, p_medicine uuid, p_cabinet uuid,
  p_start date, p_end date, p_slots jsonb, p_dose_source text, p_dose_source_note text,
  p_copy_mode text default 'new', p_copied_from uuid default null, p_notes text default null)
returns jsonb language plpgsql security definer set search_path = medicine, public as $$
declare hh uuid; actor uuid; rid uuid; s jsonb; res jsonb;
begin
  res := replay(p_tx); if res is not null then return res; end if;
  select household_id into hh from members where id = p_member;
  actor := me(hh);
  perform require(can_member(p_member, 'manage'), 'forbidden');
  perform require(can_cabinet(p_cabinet, 'log'), 'forbidden_cabinet');
  perform require(p_dose_source in ('prescription','label','doctor_instruction'), 'dose_source_required',
                  'Liều phải dựa trên đơn thuốc hoặc hướng dẫn chuyên môn đã xác nhận');
  perform require(jsonb_array_length(p_slots) > 0, 'slots_required');
  perform require(p_copy_mode = 'new' or p_copied_from is not null, 'copied_from_required');
  insert into regimens (household_id, member_id, medicine_id, cabinet_id, start_date, end_date, dose_source,
                        dose_source_note, dose_confirmed_by, copied_from_regimen_id, copy_mode, notes, created_by)
  values (hh, p_member, p_medicine, p_cabinet, p_start, p_end, p_dose_source, p_dose_source_note, actor,
          p_copied_from, p_copy_mode, p_notes, actor) returning id into rid;
  for s in select * from jsonb_array_elements(p_slots) loop
    insert into regimen_slots (regimen_id, label, at_time, qty, weekdays)
    values (rid, s->>'label', (s->>'at')::time, (s->>'qty')::numeric,
            coalesce((select array_agg(x::int) from jsonb_array_elements_text(s->'weekdays') x), array[1,2,3,4,5,6,7]));
  end loop;
  res := jsonb_build_object('ok', true, 'regimen_id', rid);
  insert into client_transactions values (p_tx, hh, 'create_regimen', actor, res);
  return res;
end $$;
-- Cấu hình đợt trước để máy khách hiển thị cho người dùng kiểm tra (3 lựa chọn).
create or replace function previous_regimen_config(p_member uuid, p_medicine uuid) returns jsonb
language sql stable security definer set search_path = medicine, public as $$
  select case when not can_member(p_member, 'view') then null else (
    select jsonb_build_object('regimen_id', r.id, 'start_date', r.start_date, 'end_date', r.end_date,
             'dose_source', r.dose_source, 'dose_source_note', r.dose_source_note, 'notes', r.notes,
             'slots', (select jsonb_agg(jsonb_build_object('label', s.label, 'at', s.at_time, 'qty', s.qty,
                                                             'weekdays', s.weekdays) order by s.at_time)
                       from regimen_slots s where s.regimen_id = r.id))
    from regimens r where r.member_id = p_member and r.medicine_id = p_medicine
    order by r.start_date desc, r.created_at desc limit 1) end
$$;
-- ---------- Sinh các lần uống dự kiến ----------
create or replace function generate_dose_events(p_household uuid, p_from date, p_to date) returns int
language plpgsql security definer set search_path = medicine, public as $$
declare tz text; n int;
begin
  select timezone into tz from households where id = p_household;
  insert into dose_events (household_id, regimen_slot_id, member_id, scheduled_date, scheduled_at, planned_qty)
  select r.household_id, s.id, r.member_id, d::date, (d::date + s.at_time) at time zone tz, s.qty
  from regimens r join regimen_slots s on s.regimen_id = r.id
  cross join generate_series(greatest(p_from, r.start_date), least(p_to, coalesce(r.end_date, p_to)), interval '1 day') d
  where r.household_id = p_household and r.status = 'active'
    and extract(isodow from d)::int = any (s.weekdays)
  on conflict (regimen_slot_id, scheduled_date) do nothing;
  get diagnostics n = row_count;
  return n;
end $$;
-- ---------- Ghi nhận một lần dùng theo lịch ----------
-- Không bao giờ được gọi tự động khi đến giờ: chỉ gọi khi người dùng bấm xác nhận.
create or replace function record_dose(p_tx uuid, p_dose_event uuid, p_status text, p_qty numeric default null,
  p_reason text default null, p_task uuid default null, p_device_time timestamptz default null)
returns jsonb language plpgsql security definer set search_path = medicine, public as $$
declare e dose_events; r regimens; hh uuid; actor uuid; q numeric; lid uuid; parts jsonb; t tasks;
        existing uuid; res jsonb; step numeric;
begin
  res := replay(p_tx); if res is not null then return res; end if;
  select * into e from dose_events where id = p_dose_event for update;
  perform require(found, 'not_found');
  hh := e.household_id; actor := me(hh);
  select r2.* into r from regimens r2 join regimen_slots s on s.regimen_id = r2.id where s.id = e.regimen_slot_id;
  perform require(p_status in ('taken','given','skipped','adjusted'), 'invalid_status');
  if p_task is not null then
    select * into t from tasks where id = p_task for update;
    perform require(t.dose_event_id = e.id, 'task_mismatch');
    perform require(t.assignee_member_id = actor, 'forbidden', 'Chỉ người được giao mới xác nhận nhiệm vụ');
    -- Đã nhận nhiệm vụ KHÔNG có nghĩa là đã cho uống; nhưng phải nhận rồi mới được xác nhận.
    perform require(t.status in ('accepted','in_progress')
                    or (t.status = 'overdue' and exists (select 1 from task_transitions x
                        where x.task_id = t.id and x.to_status = 'accepted')),
                    'task_not_active', 'Nhiệm vụ phải được nhận trước khi xác nhận đã cho uống: ' || t.status);
  else
    perform require(can_member(e.member_id, 'log'), 'forbidden');
  end if;
  -- Đã có ghi nhận hiệu lực => xung đột (ví dụ hai máy cùng ghi khi offline). Không trừ kho lần hai.
  select id into existing from dose_logs where dose_event_id = e.id;
  if existing is not null then
    insert into sync_conflicts (household_id, client_tx_id, kind, payload, existing_ref)
    values (hh, p_tx, 'duplicate_dose', jsonb_build_object('dose_event_id', e.id, 'status', p_status,
            'qty', p_qty, 'actor', actor, 'device_time', p_device_time), existing);
    res := jsonb_build_object('ok', false, 'code', 'conflict_already_recorded', 'existing_log_id', existing);
    insert into client_transactions values (p_tx, hh, 'record_dose', actor, res);
    return res;
  end if;
  q := case when p_status = 'skipped' then 0 else coalesce(p_qty, e.planned_qty) end;
  select min_step into step from medicines where id = r.medicine_id;
  perform require(q = 0 or (q / step) = trunc(q / step), 'qty_not_multiple_of_step');
  if p_status in ('taken','given') and q <> e.planned_qty then
    perform require(nullif(trim(p_reason), '') is not null, 'reason_required',
                    'Số lượng khác liều đã cấu hình, cần nhập lý do');
    p_status := 'adjusted';
  end if;
  if p_status = 'adjusted' then perform require(nullif(trim(p_reason), '') is not null, 'reason_required'); end if;
  insert into dose_logs (household_id, dose_event_id, member_id, medicine_id, cabinet_id, status, qty, reason,
                         performed_by, confirmed_by, task_id, client_tx_id, device_time)
  values (hh, e.id, e.member_id, r.medicine_id, r.cabinet_id, p_status, q, p_reason,
          actor, actor, p_task, p_tx, p_device_time) returning id into lid;
  if q > 0 then
    parts := fefo_take(hh, r.medicine_id, r.cabinet_id, q, 'consume', p_tx, actor, lid, p_reason);
  else parts := '[]'; end if;
  update dose_events set status = p_status where id = e.id;
  if p_task is not null then
    update tasks set status = 'completed', version = version + 1 where id = t.id;
    insert into task_transitions (task_id, from_status, to_status, actor) values (t.id, t.status, 'completed', actor);
  end if;
  res := jsonb_build_object('ok', true, 'dose_log_id', lid, 'status', p_status, 'qty', q, 'batches', parts);
  insert into client_transactions values (p_tx, hh, 'record_dose', actor, res);
  return res;
end $$;
-- ---------- Dùng lẻ từ kho chung (ngoài lịch) ----------
create or replace function record_adhoc_use(p_tx uuid, p_medicine uuid, p_cabinet uuid, p_patient uuid,
  p_qty numeric, p_performed_by uuid, p_reason text default null)
returns jsonb language plpgsql security definer set search_path = medicine, public as $$
declare hh uuid; actor uuid; lid uuid; parts jsonb; res jsonb;
begin
  res := replay(p_tx); if res is not null then return res; end if;
  select household_id into hh from cabinets where id = p_cabinet;
  actor := me(hh);
  perform require(can_cabinet(p_cabinet, 'log'), 'forbidden');
  perform require(can_member(p_patient, 'log'), 'forbidden_patient');
  perform require(p_qty > 0, 'invalid_qty');
  insert into dose_logs (household_id, member_id, medicine_id, cabinet_id, status, qty, reason,
                         performed_by, confirmed_by, client_tx_id)
  values (hh, p_patient, p_medicine, p_cabinet, 'taken', p_qty, p_reason, p_performed_by, actor, p_tx)
  returning id into lid;
  parts := fefo_take(hh, p_medicine, p_cabinet, p_qty, 'consume', p_tx, actor, lid, p_reason);
  res := jsonb_build_object('ok', true, 'dose_log_id', lid, 'batches', parts);
  insert into client_transactions values (p_tx, hh, 'adhoc_use', actor, res);
  return res;
end $$;
-- ---------- Nhiệm vụ ----------
create or replace function assign_task(p_tx uuid, p_dose_event uuid, p_assignee uuid, p_primary boolean default true)
returns jsonb language plpgsql security definer set search_path = medicine, public as $$
declare e dose_events; actor uuid; tid uuid; dup uuid; res jsonb;
begin
  res := replay(p_tx); if res is not null then return res; end if;
  select * into e from dose_events where id = p_dose_event for update;
  actor := me(e.household_id);
  perform require(can_member(e.member_id, 'log'), 'forbidden');
  perform require(e.status = 'pending', 'dose_not_pending', e.status);
  perform require((select household_id from members where id = p_assignee) = e.household_id, 'household_mismatch');
  if p_primary then
    select id into dup from tasks where dose_event_id = e.id and is_primary
      and status in ('pending','accepted','in_progress','overdue');
    if dup is not null then
      -- Không ghi client_transactions để người dùng có thể thử lại sau khi chọn người chính.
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
-- Bảng chuyển trạng thái hợp lệ. 'completed' chỉ đạt được qua record_dose.
create or replace function task_transition_allowed(f text, t text, by_assignee boolean, by_assigner boolean)
returns boolean language sql immutable as $$
  select case
    when f = 'pending'     and t in ('accepted','rejected') then by_assignee
    when f = 'overdue'     and t in ('accepted','rejected') then by_assignee   -- nhận muộn vẫn được
    when f = 'accepted'    and t = 'in_progress'            then by_assignee
    when f in ('pending','accepted','in_progress','overdue') and t = 'cancelled'   then by_assigner
    when f in ('pending','accepted','in_progress','overdue') and t = 'transferred' then by_assigner or by_assignee
    when f in ('pending','accepted','in_progress') and t = 'overdue' then true   -- do bộ lập lịch đặt
    else false end
$$;
create or replace function transition_task(p_tx uuid, p_task uuid, p_to text, p_reason text default null,
  p_new_assignee uuid default null)
returns jsonb language plpgsql security definer set search_path = medicine, public as $$
declare t tasks; actor uuid; nt uuid; res jsonb;
begin
  res := replay(p_tx); if res is not null then return res; end if;
  select * into t from tasks where id = p_task for update;
  actor := me(t.household_id);
  perform require(task_transition_allowed(t.status, p_to, t.assignee_member_id = actor,
                  t.assigned_by = actor or is_admin(t.household_id)), 'invalid_transition',
                  format('%s -> %s', t.status, p_to));
  if p_to = 'rejected' then perform require(nullif(trim(p_reason), '') is not null, 'reason_required'); end if;
  update tasks set status = p_to, version = version + 1 where id = t.id;
  insert into task_transitions (task_id, from_status, to_status, actor, reason) values (t.id, t.status, p_to, actor, p_reason);
  if p_to = 'transferred' then
    perform require(p_new_assignee is not null, 'new_assignee_required');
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
-- Bộ lập lịch (pg_cron, mỗi 5 phút): nhiệm vụ quá giờ + grace phút mà chưa xác nhận => 'overdue'.
create or replace function mark_overdue_tasks(p_now timestamptz default now(), p_grace interval default '30 minutes')
returns int language plpgsql security definer set search_path = medicine, public as $$
declare n int;
begin
  with prev as (select id, status from tasks
                where status in ('pending','accepted','in_progress') and due_at + p_grace < p_now
                for update),
       x as (update tasks k set status = 'overdue', version = version + 1
             from prev where k.id = prev.id returning k.id, prev.status as old_status)
  insert into task_transitions (task_id, from_status, to_status, reason)
  select id, old_status, 'overdue', 'scheduler' from x;
  get diagnostics n = row_count;
  return n;
end $$;
-- ---------- Ngày dự kiến hết và cảnh báo ----------
-- Mức dùng/ngày = trung bình 7 ngày tới của tổng các khung giờ thuộc các đợt đang hoạt động
-- lấy thuốc từ kho này (đúng với lịch theo thứ trong tuần).
create or replace function daily_usage(p_medicine uuid, p_cabinet uuid, p_on date default current_date) returns numeric
language sql stable set search_path = medicine, public as $$
  select coalesce(sum(s.qty), 0) / 7.0
  from regimens r join regimen_slots s on s.regimen_id = r.id
  cross join generate_series(p_on, p_on + 6, interval '1 day') d
  where r.medicine_id = p_medicine and r.cabinet_id = p_cabinet and r.status = 'active'
    and d::date >= r.start_date and (r.end_date is null or d::date <= r.end_date)
    and extract(isodow from d)::int = any (s.weekdays)
$$;
create or replace function days_left(p_medicine uuid, p_cabinet uuid, p_on date default current_date) returns numeric
language sql stable set search_path = medicine, public as $$
  select case when daily_usage(p_medicine, p_cabinet, p_on) = 0 then null
              else round(available_qty(p_medicine, p_cabinet, p_on) / daily_usage(p_medicine, p_cabinet, p_on), 1) end
$$;
-- Danh sách cảnh báo "sắp hết" cần gửi tại thời điểm p_at. Chỉ trả về khi giờ địa phương trùng
-- một khung trong alert_times (08:00, 12:00, 20:00), bộ lập lịch gọi mỗi 15 phút.
create or replace function due_low_stock_alerts(p_household uuid, p_at timestamptz default now())
returns table (medicine_id uuid, cabinet_id uuid, medicine_name text, member_names text,
               available numeric, daily numeric, days numeric, message text)
language plpgsql stable security definer set search_path = medicine, public as $$
declare h households; local_ts timestamp; slot_hit boolean;
begin
  select * into h from households where id = p_household;
  local_ts := p_at at time zone h.timezone;
  select exists (select 1 from unnest(h.alert_times) t
                 where local_ts::time >= t and local_ts::time < t + interval '15 minutes') into slot_hit;
  if not slot_hit then return; end if;
  return query
  with combos as (
    select distinct m.id mid, c.id cid, m.name, m.min_stock, m.base_unit
    from medicines m join batches b on b.medicine_id = m.id join cabinets c on c.id = b.cabinet_id
    where m.household_id = p_household and m.low_stock_alert_enabled
    union
    select distinct m.id, r.cabinet_id, m.name, m.min_stock, m.base_unit
    from regimens r join medicines m on m.id = r.medicine_id
    where r.household_id = p_household and r.status = 'active' and m.low_stock_alert_enabled
  ), calc as (
    select c.*, available_qty(c.mid, c.cid, (local_ts)::date) avail,
           daily_usage(c.mid, c.cid, (local_ts)::date) du
    from combos c
    left join alert_settings s on s.medicine_id = c.mid and s.cabinet_id = c.cid
    where coalesce(s.disabled, false) = false
      and (s.snoozed_until is null or s.snoozed_until <= p_at)
  )
  select x.mid, x.cid, x.name,
         (select string_agg(distinct mb.display_name, ', ') from regimens r join members mb on mb.id = r.member_id
           where r.medicine_id = x.mid and r.cabinet_id = x.cid and r.status = 'active'),
         x.avail, round(x.du, 2),
         case when x.du > 0 then round(x.avail / x.du, 1) end,
         format(E'TỦ THUỐC GIA ĐÌNH\nThuốc sắp hết!\nThành viên: %s.\nTên thuốc: %s.\nSố lượng còn: %s %s.\nMức dùng theo lịch: %s %s/ngày.\nDự kiến hết: %s ngày nữa.\nĐề nghị kiểm tra và mua bổ sung.',
                coalesce((select string_agg(distinct mb.display_name, ', ') from regimens r join members mb on mb.id = r.member_id
                          where r.medicine_id = x.mid and r.cabinet_id = x.cid and r.status = 'active'), 'Kho chung'),
                x.name, replace(trim_scale(x.avail)::text, '.', ','), x.base_unit,
                replace(trim_scale(round(x.du, 2))::text, '.', ','), x.base_unit,
                case when x.du > 0 then floor(x.avail / x.du)::text else '—' end)
  from calc x
  where (x.du > 0 and x.avail / x.du <= h.low_stock_days)
     or (x.du = 0 and x.min_stock is not null and x.avail < x.min_stock);
end $$;
-- Cảnh báo hạn dùng: sắp hết hạn (<= expiry_warn_days) và đã hết hạn, lô còn thuốc.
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
  order by bs.effective_expiry_date
$$;
-- ---------- Báo cáo giá ----------
create or replace view medicine_price_stats with (security_invoker = true) as
  select m.household_id, m.id medicine_id, m.name,
         (select p.unit_price from purchases p join batches b on b.id = p.batch_id
           where b.medicine_id = m.id order by p.purchased_on desc, p.created_at desc limit 1) as last_unit_price,
         round(sum(p.total_price) / nullif(sum(p.quantity), 0), 4) as avg_unit_price,
         coalesce(sum(p.total_price), 0) as total_spent
  from medicines m left join batches b on b.medicine_id = m.id left join purchases p on p.batch_id = b.id
  group by m.id;
-- ---------- Nhật ký hoạt động: trigger ghi mọi thay đổi ----------
create or replace function audit_trigger() returns trigger
language plpgsql security definer set search_path = medicine, public as $$
declare rid uuid; hh uuid; j jsonb;
begin
  j := to_jsonb(coalesce(new, old));
  rid := nullif(j->>'id', '')::uuid;
  hh := coalesce(nullif(j->>'household_id','')::uuid, case when tg_table_name = 'households' then rid end);
  insert into audit_log (household_id, table_name, op, row_id, before, after)
  values (hh, tg_table_name, tg_op, rid,
          case when tg_op <> 'INSERT' then to_jsonb(old) end,
          case when tg_op <> 'DELETE' then to_jsonb(new) end);
  return coalesce(new, old);
end $$;
do $$ declare t text; begin
  foreach t in array array['households','members','member_permissions','cabinets','medicines','batches',
                           'purchases','stock_movements','regimens','regimen_slots','dose_logs','tasks',
                           'alert_settings','health_profiles','sync_conflicts'] loop
    execute format('create trigger audit_%1$s after insert or update or delete on medicine.%1$I
                    for each row execute function medicine.audit_trigger()', t);
  end loop;
end $$;
-- Lịch sử đã hoàn thành không được xóa/sửa âm thầm.
create or replace function forbid_change() returns trigger language plpgsql as $$
begin raise exception using errcode = 'P0001', message = 'append_only', detail = tg_table_name || ' chỉ được thêm, không được sửa/xóa'; end $$;
do $$ declare t text; begin
  foreach t in array array['audit_log','purchases','stock_movements','dose_logs','task_transitions','client_transactions'] loop
    execute format('create trigger no_change_%1$s before update or delete on medicine.%1$I
                    for each row execute function medicine.forbid_change()', t);
  end loop;
end $$;
-- ---------- Sao lưu: xuất toàn bộ dữ liệu một gia đình ra JSON ----------
create or replace function export_household(p_household uuid) returns jsonb
language plpgsql stable security definer set search_path = medicine, public as $$
declare out jsonb := '{}'; t text; j jsonb;
begin
  perform require(is_admin(p_household), 'forbidden');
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
  return jsonb_build_object('format', 'tu-thuoc-backup-v1', 'exported_at', now(), 'data', out);
end $$;
-- ===== 0004_link_nha_toi.sql =====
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
-- ===== 0005_medicine_rls.sql =====
-- TỦ THUỐC GIA ĐÌNH – Bảo mật theo dòng (RLS)
-- Nguyên tắc: không ai đọc được dữ liệu của gia đình khác; trong gia đình, dữ liệu sức khỏe
-- và thuốc của từng người chỉ hiện với chính người đó, admin, và người được cấp quyền.
-- Mọi GHI vào sổ cái, ghi nhận, nhiệm vụ đều qua hàm (security definer) đã kiểm tra quyền;
-- vai trò authenticated KHÔNG được insert/update/delete trực tiếp các bảng đó.
set search_path = medicine, public;
grant usage on schema medicine to authenticated;
revoke all on all tables in schema medicine from anon, authenticated, public;
revoke all on all functions in schema medicine from public, anon;
do $$ declare t text; begin
  for t in select tablename from pg_tables where schemaname = 'medicine' loop
    execute format('alter table medicine.%I enable row level security', t);
    execute format('alter table medicine.%I force row level security', t);
    execute format('grant select on medicine.%I to authenticated', t);
  end loop;
end $$;
grant select on medicine.batch_stock, medicine.medicine_price_stats to authenticated;
-- Đọc
create policy hh_read on households for select using (is_member_of(id));
create policy members_read on members for select using (is_member_of(household_id));
create policy perms_read on member_permissions for select
  using (is_admin(household_id) or grantee_member_id = me(household_id));
create policy health_read on health_profiles for select using (can_view_health(member_id));
create policy cab_read on cabinets for select using (can_cabinet(id, 'view'));
create policy med_read on medicines for select using (is_member_of(household_id));
create policy conv_read on unit_conversions for select
  using (exists (select 1 from medicines m where m.id = medicine_id and is_member_of(m.household_id)));
create policy photo_read on medicine_photos for select using (is_member_of(household_id));
create policy batch_read on batches for select using (can_cabinet(cabinet_id, 'view'));
create policy purchase_read on purchases for select
  using (exists (select 1 from batches b where b.id = batch_id and can_cabinet(b.cabinet_id, 'view')));
create policy move_read on stock_movements for select
  using (exists (select 1 from batches b where b.id = batch_id and can_cabinet(b.cabinet_id, 'view')));
create policy reg_read on regimens for select using (can_member(member_id, 'view'));
create policy slot_read on regimen_slots for select
  using (exists (select 1 from regimens r where r.id = regimen_id and can_member(r.member_id, 'view')));
create policy de_read on dose_events for select using (can_member(member_id, 'view'));
create policy dl_read on dose_logs for select using (can_member(member_id, 'view'));
create policy task_read on tasks for select
  using (can_member(patient_member_id, 'view') or assignee_member_id = me(household_id) or assigned_by = me(household_id));
create policy tt_read on task_transitions for select
  using (exists (select 1 from tasks t where t.id = task_id and (can_member(t.patient_member_id, 'view')
         or t.assignee_member_id = me(t.household_id))));
create policy alert_read on alert_settings for select using (can_cabinet(cabinet_id, 'view'));
create policy dev_read on notification_devices for select using (member_id = me(household_id));
create policy ctx_read on client_transactions for select using (actor_member_id = me(household_id));
create policy conflict_read on sync_conflicts for select using (is_admin(household_id));
create policy audit_read on audit_log for select using (is_admin(household_id));
create policy backup_read on backups for select using (is_admin(household_id));
-- Ghi trực tiếp (chỉ các bảng hồ sơ; sổ cái/ghi nhận/nhiệm vụ dùng hàm)
grant insert, update on members, member_permissions, health_profiles, cabinets, medicines, unit_conversions,
      medicine_photos, alert_settings, notification_devices to authenticated;
create policy members_write on members for all using (is_admin(household_id)) with check (is_admin(household_id));
create policy perms_write on member_permissions for all using (is_admin(household_id)) with check (is_admin(household_id));
create policy health_write on health_profiles for all
  using (is_admin(household_id) or member_id = me(household_id))
  with check (is_admin(household_id) or member_id = me(household_id));
create policy cab_write on cabinets for all using (is_admin(household_id)) with check (is_admin(household_id));
create policy med_write on medicines for all using (is_member_of(household_id)) with check (is_member_of(household_id));
create policy conv_write on unit_conversions for all
  using (exists (select 1 from medicines m where m.id = medicine_id and is_member_of(m.household_id)))
  with check (exists (select 1 from medicines m where m.id = medicine_id and is_member_of(m.household_id)));
create policy photo_write on medicine_photos for all using (is_member_of(household_id)) with check (is_member_of(household_id));
create policy alert_write on alert_settings for all using (can_cabinet(cabinet_id, 'log')) with check (can_cabinet(cabinet_id, 'log'));
create policy dev_write on notification_devices for all using (member_id = me(household_id)) with check (member_id = me(household_id));
grant execute on function receive_stock, transfer_stock, adjust_stock, dispose_stock, create_regimen,
  previous_regimen_config, record_dose, record_adhoc_use, assign_task, transition_task,
  available_qty, days_left, daily_usage, expiry_alerts, export_household, to_base_qty, effective_expiry(batches)
  to authenticated;
-- generate_dose_events, mark_overdue_tasks, due_low_stock_alerts: chỉ bộ lập lịch (service_role) gọi.
-- Hàm trợ giúp được gọi bên trong chính sách RLS và hàm nghiệp vụ.
grant execute on function me, is_admin, is_member_of, can_member, can_view_health, can_cabinet,
  level_rank, require, replay to authenticated;
-- ===== 0006_dot_a.sql =====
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
-- ===== 0007_service_role.sql =====
-- Quyền cho service_role (chỉ dùng ở máy chủ: Edge Function, bộ lập lịch). Không bao giờ đưa key này vào app.
-- Supabase từ 30/10/2026 không còn tự cấp quyền cho bảng/hàm mới, nên cấp rõ ràng ở đây.
grant usage on schema public, medicine to service_role;
grant all on all tables in schema medicine to service_role;
grant all on all routines in schema medicine to service_role;
grant all on all sequences in schema medicine to service_role;
grant all on families, users, user_settings, family_invites to service_role;
-- ===== 0008_dot_b.sql =====
-- TỦ THUỐC – Đợt B: đợt dùng thuốc, ghi liều, hàng đợi offline.
-- Chỉ thêm/thay hàm, không đổi bảng, không xoá dữ liệu. Chạy lại nhiều lần vẫn an toàn.
set search_path = medicine, public;
-- Số lượng phải là bội của "bước nhỏ nhất" của thuốc (ví dụ 0,5 viên).
create or replace function require_step(p_medicine uuid, p_qty numeric) returns void
language plpgsql stable set search_path = medicine, public as $$
declare step numeric;
begin
  select min_step into step from medicines where id = p_medicine;
  perform require(step is not null, 'not_found');
  perform require(p_qty % step = 0, 'qty_not_multiple_of_step',
                  format('Số lượng phải là bội của %s', trim_scale(step)));
end $$;
-- ---------- Chuyển kho: thêm kiểm bước ----------
create or replace function transfer_stock(p_tx uuid, p_batch uuid, p_to_cabinet uuid, p_qty numeric)
returns jsonb language plpgsql security definer set search_path = medicine, public as $$
declare b batches; hh uuid; actor uuid; avail numeric; nb uuid; tid uuid := gen_random_uuid(); res jsonb;
begin
  res := replay(p_tx); if res is not null then return res; end if;
  select * into b from batches where id = p_batch for update;
  perform require(found, 'not_found');
  hh := b.household_id; actor := me(hh);
  perform require(hh = (select household_id from cabinets where id = p_to_cabinet), 'household_mismatch');
  perform require(b.cabinet_id <> p_to_cabinet, 'same_cabinet');
  perform require(can_cabinet(b.cabinet_id, 'manage') and can_cabinet(p_to_cabinet, 'log'), 'forbidden');
  select available into avail from batch_stock where id = p_batch;
  perform require(p_qty > 0 and p_qty <= avail, 'insufficient_stock', format('Lô còn %s', avail));
  perform require_step(b.medicine_id, p_qty);
  insert into batches (household_id, medicine_id, cabinet_id, parent_batch_id, lot_no, purchased_on, received_on,
                       expiry_date, opened_on, use_within_days_after_open, place, created_by)
  values (hh, b.medicine_id, p_to_cabinet, b.id, b.lot_no, b.purchased_on, b.received_on,
          b.expiry_date, b.opened_on, b.use_within_days_after_open, b.place, actor) returning id into nb;
  insert into stock_movements (household_id, batch_id, kind, qty, transfer_id, client_tx_id, actor_member_id)
  values (hh, b.id, 'transfer_out', -p_qty, tid, p_tx, actor),
         (hh, nb,   'transfer_in',   p_qty, tid, p_tx, actor);
  res := jsonb_build_object('ok', true, 'transfer_id', tid, 'new_batch_id', nb);
  insert into client_transactions values (p_tx, hh, 'transfer', actor, res);
  return res;
end $$;
-- ---------- Xuất huỷ: thêm kiểm bước ----------
create or replace function dispose_stock(p_tx uuid, p_batch uuid, p_qty numeric, p_reason text)
returns jsonb language plpgsql security definer set search_path = medicine, public as $$
declare hh uuid; cab uuid; med uuid; actor uuid; avail numeric; res jsonb;
begin
  res := replay(p_tx); if res is not null then return res; end if;
  select household_id, cabinet_id, medicine_id into hh, cab, med from batches where id = p_batch for update;
  perform require(found, 'not_found');
  actor := me(hh);
  perform require(can_cabinet(cab, 'manage'), 'forbidden');
  perform require(nullif(trim(p_reason), '') is not null, 'reason_required');
  select available into avail from batch_stock where id = p_batch;
  perform require(p_qty > 0 and p_qty <= avail, 'insufficient_stock');
  perform require_step(med, p_qty);
  insert into stock_movements (household_id, batch_id, kind, qty, reason, client_tx_id, actor_member_id)
  values (hh, p_batch, 'dispose', -p_qty, p_reason, p_tx, actor);
  res := jsonb_build_object('ok', true);
  insert into client_transactions values (p_tx, hh, 'dispose', actor, res);
  return res;
end $$;
-- ---------- Sinh lần uống dự kiến (nội bộ) ----------
-- Chỉ sinh cho các đợt đang hoạt động; bỏ qua ngày đã kết thúc. Không bao giờ đánh dấu đã uống.
create or replace function generate_dose_events(p_household uuid, p_from date, p_to date) returns int
language plpgsql security definer set search_path = medicine, public as $$
declare tz text; n int;
begin
  select timezone into tz from households where id = p_household;
  insert into dose_events (household_id, regimen_slot_id, member_id, scheduled_date, scheduled_at, planned_qty)
  select r.household_id, s.id, r.member_id, d::date, (d::date + s.at_time) at time zone tz, s.qty
  from regimens r join regimen_slots s on s.regimen_id = r.id
  cross join generate_series(greatest(p_from, r.start_date), least(p_to, coalesce(r.end_date, p_to)), interval '1 day') d
  where r.household_id = p_household and r.status = 'active'
    and extract(isodow from d)::int = any (s.weekdays)
  on conflict (regimen_slot_id, scheduled_date) do nothing;
  get diagnostics n = row_count;
  return n;
end $$;
-- Máy khách gọi khi mở màn "Hôm nay": chỉ thành viên của gia đình, tối đa 14 ngày một lần.
create or replace function ensure_dose_events(p_household uuid, p_from date, p_to date) returns int
language plpgsql security definer set search_path = medicine, public as $$
begin
  perform require(is_member_of(p_household), 'forbidden');
  perform require(p_to >= p_from and p_to - p_from <= 14, 'invalid_range');
  return generate_dose_events(p_household, p_from, p_to);
end $$;
-- ---------- Tạo đợt dùng: thêm kiểm tra thuốc cùng gia đình, kiểm bước từng khung giờ ----------
create or replace function create_regimen(p_tx uuid, p_member uuid, p_medicine uuid, p_cabinet uuid,
  p_start date, p_end date, p_slots jsonb, p_dose_source text, p_dose_source_note text,
  p_copy_mode text default 'new', p_copied_from uuid default null, p_notes text default null)
returns jsonb language plpgsql security definer set search_path = medicine, public as $$
declare hh uuid; actor uuid; rid uuid; s jsonb; res jsonb; q numeric;
begin
  res := replay(p_tx); if res is not null then return res; end if;
  select household_id into hh from members where id = p_member;
  perform require(hh is not null, 'not_found');
  actor := me(hh);
  perform require(can_member(p_member, 'manage'), 'forbidden');
  perform require(hh = (select household_id from medicines where id = p_medicine), 'household_mismatch');
  perform require(hh = (select household_id from cabinets where id = p_cabinet), 'household_mismatch');
  perform require(can_cabinet(p_cabinet, 'log'), 'forbidden_cabinet');
  perform require(p_dose_source in ('prescription','label','doctor_instruction'), 'dose_source_required',
                  'Liều phải dựa trên đơn thuốc hoặc hướng dẫn chuyên môn đã xác nhận');
  perform require(p_start is not null and (p_end is null or p_end >= p_start), 'invalid_dates');
  perform require(jsonb_typeof(p_slots) = 'array' and jsonb_array_length(p_slots) > 0, 'slots_required');
  perform require(p_copy_mode in ('new','reuse','copy_edit'), 'invalid_copy_mode');
  perform require(p_copy_mode = 'new' or p_copied_from is not null, 'copied_from_required');
  if p_copied_from is not null then
    perform require(exists (select 1 from regimens where id = p_copied_from and member_id = p_member
                            and medicine_id = p_medicine), 'copied_from_mismatch');
  end if;
  insert into regimens (household_id, member_id, medicine_id, cabinet_id, start_date, end_date, dose_source,
                        dose_source_note, dose_confirmed_by, copied_from_regimen_id, copy_mode, notes, created_by)
  values (hh, p_member, p_medicine, p_cabinet, p_start, p_end, p_dose_source, p_dose_source_note, actor,
          p_copied_from, p_copy_mode, p_notes, actor) returning id into rid;
  for s in select * from jsonb_array_elements(p_slots) loop
    q := (s->>'qty')::numeric;
    perform require(q > 0, 'invalid_qty');
    perform require_step(p_medicine, q);
    perform require(nullif(trim(s->>'label'), '') is not null and s->>'at' is not null, 'invalid_slot');
    insert into regimen_slots (regimen_id, label, at_time, qty, weekdays)
    values (rid, trim(s->>'label'), (s->>'at')::time, q,
            coalesce((select array_agg(x::int) from jsonb_array_elements_text(s->'weekdays') x), array[1,2,3,4,5,6,7]));
  end loop;
  -- Sinh sẵn lịch 7 ngày đầu (chỉ là lịch dự kiến, chưa ghi nhận gì).
  perform generate_dose_events(hh, greatest(p_start, current_date), greatest(p_start, current_date) + 6);
  res := jsonb_build_object('ok', true, 'regimen_id', rid);
  insert into client_transactions values (p_tx, hh, 'create_regimen', actor, res);
  return res;
end $$;
-- ---------- Kết thúc / huỷ đợt ----------
-- Các lần uống chưa ghi nhận từ hôm nay trở đi bị huỷ; lịch sử đã ghi giữ nguyên.
create or replace function end_regimen(p_tx uuid, p_regimen uuid, p_status text, p_end date default current_date)
returns jsonb language plpgsql security definer set search_path = medicine, public as $$
declare r regimens; actor uuid; n int; res jsonb;
begin
  res := replay(p_tx); if res is not null then return res; end if;
  select * into r from regimens where id = p_regimen for update;
  perform require(found, 'not_found');
  actor := me(r.household_id);
  perform require(can_member(r.member_id, 'manage'), 'forbidden');
  perform require(p_status in ('ended','cancelled'), 'invalid_status');
  perform require(r.status = 'active', 'regimen_not_active');
  update regimens set status = p_status,
         end_date = case when p_status = 'ended' then greatest(r.start_date, coalesce(p_end, current_date)) else end_date end
  where id = r.id;
  update dose_events e set status = 'cancelled'
  from regimen_slots s
  where s.id = e.regimen_slot_id and s.regimen_id = r.id and e.status = 'pending'
    and e.scheduled_date >= case when p_status = 'ended' then greatest(r.start_date, coalesce(p_end, current_date)) + 1
                                 else current_date end
    and not exists (select 1 from dose_logs l where l.dose_event_id = e.id);
  get diagnostics n = row_count;
  res := jsonb_build_object('ok', true, 'cancelled_events', n);
  insert into client_transactions values (p_tx, r.household_id, 'end_regimen', actor, res);
  return res;
end $$;
-- ---------- Dùng lẻ ngoài lịch: thêm kiểm tra cùng gia đình, người thực hiện, bước ----------
create or replace function record_adhoc_use(p_tx uuid, p_medicine uuid, p_cabinet uuid, p_patient uuid,
  p_qty numeric, p_performed_by uuid, p_reason text default null)
returns jsonb language plpgsql security definer set search_path = medicine, public as $$
declare hh uuid; actor uuid; lid uuid; parts jsonb; res jsonb;
begin
  res := replay(p_tx); if res is not null then return res; end if;
  select household_id into hh from cabinets where id = p_cabinet;
  perform require(hh is not null, 'not_found');
  actor := me(hh);
  perform require(can_cabinet(p_cabinet, 'log'), 'forbidden');
  perform require(hh = (select household_id from medicines where id = p_medicine), 'household_mismatch');
  perform require(hh = (select household_id from members where id = p_patient), 'household_mismatch');
  perform require(can_member(p_patient, 'log'), 'forbidden_patient');
  p_performed_by := coalesce(p_performed_by, actor);
  perform require(exists (select 1 from members where id = p_performed_by and household_id = hh and active),
                  'household_mismatch');
  perform require(p_qty > 0, 'invalid_qty');
  perform require_step(p_medicine, p_qty);
  insert into dose_logs (household_id, member_id, medicine_id, cabinet_id, status, qty, reason,
                         performed_by, confirmed_by, client_tx_id)
  values (hh, p_patient, p_medicine, p_cabinet, 'taken', p_qty, p_reason, p_performed_by, actor, p_tx)
  returning id into lid;
  parts := fefo_take(hh, p_medicine, p_cabinet, p_qty, 'consume', p_tx, actor, lid, p_reason);
  res := jsonb_build_object('ok', true, 'dose_log_id', lid, 'batches', parts);
  insert into client_transactions values (p_tx, hh, 'adhoc_use', actor, res);
  return res;
end $$;
-- ---------- Danh sách liều trong ngày (theo quyền xem của người gọi, qua RLS) ----------
create or replace function day_doses(p_household uuid, p_date date)
returns table (dose_event_id uuid, scheduled_at timestamptz, slot_label text, planned_qty numeric, status text,
               member_id uuid, member_name text, regimen_id uuid, medicine_id uuid, medicine_name text,
               base_unit text, cabinet_id uuid, cabinet_name text, log_qty numeric, log_status text,
               log_reason text, performed_by_name text, recorded_at timestamptz, available numeric, can_log boolean)
language sql stable security invoker set search_path = medicine, public as $$
  select e.id, e.scheduled_at, s.label, e.planned_qty, e.status, e.member_id, mb.display_name, r.id, r.medicine_id,
         md.name, md.base_unit, r.cabinet_id, c.name, l.qty, l.status, l.reason, pb.display_name, l.recorded_at,
         available_qty(r.medicine_id, r.cabinet_id), can_member(e.member_id, 'log')
  from dose_events e
  join regimen_slots s on s.id = e.regimen_slot_id
  join regimens r on r.id = s.regimen_id
  join members mb on mb.id = e.member_id
  join medicines md on md.id = r.medicine_id
  left join cabinets c on c.id = r.cabinet_id
  left join dose_logs l on l.dose_event_id = e.id
  left join members pb on pb.id = l.performed_by
  where e.household_id = p_household and e.scheduled_date = p_date and e.status <> 'cancelled'
  order by e.scheduled_at, mb.display_name, md.name
$$;
grant execute on function require_step, ensure_dose_events, end_regimen, day_doses to authenticated;
grant execute on function require_step, ensure_dose_events, end_regimen, day_doses, generate_dose_events to service_role;
-- ---------- Ghi liều: chặn lần đã huỷ và ngày chưa tới ----------
create or replace function record_dose(p_tx uuid, p_dose_event uuid, p_status text, p_qty numeric default null,
  p_reason text default null, p_task uuid default null, p_device_time timestamptz default null)
returns jsonb language plpgsql security definer set search_path = medicine, public as $$
declare e dose_events; r regimens; hh uuid; actor uuid; q numeric; lid uuid; parts jsonb; t tasks;
        existing uuid; res jsonb; step numeric;
begin
  res := replay(p_tx); if res is not null then return res; end if;
  select * into e from dose_events where id = p_dose_event for update;
  perform require(found, 'not_found');
  hh := e.household_id; actor := me(hh);
  perform require(actor is not null, 'forbidden');
  perform require(e.status <> 'cancelled', 'dose_cancelled', 'Lần uống này đã huỷ (đợt đã kết thúc)');
  -- Không ghi trước cho ngày mai trở đi (theo giờ của gia đình).
  perform require(e.scheduled_date <= (now() at time zone (select timezone from households where id = hh))::date,
                  'dose_in_future', 'Chưa đến ngày của lần uống này');
  select r2.* into r from regimens r2 join regimen_slots s on s.regimen_id = r2.id where s.id = e.regimen_slot_id;
  perform require(p_status in ('taken','given','skipped','adjusted'), 'invalid_status');
  if p_task is not null then
    select * into t from tasks where id = p_task for update;
    perform require(t.dose_event_id = e.id, 'task_mismatch');
    perform require(t.assignee_member_id = actor, 'forbidden', 'Chỉ người được giao mới xác nhận nhiệm vụ');
    -- Đã nhận nhiệm vụ KHÔNG có nghĩa là đã cho uống; nhưng phải nhận rồi mới được xác nhận.
    perform require(t.status in ('accepted','in_progress')
                    or (t.status = 'overdue' and exists (select 1 from task_transitions x
                        where x.task_id = t.id and x.to_status = 'accepted')),
                    'task_not_active', 'Nhiệm vụ phải được nhận trước khi xác nhận đã cho uống: ' || t.status);
  else
    perform require(can_member(e.member_id, 'log'), 'forbidden');
  end if;
  -- Đã có ghi nhận hiệu lực => xung đột (ví dụ hai máy cùng ghi khi offline). Không trừ kho lần hai.
  select id into existing from dose_logs where dose_event_id = e.id;
  if existing is not null then
    insert into sync_conflicts (household_id, client_tx_id, kind, payload, existing_ref)
    values (hh, p_tx, 'duplicate_dose', jsonb_build_object('dose_event_id', e.id, 'status', p_status,
            'qty', p_qty, 'actor', actor, 'device_time', p_device_time), existing);
    res := jsonb_build_object('ok', false, 'code', 'conflict_already_recorded', 'existing_log_id', existing);
    insert into client_transactions values (p_tx, hh, 'record_dose', actor, res);
    return res;
  end if;
  q := case when p_status = 'skipped' then 0 else coalesce(p_qty, e.planned_qty) end;
  if q > 0 then perform require_step(r.medicine_id, q); end if;
  if p_status in ('taken','given') and q <> e.planned_qty then
    perform require(nullif(trim(p_reason), '') is not null, 'reason_required',
                    'Số lượng khác liều đã cấu hình, cần nhập lý do');
    p_status := 'adjusted';
  end if;
  if p_status = 'adjusted' then perform require(nullif(trim(p_reason), '') is not null, 'reason_required'); end if;
  insert into dose_logs (household_id, dose_event_id, member_id, medicine_id, cabinet_id, status, qty, reason,
                         performed_by, confirmed_by, task_id, client_tx_id, device_time)
  values (hh, e.id, e.member_id, r.medicine_id, r.cabinet_id, p_status, q, p_reason,
          actor, actor, p_task, p_tx, p_device_time) returning id into lid;
  if q > 0 then
    parts := fefo_take(hh, r.medicine_id, r.cabinet_id, q, 'consume', p_tx, actor, lid, p_reason);
  else parts := '[]'; end if;
  update dose_events set status = p_status where id = e.id;
  if p_task is not null then
    update tasks set status = 'completed', version = version + 1 where id = t.id;
    insert into task_transitions (task_id, from_status, to_status, actor) values (t.id, t.status, 'completed', actor);
  end if;
  res := jsonb_build_object('ok', true, 'dose_log_id', lid, 'status', p_status, 'qty', q, 'batches', parts);
  insert into client_transactions values (p_tx, hh, 'record_dose', actor, res);
  return res;
end $$;
-- ===== 0009_dot_c.sql =====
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
-- ===== 0010_dot_d.sql =====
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
-- ===== 0011_anh.sql =====
-- TỦ THUỐC – Ảnh thuốc (hộp, vỉ, chai, hoá đơn): lưu bản rõ nét trong kho ảnh RIÊNG TƯ của Supabase Storage.
-- Chỉ thêm; không xoá, không sửa dữ liệu đang có. Chạy lại an toàn.
-- Đường dẫn ảnh: <household_id>/<medicine_id>/<uuid>.jpg (ảnh lớn) và <uuid>-nho.jpg (ảnh nhỏ cho danh sách).
-- Xem ảnh bằng đường dẫn có chữ ký, hết hạn sau 1 giờ; không có đường dẫn công khai.
set search_path = medicine, public;
-- Kho ảnh riêng tư, mỗi tệp tối đa 10 MB, chỉ nhận ảnh.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('tu-thuoc', 'tu-thuoc', false, 10485760, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
-- Lấy household từ thư mục đầu tiên của đường dẫn (trả null nếu không đúng dạng, không báo lỗi).
create or replace function storage_household(p_name text) returns uuid
language sql immutable as $$
  select case when split_part(p_name, '/', 1) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
              then split_part(p_name, '/', 1)::uuid end
$$;
grant execute on function storage_household(text) to authenticated;
drop policy if exists tu_thuoc_anh_xem on storage.objects;
drop policy if exists tu_thuoc_anh_them on storage.objects;
drop policy if exists tu_thuoc_anh_xoa on storage.objects;
-- Xem: thành viên của gia đình.
create policy tu_thuoc_anh_xem on storage.objects for select to authenticated
  using (bucket_id = 'tu-thuoc' and medicine.is_member_of(medicine.storage_household(name)));
-- Thêm: thành viên, chỉ vào thư mục của gia đình mình, thư mục thứ hai phải là một thuốc của gia đình.
create policy tu_thuoc_anh_them on storage.objects for insert to authenticated
  with check (bucket_id = 'tu-thuoc' and medicine.is_member_of(medicine.storage_household(name))
    -- Ghi rõ objects.name: bảng medicines cũng có cột name.
    and exists (select 1 from medicine.medicines m
                where m.household_id = medicine.storage_household(objects.name) and m.id::text = split_part(objects.name, '/', 2)));
-- Xoá: quản trị viên, hoặc chính người đã tải lên.
create policy tu_thuoc_anh_xoa on storage.objects for delete to authenticated
  using (bucket_id = 'tu-thuoc' and (medicine.is_admin(medicine.storage_household(name)) or owner_id = auth.uid()::text));
-- Thông tin ảnh: thêm ảnh nhỏ và kích thước.
alter table medicine_photos add column if not exists thumb_path text;
alter table medicine_photos add column if not exists width int;
alter table medicine_photos add column if not exists height int;
alter table medicine_photos add column if not exists caption text;
-- Siết quyền: ai cũng xem/thêm được trong gia đình, nhưng chỉ quản trị viên hoặc người thêm mới xoá được; không ai sửa.
drop policy if exists photo_write on medicine_photos;
drop policy if exists photo_insert on medicine_photos;
drop policy if exists photo_delete on medicine_photos;
create policy photo_insert on medicine_photos for insert
  with check (is_member_of(household_id) and created_by = me(household_id)
    and exists (select 1 from medicines m where m.id = medicine_id and m.household_id = medicine_photos.household_id)
    and storage_household(storage_path) = household_id and split_part(storage_path, '/', 2) = medicine_id::text
    and (thumb_path is null or (storage_household(thumb_path) = household_id and split_part(thumb_path, '/', 2) = medicine_id::text)));
create policy photo_delete on medicine_photos for delete
  using (is_admin(household_id) or created_by = me(household_id));
revoke update on medicine_photos from authenticated;
grant select, insert, delete on medicine_photos to authenticated;
-- Sao lưu: thêm danh sách ảnh (chỉ thông tin, không gồm tệp ảnh).
create or replace function export_tables(p_household uuid) returns jsonb
language plpgsql stable security definer set search_path = medicine, public as $$
declare out jsonb := '{}'; t text; j jsonb;
begin
  foreach t in array array['households','members','member_permissions','health_profiles','cabinets','medicines',
                           'unit_conversions','batches','purchases','stock_movements','regimens','regimen_slots',
                           'dose_events','dose_logs','tasks','task_transitions','alert_settings','medicine_photos'] loop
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
revoke all on function export_tables(uuid) from public, anon, authenticated;
-- ===== 0012_khoi_phuc_anh.sql =====
-- 0012: Khôi phục cả danh sách ảnh thuốc (trước đây bản sao lưu có ảnh nhưng khôi phục bỏ qua),
-- và sửa thứ tự chèn để khôi phục toàn bộ sang gia đình mới không bị lỗi khoá ngoại.
-- Chỉ thay hàm restore_household; không đổi bảng, không đụng dữ liệu đang có.
set search_path = medicine, public;
create or replace function restore_household(p_household uuid, p_backup jsonb, p_apply boolean default false)
returns jsonb language plpgsql security definer set search_path = medicine, public as $$
declare
  src uuid; d jsonb := p_backup->'data'; t text; n int; res jsonb := '{}'; total int := 0; bad int;
  same boolean; mid uuid := me(p_household); r record; pk text; cols text;
  -- Thứ tự chèn theo khoá ngoại (bảng được trỏ tới chèn trước): quyền xem trỏ tới kho, lần uống trỏ tới việc,
  -- nhập/xuất kho trỏ tới lần uống. Thứ tự cũ làm hỏng khôi phục toàn bộ sang gia đình mới.
  tabs text[] := array['members','cabinets','member_permissions','health_profiles','medicines','unit_conversions','medicine_photos',
                       'batches','purchases','regimens','regimen_slots','dose_events','tasks','task_transitions','dose_logs',
                       'stock_movements','alert_settings'];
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
  -- Ảnh thuốc: đường dẫn tệp phải là <gia đình>/<thuốc của dòng đó>/<tên tệp>, không có "..".
  -- Khôi phục sang gia đình mới thì đổi thư mục gốc sang gia đình mới (tệp ảnh do app tải lại từ bản .zip).
  perform require(not exists (select 1 from _rs where tbl = 'medicine_photos' and (
      coalesce(row->>'storage_path', '') !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[A-Za-z0-9._-]+$'
      or split_part(row->>'storage_path', '/', 1) <> src::text or split_part(row->>'storage_path', '/', 2) <> row->>'medicine_id'
      or position('..' in row->>'storage_path') > 0
      or (row->>'thumb_path' is not null and (row->>'thumb_path' !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[A-Za-z0-9._-]+$'
          or split_part(row->>'thumb_path', '/', 1) <> src::text or split_part(row->>'thumb_path', '/', 2) <> row->>'medicine_id'
          or position('..' in row->>'thumb_path') > 0)))), 'invalid_backup');
  update _rs set row = row || jsonb_build_object(
      'storage_path', p_household::text || substr(row->>'storage_path', 37),
      'thumb_path', case when row->>'thumb_path' is null then null else p_household::text || substr(row->>'thumb_path', 37) end)
  where tbl = 'medicine_photos' and not same;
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
revoke all on function restore_household(uuid, jsonb, boolean) from public, anon;
grant execute on function restore_household(uuid, jsonb, boolean) to authenticated;
-- ===== 0013_trung_tam_thong_bao.sql =====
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
-- ===== 0014_chi_phi_theo_nguoi.sql =====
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
-- ===== 0015_anh_dai_dien.sql =====
-- 0015: Ảnh đại diện người nhà. Ảnh nằm trong kho ảnh riêng tư "tu-thuoc", thư mục <gia đình>/anh-dai-dien/<người>/.
-- Chỉ chính người đó (nếu có tài khoản) hoặc quản trị viên mới đổi được ảnh. Không đổi bảng; không sửa dữ liệu đang có.
set search_path = medicine, public;
-- Tải ảnh lên: thư mục thuốc như cũ, hoặc thư mục ảnh đại diện của người mình được đổi.
drop policy if exists tu_thuoc_anh_them on storage.objects;
create policy tu_thuoc_anh_them on storage.objects for insert to authenticated
  with check (bucket_id = 'tu-thuoc' and medicine.is_member_of(medicine.storage_household(name))
    and (
      -- Ghi rõ objects.name: bảng medicines cũng có cột name.
      exists (select 1 from medicine.medicines m
              where m.household_id = medicine.storage_household(objects.name) and m.id::text = split_part(objects.name, '/', 2))
      or (split_part(objects.name, '/', 2) = 'anh-dai-dien'
          and exists (select 1 from medicine.members mb
                      where mb.household_id = medicine.storage_household(objects.name) and mb.id::text = split_part(objects.name, '/', 3)
                        and (mb.user_id = auth.uid() or medicine.is_admin(mb.household_id))))
    ));
create or replace function set_member_avatar(p_member uuid, p_path text) returns void
language plpgsql security definer set search_path = medicine, public as $$
declare mb members;
begin
  select * into mb from members where id = p_member;
  perform require(mb.id is not null and (mb.user_id = auth.uid() or is_admin(mb.household_id)), 'forbidden');
  perform require(p_path is null or p_path ~ ('^' || mb.household_id || '/anh-dai-dien/' || mb.id || '/[A-Za-z0-9-]+\.jpg$'), 'invalid_path');
  update members set avatar_path = p_path where id = p_member;
end $$;
revoke all on function set_member_avatar(uuid, text) from public, anon;
grant execute on function set_member_avatar(uuid, text) to authenticated, service_role;
-- ===== 0016_tro_ly_ai.sql =====
-- TRỢ LÝ AI: đếm lượt hỏi mỗi ngày của từng gia đình để chặn phát sinh phí ngoài ý muốn.
-- Không lưu câu hỏi hay câu trả lời. Hạn mức nằm ở Edge Function tro-ly-ai; ở đây chỉ đếm.
create table if not exists public.ai_usage (
  family_id uuid not null references public.families(id) on delete cascade,
  day       date not null,
  turns     int  not null default 0,
  primary key (family_id, day)
);
alter table public.ai_usage enable row level security;
revoke all on public.ai_usage from public, anon, authenticated;
-- Tính thêm một lượt cho gia đình của người đang đăng nhập, trả về tổng lượt hôm nay (giờ Việt Nam).
create or replace function public.ai_take_turn() returns int
language plpgsql security definer set search_path = public as $$
declare f uuid := my_family(); n int;
begin
  if f is null then raise exception 'no_family'; end if;
  insert into ai_usage as u (family_id, day, turns) values (f, (now() at time zone 'Asia/Ho_Chi_Minh')::date, 1)
  on conflict (family_id, day) do update set turns = u.turns + 1
  returning turns into n;
  return n;
end $$;
revoke all on function public.ai_take_turn() from public, anon;
grant execute on function public.ai_take_turn() to authenticated;
