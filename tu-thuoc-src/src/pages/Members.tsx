import { useState } from 'react';
import { useApp } from '../ctx';
import { addProfile, deleteInvite, inviteMember, listInvites } from '../lib/api';
import { useMembers } from '../lib/data';
import { useQuery } from '../lib/useQuery';
import { friendlyError } from '../lib/errors';
import { fmtDate } from '../lib/format';
import { ErrorBox, Field, Loading, Modal, Page, Stale, useOnline, useToast } from '../components/ui';
import { Avatar } from '../components/Photos';

export default function Members() {
  const { ctx } = useApp();
  const members = useMembers();
  const online = useOnline();
  const invites = useQuery(ctx.is_admin ? `${ctx.user_id}:invites` : null, listInvites);
  const [modal, setModal] = useState<'invite' | 'profile' | null>(null);
  const toast = useToast();
  const pending = (invites.data ?? []).filter((i) => !i.used_at);

  return (
    <Page title="Thành viên">
      <Stale offline={members.offline} at={members.at} />
      {members.error && <ErrorBox msg={members.error} retry={members.reload} />}
      {members.loading && !members.data && <Loading />}
      {ctx.is_admin && online && (
        <div className="row wrap">
          <button className="btn primary" onClick={() => setModal('invite')}>＋ Mời bằng email</button>
          <button className="btn" onClick={() => setModal('profile')}>＋ Hồ sơ không có tài khoản</button>
        </div>
      )}
      <div className="card"><div className="list">
        {(members.data ?? []).map((m) => (
          <a key={m.id} className="item" href={`#/thanh-vien/${m.id}`}>
            <Avatar path={m.avatar_path} name={m.display_name} size={42} />
            <div className="grow"><b>{m.display_name}</b>{m.id === ctx.member_id && <span className="muted"> (bạn)</span>}
              <div className="muted">{m.user_id ? 'Có tài khoản' : 'Không có tài khoản (admin quản lý)'}{m.active ? '' : ' · đã khoá'}</div></div>
            {m.role === 'admin' && <span className="badge blue">Quản trị</span>}
          </a>
        ))}
      </div></div>
      {ctx.is_admin && pending.length > 0 && (
        <section className="card tight">
          <h2>Lời mời đang chờ</h2>
          <div className="list">{pending.map((i) => (
            <div key={i.email} className="row between"><div className="grow">{i.email}<div className="muted small">{i.role === 'admin' ? 'Quản trị' : 'Thành viên'} · mời {fmtDate(i.created_at)}</div></div>
              {online && <button className="btn sm danger" onClick={() => deleteInvite(i.email).then(() => { toast('Đã huỷ lời mời.'); invites.reload(); }, (e) => toast(friendlyError(e), 'error'))}>Huỷ</button>}</div>
          ))}</div>
          <p className="muted small">Người được mời tạo tài khoản bằng đúng email này ở trang Tủ thuốc là tự vào gia đình.</p>
        </section>
      )}
      {!ctx.is_admin && <p className="muted small">Chỉ quản trị viên mời người mới và cấp quyền xem.</p>}
      {modal === 'invite' && <Invite onClose={() => setModal(null)} onDone={() => { setModal(null); invites.reload(); }} />}
      {modal === 'profile' && <Profile onClose={() => setModal(null)} onDone={() => { setModal(null); members.reload(); }} />}
    </Page>
  );
}

function Invite({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<'member' | 'admin'>('member');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true); setErr(null);
    try { await inviteMember(email, role); toast(`Đã mời ${email.trim().toLowerCase()}.`); onDone(); } catch (e) { setErr(friendlyError(e)); } finally { setBusy(false); }
  };
  return (
    <Modal title="Mời người vào gia đình" onClose={onClose}>
      <Field label="Email của người được mời"><input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
      <Field label="Vai trò"><select className="input" value={role} onChange={(e) => setRole(e.target.value as 'member' | 'admin')}>
        <option value="member">Thành viên</option><option value="admin">Quản trị (quản lý thuốc, quyền, mời người)</option></select></Field>
      <p className="muted small">App không tự gửi email. Hãy nhắn người đó mở nhamenh.vercel.app/tu-thuoc/ và tạo tài khoản bằng đúng email này.</p>
      {err && <div className="alert error" role="alert">{err}</div>}
      <button className="btn primary" disabled={busy || !email.trim()} onClick={go}>Mời</button>
    </Modal>
  );
}

function Profile({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [name, setName] = useState('');
  const [err, setErr] = useState<string | null>(null);
  return (
    <Modal title="Hồ sơ không có tài khoản" onClose={onClose}>
      <p className="muted">Dùng cho ông bà, trẻ nhỏ… Người có quyền sẽ ghi nhận thuốc thay cho hồ sơ này.</p>
      <Field label="Tên hiển thị"><input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Bà nội" /></Field>
      {err && <div className="alert error" role="alert">{err}</div>}
      <button className="btn primary" disabled={!name.trim()} onClick={() => addProfile(name.trim()).then(() => { toast('Đã thêm hồ sơ.'); onDone(); }, (e) => setErr(friendlyError(e)))}>Thêm</button>
    </Modal>
  );
}
