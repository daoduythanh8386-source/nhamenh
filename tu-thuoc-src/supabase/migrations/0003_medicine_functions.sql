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
