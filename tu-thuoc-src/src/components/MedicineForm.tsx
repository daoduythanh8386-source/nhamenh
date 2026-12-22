import { useState } from 'react';
import { saveMedicine, type Medicine } from '../lib/api';
import { friendlyError } from '../lib/errors';
import { parseNum } from '../lib/format';
import { Field, Modal, useToast } from './ui';
import { LabelScanner, type FieldKey } from './LabelScanner';
import { uploadPhoto } from '../lib/photos';

// Số lô / hạn dùng đọc từ vỏ khi thêm thuốc: giữ tạm trên máy để điền sẵn khi nhập kho thuốc này.
export const SCAN_KEY = 'tu-thuoc.vo-thuoc';
export function takeScan(medicineId: string): { lot_no?: string; expiry_date?: string } | null {
  try {
    const j = JSON.parse(sessionStorage.getItem(SCAN_KEY) ?? 'null');
    if (j && j.medicine_id === medicineId) { sessionStorage.removeItem(SCAN_KEY); return j; }
  } catch { /* bỏ qua */ }
  return null;
}

export const BASE_UNITS = ['viên', 'ml', 'giọt', 'gói', 'ống', 'miếng', 'lần xịt', 'g', 'liều'];

export default function MedicineForm({ householdId, memberId, initial, onClose, onSaved }: {
  householdId: string; memberId: string; initial?: Medicine; onClose: () => void; onSaved: (m: Medicine) => void;
}) {
  const toast = useToast();
  const [f, setF] = useState({
    name: initial?.name ?? '', active_ingredient: initial?.active_ingredient ?? '', strength: initial?.strength ?? '',
    dosage_form: initial?.dosage_form ?? '', manufacturer: initial?.manufacturer ?? '', label_indications: initial?.label_indications ?? '',
    storage_instructions: initial?.storage_instructions ?? '', notes: initial?.notes ?? '', base_unit: initial?.base_unit ?? 'viên',
    min_step: String(initial?.min_step ?? 1).replace('.', ','), min_stock: initial?.min_stock != null ? String(initial.min_stock).replace('.', ',') : '',
    low_stock_alert_enabled: initial?.low_stock_alert_enabled ?? true,
  });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [scan, setScan] = useState<{ file: File; keep: boolean; lot_no?: string; expiry_date?: string } | null>(null);
  const applyScan = (v: Partial<Record<FieldKey, string>>, file: File) => {
    setF((o) => ({
      ...o,
      name: v.name ?? o.name, active_ingredient: v.active_ingredient ?? o.active_ingredient, strength: v.strength ?? o.strength,
      dosage_form: v.dosage_form ?? o.dosage_form, manufacturer: v.manufacturer ?? o.manufacturer,
      storage_instructions: v.storage ?? o.storage_instructions,
      base_unit: !initial && v.base_unit ? v.base_unit : o.base_unit,
      notes: v.registration && !o.notes.includes(v.registration) ? `${o.notes ? o.notes + '\n' : ''}Số đăng ký: ${v.registration}` : o.notes,
    }));
    setScan({ file, keep: true, lot_no: v.lot_no, expiry_date: v.expiry_date });
    toast('Đã điền. Hãy soát lại trước khi lưu.');
  };
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  const save = async () => {
    setErr(null);
    const step = parseNum(f.min_step);
    const minStock = f.min_stock.trim() ? parseNum(f.min_stock) : null;
    if (!f.name.trim()) return setErr('Cần nhập tên thuốc.');
    if (!step || step <= 0) return setErr('Bước nhỏ nhất phải lớn hơn 0 (ví dụ 0,5 nếu được bẻ nửa viên).');
    if (minStock != null && minStock < 0) return setErr('Tồn tối thiểu không được âm.');
    setBusy(true);
    try {
      const nul = (s: string) => s.trim() || null;
      const m = await saveMedicine({
        id: initial?.id, household_id: householdId, name: f.name.trim(), active_ingredient: nul(f.active_ingredient), strength: nul(f.strength),
        dosage_form: nul(f.dosage_form), manufacturer: nul(f.manufacturer), label_indications: nul(f.label_indications),
        storage_instructions: nul(f.storage_instructions), notes: nul(f.notes), base_unit: f.base_unit.trim(), min_step: step,
        min_stock: minStock, low_stock_alert_enabled: f.low_stock_alert_enabled,
        ...(initial ? {} : { created_by: memberId }),
      } as Partial<Medicine> & { household_id: string; name: string });
      toast(initial ? 'Đã lưu thay đổi.' : 'Đã thêm thuốc.');
      if (scan) {
        if (scan.lot_no || scan.expiry_date) sessionStorage.setItem(SCAN_KEY, JSON.stringify({ medicine_id: m.id, lot_no: scan.lot_no, expiry_date: scan.expiry_date }));
        if (scan.keep) await uploadPhoto(householdId, m.id, memberId, 'box', scan.file).catch((e) => toast(`Chưa lưu được ảnh vỏ thuốc: ${friendlyError(e)}`, 'error'));
      }
      onSaved(m);
    } catch (e) { setErr(friendlyError(e)); } finally { setBusy(false); }
  };

  return (
    <Modal title={initial ? 'Sửa thông tin thuốc' : 'Thêm thuốc'} onClose={onClose}>
      <LabelScanner keys={['name', 'active_ingredient', 'strength', 'dosage_form', 'base_unit', 'manufacturer', 'registration', 'storage', 'lot_no', 'expiry_date']} onApply={applyScan} />
      {scan && (
        <div className="alert ok">
          <label className="check"><input type="checkbox" checked={scan.keep} onChange={(e) => setScan({ ...scan, keep: e.target.checked })} /> Lưu ảnh vỏ thuốc này vào ảnh của thuốc</label>
          {(scan.lot_no || scan.expiry_date) && <p className="small">Số lô{scan.expiry_date ? ' và hạn dùng' : ''} sẽ được điền sẵn khi bạn nhập kho thuốc này.</p>}
        </div>
      )}
      <Field label="Tên thuốc (bắt buộc)"><input className="input" value={f.name} onChange={set('name')} placeholder="Như trên vỏ hộp" /></Field>
      <div className="grid2">
        <Field label="Hoạt chất"><input className="input" value={f.active_ingredient} onChange={set('active_ingredient')} /></Field>
        <Field label="Hàm lượng"><input className="input" value={f.strength} onChange={set('strength')} placeholder="500 mg" /></Field>
        <Field label="Dạng bào chế"><input className="input" value={f.dosage_form} onChange={set('dosage_form')} placeholder="viên nén, siro…" /></Field>
        <Field label="Nhà sản xuất"><input className="input" value={f.manufacturer} onChange={set('manufacturer')} /></Field>
      </div>
      <div className="grid2">
        <Field label="Đơn vị cơ sở" hint="Đơn vị nhỏ nhất để đếm: viên, ml, giọt…">
          <input className="input" list="base-units" value={f.base_unit} onChange={set('base_unit')} disabled={Boolean(initial)} />
          <datalist id="base-units">{BASE_UNITS.map((u) => <option key={u} value={u} />)}</datalist>
        </Field>
        <Field label="Bước nhỏ nhất" hint="1 = cả viên; 0,5 = được bẻ nửa viên; 0,5 ml…"><input className="input" inputMode="decimal" value={f.min_step} onChange={set('min_step')} /></Field>
      </div>
      <Field label="Công dụng theo nhãn" hint="Chép từ nhãn hoặc tờ hướng dẫn. App không tự gợi ý công dụng hay liều dùng.">
        <textarea className="input" value={f.label_indications} onChange={set('label_indications')} />
      </Field>
      <Field label="Bảo quản"><input className="input" value={f.storage_instructions} onChange={set('storage_instructions')} placeholder="Nơi khô, dưới 30°C…" /></Field>
      <Field label="Tồn tối thiểu (tuỳ chọn)" hint="Dùng cho thuốc dùng khi cần (hạ sốt…): báo khi tổng tồn còn hạn thấp hơn mức này.">
        <input className="input" inputMode="decimal" value={f.min_stock} onChange={set('min_stock')} />
      </Field>
      <label className="check"><input type="checkbox" checked={f.low_stock_alert_enabled} onChange={(e) => setF({ ...f, low_stock_alert_enabled: e.target.checked })} />Bật cảnh báo sắp hết cho thuốc này</label>
      <Field label="Ghi chú"><textarea className="input" value={f.notes} onChange={set('notes')} /></Field>
      {initial && <p className="muted small">Không đổi đơn vị cơ sở sau khi đã tạo, vì tồn kho đang tính theo đơn vị này.</p>}
      {err && <div className="alert error" role="alert">{err}</div>}
      <button className="btn primary" disabled={busy} onClick={save}>{busy ? 'Đang lưu…' : 'Lưu'}</button>
    </Modal>
  );
}
