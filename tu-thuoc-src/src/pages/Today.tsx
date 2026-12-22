import { useCallback, useMemo, useState } from 'react';
import { useApp } from '../ctx';
import { assignTask, dayDoses, ensureDoseEvents, type DayDose, type DoseStatus, type Task } from '../lib/api';
import { TASK_STATUS, useTasks } from './Tasks';
import { useCabinets, useMedicines, useMembers, useStock, totals } from '../lib/data';
import { friendlyError } from '../lib/errors';
import { fmtDate, fmtNum, parseNum, todayISO } from '../lib/format';
import { queueRemove, submit, useQueue, type QueueItem } from '../lib/queue';
import { useQuery } from '../lib/useQuery';
import { ErrorBox, Field, go, hashQuery, Loading, Modal, Page, Stale, useOnline, useToast } from '../components/ui';

const addDays = (iso: string, n: number) => new Date(Date.parse(iso) + n * 864e5).toISOString().slice(0, 10);
const WEEKDAY = ['Chủ nhật', 'Thứ hai', 'Thứ ba', 'Thứ tư', 'Thứ năm', 'Thứ sáu', 'Thứ bảy'];
const hhmm = (ts: string) => new Date(ts).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' });
const STATUS: Record<string, { text: string; cls: string }> = {
  pending: { text: 'Chưa ghi nhận', cls: '' }, taken: { text: 'Đã uống', cls: 'green' }, given: { text: 'Đã cho uống', cls: 'green' },
  skipped: { text: 'Bỏ qua', cls: 'amber' }, adjusted: { text: 'Khác liều', cls: 'blue' }, awaiting_confirmation: { text: 'Chờ xác nhận', cls: 'amber' },
};

export default function Today() {
  const { ctx } = useApp();
  const today = todayISO();
  const date = /^\d{4}-\d{2}-\d{2}$/.test(hashQuery().get('d') ?? '') ? hashQuery().get('d')! : today;
  const online = useOnline();
  const toast = useToast();
  const queue = useQueue(ctx.user_id);
  const [act, setAct] = useState<DayDose | null>(null);
  const [adhoc, setAdhoc] = useState(false);
  const [assign, setAssign] = useState<DayDose | null>(null);
  const tasks = useTasks();
  const taskFor = useMemo(() => {
    const m = new Map<string, Task>();
    for (const t of tasks.data ?? []) if (!m.has(t.dose_event_id) || ['pending', 'accepted', 'in_progress', 'overdue'].includes(t.status)) m.set(t.dose_event_id, t);
    return m;
  }, [tasks.data]);
  const myOpen = (tasks.data ?? []).filter((t) => t.mine && ['pending', 'accepted', 'in_progress', 'overdue'].includes(t.status)).length;

  const fetcher = useCallback(async () => {
    // Sinh lịch dự kiến cho ngày đang xem (chỉ là lịch, không ghi nhận gì). Ngày quá xa thì chỉ đọc.
    if (date >= addDays(today, -1) && date <= addDays(today, 7)) await ensureDoseEvents(ctx.family_id!, date, date);
    return dayDoses(ctx.family_id!, date);
  }, [ctx.family_id, date, today]);
  const q = useQuery(`${ctx.user_id}:${ctx.family_id}:doses:${date}`, fetcher);
  const queuedFor = useMemo(() => new Map(queue.filter((x) => x.kind === 'dose').map((x) => [(x as Extract<QueueItem, { kind: 'dose' }>).args.dose_event, x])), [queue]);

  const groups = useMemo(() => {
    const m = new Map<string, { name: string; items: DayDose[] }>();
    for (const d of q.data ?? []) {
      if (!m.has(d.member_id)) m.set(d.member_id, { name: d.member_name, items: [] });
      m.get(d.member_id)!.items.push(d);
    }
    return [...m.entries()].sort(([a], [b]) => (a === ctx.member_id ? -1 : b === ctx.member_id ? 1 : 0));
  }, [q.data, ctx.member_id]);

  const nav = (d: string) => go(`hom-nay?d=${d}`);
  const dow = WEEKDAY[new Date(date + 'T00:00:00').getDay()];
  const problems = queue.filter((x) => x.state !== 'pending');

  return (
    <Page title="Lịch dùng thuốc" actions={<button className="btn sm" onClick={() => setAdhoc(true)} disabled={!q.data}>＋ Dùng lẻ</button>}>
      <div className="card tight">
        <div className="row between">
          <button className="btn sm" onClick={() => nav(addDays(date, -1))} aria-label="Ngày trước">‹</button>
          <div style={{ textAlign: 'center' }}>
            <strong>{date === today ? 'Hôm nay' : dow}</strong>
            <div className="muted small">{dow}, {fmtDate(date)}</div>
          </div>
          <button className="btn sm" onClick={() => nav(addDays(date, 1))} aria-label="Ngày sau">›</button>
        </div>
        {date !== today && <button className="btn ghost sm" onClick={() => nav(today)}>Về hôm nay</button>}
      </div>

      <a className="btn block" href="#/viec">Việc cho uống thuốc{myOpen ? ` (${myOpen} việc của bạn)` : ''}</a>
      <p className="muted small">App <strong>không tự đánh dấu</strong> đã uống khi đến giờ. Chỉ khi bạn bấm xác nhận thì mới ghi nhận và trừ kho.</p>

      {problems.length > 0 && (
        <section className="card" aria-labelledby="h-problems">
          <h2 id="h-problems">Ghi nhận chưa gửi được</h2>
          {problems.map((x) => (
            <div key={x.tx} className="row between">
              <div className="grow">{x.label}<div className="muted small">{x.error}</div></div>
              <button className="btn sm" onClick={() => queueRemove(x.tx)}>Bỏ ghi nhận này</button>
            </div>
          ))}
        </section>
      )}

      <Stale offline={q.offline} at={q.at} />
      {q.error && <ErrorBox msg={q.error} retry={q.reload} />}
      {q.loading && !q.data && <Loading />}
      {q.data && groups.length === 0 && (
        <div className="card"><p>Không có liều nào trong ngày này.</p>
          <p className="muted small">Tạo đợt dùng thuốc ở trang của từng thành viên (Thành viên → chọn người → Đợt dùng thuốc).</p></div>
      )}

      {groups.map(([mid, g]) => (
        <section key={mid} className="card" aria-label={`Liều của ${g.name}`}>
          <h2>{mid === ctx.member_id ? `${g.name} (bạn)` : g.name}</h2>
          <div className="list">
            {g.items.map((d) => {
              const queued = queuedFor.get(d.dose_event_id);
              const st = queued ? { text: queued.state === 'pending' ? 'Đã lưu trên máy, chờ gửi' : 'Chưa gửi được', cls: 'amber' } : STATUS[d.status] ?? { text: d.status, cls: '' };
              const canAct = d.can_log && d.status === 'pending' && !queued && date <= today;
              return (
                <div key={d.dose_event_id} className="dose">
                  <div className="row between dose-row">
                    <div className="dose-time"><b>{hhmm(d.scheduled_at)}</b><span>{d.slot_label}</span></div>
                    <div className="grow">
                      <div className="dose-med">{d.medicine_name}: <strong>{fmtNum(d.planned_qty)} {d.base_unit}</strong></div>
                      <div className="muted small">
                        Lấy từ {d.cabinet_name ?? 'kho bạn không xem được'}
                        {d.available != null && ` · còn ${fmtNum(d.available)} ${d.base_unit}`}
                      </div>
                      {d.log_status && (
                        <div className="muted small">
                          {d.log_status !== 'skipped' && `${fmtNum(d.log_qty)} ${d.base_unit} · `}
                          {d.performed_by_name && `ghi bởi ${d.performed_by_name}`}
                          {d.recorded_at && ` lúc ${new Date(d.recorded_at).toLocaleString('vi-VN')}`}
                          {d.log_reason && ` · Lý do: ${d.log_reason}`}
                        </div>
                      )}
                    </div>
                    <span className={`badge ${st.cls}`}>{st.text}</span>
                  </div>
                  {taskFor.get(d.dose_event_id) && (() => { const t = taskFor.get(d.dose_event_id)!; return (
                    <div className="muted small">Việc: giao cho <strong>{t.assignee_name}</strong> · <span className={`badge ${TASK_STATUS[t.status].cls}`}>{TASK_STATUS[t.status].text}</span></div>); })()}
                  {canAct && <button className="btn primary block" style={{ marginTop: 8 }} onClick={() => setAct(d)}>Ghi nhận liều này</button>}
                  {d.can_log && d.status === 'pending' && !queued && date >= today && online
                    && !['pending', 'accepted', 'in_progress', 'overdue'].includes(taskFor.get(d.dose_event_id)?.status ?? '')
                    && <button className="btn sm" onClick={() => setAssign(d)}>Giao cho người khác cho uống</button>}
                  {d.status === 'pending' && date > today && <p className="muted small">Chưa đến ngày, chưa ghi nhận được.</p>}
                  {d.status === 'pending' && !d.can_log && <p className="muted small">Bạn chỉ được xem liều này.</p>}
                </div>
              );
            })}
          </div>
        </section>
      ))}

      {!online && <p className="muted small">Đang mất mạng: vẫn ghi nhận liều được, dữ liệu lưu trên máy và tự gửi khi có mạng. Tồn kho hiển thị có thể chưa cập nhật.</p>}
      {act && <DoseModal d={act} onClose={() => setAct(null)} onDone={(msg) => { setAct(null); toast(msg); q.reload(); }} />}
      {assign && <AssignModal d={assign} onClose={() => setAssign(null)} onDone={(msg) => { setAssign(null); toast(msg); tasks.reload(); }} />}
      {adhoc && <AdhocModal onClose={() => setAdhoc(false)} onDone={(msg) => { setAdhoc(false); toast(msg); q.reload(); }} />}
    </Page>
  );
}

function DoseModal({ d, onClose, onDone }: { d: DayDose; onClose: () => void; onDone: (msg: string) => void }) {
  const { ctx } = useApp();
  const toast = useToast();
  const self = d.member_id === ctx.member_id;
  const [mode, setMode] = useState<'done' | 'skip' | 'adjust'>('done');
  const [qty, setQty] = useState(String(d.planned_qty).replace('.', ','));
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  // Mã giao dịch tạo một lần cho hộp thoại này: bấm 2 lần hay gửi lại đều chỉ ghi 1 lần.
  const [txId] = useState(() => crypto.randomUUID());

  const save = async () => {
    let status: DoseStatus = self ? 'taken' : 'given';
    let q: number | null = null;
    if (mode === 'skip') { status = 'skipped'; }
    if (mode === 'adjust') {
      q = parseNum(qty);
      if (q == null || q < 0) return toast('Số lượng không hợp lệ.', 'error');
      if (!reason.trim()) return toast('Cần ghi lý do khi dùng khác liều.', 'error');
      status = 'adjusted';
    }
    setBusy(true);
    try {
      const r = await submit({ tx: txId, user: ctx.user_id, kind: 'dose', label: `${d.member_name}: ${d.medicine_name} (${d.slot_label}, ${fmtDate(d.scheduled_at.slice(0, 10))})`,
        args: { dose_event: d.dose_event_id, status, qty: q, reason: reason.trim() || null, device_time: new Date().toISOString() } });
      if (r.status === 'queued') onDone('Đang mất mạng: đã lưu trên máy, sẽ tự gửi khi có mạng.');
      else if (r.result.ok === false) { toast(friendlyError(r.result.code ?? 'error'), 'error'); onDone('Không ghi thêm.'); }
      else onDone(mode === 'skip' ? 'Đã ghi nhận bỏ qua (không trừ kho).' : 'Đã ghi nhận và trừ kho.');
    } catch (e) { toast(friendlyError(e), 'error'); }
    finally { setBusy(false); }
  };

  return (
    <Modal title="Ghi nhận liều" onClose={onClose}>
      <p><strong>{d.member_name}</strong> · {d.medicine_name} · {d.slot_label} {hhmm(d.scheduled_at)}</p>
      <p className="muted small">Liều đã cấu hình: {fmtNum(d.planned_qty)} {d.base_unit}, lấy từ {d.cabinet_name}.</p>
      <div className="seg" role="radiogroup" aria-label="Kết quả">
        <label className="check"><input type="radio" name="m" checked={mode === 'done'} onChange={() => setMode('done')} /> {self ? 'Tôi đã uống' : 'Đã cho uống'} đúng liều</label>
        <label className="check"><input type="radio" name="m" checked={mode === 'adjust'} onChange={() => setMode('adjust')} /> Dùng khác liều (cần lý do)</label>
        <label className="check"><input type="radio" name="m" checked={mode === 'skip'} onChange={() => setMode('skip')} /> Bỏ qua liều này (không trừ kho)</label>
      </div>
      {mode === 'adjust' && (
        <Field label={`Số lượng thực tế (${d.base_unit})`} hint="Ví dụ 0,5. Phải đúng bước nhỏ nhất của thuốc.">
          <input className="input" inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} />
        </Field>
      )}
      {mode !== 'done' && (
        <Field label={mode === 'adjust' ? 'Lý do (bắt buộc)' : 'Lý do (không bắt buộc)'}>
          <input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder={mode === 'adjust' ? 'Ví dụ: bác sĩ dặn giảm liều' : 'Ví dụ: quên mang thuốc'} />
        </Field>
      )}
      <button className="btn primary block" onClick={save} disabled={busy}>{busy ? 'Đang ghi…' : 'Xác nhận'}</button>
    </Modal>
  );
}

function AdhocModal({ onClose, onDone }: { onClose: () => void; onDone: (msg: string) => void }) {
  const { ctx } = useApp();
  const toast = useToast();
  const members = useMembers(), meds = useMedicines(), cabs = useCabinets(), stock = useStock();
  const [patient, setPatient] = useState(ctx.member_id!);
  const [medicine, setMedicine] = useState('');
  const [cabinet, setCabinet] = useState('');
  const [qty, setQty] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [txId] = useState(() => crypto.randomUUID());
  const { byMedCab } = totals(stock.data, todayISO());
  const med = meds.data?.find((m) => m.id === medicine);
  const cabOptions = (cabs.data ?? []).filter((c) => (byMedCab.get(`${medicine}|${c.id}`) ?? 0) > 0);

  const save = async () => {
    const q = parseNum(qty);
    if (!medicine || !cabinet) return toast('Chọn thuốc và kho.', 'error');
    if (q == null || q <= 0) return toast('Số lượng không hợp lệ.', 'error');
    setBusy(true);
    try {
      const who = members.data?.find((m) => m.id === patient)?.display_name ?? '';
      const r = await submit({ tx: txId, user: ctx.user_id, kind: 'adhoc', label: `Dùng lẻ: ${who}, ${med?.name} ${fmtNum(q)} ${med?.base_unit}`,
        args: { medicine, cabinet, patient, qty: q, performed_by: ctx.member_id, reason: reason.trim() || null } });
      onDone(r.status === 'queued' ? 'Đang mất mạng: đã lưu trên máy, sẽ tự gửi khi có mạng.' : 'Đã ghi nhận dùng lẻ và trừ kho.');
    } catch (e) { toast(friendlyError(e), 'error'); }
    finally { setBusy(false); }
  };

  return (
    <Modal title="Dùng lẻ (ngoài lịch)" onClose={onClose}>
      <p className="muted small">Ghi lại khi ai đó dùng thuốc ngoài lịch (ví dụ thuốc hạ sốt ở kho chung). App chỉ ghi nhận, không gợi ý liều.</p>
      <Field label="Người dùng thuốc">
        <select className="input" value={patient} onChange={(e) => setPatient(e.target.value)}>
          {(members.data ?? []).filter((m) => m.active).map((m) => <option key={m.id} value={m.id}>{m.display_name}</option>)}
        </select>
      </Field>
      <Field label="Thuốc">
        <select className="input" value={medicine} onChange={(e) => { setMedicine(e.target.value); setCabinet(''); }}>
          <option value="">Chọn thuốc</option>
          {(meds.data ?? []).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
      </Field>
      {medicine && (
        <Field label="Lấy từ kho" hint={cabOptions.length ? undefined : 'Thuốc này không còn trong kho nào (còn hạn).'}>
          <select className="input" value={cabinet} onChange={(e) => setCabinet(e.target.value)}>
            <option value="">Chọn kho</option>
            {cabOptions.map((c) => <option key={c.id} value={c.id}>{c.name} (còn {fmtNum(byMedCab.get(`${medicine}|${c.id}`))} {med?.base_unit})</option>)}
          </select>
        </Field>
      )}
      <Field label={`Số lượng${med ? ` (${med.base_unit})` : ''}`} hint={med ? `Bước nhỏ nhất: ${fmtNum(med.min_step)} ${med.base_unit}` : undefined}>
        <input className="input" inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} />
      </Field>
      <Field label="Lý do / ghi chú"><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Ví dụ: sốt 38,5 độ" /></Field>
      <button className="btn primary block" onClick={save} disabled={busy}>{busy ? 'Đang ghi…' : 'Ghi nhận'}</button>
    </Modal>
  );
}

function AssignModal({ d, onClose, onDone }: { d: DayDose; onClose: () => void; onDone: (msg: string) => void }) {
  const toast = useToast();
  const members = useMembers();
  const [who, setWho] = useState('');
  const [busy, setBusy] = useState(false);
  const options = (members.data ?? []).filter((m) => m.active && m.user_id);
  const save = async () => {
    setBusy(true);
    try {
      const r = await assignTask(d.dose_event_id, who);
      if (r.ok === false) toast(friendlyError(r.code ?? 'error'), 'error');
      else onDone('Đã giao việc. Người được giao sẽ thấy trong mục Việc cho uống thuốc (và nhận thông báo nếu đã bật).');
    } catch (e) { toast(friendlyError(e), 'error'); } finally { setBusy(false); }
  };
  return (
    <Modal title="Giao việc cho uống thuốc" onClose={onClose}>
      <p><strong>{d.member_name}</strong> · {d.medicine_name} {fmtNum(d.planned_qty)} {d.base_unit} · {d.slot_label} {hhmm(d.scheduled_at)}</p>
      <Field label="Giao cho" hint="Chỉ người có tài khoản mới nhận được việc.">
        <select className="input" value={who} onChange={(e) => setWho(e.target.value)}>
          <option value="">Chọn người</option>
          {options.map((m) => <option key={m.id} value={m.id}>{m.display_name}</option>)}
        </select>
      </Field>
      <p className="muted small">Người được giao phải bấm "Nhận việc" rồi "Đã cho uống". Quá 30 phút chưa xác nhận, bạn và quản trị viên sẽ được báo.</p>
      <button className="btn primary block" disabled={!who || busy} onClick={save}>Giao việc</button>
    </Modal>
  );
}
