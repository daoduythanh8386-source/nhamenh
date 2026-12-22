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
