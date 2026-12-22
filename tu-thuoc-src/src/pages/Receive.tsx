import { useMemo, useState } from 'react';
import { useApp } from '../ctx';
import { receiveStock } from '../lib/api';
import { useCabinets, useConversions, useMedicines, usePermissions } from '../lib/data';
import { friendlyError } from '../lib/errors';
import { fmtMoney, fmtNum, parseNum, todayISO } from '../lib/format';
import { atLeast, cabinetLevel } from '../lib/perm';
import { toBase } from '../lib/units';
import { LabelScanner } from '../components/LabelScanner';
import { takeScan } from '../components/MedicineForm';
import { Field, go, hashQuery, Loading, Page, useOnline, useToast } from '../components/ui';

// Tiền gõ kiểu Việt Nam: "120.000" hoặc "120000" đều là 120 nghìn đồng.
export function parseMoney(s: string): number | null {
  const t = s.replace(/[.\s,đ₫]/g, '');
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? n : NaN;
}

export default function Receive() {
  const { ctx } = useApp();
  const toast = useToast();
  const online = useOnline();
  const meds = useMedicines(), cabs = useCabinets(), convs = useConversions(), perms = usePermissions();
  const q = hashQuery();
  const [medId, setMedId] = useState(q.get('thuoc') ?? '');
  const [cabId, setCabId] = useState(q.get('kho') ?? '');
  const [parts, setParts] = useState<Record<string, string>>({});
  // Điền sẵn số lô / hạn dùng nếu vừa chụp vỏ khi thêm thuốc này.
  const [pre] = useState(() => (q.get('thuoc') ? takeScan(q.get('thuoc')!) : null));
  const [expiry, setExpiry] = useState(pre?.expiry_date ?? '');
  const [lot, setLot] = useState(pre?.lot_no ?? '');
  const [bought, setBought] = useState(todayISO());
  const [price, setPrice] = useState('');
  const [place, setPlace] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const med = meds.data?.find((m) => m.id === medId);
  const myConvs = useMemo(() => (convs.data ?? []).filter((c) => c.medicine_id === medId).sort((a, b) => b.base_qty - a.base_qty), [convs.data, medId]);
  const units = med ? [...myConvs.map((c) => c.unit), med.base_unit] : [];
  const writable = (cabs.data ?? []).filter((c) => atLeast(cabinetLevel(c, ctx, perms.data ?? []), 'log'));
  const today = todayISO();

  let total: number | null = null;
  let partErr: string | null = null;
  if (med) {
    const nums: Record<string, number> = {};
    for (const u of units) {
      if (!parts[u]?.trim()) continue;
      const n = parseNum(parts[u]);
      if (n == null || n < 0) { partErr = `Số lượng "${u}" không hợp lệ.`; break; }
      nums[u] = n;
    }
    if (!partErr) total = toBase(nums, med.base_unit, myConvs);
  }
  const money = parseMoney(price);

  const submit = async () => {
    setErr(null);
    if (!med || !cabId) return setErr('Chọn thuốc và kho.');
    if (partErr) return setErr(partErr);
    if (!total || total <= 0) return setErr('Nhập số lượng.');
    if (!expiry) return setErr('Cần nhập hạn dùng in trên hộp.');
    if (expiry < today) return setErr('Thuốc đã hết hạn, không nhập vào kho.');
    if (Number.isNaN(money)) return setErr('Giá không hợp lệ.');
    if (bought > today) return setErr('Ngày mua không được ở tương lai.');
    const p: Record<string, number> = {};
    for (const u of units) if (parts[u]?.trim()) p[u] = parseNum(parts[u])!;
    setBusy(true);
    try {
      const r = await receiveStock({ medicine: med.id, cabinet: cabId, parts: p, expiry, totalPrice: money ?? null, purchasedOn: bought, place: place.trim() || null, lot: lot.trim() || null });
      toast(`Đã nhập ${fmtNum(r.qty)} ${med.base_unit} ${med.name}.`);
      go(`kho/${cabId}`);
    } catch (e) { setErr(friendlyError(e)); } finally { setBusy(false); }
  };

  return (
    <Page title="Nhập kho" back="">
      {(meds.loading && !meds.data) && <Loading />}
      {!online && <div className="alert warn">Đang mất mạng. Nhập kho cần có mạng để không bị trùng hoặc sai tồn.</div>}
      <div className="card">
        <Field label="Thuốc">
          <select className="input" value={medId} onChange={(e) => { setMedId(e.target.value); setParts({}); }}>
            <option value="">Chọn thuốc</option>{(meds.data ?? []).map((m) => <option key={m.id} value={m.id}>{m.name}{m.strength ? ` (${m.strength})` : ''}</option>)}
          </select>
        </Field>
        {meds.data && meds.data.length === 0 && <a href="#/thuoc?moi=1">Chưa có thuốc nào, thêm thuốc trước.</a>}
        <Field label="Vào kho">
          <select className="input" value={cabId} onChange={(e) => setCabId(e.target.value)}>
            <option value="">Chọn kho</option>{writable.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Field>
      </div>
      {med && (
        <div className="card">
          <h2>Số lượng</h2>
          <div className="grid2">
            {units.map((u) => (
              <Field key={u} label={u}><input className="input" inputMode="decimal" value={parts[u] ?? ''} onChange={(e) => setParts({ ...parts, [u]: e.target.value })} /></Field>
            ))}
          </div>
          {myConvs.length === 0 && <p className="muted small">Muốn nhập theo hộp/vỉ? Thêm quy đổi đơn vị ở <a href={`#/thuoc/${med.id}`}>trang thuốc</a>.</p>}
          <p aria-live="polite"><b>Tổng: {total != null ? `${fmtNum(total)} ${med.base_unit}` : '—'}</b></p>
          {partErr && <div className="alert error">{partErr}</div>}
        </div>
      )}
      <div className="card">
        <div className="grid2">
          {pre && <div className="alert info">Số lô và hạn dùng được điền từ ảnh vỏ thuốc vừa chụp. Hãy soát lại với chữ trên hộp.</div>}
          <LabelScanner title="Chụp vỏ để đọc số lô, hạn dùng" keys={['lot_no', 'expiry_date']}
            onApply={(v) => { if (v.lot_no) setLot(v.lot_no); if (v.expiry_date) setExpiry(v.expiry_date); toast('Đã điền. Hãy soát lại trước khi lưu.'); }} />
          <Field label="Hạn dùng in trên hộp (bắt buộc)"><input className="input" type="date" min={today} value={expiry} onChange={(e) => setExpiry(e.target.value)} /></Field>
          <Field label="Số lô"><input className="input" value={lot} onChange={(e) => setLot(e.target.value)} /></Field>
          <Field label="Ngày mua"><input className="input" type="date" max={today} value={bought} onChange={(e) => setBought(e.target.value)} /></Field>
          <Field label="Tổng tiền (đồng)" hint={money && !Number.isNaN(money) ? `${fmtMoney(money)}${total ? ` · ${fmtMoney(money / total)}/${med?.base_unit}` : ''}` : 'Để trống nếu không nhớ'}>
            <input className="input" inputMode="numeric" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="120.000" /></Field>
        </div>
        <Field label="Nơi mua"><input className="input" value={place} onChange={(e) => setPlace(e.target.value)} placeholder="Nhà thuốc…" /></Field>
      </div>
      {err && <div className="alert error" role="alert">{err}</div>}
      <button className="btn primary block" disabled={busy || !online} onClick={submit}>{busy ? 'Đang lưu…' : 'Nhập kho'}</button>
    </Page>
  );
}
