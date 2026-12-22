// Quy đổi đơn vị phía máy (để xem trước). Máy chủ vẫn tự tính lại trong to_base_qty, đây chỉ là hiển thị.
export interface Conversion { unit: string; base_qty: number }

export function toBase(parts: Record<string, number>, baseUnit: string, conversions: Conversion[]): number {
  let total = 0;
  for (const [unit, n] of Object.entries(parts)) {
    if (!n) continue;
    if (unit === baseUnit) { total += n; continue; }
    const c = conversions.find((x) => x.unit === unit);
    if (!c) throw new Error(`unknown_unit: ${unit}`);
    total += n * Number(c.base_qty);
  }
  return Math.round(total * 1000) / 1000;
}

// Có phải bội số của bước nhỏ nhất không (làm tròn 3 chữ số như numeric(12,3)).
export function isMultipleOfStep(qty: number, step: number): boolean {
  if (step <= 0) return false;
  const q = Math.round(qty * 1000);
  const s = Math.round(step * 1000);
  return q % s === 0;
}

// Diễn giải số lượng theo đơn vị lớn nhất, ví dụ 25 viên với hộp=20, vỉ=10 => "1 hộp, 5 viên".
export function describe(qty: number, baseUnit: string, conversions: Conversion[]): string {
  const sorted = [...conversions].sort((a, b) => Number(b.base_qty) - Number(a.base_qty));
  let rest = Math.round(qty * 1000);
  const out: string[] = [];
  for (const c of sorted) {
    const size = Math.round(Number(c.base_qty) * 1000);
    if (size <= 0) continue;
    const k = Math.floor(rest / size);
    if (k > 0) { out.push(`${k} ${c.unit}`); rest -= k * size; }
  }
  if (rest > 0 || out.length === 0) out.push(`${(rest / 1000).toLocaleString('vi-VN')} ${baseUnit}`);
  return out.join(', ');
}
