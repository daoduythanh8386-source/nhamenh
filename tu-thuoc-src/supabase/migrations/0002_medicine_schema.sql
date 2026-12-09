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
