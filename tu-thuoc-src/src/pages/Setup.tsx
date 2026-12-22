import { useState } from 'react';
import { useApp } from '../ctx';
import { createFamily, enableCabinet } from '../lib/api';
import { friendlyError } from '../lib/errors';
import { Field } from '../components/ui';

// Các bước trước khi dùng: vào gia đình, bật Tủ thuốc.
export default function Setup() {
  const { ctx, reload, signOut } = useApp();
  const [name, setName] = useState('Gia đình của tôi');
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const run = async (f: () => Promise<unknown>) => {
    setBusy(true); setErr(null);
    try { await f(); reload(); } catch (e) { setErr(friendlyError(e)); } finally { setBusy(false); }
  };

  return (
    <div className="center">
      <div className="card">
        <h1>Tủ thuốc gia đình</h1>
        <p className="muted">Đang đăng nhập: {ctx.email}</p>
        {!ctx.family_id ? (
          <>
            <div className="alert info">Tài khoản này chưa thuộc gia đình nào.</div>
            <p><b>Nếu người nhà đã mời bạn</b> bằng đúng email này, bấm “Kiểm tra lại”.</p>
            <button className="btn block" disabled={busy} onClick={reload}>Kiểm tra lại</button>
            <hr style={{ border: 0, borderTop: '1px solid var(--slate-200)', width: '100%' }} />
            <p><b>Nếu bạn là người đầu tiên</b> trong nhà dùng Tủ thuốc, hãy tạo gia đình. Bạn sẽ là chủ gia đình và mời những người khác sau.</p>
            <Field label="Tên gia đình"><input className="input" value={name} onChange={(e) => setName(e.target.value)} /></Field>
            <label className="check"><input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} />Tôi chưa được ai mời và muốn tạo gia đình mới</label>
            <button className="btn primary block" disabled={busy || !sure || !name.trim()} onClick={() => run(() => createFamily(name.trim()))}>Tạo gia đình</button>
          </>
        ) : !ctx.cabinet_enabled ? (
          ctx.family_role === 'owner' || ctx.family_role === 'admin' ? (
            <>
              <p>Gia đình <b>{ctx.family_name}</b> chưa bật Tủ thuốc. Khi bật, mọi tài khoản trong gia đình sẽ có hồ sơ, và có sẵn “Kho chung”, “Kho dự phòng”.</p>
              <button className="btn primary block" disabled={busy} onClick={() => run(enableCabinet)}>Bật Tủ thuốc</button>
            </>
          ) : (
            <>
              <p>Gia đình <b>{ctx.family_name}</b> chưa bật Tủ thuốc. Hãy nhờ chủ gia đình mở Tủ thuốc và bấm “Bật Tủ thuốc”.</p>
              <button className="btn block" disabled={busy} onClick={reload}>Kiểm tra lại</button>
            </>
          )
        ) : (
          <>
            <p>Đang tạo hồ sơ của bạn trong Tủ thuốc…</p>
            <button className="btn block" disabled={busy} onClick={() => run(enableCabinet)}>Thử lại</button>
          </>
        )}
        {err && <div className="alert error" role="alert">{err}</div>}
        <button className="btn ghost" onClick={signOut}>Đăng xuất</button>
      </div>
    </div>
  );
}
