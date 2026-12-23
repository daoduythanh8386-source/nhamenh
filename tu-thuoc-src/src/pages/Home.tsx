import { useCallback, useMemo, useState } from 'react';
import { useApp } from '../ctx';
import { dayDoses, ensureDoseEvents, lowStock, snoozeAlert, type DayDose, type Task } from '../lib/api';
import { useTasks } from './Tasks';
import { friendlyError } from '../lib/errors';
import { useQuery } from '../lib/useQuery';
import { useCabinets, useExpiry, useMedicines, useMembers, useStock } from '../lib/data';
import { fmtDate, fmtNum, todayISO, daysBetween } from '../lib/format';
import { ErrorBox, Loading, Page, SecTitle, Stale, useOnline, useToast } from '../components/ui';
import { Icon } from '../components/icons';

export default function Home() {
  const { ctx } = useApp();
  const meds = useMedicines(), cabs = useCabinets(), stock = useStock(), exp = useExpiry(), members = useMembers();
  const usable = (stock.data ?? []).filter((b) => b.available > 0 && b.effective_expiry_date >= todayISO()).length;
  const [who, setWho] = useState('');
  const today = todayISO();
  const expired = (exp.data ?? []).filter((x) => x.state === 'expired');
  const expiring = (exp.data ?? []).filter((x) => x.state === 'expiring');
  const err = meds.error || cabs.error || stock.error || exp.error;

  return (
    <Page title="Tủ thuốc gia đình" sub={ctx.family_name ?? undefined}>
      <Stale offline={meds.offline || stock.offline} at={stock.at} />
      {err && <ErrorBox msg={err} retry={() => { meds.reload(); stock.reload(); exp.reload(); cabs.reload(); }} />}
      <div className="hero">
        <span className="d">{new Date().toLocaleDateString('vi-VN', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' })}</span>
        <h2>Chào {ctx.display_name ?? ''}</h2>
      </div>
      <div className="actions">
        <a className="action" href="#/hom-nay"><span className="ic"><Icon name="clock" size={22} /></span>Lịch uống hôm nay</a>
        <a className="action alt" href="#/nhap-kho"><span className="ic"><Icon name="box" size={22} /></span>Nhập kho</a>
        <a className="action alt" href="#/thuoc?moi=1"><span className="ic"><Icon name="plus" size={22} /></span>Thêm thuốc</a>
      </div>
      <div className="stats">
        <a className="stat" href="#/thuoc"><span className="ic"><Icon name="pill" size={18} /></span><div className="v">{meds.data?.length ?? '–'}</div><div className="l">Loại thuốc</div></a>
        <a className="stat" href="#/thanh-vien"><span className="ic blue"><Icon name="users" size={18} /></span><div className="v">{members.data?.filter((m) => m.active).length ?? '–'}</div><div className="l">Thành viên</div></a>
        <a className="stat" href="#/kho"><span className="ic blue"><Icon name="cabinet" size={18} /></span><div className="v">{stock.data ? usable : '–'}</div><div className="l">Lô thuốc còn dùng được ({cabs.data?.length ?? '–'} kho)</div></a>
        <div className={`stat${expiring.length ? '' : ''}`}><span className="ic amber"><Icon name="calendar" size={18} /></span><div className="v" style={{ color: expiring.length ? 'var(--amber-600)' : undefined }}>{exp.data ? expiring.length : '–'}</div><div className="l">Lô sắp hết hạn ({ctx.settings?.expiry_warn_days ?? 30} ngày)</div></div>
        <div className={`stat${expired.length ? ' alarm' : ''}`}><span className="ic red"><Icon name="alert" size={18} /></span><div className="v" style={{ color: expired.length ? 'var(--red-600)' : undefined }}>{exp.data ? expired.length : '–'}</div><div className="l">Lô đã hết hạn</div></div>
      </div>
      {(meds.loading && !meds.data) && <Loading />}
      <DayBoard who={who} setWho={setWho} />
      {expired.length > 0 && (
        <section className="card" aria-labelledby="h-expired">
          <SecTitle icon="alert" tone="red" id="h-expired">Đã hết hạn: không được dùng</SecTitle>
          <div className="list">{expired.map((x) => (
            <div key={x.batch_id} className="row between"><div className="grow"><b>{x.medicine_name}</b><div className="muted">{x.cabinet_name} · còn {fmtNum(x.available)}</div></div>
              <span className="badge red">Hết hạn {fmtDate(x.effective_expiry)}</span></div>
          ))}</div>
          <p className="muted small">Vào kho tương ứng để huỷ lô này và ghi lý do.</p>
        </section>
      )}
      {expiring.length > 0 && (
        <section className="card" aria-labelledby="h-expiring">
          <SecTitle icon="calendar" tone="amber" id="h-expiring">Sắp hết hạn</SecTitle>
          <div className="list">{expiring.map((x) => (
            <div key={x.batch_id} className="row between"><div className="grow"><b>{x.medicine_name}</b><div className="muted">{x.cabinet_name} · còn {fmtNum(x.available)}</div></div>
              <span className="badge amber">còn {daysBetween(today, x.effective_expiry)} ngày</span></div>
          ))}</div>
        </section>
      )}
      <LowStockCard who={members.data?.find((m) => m.id === who)?.display_name ?? null} />
      {meds.data && meds.data.length === 0 && (
        <div className="card"><h2>Bắt đầu</h2><p>Thêm loại thuốc đầu tiên, rồi nhập kho theo từng lô (có hạn dùng và giá mua).</p></div>
      )}
    </Page>
  );
}

// Sắp hết: theo lịch dùng (còn ≤ N ngày) hoặc dưới mức tồn tối thiểu (thuốc không có lịch). Máy chủ tính.
function LowStockCard({ who }: { who: string | null }) {
  const { ctx } = useApp();
  const online = useOnline();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const q = useQuery(`${ctx.user_id}:${ctx.family_id}:low`, () => lowStock(ctx.family_id!));
  const now = Date.now();
  const list = (q.data ?? []).filter((x) => (!x.snoozed_until || Date.parse(x.snoozed_until) <= now)
    && (!who || (x.member_names ?? '').split(', ').includes(who)));
  if (q.error) return <ErrorBox msg={q.error} retry={q.reload} />;
  if (!list.length) return null;
  const snooze = async (mid: string, cid: string) => {
    setBusy(true);
    try { await snoozeAlert(ctx.family_id!, mid, cid, new Date(now + 864e5).toISOString()); toast('Sẽ nhắc lại sau 1 ngày.'); q.reload(); }
    catch (e) { toast(friendlyError(e), 'error'); } finally { setBusy(false); }
  };
  return (
    <section className="card" aria-labelledby="h-low">
      <SecTitle icon="box" tone="amber" id="h-low">Thuốc sắp hết</SecTitle>
      <div className="list">{list.map((x) => (
        <div key={x.medicine_id + x.cabinet_id} className="dose">
          <div className="row between">
            <div className="grow"><b>{x.medicine_name}</b>
              <div className="muted small">{x.cabinet_name}{x.member_names ? ` · đang dùng: ${x.member_names}` : ''}</div>
              <div className="small">Còn {fmtNum(x.available)} {x.base_unit}
                {x.daily > 0 ? ` · dùng ${fmtNum(x.daily)} ${x.base_unit}/ngày · dự kiến hết sau ${Math.floor(x.available / x.daily)} ngày` : x.min_stock != null ? ` · tối thiểu ${fmtNum(x.min_stock)}` : ''}</div>
            </div>
            <span className={`badge ${x.days != null && x.days <= 1 ? 'red' : 'amber'}`}>Cần mua</span>
          </div>
          {online && <div className="row wrap">
            <a className="btn sm primary" href={`#/nhap-kho?thuoc=${x.medicine_id}&kho=${x.cabinet_id}`}>Nhập thêm</a>
            <button className="btn sm" disabled={busy} onClick={() => snooze(x.medicine_id, x.cabinet_id)}>Nhắc lại sau 1 ngày</button>
          </div>}
        </div>
      ))}</div>
      <p className="muted small">Báo khi còn ≤ {ctx.settings?.low_stock_days ?? 3} ngày theo lịch dùng. Nhập thêm thuốc sẽ tự tính lại.</p>
    </section>
  );
}

// Bảng điều khiển: lịch dùng thuốc và việc được giao theo ngày, lọc theo người nhà, ngày, dạng thuốc, trạng thái.
const OPEN: Task['status'][] = ['pending', 'accepted', 'in_progress'];
const DSTATUS: { k: string; l: string; test: (d: DayDose) => boolean }[] = [
  { k: '', l: 'Mọi trạng thái', test: () => true },
  { k: 'pending', l: 'Chưa ghi nhận', test: (d) => d.status === 'pending' || d.status === 'awaiting_confirmation' },
  { k: 'done', l: 'Đã uống / đã cho uống', test: (d) => ['taken', 'given', 'adjusted'].includes(d.status) },
  { k: 'skipped', l: 'Bỏ qua', test: (d) => d.status === 'skipped' },
];
const addDays = (iso: string, n: number) => new Date(Date.parse(iso) + n * 864e5).toISOString().slice(0, 10);
const hhmm = (ts: string) => new Date(ts).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' });

function DayBoard({ who, setWho }: { who: string; setWho: (v: string) => void }) {
  const { ctx } = useApp();
  const today = todayISO();
  const [date, setDate] = useState(today);
  const [form, setForm] = useState('');
  const [st, setSt] = useState('');
  const members = useMembers(), meds = useMedicines(), tasks = useTasks();
  const fetcher = useCallback(async () => {
    // Giống trang Lịch dùng thuốc: sinh lịch dự kiến cho ngày gần (chỉ là lịch, không ghi nhận gì).
    if (date >= addDays(today, -1) && date <= addDays(today, 7)) await ensureDoseEvents(ctx.family_id!, date, date);
    return dayDoses(ctx.family_id!, date);
  }, [ctx.family_id, date, today]);
  const q = useQuery(`${ctx.user_id}:${ctx.family_id}:doses:${date}`, fetcher);
  const formOf = useMemo(() => new Map((meds.data ?? []).map((m) => [m.id, m.dosage_form ?? ''])), [meds.data]);
  const forms = useMemo(() => [...new Set((meds.data ?? []).map((m) => m.dosage_form).filter(Boolean) as string[])].sort(), [meds.data]);
  const test = DSTATUS.find((x) => x.k === st)!.test;
  const doses = (q.data ?? []).filter((d) => (!who || d.member_id === who) && (!form || formOf.get(d.medicine_id) === form) && test(d));
  const all = (q.data ?? []).filter((d) => (!who || d.member_id === who) && (!form || formOf.get(d.medicine_id) === form));
  const dayTasks = (tasks.data ?? []).filter((t) => (!who || t.patient_member_id === who || t.assignee_member_id === who)
    && new Date(t.due_at).toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }) === date);
  const cnt = {
    done: all.filter(DSTATUS[2].test).length, pending: all.filter(DSTATUS[1].test).length, skipped: all.filter(DSTATUS[3].test).length,
    tOpen: dayTasks.filter((t) => OPEN.includes(t.status)).length, tDone: dayTasks.filter((t) => t.status === 'completed').length,
    tLate: dayTasks.filter((t) => t.status === 'overdue').length,
  };
  const label = date === today ? 'hôm nay' : `ngày ${fmtDate(date)}`;
  return (
    <section className="card" aria-labelledby="h-day">
      <SecTitle icon="clock" tone="blue" id="h-day">Lịch dùng thuốc và việc {label}</SecTitle>
      <div className="filters" role="group" aria-label="Lọc bảng điều khiển">
        <label className="field">Người nhà
          <select className="input" value={who} onChange={(e) => setWho(e.target.value)}>
            <option value="">Cả nhà</option>
            {(members.data ?? []).filter((m) => m.active).map((m) => <option key={m.id} value={m.id}>{m.display_name}</option>)}
          </select></label>
        <label className="field">Ngày<input className="input" type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} /></label>
        <label className="field">Dạng thuốc
          <select className="input" value={form} onChange={(e) => setForm(e.target.value)}>
            <option value="">Mọi dạng</option>{forms.map((f) => <option key={f} value={f}>{f}</option>)}
          </select></label>
        <label className="field">Trạng thái
          <select className="input" value={st} onChange={(e) => setSt(e.target.value)}>
            {DSTATUS.map((x) => <option key={x.k} value={x.k}>{x.l}</option>)}
          </select></label>
      </div>
      <div className="mini-stats">
        <div><b>{q.data ? cnt.done : '–'}</b><span>Đã uống</span></div>
        <div><b>{q.data ? cnt.pending : '–'}</b><span>Chưa ghi nhận</span></div>
        <div><b>{q.data ? cnt.skipped : '–'}</b><span>Bỏ qua</span></div>
        <div><b>{tasks.data ? cnt.tOpen : '–'}</b><span>Việc đang chờ</span></div>
        <div><b>{tasks.data ? cnt.tDone : '–'}</b><span>Việc đã xong</span></div>
        <div className={cnt.tLate ? 'late' : ''}><b>{tasks.data ? cnt.tLate : '–'}</b><span>Việc quá giờ</span></div>
      </div>
      {q.error && <ErrorBox msg={q.error} retry={q.reload} />}
      {q.loading && !q.data && <Loading />}
      {q.data && doses.length === 0 && <p className="muted">Không có liều nào khớp bộ lọc.</p>}
      <div className="list">{doses.slice(0, 8).map((d) => (
        <a key={d.dose_event_id} className="row between dash-dose" href={`#/hom-nay?d=${date}`}>
          <span className="tm">{hhmm(d.scheduled_at)}</span>
          <span className="grow"><b>{d.medicine_name}</b><span className="muted small">{d.member_name} · {fmtNum(d.planned_qty)} {d.base_unit}</span></span>
          <span className={`badge ${DSTATUS[2].test(d) ? 'green' : d.status === 'skipped' ? 'amber' : ''}`}>
            {DSTATUS[2].test(d) ? 'Đã uống' : d.status === 'skipped' ? 'Bỏ qua' : 'Chưa ghi nhận'}</span>
        </a>
      ))}</div>
      <div className="row wrap">
        <a className="btn sm" href={`#/hom-nay?d=${date}`}>{doses.length > 8 ? `Xem cả ${doses.length} liều` : 'Mở lịch dùng thuốc'}</a>
        <a className="btn sm" href="#/viec">Việc cho uống thuốc</a>
      </div>
    </section>
  );
}
