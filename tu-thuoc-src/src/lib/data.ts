import { useApp } from '../ctx';
import { useQuery } from './useQuery';
import * as api from './api';

// Các truy vấn dùng chung, lưu bản sao theo tài khoản + gia đình để xem được khi mất mạng.
const useKey = (name: string) => { const { ctx } = useApp(); return `${ctx.user_id}:${ctx.family_id}:${name}`; };
export const useMedicines = () => useQuery(useKey('medicines'), api.listMedicines);
export const useCabinets = () => useQuery(useKey('cabinets'), api.listCabinets);
export const useStock = () => useQuery(useKey('stock'), api.listStock);
export const useMembers = () => useQuery(useKey('members'), api.listMembers);
export const useConversions = () => useQuery(useKey('conversions'), api.listConversions);
export const usePermissions = () => useQuery(useKey('permissions'), api.listPermissions);
export const useExpiry = () => { const { ctx } = useApp(); return useQuery(useKey('expiry'), () => api.expiryAlerts(ctx.family_id!)); };
export const usePrices = () => useQuery(useKey('prices'), api.priceStats);
export const usePurchases = () => useQuery(useKey('purchases'), api.listPurchases);

// Tổng tồn còn hạn theo thuốc (và theo kho nếu cần).
export function totals(stock: api.BatchStock[] | undefined, today: string) {
  const byMed = new Map<string, number>();
  const byMedCab = new Map<string, number>();
  for (const b of stock ?? []) {
    if (b.available <= 0 || b.effective_expiry_date < today) continue;
    byMed.set(b.medicine_id, (byMed.get(b.medicine_id) ?? 0) + b.available);
    const k = `${b.medicine_id}|${b.cabinet_id}`;
    byMedCab.set(k, (byMedCab.get(k) ?? 0) + b.available);
  }
  return { byMed, byMedCab };
}
