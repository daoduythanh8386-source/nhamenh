// Tách thông tin từ chữ đọc được trên vỏ thuốc (tiếng Việt và tiếng Anh).
// Chỉ GỢI Ý để người dùng kiểm tra và sửa; không bao giờ tự lưu. Không suy ra công dụng hay liều dùng.

export interface Line { text: string; height: number; conf: number }
export interface Found { value: string; conf: number; note?: string }
export interface LabelFields {
  name?: Found; active_ingredient?: Found; strength?: Found; dosage_form?: Found; base_unit?: Found;
  manufacturer?: Found; registration?: Found; lot_no?: Found; mfg_date?: Found; expiry_date?: Found; storage?: Found;
}

const strip = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D');
const clean = (s: string) => s.replace(/[|_~`^"“”«»]+/g, ' ').replace(/\s+/g, ' ').trim();

// Ngày: dd/mm/yyyy, dd-mm-yy, dd.mm.yyyy, yyyy-mm-dd, mm/yyyy, mm/yy, "MAR 2028", "03 2028".
const MONTHS: Record<string, number> = { JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12 };
const pad = (n: number) => String(n).padStart(2, '0');
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const year = (y: string) => (y.length === 2 ? 2000 + Number(y) : Number(y));
const valid = (y: number, m: number, d: number) => y >= 2000 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= lastDay(y, m);

export function parseDate(raw: string): { iso: string; monthOnly: boolean } | null {
  // Sửa nhầm lẫn thường gặp khi đọc số: O→0, l/I→1, S→5 (chỉ trong cụm có số).
  const s = raw.toUpperCase().replace(/(?<=\d)[O](?=\d)|(?<=\d)O\b|\bO(?=\d)/g, '0').replace(/(?<=\d)[IL](?=\d)/g, '1');
  let m = s.match(/\b(\d{4})[./-](\d{1,2})[./-](\d{1,2})\b/);
  if (m && valid(+m[1], +m[2], +m[3])) return { iso: `${m[1]}-${pad(+m[2])}-${pad(+m[3])}`, monthOnly: false };
  m = s.match(/\b(\d{1,2})\s?[./-]\s?(\d{1,2})\s?[./-]\s?(\d{4}|\d{2})\b/);
  if (m && valid(year(m[3]), +m[2], +m[1])) return { iso: `${year(m[3])}-${pad(+m[2])}-${pad(+m[1])}`, monthOnly: false };
  m = s.match(/\b(\d{1,2})\s?[./-]\s?(\d{4})\b/) ?? s.match(/\b(\d{1,2})\s?[./-]\s?(\d{2})\b/);
  if (m) { const y = year(m[2]), mo = +m[1]; if (valid(y, mo, 1)) return { iso: `${y}-${pad(mo)}-${pad(lastDay(y, mo))}`, monthOnly: true }; }
  m = s.match(/\b(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)[A-Z]*\.?\s?[-/]?\s?(\d{4}|\d{2})\b/);
  if (m) { const y = year(m[2]), mo = MONTHS[m[1]]; if (valid(y, mo, 1)) return { iso: `${y}-${pad(mo)}-${pad(lastDay(y, mo))}`, monthOnly: true }; }
  return null;
}

// Tìm giá trị đứng sau nhãn (cùng dòng, hoặc dòng kế tiếp nếu dòng nhãn không có giá trị).
function after(lines: Line[], label: RegExp, take: (rest: string) => string | null): Found | undefined {
  for (let i = 0; i < lines.length; i++) {
    const plain = strip(lines[i].text);
    const m = plain.match(label);
    if (!m) continue;
    const idx = (m.index ?? 0) + m[0].length;
    const rest = lines[i].text.slice(idx).replace(/^[\s:.\-–#]+/, '');
    const v = take(rest) ?? (lines[i + 1] ? take(lines[i + 1].text) : null);
    if (v) return { value: v, conf: lines[i].conf };
  }
  return undefined;
}

const STRENGTH = /(\d+(?:[.,]\d+)?)\s?(mg|mcg|µg|ug|g|ml|IU|UI|%)(\s?\/\s?(?:\d+(?:[.,]\d+)?\s?)?(?:ml|g|viên|vien|gói|goi|liều|lieu))?(?![a-z])/i;
const FORMS: [RegExp, string, string][] = [
  [/vien nen bao phim|film[- ]coated tablet/i, 'viên nén bao phim', 'viên'],
  [/vien nen sui|effervescent/i, 'viên sủi', 'viên'],
  [/vien nang mem|soft capsule/i, 'viên nang mềm', 'viên'],
  [/vien nang|capsule/i, 'viên nang', 'viên'],
  [/vien ngam|lozenge/i, 'viên ngậm', 'viên'],
  [/vien nen|tablet/i, 'viên nén', 'viên'],
  [/thuoc nho mat|eye drop/i, 'thuốc nhỏ mắt', 'giọt'],
  [/thuoc nho mui|nasal drop/i, 'thuốc nhỏ mũi', 'giọt'],
  [/xit|spray/i, 'thuốc xịt', 'lần xịt'],
  [/siro|sirô|syrup/i, 'siro', 'ml'],
  [/hon dich|suspension/i, 'hỗn dịch', 'ml'],
  [/dung dich|solution/i, 'dung dịch', 'ml'],
  [/thuoc bot|bot pha|cốm|com pha|granule|powder|goi/i, 'thuốc bột / cốm', 'gói'],
  [/thuoc mo|ointment/i, 'thuốc mỡ', 'g'],
  [/kem boi|cream/i, 'kem bôi', 'g'],
  [/gel/i, 'gel', 'g'],
];
// Dòng mang tính nhãn, không phải tên thuốc.
const NOT_NAME = /ta duoc|vua du|thanh phan|hoat chat|composition|chi dinh|indication|lieu|dosage|cach dung|bao quan|storage|sdk|so dang ky|reg|lo sx|so lo|batch|lot|nsx|hsd|han dung|exp|mfg|san xuat|manufactur|cong ty|company|doc ky|read|de xa|keep out|hop \d|box of|vi x|gmp|who|tieu chuan|ts:|rx|thuoc ban theo don|prescription/i;

export function parseLabel(lines: Line[]): LabelFields {
  const L = lines.map((l) => ({ ...l, text: clean(l.text) })).filter((l) => l.text.length > 1);
  const all = L.map((l) => l.text).join('\n');
  const out: LabelFields = {};

  out.expiry_date = after(L, /\b(han su dung|han dung|hsd|hd|exp(?:iry)?(?:\s?date)?|use before|expiration date)\b/i, (r) => {
    const d = parseDate(r); return d ? d.iso + (d.monthOnly ? '|m' : '') : null;
  });
  if (out.expiry_date?.value.endsWith('|m')) { out.expiry_date.value = out.expiry_date.value.slice(0, -2); out.expiry_date.note = 'Vỏ chỉ ghi tháng/năm: đã lấy ngày cuối tháng.'; }
  out.mfg_date = after(L, /\b(ngay san xuat|ngay sx|nsx|mfg(?:\.|\s?date)?|mfd|manufacturing date|date of manufacture)\b/i, (r) => parseDate(r)?.iso ?? null);
  out.lot_no = after(L, /\b(so\s?lo\s?(?:san xuat|sx)?|lo\s?sx|s\w{2,4}\s?sx|lot(?:\s?no)?|batch(?:\s?no)?|b\.?\s?no)\b\.?/i, (r) => {
    const m = r.match(/^([A-Z0-9][A-Z0-9\-/.]{1,19})/i); return m ? m[1].replace(/[.\-/]$/, '').toUpperCase() : null;
  });
  const reg = strip(all).match(/\b(VD|VN|QLDB|GC|VS|VNA|VNB)\s?-\s?(\d{3,6})\s?-\s?(\d{2})\b/i);
  if (reg) out.registration = { value: `${reg[1].toUpperCase()}-${reg[2]}-${reg[3]}`, conf: 80 };

  // Hoạt chất: dòng sau "Thành phần/Hoạt chất/Composition/Mỗi viên chứa".
  out.active_ingredient = after(L, /\b(hoat chat|thanh phan(?: hoat chat)?|composition|moi [^:]{0,20}chua|each [a-z ]*contains)\b[^:]*:?/i, (r) => {
    const t = r.replace(/\.{2,}|…/g, ' ').trim();
    const m = t.match(/^([A-Za-zÀ-ỹ][A-Za-zÀ-ỹ\s\-(),]{2,60}?)(?:\s*[:.]*\s*\d|$)/);
    const v = m ? m[1].replace(/\b(hoat chat|thanh phan)\b/gi, '').replace(/[\s(,\-]+$/, '').trim() : '';
    return v.length >= 3 && !/^(ta duoc|excipient)/i.test(strip(v)) ? v : null;
  });

  // Hàm lượng: ưu tiên dòng hoạt chất, sau đó dòng tên, sau đó bất kỳ dòng nào.
  const strengthFrom = (t: string) => { const m = t.match(STRENGTH); return m ? `${m[1].replace('.', ',')} ${m[2].toLowerCase() === 'ug' ? 'mcg' : m[2]}${m[3] ? m[3].replace(/\s+/g, ' ') : ''}`.replace(/\b(iu|ui)\b/i, 'IU') : null; };
  const actLine = L.find((l) => out.active_ingredient && l.text.includes(out.active_ingredient.value));
  const sCand = (actLine && strengthFrom(actLine.text.slice(actLine.text.indexOf(out.active_ingredient!.value)))) || null;

  // Tên thuốc: dòng chữ to nhất (theo chiều cao dòng) có chữ cái, không phải dòng nhãn, không chỉ là số.
  const named = L.filter((l) => /[A-Za-zÀ-ỹ]{3,}/.test(l.text) && !NOT_NAME.test(strip(l.text)) && !/^[\d\s.,/%-]+$/.test(l.text) && l.conf >= 40)
    .sort((a, b) => b.height - a.height);
  if (named[0]) {
    const top = named[0];
    let v = top.text.replace(/[®™©]/g, '').trim();
    // Ghép hàm lượng nằm ngay dòng tên (VD "Paracetamol 500 mg").
    const s = strengthFrom(v);
    if (s) v = v.replace(STRENGTH, '').trim() + ' ' + s.replace(/\s/g, '');
    out.name = { value: v.replace(/\s+/g, ' ').replace(/[,.;:\-–]+$/, '').trim(), conf: top.conf };
  }
  const sAny = sCand ?? (named[0] && strengthFrom(named[0].text)) ?? strengthFrom(all);
  if (sAny) out.strength = { value: sAny, conf: 70 };

  const plain = strip(all);
  const form = FORMS.find(([re]) => re.test(plain));
  if (form) { out.dosage_form = { value: form[1], conf: 70 }; out.base_unit = { value: form[2], conf: 60 }; }

  out.manufacturer = after(L, /\b(san xuat (?:tai|boi)|nha san xuat|co so san xuat|manufactured by|manufacturer|produced by)\b/i, (r) => {
    const v = r.replace(/^[:\s]+/, '').split(/\s[-–]\s|,\s*(?:\d|ki?m|lo|duong|so)/i)[0].trim(); return v.length >= 4 ? v.slice(0, 80) : null;
  });
  if (!out.manufacturer) {
    const c = L.find((l) => /^(cong ty|cty|ctcp|company|corporation|pharma|duoc pham)/i.test(strip(l.text)) || /\b(pharma|pharmaceutical|duoc pham)\b/i.test(strip(l.text)));
    if (c) out.manufacturer = { value: c.text.slice(0, 80), conf: c.conf };
  }
  out.storage = after(L, /\b(bao quan|storage|store)\b/i, (r) => {
    // Cắt phần thông tin khác in liền trên cùng dòng (nhà sản xuất, số lô...).
    const t = r.replace(/[.;,]?\s*(manufactur|s[aả]n xu[aấ]t|nsx|s[oố] l[oô]|batch|lot|exp|hsd).*$/i, '').trim();
    return t.length >= 6 ? t.slice(0, 80) : null;
  });

  for (const k of Object.keys(out) as (keyof LabelFields)[]) if (!out[k]) delete out[k];
  return out;
}
