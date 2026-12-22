import { useState } from 'react';
import { useApp } from '../ctx';
import { deleteConversion, saveConversion } from '../lib/api';
import { useCabinets, useConversions, useMedicines, usePrices, usePurchases, useStock, totals } from '../lib/data';
import { friendlyError } from '../lib/errors';
import { fmtDate, fmtMoney, fmtNum, parseNum, todayISO } from '../lib/format';
import { describe } from '../lib/units';
import MedicineForm from '../components/MedicineForm';
import { ErrorBox, Field, Loading, Modal, Page, SecTitle, Stale, useOnline, useToast } from '../components/ui';
import { PhotoGallery } from '../components/Photos';

export default function MedicineDetail({ id }: { id: string }) {
  const { ctx } = useApp();
  const meds = useMedicines(), convs = useConversions(), stock = useStock(), cabs = useCabinets(), prices = usePrices(), purchases = usePurchases();
  const online = useOnline();
  const [editing, setEditing] = useState(false);
  const [conv, setConv] = useState<{ unit: string; base_qty: string; isNew: boolean } | null>(null);
  const m = meds.data?.find((x) => x.id === id);
  if (meds.loading && !meds.data) return <Page title="Thuốc" back="thuoc"><Loading /></Page>;
  if (!m) return <Page title="Thuốc" back="thuoc"><ErrorBox msg="Không tìm thấy thuốc." /></Page>;
  const myConvs = (convs.data ?? []).filter((c) => c.medicine_id === id).sort((a, b) => b.base_qty - a.base_qty);
  const today = todayISO();
  const { byMed, byMedCab } = totals(stock.data, today);
  const total = byMed.get(id) ?? 0;
  const price = prices.data?.find((p) => p.medicine_id === id);
  const batchIds = new Set((stock.data ?? []).filter((b) => b.medicine_id === id).map((b) => b.id));
  const myPurchases = (purchases.data ?? []).filter((p) => batchIds.has(p.batch_id));

  return (
    <Page title={m.name} back="thuoc" actions={online ? <button className="btn sm" onClick={() => setEditing(true)}>Sửa</button> : undefined}>
      <Stale offline={meds.offline} at={meds.at} />
      <section className="card tight">
        <SecTitle icon="box" right={<b>{fmtNum(total)} {m.base_unit}</b>}>Tồn còn hạn</SecTitle>
        {myConvs.length > 0 && total > 0 && <p className="muted">≈ {describe(total, m.base_unit, myConvs)}</p>}
        <div className="list">
          {(cabs.data ?? []).map((c) => {
            const n = byMedCab.get(`${id}|${c.id}`);
            return n ? <a key={c.id} className="item" href={`#/kho/${c.id}`}><span className="grow">{c.name}</span><b>{fmtNum(n)} {m.base_unit}</b></a> : null;
          })}
        </div>
        <a className="btn primary" href={`#/nhap-kho?thuoc=${id}`}>＋ Nhập kho thuốc này</a>
      </section>

      <PhotoGallery medicineId={id} medicineName={m.name} />

      <section className="card tight">
        <SecTitle icon="book">Thông tin</SecTitle>
        <Info label="Hoạt chất" v={m.active_ingredient} />
        <Info label="Hàm lượng" v={m.strength} />
        <Info label="Dạng bào chế" v={m.dosage_form} />
        <Info label="Nhà sản xuất" v={m.manufacturer} />
        <Info label="Công dụng theo nhãn" v={m.label_indications} />
        <Info label="Bảo quản" v={m.storage_instructions} />
        <Info label="Ghi chú" v={m.notes} />
        <Info label="Đơn vị cơ sở" v={`${m.base_unit} (bước nhỏ nhất ${fmtNum(m.min_step)})`} />
        {m.min_stock != null && <Info label="Tồn tối thiểu" v={`${fmtNum(m.min_stock)} ${m.base_unit}${m.low_stock_alert_enabled ? '' : ' (đã tắt cảnh báo)'}`} />}
        <p className="muted small">Thông tin do gia đình tự nhập theo nhãn thuốc. App không kê đơn, không gợi ý liều.</p>
      </section>

      <section className="card tight">
        <div className="row between"><h2>Quy đổi đơn vị</h2>{online && <button className="btn sm" onClick={() => setConv({ unit: '', base_qty: '', isNew: true })}>＋ Thêm</button>}</div>
        <p className="muted small">Ví dụ: 1 hộp = 20 viên, 1 vỉ = 10 viên. Dùng khi nhập kho theo hộp, vỉ.</p>
        <div className="list">
          {myConvs.map((c) => (
            <div key={c.unit} className="row between"><span>1 {c.unit} = {fmtNum(c.base_qty)} {m.base_unit}</span>
              {online && <button className="btn sm" onClick={() => setConv({ unit: c.unit, base_qty: String(c.base_qty).replace('.', ','), isNew: false })}>Sửa</button>}</div>
          ))}
          {myConvs.length === 0 && <p className="muted">Chưa có quy đổi nào.</p>}
        </div>
      </section>

      <section className="card tight">
        <h2>Giá mua</h2>
        {price && price.last_unit_price != null ? (
          <div className="grid2">
            <div><div className="muted small">Gần nhất</div><b>{fmtMoney(price.last_unit_price)}/{m.base_unit}</b></div>
            <div><div className="muted small">Trung bình</div><b>{fmtMoney(price.avg_unit_price)}/{m.base_unit}</b></div>
            <div><div className="muted small">Tổng đã chi</div><b>{fmtMoney(price.total_spent)}</b></div>
          </div>
        ) : <p className="muted">Chưa có lần mua nào ghi giá.</p>}
        {myPurchases.length > 0 && (
          <table className="tbl"><thead><tr><th>Ngày</th><th className="num">SL</th><th className="num">Tổng</th><th>Nơi mua</th></tr></thead>
            <tbody>{myPurchases.map((p) => <tr key={p.id}><td>{fmtDate(p.purchased_on)}</td><td className="num">{fmtNum(p.quantity)}</td><td className="num">{fmtMoney(p.total_price)}</td><td>{p.place ?? ''}</td></tr>)}</tbody></table>
        )}
      </section>

      {editing && <MedicineForm householdId={ctx.family_id!} memberId={ctx.member_id!} initial={m} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); meds.reload(); }} />}
      {conv && <ConversionForm medicineId={id} baseUnit={m.base_unit} init={conv} onClose={() => setConv(null)} onDone={() => { setConv(null); convs.reload(); }} />}
    </Page>
  );
}

function Info({ label, v }: { label: string; v: string | null | undefined }) {
  if (!v) return null;
  return <div><div className="muted small">{label}</div><div style={{ whiteSpace: 'pre-wrap' }}>{v}</div></div>;
}

function ConversionForm({ medicineId, baseUnit, init, onClose, onDone }: { medicineId: string; baseUnit: string; init: { unit: string; base_qty: string; isNew: boolean }; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [unit, setUnit] = useState(init.unit);
  const [qty, setQty] = useState(init.base_qty);
  const [err, setErr] = useState<string | null>(null);
  const save = async () => {
    const n = parseNum(qty);
    if (!unit.trim() || unit.trim() === baseUnit) return setErr('Tên đơn vị phải khác đơn vị cơ sở.');
    if (!n || n <= 0) return setErr('Số lượng quy đổi phải lớn hơn 0.');
    try { await saveConversion({ medicine_id: medicineId, unit: unit.trim(), base_qty: n }); toast('Đã lưu quy đổi.'); onDone(); } catch (e) { setErr(friendlyError(e)); }
  };
  const del = async () => { try { await deleteConversion(medicineId, init.unit); toast('Đã xoá quy đổi.'); onDone(); } catch (e) { setErr(friendlyError(e)); } };
  return (
    <Modal title="Quy đổi đơn vị" onClose={onClose}>
      <div className="grid2">
        <Field label="Đơn vị"><input className="input" value={unit} disabled={!init.isNew} onChange={(e) => setUnit(e.target.value)} placeholder="hộp, vỉ, chai…" list="units-common" />
          <datalist id="units-common">{['hộp', 'vỉ', 'chai', 'lọ', 'tuýp', 'gói'].map((u) => <option key={u} value={u} />)}</datalist></Field>
        <Field label={`Bằng bao nhiêu ${baseUnit}`}><input className="input" inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} /></Field>
      </div>
      {err && <div className="alert error" role="alert">{err}</div>}
      <div className="row"><button className="btn primary grow" onClick={save}>Lưu</button>{!init.isNew && <button className="btn danger" onClick={del}>Xoá</button>}</div>
    </Modal>
  );
}
