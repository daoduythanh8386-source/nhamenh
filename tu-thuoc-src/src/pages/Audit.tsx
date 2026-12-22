import { useCallback, useEffect, useState } from 'react';
import { useApp } from '../ctx';
import { auditFeed, type AuditRow } from '../lib/api';
import { friendlyError } from '../lib/errors';
import { ErrorBox, Loading, Page } from '../components/ui';

const TABLE: Record<string, string> = {
  medicines: 'Thuốc', cabinets: 'Kho', members: 'Thành viên', stock_movements: 'Kho thuốc', dose_logs: 'Ghi nhận liều',
  regimens: 'Đợt dùng thuốc', regimen_slots: 'Khung giờ uống', tasks: 'Việc cho uống thuốc', member_permissions: 'Quyền xem',
  health_profiles: 'Hồ sơ sức khoẻ', batches: 'Lô thuốc', purchases: 'Mua thuốc', households: 'Cài đặt gia đình',
  alert_settings: 'Cảnh báo sắp hết', sync_conflicts: 'Xung đột đồng bộ',
};
const OP: Record<string, string> = { INSERT: 'Thêm', UPDATE: 'Sửa', DELETE: 'Xoá' };
const KIND: Record<string, string> = {
  receive: 'nhập', consume: 'dùng', transfer_out: 'chuyển đi', transfer_in: 'chuyển đến', adjust: 'kiểm kê', dispose: 'huỷ',
  taken: 'đã uống', given: 'đã cho uống', adjusted: 'khác liều', skipped: 'bỏ qua', active: 'đang dùng', ended: 'đã kết thúc',
  cancelled: 'đã huỷ', paused: 'tạm dừng', pending: 'chờ nhận', accepted: 'đã nhận', in_progress: 'đang làm', done: 'xong',
  rejected: 'từ chối', overdue: 'quá giờ', transferred: 'đã chuyển', view: 'xem', log: 'ghi nhận', manage: 'quản lý',
};
// Đổi các mã kỹ thuật ở đầu mô tả sang tiếng Việt.
const nice = (s: string | null) => (s ?? '').replace(/^([a-z_]+)/, (m) => KIND[m] ?? m).replace(/vai trò: admin/, 'vai trò: quản trị viên').replace(/vai trò: member/, 'vai trò: thành viên');

export default function Audit() {
  const { ctx } = useApp();
  const [rows, setRows] = useState<AuditRow[]>([]);
  const [more, setMore] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(async (before: number | null) => {
    setBusy(true); setErr(null);
    try {
      const r = await auditFeed(ctx.family_id!, before, 50);
      setRows((x) => (before ? [...x, ...r] : r)); setMore(r.length === 50);
    } catch (e) { setErr(friendlyError(e)); } finally { setBusy(false); }
  }, [ctx.family_id]);
  useEffect(() => { void load(null); }, [load]);

  if (!ctx.is_admin) return <Page title="Nhật ký hoạt động" back="cai-dat"><p className="muted">Chỉ quản trị viên xem được nhật ký.</p></Page>;
  return (
    <Page title="Nhật ký hoạt động" back="cai-dat">
      <p className="muted small">Mọi thay đổi trong Tủ thuốc đều được ghi lại và không ai sửa hay xoá được nhật ký này.</p>
      {err && <ErrorBox msg={err} retry={() => load(null)} />}
      <div className="card audit">
        {rows.map((r) => (
          <div className="item" key={r.id}>
            <div className="row"><b className="grow">{OP[r.op] ?? r.op} · {TABLE[r.table_name] ?? r.table_name}</b>
              <span className="muted small">{new Date(r.at).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' })}</span></div>
            {r.summary && <div>{nice(r.summary)}</div>}
            <div className="muted small">Người làm: {r.actor_name}</div>
          </div>
        ))}
        {busy && <Loading />}
        {!busy && rows.length === 0 && !err && <p className="muted">Chưa có hoạt động nào.</p>}
      </div>
      {more && rows.length > 0 && <button className="btn" disabled={busy} onClick={() => load(rows[rows.length - 1].id)}>Xem cũ hơn</button>}
    </Page>
  );
}
