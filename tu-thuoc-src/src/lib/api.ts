import { med, supabase } from './supabase';
import { unwrap } from './errors';

export interface Ctx {
  user_id: string; email: string; family_id: string | null; family_name: string | null;
  family_role: 'owner' | 'admin' | 'member' | null; cabinet_enabled: boolean; member_id: string | null;
  display_name: string | null; is_admin: boolean;
  settings: { timezone: string; low_stock_days: number; alert_times: string[]; expiry_warn_days: number } | null;
}
export interface Member { id: string; household_id: string; user_id: string | null; display_name: string; birth_date: string | null; notes: string | null; role: 'admin' | 'member'; active: boolean; family_member_id: string | null; avatar_path?: string | null }
export interface Cabinet { id: string; household_id: string; kind: 'personal' | 'shared' | 'reserve'; owner_member_id: string | null; name: string }
export interface Medicine {
  id: string; household_id: string; name: string; active_ingredient: string | null; strength: string | null; dosage_form: string | null;
  manufacturer: string | null; label_indications: string | null; storage_instructions: string | null; notes: string | null;
  base_unit: string; min_step: number; min_stock: number | null; low_stock_alert_enabled: boolean; version: number;
}
export interface Conversion { medicine_id: string; unit: string; base_qty: number }
export interface BatchStock {
  id: string; household_id: string; medicine_id: string; cabinet_id: string; parent_batch_id: string | null; lot_no: string | null;
  purchased_on: string | null; received_on: string; expiry_date: string; opened_on: string | null; use_within_days_after_open: number | null;
  place: string | null; available: number; effective_expiry_date: string;
}
export interface PriceStat { medicine_id: string; name: string; last_unit_price: number | null; avg_unit_price: number | null; total_spent: number }
export interface Purchase { id: string; batch_id: string; purchased_on: string; quantity: number; total_price: number; unit_price: number; place: string | null }
export interface Permission { id: string; household_id: string; grantee_member_id: string; subject_member_id: string | null; cabinet_id: string | null; level: 'view' | 'log' | 'manage'; can_view_health: boolean }
export interface HealthProfile { member_id: string; household_id: string; allergies: string | null; caution_medicines: string | null; doctor_notes: string | null; emergency_contact: string | null }
export interface Invite { family_id: string; email: string; role: 'admin' | 'member'; created_at: string; used_at: string | null }
export interface ExpiryAlert { batch_id: string; medicine_name: string; cabinet_name: string; available: number; effective_expiry: string; state: 'expired' | 'expiring' }

const tx = () => crypto.randomUUID();
// numeric của Postgres về dạng chuỗi qua REST: đổi sang số cho các cột cần tính toán.
function num<T extends object>(rows: T[], keys: (keyof T)[]): T[] {
  return rows.map((r) => {
    const o = { ...r } as Record<string, unknown>;
    for (const k of keys) if (o[k as string] != null) o[k as string] = Number(o[k as string]);
    return o as T;
  });
}

// ---------- Tài khoản, gia đình ----------
export const getContext = async () => unwrap<Ctx>(await med().rpc('my_context'));
export const createFamily = async (name: string) => unwrap<string>(await supabase.rpc('create_family', { family_name: name }));
export const enableCabinet = async () => unwrap<string>(await med().rpc('enable_cabinet'));
export const updateSettings = async (low: number, times: string[], warn: number) =>
  unwrap(await med().rpc('update_household_settings', { p_low_stock_days: low, p_alert_times: `{${times.join(',')}}`, p_expiry_warn_days: warn }));

// ---------- Thành viên, lời mời, quyền, sức khoẻ ----------
export const listMembers = async () => unwrap<Member[]>(await med().from('members').select('*').order('display_name'));
export const updateMember = async (id: string, patch: Partial<Pick<Member, 'display_name' | 'role' | 'active' | 'birth_date' | 'notes'>>) =>
  unwrap(await med().from('members').update(patch).eq('id', id).select().single());
export const setMyName = async (name: string) => unwrap(await med().rpc('set_my_display_name', { p_name: name }));
export const addProfile = async (name: string) => unwrap<string>(await med().rpc('add_profile', { p_display_name: name }));
export const listInvites = async () => unwrap<Invite[]>(await supabase.from('family_invites').select('*').order('created_at', { ascending: false }));
export const inviteMember = async (email: string, role: 'admin' | 'member') => unwrap(await supabase.rpc('invite_member', { p_email: email, p_role: role }));
export const deleteInvite = async (email: string) => unwrap(await supabase.from('family_invites').delete().eq('email', email));
export const listPermissions = async () => unwrap<Permission[]>(await med().from('member_permissions').select('*'));
export const grantPermission = async (p: Omit<Permission, 'id'>) => unwrap(await med().from('member_permissions').insert(p).select().single());
export const revokePermission = async (id: string) => unwrap(await med().from('member_permissions').delete().eq('id', id));
export const getHealth = async (memberId: string) =>
  unwrap<HealthProfile[]>(await med().from('health_profiles').select('*').eq('member_id', memberId))[0] ?? null;
export const saveHealth = async (h: Omit<HealthProfile, 'household_id'> & { household_id: string }) =>
  unwrap(await med().from('health_profiles').upsert({ ...h, updated_at: new Date().toISOString() }, { onConflict: 'member_id' }).select().single());

// ---------- Kho ----------
export const listCabinets = async () => unwrap<Cabinet[]>(await med().from('cabinets').select('*').order('name'));
export const createCabinet = async (c: Omit<Cabinet, 'id'>) => unwrap<Cabinet>(await med().from('cabinets').insert(c).select().single());
export const renameCabinet = async (id: string, name: string) => unwrap(await med().from('cabinets').update({ name }).eq('id', id).select().single());

// ---------- Thuốc ----------
export const listMedicines = async () => num(unwrap<Medicine[]>(await med().from('medicines').select('*').order('name')), ['min_step', 'min_stock']);
export const saveMedicine = async (m: Partial<Medicine> & { household_id: string; name: string }) => {
  const { id, version: _v, ...rest } = m;
  if (id) return unwrap<Medicine>(await med().from('medicines').update(rest).eq('id', id).select().single());
  return unwrap<Medicine>(await med().from('medicines').insert(rest).select().single());
};
export const listConversions = async () => num(unwrap<Conversion[]>(await med().from('unit_conversions').select('*')), ['base_qty']);
export const saveConversion = async (c: Conversion) => unwrap(await med().from('unit_conversions').upsert(c, { onConflict: 'medicine_id,unit' }).select().single());
export const deleteConversion = async (medicineId: string, unit: string) => unwrap(await med().from('unit_conversions').delete().eq('medicine_id', medicineId).eq('unit', unit));

// ---------- Tồn kho, lô, nhập/chuyển/kiểm kê/huỷ ----------
export const listStock = async () => num(unwrap<BatchStock[]>(await med().from('batch_stock').select('*').order('effective_expiry_date')), ['available']);
export const receiveStock = async (a: { medicine: string; cabinet: string; parts: Record<string, number>; expiry: string; totalPrice: number | null; purchasedOn: string; place: string | null; lot: string | null }) =>
  unwrap<{ ok: boolean; batch_id: string; qty: number }>(await med().rpc('receive_stock', {
    p_tx: tx(), p_medicine: a.medicine, p_cabinet: a.cabinet, p_parts: a.parts, p_expiry: a.expiry,
    p_total_price: a.totalPrice, p_purchased_on: a.purchasedOn, p_place: a.place, p_lot: a.lot,
  }));
export const transferStock = async (batch: string, toCabinet: string, qty: number) =>
  unwrap(await med().rpc('transfer_stock', { p_tx: tx(), p_batch: batch, p_to_cabinet: toCabinet, p_qty: qty }));
export const adjustStock = async (batch: string, counted: number, reason: string) =>
  unwrap(await med().rpc('adjust_stock', { p_tx: tx(), p_batch: batch, p_counted: counted, p_reason: reason }));
export const disposeStock = async (batch: string, qty: number, reason: string) =>
  unwrap(await med().rpc('dispose_stock', { p_tx: tx(), p_batch: batch, p_qty: qty, p_reason: reason }));
export const markOpened = async (batch: string, openedOn: string, useWithinDays: number | null) =>
  unwrap(await med().rpc('mark_batch_opened', { p_batch: batch, p_opened_on: openedOn, p_use_within_days: useWithinDays }));
export const expiryAlerts = async (household: string) =>
  num(unwrap<ExpiryAlert[]>(await med().rpc('expiry_alerts', { p_household: household })), ['available']);

// ---------- Giá ----------
export const priceStats = async () => num(unwrap<PriceStat[]>(await med().from('medicine_price_stats').select('*').order('name')), ['last_unit_price', 'avg_unit_price', 'total_spent']);
export const listPurchases = async () => num(unwrap<Purchase[]>(await med().from('purchases').select('*').order('purchased_on', { ascending: false })), ['quantity', 'total_price', 'unit_price']);

// ---------- Đợt dùng, liều trong ngày (đợt B) ----------
export type DoseSource = 'prescription' | 'label' | 'doctor_instruction';
export const DOSE_SOURCE_LABEL: Record<DoseSource, string> = {
  prescription: 'Theo đơn thuốc', label: 'Theo hướng dẫn trên nhãn / tờ hướng dẫn', doctor_instruction: 'Theo lời dặn của bác sĩ / dược sĩ',
};
export interface SlotInput { label: string; at: string; qty: number; weekdays: number[] }
export interface RegimenSlot { id: string; regimen_id: string; label: string; at_time: string; qty: number; weekdays: number[] }
export interface Regimen {
  id: string; household_id: string; member_id: string; medicine_id: string; cabinet_id: string; start_date: string; end_date: string | null;
  dose_source: DoseSource; dose_source_note: string | null; dose_confirmed_by: string; dose_confirmed_at: string;
  copied_from_regimen_id: string | null; copy_mode: 'reuse' | 'copy_edit' | 'new' | null; notes: string | null;
  status: 'active' | 'ended' | 'cancelled'; created_at: string; regimen_slots: RegimenSlot[];
}
export interface PrevConfig { regimen_id: string; start_date: string; end_date: string | null; dose_source: DoseSource; dose_source_note: string | null; notes: string | null; slots: SlotInput[] }
export interface DayDose {
  dose_event_id: string; scheduled_at: string; slot_label: string; planned_qty: number; status: string;
  member_id: string; member_name: string; regimen_id: string; medicine_id: string; medicine_name: string; base_unit: string;
  cabinet_id: string; cabinet_name: string | null; log_qty: number | null; log_status: string | null; log_reason: string | null;
  performed_by_name: string | null; recorded_at: string | null; available: number | null; can_log: boolean;
}

export const listRegimens = async (memberId: string): Promise<Regimen[]> => {
  const regs = unwrap<Omit<Regimen, 'regimen_slots'>[]>(await med().from('regimens').select('*').eq('member_id', memberId).order('start_date', { ascending: false }));
  if (!regs.length) return [];
  const slots = num(unwrap<RegimenSlot[]>(await med().from('regimen_slots').select('*').in('regimen_id', regs.map((r) => r.id)).order('at_time')), ['qty']);
  return regs.map((r) => ({ ...r, regimen_slots: slots.filter((s) => s.regimen_id === r.id) }));
};
export const previousRegimen = async (memberId: string, medicineId: string) =>
  unwrap<PrevConfig | null>(await med().rpc('previous_regimen_config', { p_member: memberId, p_medicine: medicineId }));
export const createRegimen = async (a: {
  tx: string; member: string; medicine: string; cabinet: string; start: string; end: string | null; slots: SlotInput[];
  source: DoseSource; sourceNote: string | null; mode: 'new' | 'reuse' | 'copy_edit'; copiedFrom: string | null; notes: string | null;
}) => unwrap<{ ok: boolean; regimen_id: string }>(await med().rpc('create_regimen', {
  p_tx: a.tx, p_member: a.member, p_medicine: a.medicine, p_cabinet: a.cabinet, p_start: a.start, p_end: a.end, p_slots: a.slots,
  p_dose_source: a.source, p_dose_source_note: a.sourceNote, p_copy_mode: a.mode, p_copied_from: a.copiedFrom, p_notes: a.notes,
}));
export const endRegimen = async (regimen: string, status: 'ended' | 'cancelled') =>
  unwrap<{ ok: boolean; cancelled_events: number }>(await med().rpc('end_regimen', { p_tx: tx(), p_regimen: regimen, p_status: status }));
export const ensureDoseEvents = async (household: string, from: string, to: string) =>
  unwrap<number>(await med().rpc('ensure_dose_events', { p_household: household, p_from: from, p_to: to }));
export const dayDoses = async (household: string, date: string) =>
  num(unwrap<DayDose[]>(await med().rpc('day_doses', { p_household: household, p_date: date })), ['planned_qty', 'log_qty', 'available']);

// Ghi liều / dùng lẻ: mã giao dịch do máy tạo, giữ nguyên khi gửi lại từ hàng đợi offline.
export type DoseStatus = 'taken' | 'given' | 'skipped' | 'adjusted';
export interface RecordDoseArgs { dose_event: string; status: DoseStatus; qty: number | null; reason: string | null; device_time: string; task?: string | null }
export interface AdhocArgs { medicine: string; cabinet: string; patient: string; qty: number; performed_by: string | null; reason: string | null }
export interface WriteResult { ok: boolean; code?: string; replayed?: boolean; [k: string]: unknown }
export const recordDose = async (txId: string, a: RecordDoseArgs) =>
  unwrap<WriteResult>(await med().rpc('record_dose', {
    p_tx: txId, p_dose_event: a.dose_event, p_status: a.status, p_qty: a.qty, p_reason: a.reason, p_task: a.task ?? null, p_device_time: a.device_time,
  }));
export const recordAdhoc = async (txId: string, a: AdhocArgs) =>
  unwrap<WriteResult>(await med().rpc('record_adhoc_use', {
    p_tx: txId, p_medicine: a.medicine, p_cabinet: a.cabinet, p_patient: a.patient, p_qty: a.qty, p_performed_by: a.performed_by, p_reason: a.reason,
  }));

// ---------- Giao việc, sắp hết thuốc, thông báo (đợt C) ----------
export type TaskStatus = 'pending' | 'accepted' | 'in_progress' | 'completed' | 'rejected' | 'overdue' | 'cancelled' | 'transferred';
export interface Task {
  task_id: string; status: TaskStatus; due_at: string; is_primary: boolean; dose_event_id: string; dose_status: string;
  patient_member_id: string; patient_name: string; assignee_member_id: string; assignee_name: string; assigned_by_name: string;
  medicine_name: string; planned_qty: number; base_unit: string; slot_label: string; cabinet_name: string | null;
  available: number | null; last_reason: string | null; mine: boolean; assigned_by_me: boolean;
}
export interface LowStock {
  medicine_id: string; cabinet_id: string; medicine_name: string; cabinet_name: string; base_unit: string; member_names: string | null;
  available: number; daily: number; days: number | null; min_stock: number | null; snoozed_until: string | null;
}
export const myTasks = async (household: string) =>
  num(unwrap<Task[]>(await med().rpc('my_tasks', { p_household: household })), ['planned_qty', 'available']);
export const assignTask = async (doseEvent: string, assignee: string) =>
  unwrap<WriteResult>(await med().rpc('assign_task', { p_tx: tx(), p_dose_event: doseEvent, p_assignee: assignee, p_primary: true }));
export const transitionTask = async (task: string, to: TaskStatus, reason: string | null = null, newAssignee: string | null = null) =>
  unwrap<WriteResult>(await med().rpc('transition_task', { p_tx: tx(), p_task: task, p_to: to, p_reason: reason, p_new_assignee: newAssignee }));
export const lowStock = async (household: string) =>
  num(unwrap<LowStock[]>(await med().rpc('low_stock_status', { p_household: household })), ['available', 'daily', 'days', 'min_stock']);
export const snoozeAlert = async (household: string, medicine: string, cabinet: string, until: string | null, disabled = false) =>
  unwrap(await med().from('alert_settings').upsert({ household_id: household, medicine_id: medicine, cabinet_id: cabinet, snoozed_until: until, disabled },
    { onConflict: 'medicine_id,cabinet_id' }).select().single());
export const vapidPublicKey = async () => unwrap<string | null>(await med().rpc('get_vapid_public_key'));
export const registerPush = async (household: string, subscription: unknown) =>
  unwrap<string>(await med().rpc('register_web_push', { p_household: household, p_subscription: subscription, p_user_agent: navigator.userAgent }));
export const unregisterPush = async (endpoint: string) => unwrap(await med().rpc('unregister_web_push', { p_endpoint: endpoint }));
export const requestTestPush = async (household: string) => unwrap<string>(await med().rpc('request_test_push', { p_household: household }));

// ---------- Đợt D: báo cáo, nhật ký, sao lưu ----------
export interface AdherenceRow {
  member_id: string; member_name: string; medicine_id: string; medicine_name: string; base_unit: string;
  planned: number; done: number; adjusted: number; skipped: number; missed: number; waiting: number; qty_used: number;
}
export interface SpendingRow {
  month: string; medicine_id: string; medicine_name: string; base_unit: string;
  bought_qty: number; spent: number; used_qty: number; disposed_qty: number;
}
export interface AuditRow { id: number; at: string; actor_name: string; table_name: string; op: string; summary: string | null }
export interface BackupStatus { last_download: string | null; last_auto: string | null; auto_count: number }
export interface AutoBackup { id: string; created_at: string; bytes: number }
export interface RestoreResult { added: Record<string, number>; total: number; applied: boolean; same_household: boolean; exported_at: string | null }

export const adherenceReport = async (household: string, from: string, to: string) =>
  num(unwrap<AdherenceRow[]>(await med().rpc('adherence_report', { p_household: household, p_from: from, p_to: to })),
    ['planned', 'done', 'adjusted', 'skipped', 'missed', 'waiting', 'qty_used']);
export const spendingReport = async (household: string, from: string, to: string) =>
  num(unwrap<SpendingRow[]>(await med().rpc('spending_report', { p_household: household, p_from: from, p_to: to })),
    ['bought_qty', 'spent', 'used_qty', 'disposed_qty']);
export const auditFeed = async (household: string, before: number | null, limit = 50) =>
  num(unwrap<AuditRow[]>(await med().rpc('audit_feed', { p_household: household, p_before: before, p_limit: limit })), ['id']);
export const downloadBackup = async (household: string) => unwrap<unknown>(await med().rpc('download_backup', { p_household: household }));
export const backupStatus = async (household: string) =>
  (unwrap<BackupStatus[]>(await med().rpc('backup_status', { p_household: household })))[0] ?? null;
export const listAutoBackups = async (household: string) =>
  num(unwrap<AutoBackup[]>(await med().rpc('list_auto_backups', { p_household: household })), ['bytes']);
export const getAutoBackup = async (id: string) => unwrap<unknown>(await med().rpc('get_auto_backup', { p_backup: id }));
export const restoreHousehold = async (household: string, backup: unknown, apply: boolean) =>
  unwrap<RestoreResult>(await med().rpc('restore_household', { p_household: household, p_backup: backup, p_apply: apply }));

// ---------- Trung tâm thông báo ----------
export type NoticeKind = 'dose' | 'task' | 'overdue' | 'low_stock' | 'expiry' | 'test';
export interface Notice { id: string; kind: NoticeKind; title: string; body: string; url: string; created_at: string; read_at: string | null }
export const myNotifications = async (h: string, before: string | null, limit = 30, kind: NoticeKind | null = null) =>
  unwrap<Notice[]>(await med().rpc('my_notifications', { p_household: h, p_before: before, p_limit: limit, p_kind: kind }));
export const unreadNotifications = async (h: string) => unwrap<number>(await med().rpc('unread_notifications', { p_household: h }));
export const markNotificationsRead = async (h: string, ids: string[] | null) =>
  unwrap<number>(await med().rpc('mark_notifications_read', { p_household: h, p_ids: ids }));

// ---------- Chi phí theo người nhà ----------
export interface MemberCostRow { member_id: string | null; member_name: string; bought: number; used_value: number; used_count: number; unpriced_count: number }
export const memberCostReport = async (h: string, from: string, to: string) =>
  num(unwrap<MemberCostRow[]>(await med().rpc('member_cost_report', { p_household: h, p_from: from, p_to: to })), ['bought', 'used_value']);
