import { useState } from 'react';
import { useApp } from '../ctx';
import { createCabinet, type Cabinet } from '../lib/api';
import { useCabinets, useMembers, useStock, usePermissions } from '../lib/data';
import { friendlyError } from '../lib/errors';
import { todayISO } from '../lib/format';
import { cabinetLevel } from '../lib/perm';
import { ErrorBox, Field, KIND_LABEL, LEVEL_LABEL, Loading, Modal, Page, Stale, useToast } from '../components/ui';

export default function Cabinets() {
  const { ctx } = useApp();
  const cabs = useCabinets(), members = useMembers(), stock = useStock(), perms = usePermissions();
  const [adding, setAdding] = useState(false);
  const today = todayISO();
  const name = (id: string | null) => members.data?.find((m) => m.id === id)?.display_name ?? '';
  const order = { shared: 0, reserve: 1, personal: 2 } as const;
  const list = [...(cabs.data ?? [])].sort((a, b) => order[a.kind] - order[b.kind] || a.name.localeCompare(b.name, 'vi'));

  return (
    <Page title="Kho thuốc" actions={ctx.is_admin ? <button className="btn sm" onClick={() => setAdding(true)}>＋ Thêm kho</button> : undefined}>
      <Stale offline={cabs.offline} at={cabs.at} />
      {cabs.error && <ErrorBox msg={cabs.error} retry={cabs.reload} />}
      {cabs.loading && !cabs.data && <Loading />}
      <a className="btn primary" href="#/nhap-kho">＋ Nhập kho</a>
      <div className="card"><div className="list">
        {list.map((c) => {
          const lots = (stock.data ?? []).filter((b) => b.cabinet_id === c.id && b.available > 0);
          const meds = new Set(lots.filter((b) => b.effective_expiry_date >= today).map((b) => b.medicine_id)).size;
          const bad = lots.filter((b) => b.effective_expiry_date < today).length;
          const lvl = cabinetLevel(c, ctx, perms.data ?? []);
          return (
            <a key={c.id} className="item" href={`#/kho/${c.id}`}>
              <div className="grow">
                <b>{c.name}</b>
                <div className="muted">{KIND_LABEL[c.kind]}{c.kind === 'personal' ? ` của ${name(c.owner_member_id)}` : ''} · {meds} loại thuốc còn hạn</div>
              </div>
              {bad > 0 && <span className="badge red">{bad} lô hết hạn</span>}
              {lvl !== 'none' && <span className="badge">{LEVEL_LABEL[lvl]}</span>}
            </a>
          );
        })}
        {cabs.data && list.length === 0 && <p className="muted">Chưa có kho nào bạn được xem.</p>}
      </div></div>
      <p className="muted small">Kho chung và kho dự phòng: mọi người xem và ghi nhận được, quản trị viên quản lý. Kho riêng: chỉ chủ kho, quản trị viên và người được cấp quyền.</p>
      {adding && <AddCabinet onClose={() => setAdding(false)} onDone={() => { setAdding(false); cabs.reload(); }} householdId={ctx.family_id!} members={members.data ?? []} />}
    </Page>
  );
}

function AddCabinet({ onClose, onDone, householdId, members }: { onClose: () => void; onDone: () => void; householdId: string; members: { id: string; display_name: string }[] }) {
  const toast = useToast();
  const [kind, setKind] = useState<Cabinet['kind']>('personal');
  const [owner, setOwner] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const save = async () => {
    setBusy(true); setErr(null);
    try {
      await createCabinet({ household_id: householdId, kind, owner_member_id: kind === 'personal' ? owner : null, name: name.trim() });
      toast('Đã thêm kho.'); onDone();
    } catch (e) { setErr(friendlyError(e)); } finally { setBusy(false); }
  };
  return (
    <Modal title="Thêm kho" onClose={onClose}>
      <Field label="Loại kho">
        <select className="input" value={kind} onChange={(e) => setKind(e.target.value as Cabinet['kind'])}>
          <option value="personal">Kho riêng của một người</option><option value="shared">Kho chung</option><option value="reserve">Kho dự phòng</option>
        </select>
      </Field>
      {kind === 'personal' && (
        <Field label="Của ai">
          <select className="input" value={owner} onChange={(e) => { setOwner(e.target.value); if (!name) setName(`Ngăn của ${members.find((m) => m.id === e.target.value)?.display_name ?? ''}`); }}>
            <option value="">Chọn người</option>{members.map((m) => <option key={m.id} value={m.id}>{m.display_name}</option>)}
          </select>
        </Field>
      )}
      <Field label="Tên kho"><input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ví dụ: Ngăn tủ bếp" /></Field>
      {err && <div className="alert error" role="alert">{err}</div>}
      <button className="btn primary" disabled={busy || !name.trim() || (kind === 'personal' && !owner)} onClick={save}>Lưu</button>
    </Modal>
  );
}
