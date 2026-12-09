import { med, supabase } from './supabase';
import { unwrap } from './errors';

export interface Ctx {
  user_id: string; email: string; family_id: string | null; family_name: string | null;
  family_role: 'owner' | 'admin' | 'member' | null; cabinet_enabled: boolean; member_id: string | null;
  display_name: string | null; is_admin: boolean;
  settings: { timezone: string; low_stock_days: number; alert_times: string[]; expiry_warn_days: number } | null;
}
export interface Member { id: string; household_id: string; user_id: string | null; display_name: string; birth_date: string | null; notes: string | null; role: 'admin' | 'member'; active: boolean; family_member_id: string | null }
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
