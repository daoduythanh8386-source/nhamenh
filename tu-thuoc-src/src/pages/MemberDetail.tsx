import { useEffect, useState } from 'react';
import { useApp } from '../ctx';
import { getHealth, grantPermission, revokePermission, saveHealth, setMyName, updateMember, type HealthProfile, type Member, type Permission } from '../lib/api';
import { useCabinets, useMembers, usePermissions } from '../lib/data';
import { friendlyError } from '../lib/errors';
import { ErrorBox, Field, LEVEL_LABEL, Loading, Modal, Page, useOnline, useToast } from '../components/ui';
import { Avatar } from '../components/Photos';
import { removeAvatar, uploadAvatar } from '../lib/photos';

export default function MemberDetail({ id }: { id: string }) {
  const { ctx, reload: reloadCtx } = useApp();
  const members = useMembers(), perms = usePermissions(), cabs = useCabinets();
  const online = useOnline();
  const toast = useToast();
  const [avBusy, setAvBusy] = useState(false);
  const [modal, setModal] = useState<'name' | 'grant' | 'health' | null>(null);
  const m = members.data?.find((x) => x.id === id);
  if (members.loading && !members.data) return <Page title="Thành viên" back="thanh-vien"><Loading /></Page>;
  if (!m) return <Page title="Thành viên" back="thanh-vien"><ErrorBox msg="Không tìm thấy thành viên." /></Page>;
  const isMe = m.id === ctx.member_id;
  const name = (mid: string | null) => members.data?.find((x) => x.id === mid)?.display_name ?? '';
  const grantsOnMe = (perms.data ?? []).filter((p) => p.subject_member_id === id);
  const myCabinet = (cabs.data ?? []).find((c) => c.kind === 'personal' && c.owner_member_id === id);
  const canHealth = isMe || ctx.is_admin || (perms.data ?? []).some((p) => p.grantee_member_id === ctx.member_id && p.subject_member_id === id && p.can_view_health);

  const setAvatar = async (f: File) => {
    setAvBusy(true);
    try { await uploadAvatar(ctx.family_id!, id, f, m.avatar_path ?? null); toast('Đã đổi ảnh đại diện.'); members.reload(); }
    catch (e) { toast(friendlyError(e), 'error'); } finally { setAvBusy(false); }
  };
  const clearAvatar = async () => {
    setAvBusy(true);
    try { await removeAvatar(id, m.avatar_path ?? null); toast('Đã bỏ ảnh đại diện.'); members.reload(); }
    catch (e) { toast(friendlyError(e), 'error'); } finally { setAvBusy(false); }
  };
  const patch = async (p: Partial<Member>, msg: string) => {
    try { await updateMember(id, p); toast(msg); members.reload(); if (isMe) reloadCtx(); } catch (e) { toast(friendlyError(e), 'error'); }
  };

  return (
    <Page title={m.display_name} back="thanh-vien">
      <section className="card tight">
        <div className="row" style={{ gap: 14 }}>
          <Avatar path={m.avatar_path} name={m.display_name} size={84} />
          {online && (isMe || ctx.is_admin) && (
            <div className="row wrap">
              <label className={`btn sm${avBusy ? ' disabled' : ''}`}>{m.avatar_path ? 'Đổi ảnh đại diện' : 'Thêm ảnh đại diện'}
                <input type="file" accept="image/*" data-testid="avatar-input" hidden disabled={avBusy}
                  onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void setAvatar(f); }} /></label>
              {m.avatar_path && <button className="btn sm" disabled={avBusy} onClick={() => void clearAvatar()}>Bỏ ảnh</button>}
            </div>
          )}
        </div>
        <div className="row wrap">
          {m.role === 'admin' && <span className="badge blue">Quản trị</span>}
          <span className="badge">{m.user_id ? 'Có tài khoản' : 'Không có tài khoản'}</span>
          {!m.active && <span className="badge red">Đã khoá</span>}
        </div>
        {myCabinet && <a href={`#/kho/${myCabinet.id}`}>Kho riêng: {myCabinet.name}</a>}
        <a className="btn primary" href={`#/thanh-vien/${id}/dot-dung`}>Đợt dùng thuốc của {isMe ? 'bạn' : m.display_name}</a>
        {online && (isMe || ctx.is_admin) && (
          <div className="row wrap">
            <button className="btn sm" onClick={() => setModal('name')}>Đổi tên hiển thị</button>
            {ctx.is_admin && m.user_id && (m.role === 'admin'
              ? <button className="btn sm" onClick={() => patch({ role: 'member' }, 'Đã bỏ quyền quản trị.')}>Bỏ quyền quản trị</button>
              : <button className="btn sm" onClick={() => patch({ role: 'admin' }, 'Đã cấp quyền quản trị.')}>Cấp quyền quản trị</button>)}
            {ctx.is_admin && !isMe && (m.active
              ? <button className="btn sm danger" onClick={() => patch({ active: false }, 'Đã khoá hồ sơ.')}>Khoá</button>
              : <button className="btn sm" onClick={() => patch({ active: true }, 'Đã mở khoá.')}>Mở khoá</button>)}
          </div>
        )}
      </section>

      <section className="card tight">
        <div className="row between"><h2>Ai được xem dữ liệu của {isMe ? 'bạn' : m.display_name}</h2>
          {ctx.is_admin && online && <button className="btn sm" onClick={() => setModal('grant')}>＋ Cấp quyền</button>}</div>
        <p className="muted small">Ngoài chính người này và quản trị viên, chỉ những người dưới đây mới xem được thuốc, đợt dùng của người này.</p>
        <div className="list">
          {grantsOnMe.map((p) => (
            <div key={p.id} className="row between">
              <div className="grow">{name(p.grantee_member_id)}<div className="muted small">{LEVEL_LABEL[p.level]}{p.can_view_health ? ' · xem hồ sơ sức khoẻ' : ''}</div></div>
              {ctx.is_admin && online && <button className="btn sm danger" onClick={() => revokePermission(p.id).then(() => { toast('Đã thu hồi quyền.'); perms.reload(); }, (e) => toast(friendlyError(e), 'error'))}>Thu hồi</button>}
            </div>
          ))}
          {grantsOnMe.length === 0 && <p className="muted">{ctx.is_admin ? 'Chưa cấp cho ai.' : 'Bạn chỉ thấy các quyền cấp cho chính mình.'}</p>}
        </div>
      </section>

      {canHealth ? <HealthCard member={m} canEdit={online && (isMe || ctx.is_admin)} onEdit={() => setModal('health')} key={modal === null ? 'h' : 'h2'} />
        : <div className="card"><p className="muted">Bạn không có quyền xem hồ sơ sức khoẻ của người này.</p></div>}

      {modal === 'name' && <NameForm m={m} isMe={isMe} onClose={() => setModal(null)} onDone={() => { setModal(null); members.reload(); if (isMe) reloadCtx(); }} />}
      {modal === 'grant' && <GrantForm subject={m} members={(members.data ?? []).filter((x) => x.id !== id && x.user_id && x.active)} householdId={ctx.family_id!} existing={grantsOnMe}
        onClose={() => setModal(null)} onDone={() => { setModal(null); perms.reload(); }} />}
      {modal === 'health' && <HealthForm member={m} onClose={() => setModal(null)} onDone={() => setModal(null)} />}
    </Page>
  );
}

function NameForm({ m, isMe, onClose, onDone }: { m: Member; isMe: boolean; onClose: () => void; onDone: () => void }) {
  const [v, setV] = useState(m.display_name);
  const [err, setErr] = useState<string | null>(null);
  const save = () => (isMe ? setMyName(v) : updateMember(m.id, { display_name: v.trim() })).then(onDone, (e) => setErr(friendlyError(e)));
  return (
    <Modal title="Đổi tên hiển thị" onClose={onClose}>
      <Field label="Tên"><input className="input" value={v} maxLength={60} onChange={(e) => setV(e.target.value)} /></Field>
      {err && <div className="alert error">{err}</div>}
      <button className="btn primary" disabled={!v.trim()} onClick={save}>Lưu</button>
    </Modal>
  );
}

function GrantForm({ subject, members, householdId, existing, onClose, onDone }: { subject: Member; members: Member[]; householdId: string; existing: Permission[]; onClose: () => void; onDone: () => void }) {
  const [grantee, setGrantee] = useState('');
  const [level, setLevel] = useState<Permission['level']>('view');
  const [health, setHealth] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const taken = new Set(existing.map((p) => p.grantee_member_id));
  const save = () => grantPermission({ household_id: householdId, grantee_member_id: grantee, subject_member_id: subject.id, cabinet_id: null, level, can_view_health: health })
    .then(onDone, (e) => setErr(friendlyError(e)));
  return (
    <Modal title={`Cấp quyền trên dữ liệu của ${subject.display_name}`} onClose={onClose}>
      <Field label="Cấp cho"><select className="input" value={grantee} onChange={(e) => setGrantee(e.target.value)}>
        <option value="">Chọn người</option>{members.filter((x) => !taken.has(x.id)).map((x) => <option key={x.id} value={x.id}>{x.display_name}</option>)}</select></Field>
      <Field label="Mức quyền" hint="Xem: chỉ xem. Ghi nhận: xem và ghi đã uống/đã dùng thay. Quản lý: thêm cả chỉnh đợt dùng, kho riêng.">
        <select className="input" value={level} onChange={(e) => setLevel(e.target.value as Permission['level'])}>
          <option value="view">Xem</option><option value="log">Ghi nhận</option><option value="manage">Quản lý</option></select></Field>
      <label className="check"><input type="checkbox" checked={health} onChange={(e) => setHealth(e.target.checked)} />Được xem hồ sơ sức khoẻ (dị ứng, lưu ý của bác sĩ)</label>
      {err && <div className="alert error">{err}</div>}
      <button className="btn primary" disabled={!grantee} onClick={save}>Cấp quyền</button>
    </Modal>
  );
}

function useHealth(memberId: string) {
  const [h, setH] = useState<HealthProfile | null | undefined>(undefined);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { getHealth(memberId).then(setH, (e) => setErr(friendlyError(e))); }, [memberId]);
  return { h, err };
}

function HealthCard({ member, canEdit, onEdit }: { member: Member; canEdit: boolean; onEdit: () => void }) {
  const { h, err } = useHealth(member.id);
  return (
    <section className="card tight">
      <div className="row between"><h2>Hồ sơ sức khoẻ</h2>{canEdit && <button className="btn sm" onClick={onEdit}>Sửa</button>}</div>
      {err && <ErrorBox msg={err} />}
      {h === undefined && !err && <Loading />}
      {h === null && <p className="muted">Chưa có thông tin.</p>}
      {h && (
        <>
          {h.allergies && <div><div className="muted small">Dị ứng đã xác nhận</div><b style={{ color: 'var(--red-700)' }}>{h.allergies}</b></div>}
          {h.caution_medicines && <div><div className="muted small">Thuốc cần thận trọng</div>{h.caution_medicines}</div>}
          {h.doctor_notes && <div><div className="muted small">Ghi chú của bác sĩ</div><div style={{ whiteSpace: 'pre-wrap' }}>{h.doctor_notes}</div></div>}
          {h.emergency_contact && <div><div className="muted small">Liên hệ khẩn cấp</div>{h.emergency_contact}</div>}
        </>
      )}
      <p className="muted small">Đây là dữ liệu nhạy cảm. Chỉ chính người này, quản trị viên và người được cấp quyền xem hồ sơ sức khoẻ mới thấy.</p>
    </section>
  );
}

function HealthForm({ member, onClose, onDone }: { member: Member; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const { h } = useHealth(member.id);
  const [f, setF] = useState<{ allergies: string; caution_medicines: string; doctor_notes: string; emergency_contact: string } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { if (h !== undefined && !f) setF({ allergies: h?.allergies ?? '', caution_medicines: h?.caution_medicines ?? '', doctor_notes: h?.doctor_notes ?? '', emergency_contact: h?.emergency_contact ?? '' }); }, [h, f]);
  if (!f) return <Modal title="Hồ sơ sức khoẻ" onClose={onClose}><Loading /></Modal>;
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const nul = (s: string) => s.trim() || null;
  const save = () => saveHealth({ member_id: member.id, household_id: member.household_id, allergies: nul(f.allergies), caution_medicines: nul(f.caution_medicines), doctor_notes: nul(f.doctor_notes), emergency_contact: nul(f.emergency_contact) })
    .then(() => { toast('Đã lưu hồ sơ sức khoẻ.'); onDone(); }, (e) => setErr(friendlyError(e)));
  return (
    <Modal title={`Hồ sơ sức khoẻ: ${member.display_name}`} onClose={onClose}>
      <Field label="Dị ứng đã xác nhận" hint="Chỉ ghi dị ứng đã được bác sĩ hoặc xét nghiệm xác nhận."><textarea className="input" value={f.allergies} onChange={set('allergies')} /></Field>
      <Field label="Thuốc cần thận trọng"><textarea className="input" value={f.caution_medicines} onChange={set('caution_medicines')} /></Field>
      <Field label="Ghi chú của bác sĩ"><textarea className="input" value={f.doctor_notes} onChange={set('doctor_notes')} /></Field>
      <Field label="Liên hệ khẩn cấp"><input className="input" value={f.emergency_contact} onChange={set('emergency_contact')} /></Field>
      {err && <div className="alert error">{err}</div>}
      <button className="btn primary" onClick={save}>Lưu</button>
    </Modal>
  );
}
