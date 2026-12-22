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

