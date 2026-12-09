// Định dạng kiểu Việt Nam: dấu phẩy thập phân, ngày dd/mm/yyyy.
const nf = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 3 });
const money = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 });

export const fmtNum = (n: number | string | null | undefined) => (n == null || n === '' ? '' : nf.format(Number(n)));
export const fmtMoney = (n: number | string | null | undefined) => (n == null || n === '' ? '' : `${money.format(Math.round(Number(n)))} đ`);
export const fmtQty = (n: number | string, unit: string) => `${fmtNum(n)} ${unit}`;

export function fmtDate(d: string | null | undefined): string {
  if (!d) return '';
  const [y, m, day] = d.slice(0, 10).split('-');
  return `${day}/${m}/${y}`;
}

export function todayISO(now = new Date()): string {
  // Ngày theo giờ Việt Nam (UTC+7), không phụ thuộc múi giờ của máy.
  const t = new Date(now.getTime() + 7 * 3600 * 1000);
  return t.toISOString().slice(0, 10);
}

export function daysBetween(fromISO: string, toISO: string): number {
  return Math.round((Date.parse(toISO) - Date.parse(fromISO)) / 86400000);
}

// Đọc số người dùng gõ: chấp nhận "0,5" hoặc "0.5".
export function parseNum(s: string): number | null {
  const t = s.trim().replace(/\s/g, '').replace(',', '.');
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}
