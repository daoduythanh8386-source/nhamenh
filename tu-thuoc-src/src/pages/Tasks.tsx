import { useState } from 'react';
import { useApp } from '../ctx';
import { myTasks, transitionTask, type Task, type TaskStatus } from '../lib/api';
import { useMembers } from '../lib/data';
import { friendlyError } from '../lib/errors';
import { fmtNum } from '../lib/format';
import { submit } from '../lib/queue';
import { useQuery } from '../lib/useQuery';
import { ErrorBox, Field, Loading, Modal, Page, Stale, useOnline, useToast } from '../components/ui';

export const TASK_STATUS: Record<TaskStatus, { text: string; cls: string }> = {
  pending: { text: 'Chờ nhận', cls: 'amber' }, accepted: { text: 'Đã nhận', cls: 'blue' }, in_progress: { text: 'Đang làm', cls: 'blue' },
  completed: { text: 'Đã cho uống', cls: 'green' }, rejected: { text: 'Đã từ chối', cls: 'red' }, overdue: { text: 'Quá giờ', cls: 'red' },
  cancelled: { text: 'Đã huỷ', cls: '' }, transferred: { text: 'Đã chuyển', cls: '' },
};
const ACTIVE: TaskStatus[] = ['pending', 'accepted', 'in_progress', 'overdue'];
const when = (ts: string) => new Date(ts).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' });

export function useTasks() {
  const { ctx } = useApp();
  return useQuery(`${ctx.user_id}:${ctx.family_id}:tasks`, () => myTasks(ctx.family_id!));
}

export default function Tasks() {
  const q = useTasks();
  const list = q.data ?? [];
  const mineActive = list.filter((t) => t.mine && ACTIVE.includes(t.status));
  const others = list.filter((t) => !t.mine && ACTIVE.includes(t.status));
  const done = list.filter((t) => !ACTIVE.includes(t.status));
  return (
    <Page title="Việc cho uống thuốc" back="hom-nay">
      <p className="muted small">Nhận việc chưa có nghĩa là đã cho uống. Chỉ khi bấm "Đã cho uống" thì mới ghi nhận và trừ kho.</p>
      <Stale offline={q.offline} at={q.at} />
      {q.error && <ErrorBox msg={q.error} retry={q.reload} />}
      {q.loading && !q.data && <Loading />}
      {q.data && <>
        <section className="card"><h2>Việc của tôi ({mineActive.length})</h2>
          <div className="list">{mineActive.length ? mineActive.map((t) => <TaskRow key={t.task_id} t={t} reload={q.reload} />) : <p className="muted">Không có việc nào đang chờ bạn.</p>}</div></section>
        {others.length > 0 && <section className="card"><h2>Việc đã giao cho người khác</h2>
          <div className="list">{others.map((t) => <TaskRow key={t.task_id} t={t} reload={q.reload} />)}</div></section>}
        {done.length > 0 && <section className="card"><h2>Gần đây</h2>
          <div className="list">{done.map((t) => <TaskRow key={t.task_id} t={t} reload={q.reload} />)}</div></section>}
      </>}
    </Page>
  );
}

function TaskRow({ t, reload }: { t: Task; reload: () => void }) {
  const { ctx } = useApp();
  const online = useOnline();
  const toast = useToast();
  const [modal, setModal] = useState<'reject' | 'transfer' | 'give' | null>(null);
  const [busy, setBusy] = useState(false);
  const st = TASK_STATUS[t.status];
  const go = async (to: TaskStatus, msg: string, reason: string | null = null, who: string | null = null) => {
    setBusy(true);
    try { await transitionTask(t.task_id, to, reason, who); toast(msg); setModal(null); reload(); }
    catch (e) { toast(friendlyError(e), 'error'); } finally { setBusy(false); }
  };
  // Nhận việc rồi mới được "Đã cho uống" (máy chủ cũng kiểm tra). Việc quá giờ mà chưa nhận thì phải nhận trước.
  const canAccept = t.mine && (t.status === 'pending' || t.status === 'overdue');
  const canGive = t.mine && (t.status === 'accepted' || t.status === 'in_progress' || t.status === 'overdue');
  const canCancel = !t.mine && ACTIVE.includes(t.status) && (ctx.is_admin || t.assigned_by_me);
  return (
    <div className="dose">
      <div className="row between">
        <div className="grow">
          <strong>{when(t.due_at)} · {t.patient_name}</strong>
          <div>{t.medicine_name}: <strong>{fmtNum(t.planned_qty)} {t.base_unit}</strong> ({t.slot_label})</div>
          <div className="muted small">
            {t.mine ? `Giao bởi ${t.assigned_by_name}` : `Giao cho ${t.assignee_name}, bởi ${t.assigned_by_name}`}
            {t.cabinet_name && ` · lấy từ ${t.cabinet_name}`}{t.available != null && ` (còn ${fmtNum(t.available)} ${t.base_unit})`}
            {t.last_reason && ` · Lý do: ${t.last_reason}`}
          </div>
        </div>
        <span className={`badge ${st.cls}`}>{st.text}</span>
      </div>
      {online && (canAccept || canGive || canCancel || (t.mine && ACTIVE.includes(t.status))) && (
        <div className="row wrap">
          {canAccept && <button className="btn primary sm" disabled={busy} onClick={() => go('accepted', 'Đã nhận việc.')}>Nhận việc</button>}
          {t.status === 'accepted' && t.mine && <button className="btn sm" disabled={busy} onClick={() => go('in_progress', 'Đã chuyển sang đang làm.')}>Bắt đầu</button>}
          {canGive && <button className="btn primary sm" disabled={busy} onClick={() => setModal('give')}>Đã cho uống</button>}
          {t.mine && (t.status === 'pending' || t.status === 'overdue') && <button className="btn sm danger" disabled={busy} onClick={() => setModal('reject')}>Từ chối</button>}
          {t.mine && ACTIVE.includes(t.status) && <button className="btn sm" disabled={busy} onClick={() => setModal('transfer')}>Chuyển người khác</button>}
          {canCancel && <button className="btn sm danger" disabled={busy} onClick={() => go('cancelled', 'Đã huỷ việc.')}>Huỷ việc</button>}
        </div>
      )}
      {modal === 'reject' && <ReasonModal title="Từ chối việc" label="Lý do (bắt buộc)" onClose={() => setModal(null)} onOk={(r) => go('rejected', 'Đã từ chối.', r)} />}
      {modal === 'transfer' && <TransferModal t={t} onClose={() => setModal(null)} onOk={(who, r) => go('transferred', 'Đã chuyển việc.', r, who)} />}
      {modal === 'give' && <GiveModal t={t} onClose={() => setModal(null)} onDone={(m) => { setModal(null); toast(m); reload(); }} />}
    </div>
  );
}

function ReasonModal({ title, label, onClose, onOk }: { title: string; label: string; onClose: () => void; onOk: (r: string) => void }) {
  const [r, setR] = useState('');
  return (
    <Modal title={title} onClose={onClose}>
      <Field label={label}><input className="input" value={r} onChange={(e) => setR(e.target.value)} /></Field>
      <button className="btn primary block" disabled={!r.trim()} onClick={() => onOk(r.trim())}>Xác nhận</button>
    </Modal>
  );
}

function TransferModal({ t, onClose, onOk }: { t: Task; onClose: () => void; onOk: (who: string, reason: string | null) => void }) {
  const members = useMembers();
  const [who, setWho] = useState('');
  const [r, setR] = useState('');
  const options = (members.data ?? []).filter((m) => m.active && m.user_id && m.id !== t.assignee_member_id);
  return (
    <Modal title="Chuyển việc cho người khác" onClose={onClose}>
      <Field label="Người nhận việc">
        <select className="input" value={who} onChange={(e) => setWho(e.target.value)}>
          <option value="">Chọn người</option>
          {options.map((m) => <option key={m.id} value={m.id}>{m.display_name}</option>)}
        </select>
      </Field>
      <Field label="Ghi chú"><input className="input" value={r} onChange={(e) => setR(e.target.value)} placeholder="Ví dụ: tôi đi làm muộn" /></Field>
      <button className="btn primary block" disabled={!who} onClick={() => onOk(who, r.trim() || null)}>Chuyển</button>
    </Modal>
  );
}

function GiveModal({ t, onClose, onDone }: { t: Task; onClose: () => void; onDone: (m: string) => void }) {
  const { ctx } = useApp();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [txId] = useState(() => crypto.randomUUID());
  const save = async () => {
    setBusy(true);
    try {
      const r = await submit({ tx: txId, user: ctx.user_id, kind: 'dose', label: `${t.patient_name}: ${t.medicine_name} (${t.slot_label}, việc được giao)`,
        args: { dose_event: t.dose_event_id, status: 'given', qty: null, reason: null, device_time: new Date().toISOString(), task: t.task_id } });
      if (r.status === 'queued') onDone('Đang mất mạng: đã lưu trên máy, sẽ tự gửi khi có mạng.');
      else if (r.result.ok === false) { toast(friendlyError(r.result.code ?? 'error'), 'error'); onDone('Không ghi thêm.'); }
      else onDone('Đã ghi nhận đã cho uống và trừ kho.');
    } catch (e) { toast(friendlyError(e), 'error'); } finally { setBusy(false); }
  };
  return (
    <Modal title="Xác nhận đã cho uống" onClose={onClose}>
      <p><strong>{t.patient_name}</strong> đã dùng <strong>{t.medicine_name} {fmtNum(t.planned_qty)} {t.base_unit}</strong> ({t.slot_label})?</p>
      <p className="muted small">Nếu dùng khác liều hoặc bỏ qua, hãy ghi ở mục Lịch uống (người có quyền ghi nhận của người bệnh).</p>
      <button className="btn primary block" disabled={busy} onClick={save}>{busy ? 'Đang ghi…' : 'Đúng, đã cho uống'}</button>
    </Modal>
  );
}
