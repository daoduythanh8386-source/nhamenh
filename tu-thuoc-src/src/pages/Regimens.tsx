import { useEffect, useState } from 'react';
import { useApp } from '../ctx';
import { createRegimen, DOSE_SOURCE_LABEL, endRegimen, listRegimens, previousRegimen, type DoseSource, type PrevConfig, type Regimen, type SlotInput } from '../lib/api';
import { useCabinets, useMedicines, useMembers, usePermissions } from '../lib/data';
import { friendlyError } from '../lib/errors';
import { fmtDate, fmtNum, parseNum, todayISO } from '../lib/format';
import { cabinetLevel, atLeast } from '../lib/perm';
import { useQuery } from '../lib/useQuery';
import { ErrorBox, Field, Loading, Modal, Page, Stale, useOnline, useToast } from '../components/ui';

const DAYS = [1, 2, 3, 4, 5, 6, 7];
const DAY_SHORT: Record<number, string> = { 1: 'T2', 2: 'T3', 3: 'T4', 4: 'T5', 5: 'T6', 6: 'T7', 7: 'CN' };
const daysText = (w: number[]) => (w.length === 7 ? 'Hằng ngày' : w.map((d) => DAY_SHORT[d]).join(', '));
const STATUS_TEXT = { active: 'Đang dùng', ended: 'Đã kết thúc', cancelled: 'Đã huỷ' } as const;

export default function Regimens({ memberId }: { memberId: string }) {
  const { ctx } = useApp();
  const online = useOnline();
  const toast = useToast();
  const members = useMembers(), meds = useMedicines(), cabs = useCabinets(), perms = usePermissions();
  const q = useQuery(`${ctx.user_id}:${ctx.family_id}:regimens:${memberId}`, () => listRegimens(memberId));
  const [creating, setCreating] = useState(false);
  const [ending, setEnding] = useState<Regimen | null>(null);
  const m = members.data?.find((x) => x.id === memberId);
  const isMe = memberId === ctx.member_id;
  const canManage = isMe || ctx.is_admin || (perms.data ?? []).some((p) => p.grantee_member_id === ctx.member_id && p.subject_member_id === memberId && p.level === 'manage');
  const medName = (id: string) => meds.data?.find((x) => x.id === id)?.name ?? '';
  const medUnit = (id: string) => meds.data?.find((x) => x.id === id)?.base_unit ?? '';
  const cabName = (id: string) => cabs.data?.find((x) => x.id === id)?.name ?? 'kho bạn không xem được';
  const memName = (id: string) => members.data?.find((x) => x.id === id)?.display_name ?? '';
  const title = m ? `Đợt dùng thuốc: ${isMe ? 'bạn' : m.display_name}` : 'Đợt dùng thuốc';

  const list = q.data ?? [];
  const active = list.filter((r) => r.status === 'active');
  const past = list.filter((r) => r.status !== 'active');

  const card = (r: Regimen) => (
    <div key={r.id} className="regimen">
      <div className="row between">
        <div className="grow">
          <strong>{medName(r.medicine_id)}</strong>
          <div className="muted small">{fmtDate(r.start_date)} → {r.end_date ? fmtDate(r.end_date) : 'chưa đặt ngày kết thúc'} · {cabName(r.cabinet_id)}</div>
        </div>
        <span className={`badge ${r.status === 'active' ? 'green' : ''}`}>{STATUS_TEXT[r.status]}</span>
      </div>
      <ul className="slots">
        {r.regimen_slots.map((s) => <li key={s.id}>{s.at_time.slice(0, 5)} · {s.label}: <strong>{fmtNum(s.qty)} {medUnit(r.medicine_id)}</strong> · {daysText(s.weekdays)}</li>)}
      </ul>
      <div className="muted small">
        Nguồn liều: {DOSE_SOURCE_LABEL[r.dose_source]}{r.dose_source_note ? ` (${r.dose_source_note})` : ''} · xác nhận bởi {memName(r.dose_confirmed_by)} ngày {fmtDate(r.dose_confirmed_at)}
        {r.copy_mode === 'reuse' && ' · dùng lại cấu hình đợt trước'}{r.copy_mode === 'copy_edit' && ' · sao chép từ đợt trước rồi sửa'}
      </div>
      {r.notes && <div className="small">Ghi chú: {r.notes}</div>}
      {r.status === 'active' && canManage && online && <button className="btn sm" onClick={() => setEnding(r)}>Kết thúc / huỷ đợt</button>}
    </div>
  );

  return (
    <Page title={title} back={`thanh-vien/${memberId}`}>
      <p className="muted small">App không kê đơn và không gợi ý liều. Liều của mỗi đợt phải theo đơn thuốc, nhãn thuốc hoặc lời dặn của bác sĩ/dược sĩ, và có người xác nhận.</p>
      {canManage && online && <button className="btn primary" onClick={() => setCreating(true)}>＋ Thêm đợt dùng thuốc</button>}
      {!online && <p className="muted small">Cần có mạng để thêm hoặc kết thúc đợt.</p>}
      <Stale offline={q.offline} at={q.at} />
      {q.error && <ErrorBox msg={q.error} retry={q.reload} />}
      {q.loading && !q.data && <Loading />}
      {q.data && (
        <>
          <section className="card"><h2>Đang dùng ({active.length})</h2>
            <div className="list">{active.length ? active.map(card) : <p className="muted">Chưa có đợt nào đang dùng.</p>}</div></section>
          {past.length > 0 && <section className="card"><h2>Đã kết thúc</h2><div className="list">{past.map(card)}</div></section>}
        </>
      )}
      {creating && <RegimenForm memberId={memberId} memberName={m?.display_name ?? ''} onClose={() => setCreating(false)}
        onDone={() => { setCreating(false); toast('Đã tạo đợt dùng thuốc. Lịch đã có ở mục Lịch dùng thuốc.'); q.reload(); }} />}
      {ending && <EndModal r={ending} name={medName(ending.medicine_id)} onClose={() => setEnding(null)}
        onDone={(msg) => { setEnding(null); toast(msg); q.reload(); }} />}
    </Page>
  );
}

function EndModal({ r, name, onClose, onDone }: { r: Regimen; name: string; onClose: () => void; onDone: (m: string) => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const run = async (status: 'ended' | 'cancelled') => {
    setBusy(true);
    try {
      const x = await endRegimen(r.id, status);
      onDone(`${status === 'ended' ? 'Đã kết thúc đợt' : 'Đã huỷ đợt'}. Bỏ ${x.cancelled_events} lần uống chưa ghi nhận.`);
    } catch (e) { toast(friendlyError(e), 'error'); } finally { setBusy(false); }
  };
  return (
    <Modal title={`Kết thúc đợt: ${name}`} onClose={onClose}>
      <p><strong>Kết thúc hôm nay</strong>: hôm nay vẫn ghi nhận được, từ ngày mai không còn lịch.</p>
      <p><strong>Huỷ đợt</strong>: các lần uống chưa ghi nhận từ hôm nay trở đi bị bỏ.</p>
      <p className="muted small">Các lần đã ghi nhận và tồn kho không thay đổi.</p>
      <div className="row wrap">
        <button className="btn primary" disabled={busy} onClick={() => run('ended')}>Kết thúc hôm nay</button>
        <button className="btn danger" disabled={busy} onClick={() => run('cancelled')}>Huỷ đợt</button>
      </div>
    </Modal>
  );
}

const blankSlot = (): SlotInput => ({ label: 'Sáng', at: '07:00', qty: 1, weekdays: [...DAYS] });
interface SlotDraft { label: string; at: string; qty: string; weekdays: number[] }
const toDraft = (s: SlotInput): SlotDraft => ({ label: s.label, at: String(s.at).slice(0, 5), qty: String(s.qty).replace('.', ','), weekdays: s.weekdays });

function RegimenForm({ memberId, memberName, onClose, onDone }: { memberId: string; memberName: string; onClose: () => void; onDone: () => void }) {
  const { ctx } = useApp();
  const toast = useToast();
  const meds = useMedicines(), cabs = useCabinets(), perms = usePermissions();
  const [medicine, setMedicine] = useState('');
  const [prev, setPrev] = useState<PrevConfig | null | undefined>(undefined);
  const [mode, setMode] = useState<'new' | 'reuse' | 'copy_edit' | null>(null);
  const [cabinet, setCabinet] = useState('');
  const [start, setStart] = useState(todayISO());
  const [end, setEnd] = useState('');
  const [slots, setSlots] = useState<SlotDraft[]>([toDraft(blankSlot())]);
  const [source, setSource] = useState<DoseSource | ''>('');
  const [sourceNote, setSourceNote] = useState('');
  const [notes, setNotes] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [txId] = useState(() => crypto.randomUUID());
  const med = meds.data?.find((x) => x.id === medicine);
  const cabOptions = (cabs.data ?? []).filter((c) => atLeast(cabinetLevel(c, ctx, perms.data ?? []), 'log'));

  // Chọn thuốc xong: tìm đợt trước của người này với thuốc này, bắt người dùng chọn 1 trong 3 cách.
  useEffect(() => {
    if (!medicine) { setPrev(undefined); setMode(null); return; }
    let alive = true;
    setPrev(undefined); setMode(null);
    previousRegimen(memberId, medicine).then((p) => { if (!alive) return; setPrev(p); if (!p) setMode('new'); },
      (e) => alive && toast(friendlyError(e), 'error'));
    return () => { alive = false; };
  }, [medicine, memberId, toast]);

  const choose = (m: 'new' | 'reuse' | 'copy_edit') => {
    setMode(m); setConfirm(false);
    if (m === 'new' || !prev) { setSlots([toDraft(blankSlot())]); setSource(''); setSourceNote(''); setNotes(''); return; }
    setSlots(prev.slots.map(toDraft)); setSource(prev.dose_source); setSourceNote(prev.dose_source_note ?? ''); setNotes(prev.notes ?? '');
  };
  const locked = mode === 'reuse';
  const setSlot = (i: number, p: Partial<SlotDraft>) => setSlots((s) => s.map((x, j) => (j === i ? { ...x, ...p } : x)));

  const save = async () => {
    if (!medicine || !cabinet || !mode) return toast('Chọn thuốc, cách tạo và kho lấy thuốc.', 'error');
    if (!source) return toast('Cần chọn nguồn của liều.', 'error');
    if (!confirm) return toast('Cần đánh dấu xác nhận liều.', 'error');
    if (end && end < start) return toast('Ngày kết thúc phải sau ngày bắt đầu.', 'error');
    const parsed: SlotInput[] = [];
    for (const s of slots) {
      const q = parseNum(s.qty);
      if (!s.label.trim() || !s.at) return toast('Mỗi giờ dùng cần tên và giờ.', 'error');
      if (q == null || q <= 0) return toast(`Liều "${s.label}" không hợp lệ.`, 'error');
      if (med && Math.abs(q / med.min_step - Math.round(q / med.min_step)) > 1e-9) return toast(`Liều "${s.label}" phải là bội của ${fmtNum(med.min_step)} ${med.base_unit}.`, 'error');
      if (!s.weekdays.length) return toast(`Chọn ít nhất 1 ngày cho "${s.label}".`, 'error');
      parsed.push({ label: s.label.trim(), at: s.at, qty: q, weekdays: [...s.weekdays].sort() });
    }
    setBusy(true);
    try {
      await createRegimen({ tx: txId, member: memberId, medicine, cabinet, start, end: end || null, slots: parsed, source,
        sourceNote: sourceNote.trim() || null, mode, copiedFrom: mode === 'new' ? null : prev?.regimen_id ?? null, notes: notes.trim() || null });
      onDone();
    } catch (e) { toast(friendlyError(e), 'error'); } finally { setBusy(false); }
  };

  return (
    <Modal title={`Thêm đợt dùng thuốc cho ${memberName}`} onClose={onClose}>
      <Field label="Thuốc">
        <select className="input" value={medicine} onChange={(e) => setMedicine(e.target.value)}>
          <option value="">Chọn thuốc</option>
          {(meds.data ?? []).map((m) => <option key={m.id} value={m.id}>{m.name}{m.strength ? ` ${m.strength}` : ''}</option>)}
        </select>
      </Field>

      {medicine && prev === undefined && <Loading />}
      {prev && (
        <div className="alert warn">
          <strong>{memberName} đã từng dùng thuốc này</strong> ({fmtDate(prev.start_date)}{prev.end_date ? ` → ${fmtDate(prev.end_date)}` : ''}):
          <ul className="slots">{prev.slots.map((s, i) => <li key={i}>{String(s.at).slice(0, 5)} · {s.label}: {fmtNum(s.qty)} {med?.base_unit} · {daysText(s.weekdays)}</li>)}</ul>
          <div className="small">Nguồn liều cũ: {DOSE_SOURCE_LABEL[prev.dose_source]}{prev.dose_source_note ? ` (${prev.dose_source_note})` : ''}</div>
          <p className="small"><strong>Hãy kiểm tra với đơn thuốc hoặc bác sĩ hiện tại</strong> trước khi dùng lại liều cũ. Chọn một cách:</p>
          <div className="row wrap">
            <button className={`btn sm ${mode === 'reuse' ? 'primary' : ''}`} onClick={() => choose('reuse')}>Dùng lại y nguyên</button>
            <button className={`btn sm ${mode === 'copy_edit' ? 'primary' : ''}`} onClick={() => choose('copy_edit')}>Sao chép rồi sửa</button>
            <button className={`btn sm ${mode === 'new' ? 'primary' : ''}`} onClick={() => choose('new')}>Tạo mới từ đầu</button>
          </div>
        </div>
      )}

      {mode && (
        <>
          <Field label="Lấy thuốc từ kho">
            <select className="input" value={cabinet} onChange={(e) => setCabinet(e.target.value)}>
              <option value="">Chọn kho</option>
              {cabOptions.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Field>
          <div className="grid2">
            <Field label="Bắt đầu"><input className="input" type="date" value={start} onChange={(e) => setStart(e.target.value)} /></Field>
            <Field label="Kết thúc (không bắt buộc)"><input className="input" type="date" value={end} min={start} onChange={(e) => setEnd(e.target.value)} /></Field>
          </div>

          <h3>Giờ dùng và liều{med ? ` (${med.base_unit}, bước ${fmtNum(med.min_step)})` : ''}</h3>
          {locked && <p className="muted small">Đang dùng lại y nguyên liều cũ. Muốn đổi thì chọn "Sao chép rồi sửa".</p>}
          {slots.map((s, i) => (
            <div key={i} className="slot-edit">
              <div className="grid3">
                <Field label="Tên"><input className="input" value={s.label} disabled={locked} onChange={(e) => setSlot(i, { label: e.target.value })} /></Field>
                <Field label="Giờ"><input className="input" type="time" value={s.at} disabled={locked} onChange={(e) => setSlot(i, { at: e.target.value })} /></Field>
                <Field label="Liều"><input className="input" inputMode="decimal" value={s.qty} disabled={locked} onChange={(e) => setSlot(i, { qty: e.target.value })} /></Field>
              </div>
              <div className="row wrap" role="group" aria-label={`Ngày dùng cho ${s.label}`}>
                {DAYS.map((d) => (
                  <label key={d} className="chip"><input type="checkbox" disabled={locked} checked={s.weekdays.includes(d)}
                    onChange={(e) => setSlot(i, { weekdays: e.target.checked ? [...s.weekdays, d] : s.weekdays.filter((x) => x !== d) })} />{DAY_SHORT[d]}</label>
                ))}
                {!locked && slots.length > 1 && <button className="btn ghost sm" onClick={() => setSlots((x) => x.filter((_, j) => j !== i))}>Xoá giờ này</button>}
              </div>
            </div>
          ))}
          {!locked && <button className="btn sm" onClick={() => setSlots((x) => [...x, { label: 'Tối', at: '20:00', qty: '1', weekdays: [...DAYS] }])}>＋ Thêm giờ dùng</button>}

          <Field label="Liều này theo nguồn nào? (bắt buộc)">
            <select className="input" value={source} disabled={locked} onChange={(e) => setSource(e.target.value as DoseSource)}>
              <option value="">Chọn nguồn</option>
              {(Object.keys(DOSE_SOURCE_LABEL) as DoseSource[]).map((k) => <option key={k} value={k}>{DOSE_SOURCE_LABEL[k]}</option>)}
            </select>
          </Field>
          <Field label="Chi tiết nguồn" hint="Ví dụ: đơn của BS Lan, phòng khám X, ngày 20/12">
            <input className="input" value={sourceNote} onChange={(e) => setSourceNote(e.target.value)} />
          </Field>
          <Field label="Ghi chú"><input className="input" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Ví dụ: uống sau ăn" /></Field>
          <label className="check"><input type="checkbox" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} />
            Tôi đã kiểm tra liều trên đúng với nguồn đã chọn. Tên tôi được lưu là người xác nhận liều.</label>
          <button className="btn primary block" onClick={save} disabled={busy}>{busy ? 'Đang lưu…' : 'Lưu đợt dùng thuốc'}</button>
        </>
      )}
    </Modal>
  );
}
