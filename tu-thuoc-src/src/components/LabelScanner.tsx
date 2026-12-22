import { useRef, useState } from 'react';
import type { LabelFields } from '../lib/label';
import { friendlyError } from '../lib/errors';
import { fmtDate } from '../lib/format';
import { Icon } from './icons';

export type FieldKey = keyof LabelFields;
const LABEL: Record<FieldKey, string> = {
  name: 'Tên thuốc', active_ingredient: 'Hoạt chất', strength: 'Hàm lượng', dosage_form: 'Dạng bào chế', base_unit: 'Đơn vị cơ sở',
  manufacturer: 'Nhà sản xuất', registration: 'Số đăng ký', lot_no: 'Số lô', mfg_date: 'Ngày sản xuất', expiry_date: 'Hạn dùng', storage: 'Bảo quản',
};
const isDate = (k: FieldKey) => k === 'expiry_date' || k === 'mfg_date';

// Chụp vỏ thuốc → đọc chữ ngay trên máy → hiện kết quả để người dùng KIỂM TRA, SỬA, chọn rồi mới điền vào biểu mẫu.
// Không tự lưu gì. Ô nào đọc kém (độ tin cậy thấp) được đánh dấu để soát kỹ.
export function LabelScanner({ keys, onApply, title = 'Chụp vỏ thuốc để điền nhanh' }: {
  keys: FieldKey[]; title?: string;
  onApply: (v: Partial<Record<FieldKey, string>>, file: File) => void;
}) {
  const cam = useRef<HTMLInputElement>(null), lib = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<'idle' | 'reading' | 'review'>('idle');
  const [prog, setProg] = useState<{ p: number; stage: string }>({ p: 0, stage: '' });
  const [vals, setVals] = useState<Partial<Record<FieldKey, { v: string; use: boolean; conf: number; note?: string }>>>({});
  const [text, setText] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const read = async (f: File | undefined) => {
    if (!f) return;
    setErr(null); setFile(f); setState('reading'); setProg({ p: 0, stage: 'Đang chuẩn bị ảnh' });
    try {
      const { readLabel } = await import('../lib/ocr');
      const r = await readLabel(f, (p, stage) => setProg({ p, stage }));
      const next: typeof vals = {};
      for (const k of keys) {
        const x = r.fields[k];
        if (x) next[k] = { v: x.value, use: x.conf >= 55, conf: x.conf, note: x.note };
      }
      setVals(next); setText(r.text); setState('review');
    } catch (e) { setErr(`Không đọc được ảnh: ${friendlyError(e)}`); setState('idle'); }
    finally { if (cam.current) cam.current.value = ''; if (lib.current) lib.current.value = ''; }
  };
  const apply = () => {
    const out: Partial<Record<FieldKey, string>> = {};
    for (const k of keys) { const x = vals[k]; if (x?.use && x.v.trim()) out[k] = x.v.trim(); }
    onApply(out, file!); setState('idle'); setVals({});
  };
  const found = keys.filter((k) => vals[k]);

  return (
    <div className="scan">
      {state === 'idle' && (
        <>
          <div className="row">
            <button type="button" className="btn secondary grow" onClick={() => cam.current?.click()}><Icon name="camera" size={18} />{title}</button>
            <button type="button" className="btn secondary" onClick={() => lib.current?.click()} aria-label="Chọn ảnh vỏ thuốc có sẵn"><Icon name="image" size={18} /></button>
          </div>
          <p className="muted small">Chữ được đọc ngay trên máy này, ảnh không gửi đi đâu. Chụp thẳng mặt hộp, đủ sáng, chữ không bị loá.</p>
        </>
      )}
      <input ref={cam} type="file" accept="image/*" capture="environment" hidden onChange={(e) => read(e.target.files?.[0])} />
      <input ref={lib} type="file" accept="image/*" hidden onChange={(e) => read(e.target.files?.[0])} data-testid="label-input" />
      {state === 'reading' && (
        <div className="scan-prog" role="status">
          <span>{prog.stage}… {Math.round(prog.p * 100)}%</span>
          <div className="bar"><i style={{ width: `${Math.round(prog.p * 100)}%` }} /></div>
        </div>
      )}
      {err && <div className="alert error" role="alert">{err}</div>}
      {state === 'review' && (
        <div className="scan-review">
          <div className="alert warn">Kiểm tra từng ô với chữ trên vỏ thuốc. Máy đọc có thể nhầm, nhất là số và hạn dùng. Chỉ những ô được đánh dấu mới được điền.</div>
          {found.length === 0 && <p className="muted">Không nhận ra thông tin nào. Hãy chụp lại gần hơn, thẳng mặt và đủ sáng, hoặc nhập tay.</p>}
          {found.map((k) => {
            const x = vals[k]!;
            const low = x.conf < 55;
            return (
              <div key={k} className={`scan-row${low ? ' low' : ''}`}>
                <label className="check"><input type="checkbox" aria-label={`Điền ô ${LABEL[k]}`} checked={x.use} onChange={(e) => setVals({ ...vals, [k]: { ...x, use: e.target.checked } })} /> <b>{LABEL[k]}</b></label>
                <input className="input" type={isDate(k) ? 'date' : 'text'} aria-label={LABEL[k]} value={x.v}
                  onChange={(e) => setVals({ ...vals, [k]: { ...x, v: e.target.value, use: true } })} />
                {isDate(k) && x.v && <span className="muted small">{fmtDate(x.v)}</span>}
                {x.note && <span className="muted small">{x.note}</span>}
                {low && <span className="small" style={{ color: 'var(--amber-800)' }}>Đọc chưa chắc chắn, hãy soát kỹ.</span>}
              </div>
            );
          })}
          <details><summary className="muted small">Xem toàn bộ chữ đọc được</summary><pre className="err-detail">{text || '(không có)'}</pre></details>
          <div className="row">
            <button type="button" className="btn primary grow" disabled={!found.some((k) => vals[k]?.use)} onClick={apply}>Điền vào biểu mẫu</button>
            <button type="button" className="btn" onClick={() => { setState('idle'); setVals({}); }}>Huỷ</button>
          </div>
        </div>
      )}
    </div>
  );
}
