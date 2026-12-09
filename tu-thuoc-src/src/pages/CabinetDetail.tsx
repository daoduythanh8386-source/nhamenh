import { useState } from 'react';
import { useApp } from '../ctx';
import { adjustStock, disposeStock, markOpened, renameCabinet, transferStock, type BatchStock, type Cabinet } from '../lib/api';
import { useCabinets, useMedicines, useMembers, usePermissions, useStock } from '../lib/data';
import { friendlyError } from '../lib/errors';
import { daysBetween, fmtDate, fmtNum, parseNum, todayISO } from '../lib/format';
import { atLeast, cabinetLevel } from '../lib/perm';
import { ErrorBox, Field, KIND_LABEL, Loading, Modal, Page, Stale, useOnline, useToast } from '../components/ui';

type Action = { kind: 'transfer' | 'adjust' | 'dispose' | 'open'; batch: BatchStock } | { kind: 'rename' };

export default function CabinetDetail({ id }: { id: string }) {
  const { ctx } = useApp();
  const cabs = useCabinets(), stock = useStock(), meds = useMedicines(), perms = usePermissions(), members = useMembers();
  const online = useOnline();
  const [act, setAct] = useState<Action | null>(null);
  const [showEmpty, setShowEmpty] = useState(false);
  const cab = cabs.data?.find((c) => c.id === id);
  const today = todayISO();
  if (cabs.loading && !cabs.data) return <Page title="Kho" back="kho"><Loading /></Page>;
  if (!cab) return <Page title="Kho" back="kho"><ErrorBox msg="Không tìm thấy kho, hoặc bạn không có quyền xem." /></Page>;
  const lvl = cabinetLevel(cab, ctx, perms.data ?? []);
  const lots = (stock.data ?? []).filter((b) => b.cabinet_id === id && (showEmpty || b.available > 0));
  const medName = (mid: string) => meds.data?.find((m) => m.id === mid)?.name ?? '…';
  const unit = (mid: string) => meds.data?.find((m) => m.id === mid)?.base_unit ?? '';
  const groups = new Map<string, BatchStock[]>();
  for (const b of lots) groups.set(b.medicine_id, [...(groups.get(b.medicine_id) ?? []), b]);
  const sorted = [...groups.entries()].sort((a, b) => medName(a[0]).localeCompare(medName(b[0]), 'vi'));
  const done = () => { setAct(null); stock.reload(); };
  const owner = members.data?.find((m) => m.id === cab.owner_member_id)?.display_name;

  return (
    <Page title={cab.name} back="kho" actions={ctx.is_admin ? <button className="btn sm" onClick={() => setAct({ kind: 'rename' })}>Đổi tên</button> : undefined}>
      <Stale offline={stock.offline} at={stock.at} />
      {stock.error && <ErrorBox msg={stock.error} retry={stock.reload} />}
      <div className="row wrap">
        <span className="badge blue">{KIND_LABEL[cab.kind]}{owner ? ` của ${owner}` : ''}</span>
        <span className="badge">Quyền của bạn: {lvl === 'manage' ? 'Quản lý' : lvl === 'log' ? 'Ghi nhận' : 'Xem'}</span>
      </div>
      {atLeast(lvl, 'log') && <a className="btn primary" href={`#/nhap-kho?kho=${id}`}>＋ Nhập thuốc vào kho này</a>}
      {sorted.length === 0 && !stock.loading && <div className="card"><p className="muted">Kho đang trống.</p></div>}
      {sorted.map(([mid, bs]) => {
        const ok = bs.filter((b) => b.effective_expiry_date >= today).reduce((s, b) => s + b.available, 0);
        return (
          <section key={mid} className="card tight" aria-label={medName(mid)}>
            <div className="row between"><a href={`#/thuoc/${mid}`}><h3>{medName(mid)}</h3></a><b>{fmtNum(ok)} {unit(mid)}</b></div>
            <table className="tbl">
              <thead><tr><th>Lô</th><th>Hạn dùng</th><th className="num">Còn</th><th></th></tr></thead>
              <tbody>
                {bs.map((b) => {
                  const d = daysBetween(today, b.effective_expiry_date);
                  const warn = ctx.settings?.expiry_warn_days ?? 30;
                  return (
                    <tr key={b.id}>
                      <td>{b.lot_no || '—'}<div className="muted small">nhập {fmtDate(b.received_on)}{b.opened_on ? ` · mở ${fmtDate(b.opened_on)}` : ''}</div></td>
                      <td>{fmtDate(b.effective_expiry_date)}<div>
                        {d < 0 ? <span className="badge red">Hết hạn</span> : d <= warn ? <span className="badge amber">còn {d} ngày</span> : null}
                        {b.effective_expiry_date !== b.expiry_date && <div className="muted small">in trên hộp {fmtDate(b.expiry_date)}</div>}
                      </div></td>
                      <td className="num">{fmtNum(b.available)}</td>
                      <td>
                        {online && b.available > 0 && (
                          <div className="row wrap" style={{ justifyContent: 'flex-end', gap: 4 }}>
                            {atLeast(lvl, 'log') && <button className="btn sm" onClick={() => setAct({ kind: 'open', batch: b })}>Mở</button>}
                            {atLeast(lvl, 'manage') && <button className="btn sm" onClick={() => setAct({ kind: 'transfer', batch: b })}>Chuyển</button>}
                            {atLeast(lvl, 'manage') && <button className="btn sm" onClick={() => setAct({ kind: 'adjust', batch: b })}>Kiểm kê</button>}
                            {atLeast(lvl, 'manage') && <button className="btn sm danger" onClick={() => setAct({ kind: 'dispose', batch: b })}>Huỷ</button>}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>
        );
      })}
      <label className="check"><input type="checkbox" checked={showEmpty} onChange={(e) => setShowEmpty(e.target.checked)} />Hiện cả lô đã dùng hết</label>
      <p className="muted small">Thuốc được lấy theo nguyên tắc hết hạn trước dùng trước. Lô hết hạn không được dùng, chỉ được huỷ.</p>
      {act?.kind === 'rename' && <Rename cab={cab} onClose={() => setAct(null)} onDone={() => { setAct(null); cabs.reload(); }} />}
      {act && act.kind !== 'rename' && (
        <BatchAction act={act} unit={unit(act.batch.medicine_id)} medName={medName(act.batch.medicine_id)}
          cabinets={(cabs.data ?? []).filter((c) => c.id !== id)} onClose={() => setAct(null)} onDone={done} />
      )}
    </Page>
  );
}

function Rename({ cab, onClose, onDone }: { cab: Cabinet; onClose: () => void; onDone: () => void }) {
  const [name, setName] = useState(cab.name);
  const [err, setErr] = useState<string | null>(null);
  return (
    <Modal title="Đổi tên kho" onClose={onClose}>
      <Field label="Tên kho"><input className="input" value={name} onChange={(e) => setName(e.target.value)} /></Field>
      {err && <div className="alert error">{err}</div>}
      <button className="btn primary" disabled={!name.trim()} onClick={() => renameCabinet(cab.id, name.trim()).then(onDone, (e) => setErr(friendlyError(e)))}>Lưu</button>
    </Modal>
  );
}

function BatchAction({ act, unit, medName, cabinets, onClose, onDone }: {
  act: { kind: 'transfer' | 'adjust' | 'dispose' | 'open'; batch: BatchStock }; unit: string; medName: string; cabinets: Cabinet[]; onClose: () => void; onDone: () => void;
}) {
  const toast = useToast();
  const b = act.batch;
  const [qty, setQty] = useState(act.kind === 'adjust' ? String(b.available).replace('.', ',') : '');
  const [to, setTo] = useState('');
  const [reason, setReason] = useState(act.kind === 'dispose' && b.effective_expiry_date < todayISO() ? 'Hết hạn' : '');
  const [opened, setOpened] = useState(todayISO());
  const [within, setWithin] = useState(b.use_within_days_after_open ? String(b.use_within_days_after_open) : '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const title = { transfer: 'Chuyển sang kho khác', adjust: 'Kiểm kê lô', dispose: 'Huỷ thuốc', open: 'Ghi ngày mở' }[act.kind];

  const run = async () => {
    setBusy(true); setErr(null);
    try {
      const n = parseNum(qty);
      if (act.kind === 'transfer') { if (!n || n <= 0) throw new Error('invalid_qty'); await transferStock(b.id, to, n); toast('Đã chuyển kho.'); }
      if (act.kind === 'adjust') { if (n == null || n < 0) throw new Error('invalid_qty'); await adjustStock(b.id, n, reason); toast('Đã cập nhật số kiểm kê.'); }
      if (act.kind === 'dispose') { if (!n || n <= 0) throw new Error('invalid_qty'); await disposeStock(b.id, n, reason); toast('Đã ghi huỷ thuốc.'); }
      if (act.kind === 'open') { await markOpened(b.id, opened, within ? Number(within) : null); toast('Đã ghi ngày mở.'); }
      onDone();
    } catch (e) { setErr(friendlyError(e)); } finally { setBusy(false); }
  };

  return (
    <Modal title={title} onClose={onClose}>
      <p><b>{medName}</b> · lô {b.lot_no || '—'} · còn {fmtNum(b.available)} {unit} · hạn {fmtDate(b.effective_expiry_date)}</p>
      {act.kind === 'transfer' && (
        <>
          <Field label="Chuyển đến kho"><select className="input" value={to} onChange={(e) => setTo(e.target.value)}>
            <option value="">Chọn kho</option>{cabinets.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
          <Field label={`Số lượng (${unit})`}><input className="input" inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} /></Field>
          <p className="muted small">Chuyển kho không tính là đã dùng thuốc. Hạn dùng và số lô được giữ nguyên.</p>
        </>
      )}
      {act.kind === 'adjust' && (
        <>
          <Field label={`Số đếm thực tế (${unit})`}><input className="input" inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} /></Field>
          <Field label="Lý do (bắt buộc)"><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Ví dụ: đếm lại cuối tháng" /></Field>
        </>
      )}
      {act.kind === 'dispose' && (
        <>
          <Field label={`Số lượng huỷ (${unit})`}><input className="input" inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} />
            <button type="button" className="btn sm ghost" onClick={() => setQty(String(b.available).replace('.', ','))}>Huỷ cả lô</button></Field>
          <Field label="Lý do (bắt buộc)"><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Hết hạn, đổi màu, rơi vỡ…" /></Field>
        </>
      )}
      {act.kind === 'open' && (
        <>
          <Field label="Ngày mở"><input className="input" type="date" max={todayISO()} value={opened} onChange={(e) => setOpened(e.target.value)} /></Field>
          <Field label="Dùng trong bao nhiêu ngày sau khi mở" hint="Theo hướng dẫn trên nhãn hoặc của dược sĩ. Để trống nếu nhãn không ghi.">
            <input className="input" inputMode="numeric" value={within} onChange={(e) => setWithin(e.target.value.replace(/\D/g, ''))} /></Field>
        </>
      )}
      {err && <div className="alert error" role="alert">{err}</div>}
      <button className={`btn ${act.kind === 'dispose' ? 'danger' : 'primary'}`} disabled={busy || (act.kind === 'transfer' && !to) || ((act.kind === 'adjust' || act.kind === 'dispose') && !reason.trim())} onClick={run}>
        {busy ? 'Đang lưu…' : 'Xác nhận'}
      </button>
    </Modal>
  );
}
