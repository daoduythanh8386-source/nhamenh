import { useCallback, useEffect, useState } from 'react';
import { useApp } from '../ctx';
import { markNotificationsRead, myNotifications, type Notice, type NoticeKind } from '../lib/api';
import { friendlyError } from '../lib/errors';
import { noticeHref, refreshUnread, setUnread, useUnread } from '../lib/notices';
import { ErrorBox, Loading, Page, useOnline } from '../components/ui';
import { Icon, type IconName } from '../components/icons';

const KIND: Record<NoticeKind, { label: string; ico: IconName; tone: string }> = {
  dose: { label: 'Giờ dùng thuốc', ico: 'clock', tone: 'blue' },
  task: { label: 'Việc được giao', ico: 'task', tone: 'green' },
  overdue: { label: 'Quá giờ', ico: 'alert', tone: 'red' },
  low_stock: { label: 'Sắp hết thuốc', ico: 'box', tone: 'amber' },
  expiry: { label: 'Hạn dùng', ico: 'calendar', tone: 'red' },
  test: { label: 'Thông báo thử', ico: 'bell', tone: 'blue' },
};
const FILTERS: (NoticeKind | null)[] = [null, 'dose', 'task', 'overdue', 'low_stock', 'expiry'];
const PAGE = 30;
const when = (s: string) => {
  const d = new Date(s), now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  return sameDay ? `Hôm nay ${d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}` : d.toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' });
};

export default function Notifications() {
  const { ctx } = useApp();
  const h = ctx.family_id!;
  const online = useOnline();
  const unread = useUnread();
  const [kind, setKind] = useState<NoticeKind | null>(null);
  const [rows, setRows] = useState<Notice[]>([]);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async (before: string | null) => {
    setBusy(true); setErr(null);
    try {
      const r = await myNotifications(h, before, PAGE, kind);
      setRows((x) => (before ? [...x, ...r] : r)); setMore(r.length === PAGE);
    } catch (e) { setErr(friendlyError(e)); } finally { setBusy(false); }
  }, [h, kind]);
  useEffect(() => { void load(null); void refreshUnread(h); }, [load, h]);

  const open = async (n: Notice) => {
    if (!n.read_at) {
      setRows((x) => x.map((r) => (r.id === n.id ? { ...r, read_at: new Date().toISOString() } : r)));
      setUnread(Math.max(0, unread - 1));
      markNotificationsRead(h, [n.id]).catch(() => undefined);
    }
    location.hash = noticeHref(n.url);
  };
  const readAll = async () => {
    setErr(null);
    try {
      await markNotificationsRead(h, null);
      const now = new Date().toISOString();
      setRows((x) => x.map((r) => (r.read_at ? r : { ...r, read_at: now }))); setUnread(0);
    } catch (e) { setErr(friendlyError(e)); }
  };

  return (
    <Page title="Thông báo" sub={unread ? `${unread} chưa đọc` : 'Đã đọc hết'} back=""
      actions={unread > 0 ? <button className="btn sm" disabled={!online} onClick={readAll}>Đọc hết</button> : undefined}>
      <p className="muted small">Mọi nhắc nhở gửi cho bạn đều nằm ở đây, kể cả khi điện thoại không hiện thông báo. Thông báo chỉ để nhắc: ghi nhận uống thuốc vẫn phải bấm xác nhận trong app.</p>
      <div className="chips" role="group" aria-label="Lọc theo loại">
        {FILTERS.map((k) => (
          <button key={k ?? 'all'} className={`chip${kind === k ? ' on' : ''}`} aria-pressed={kind === k} onClick={() => setKind(k)}>
            {k ? KIND[k].label : 'Tất cả'}
          </button>
        ))}
      </div>
      {err && <ErrorBox msg={err} retry={() => load(null)} />}
      <div className="card notices">
        {rows.map((n) => {
          const k = KIND[n.kind] ?? KIND.test;
          return (
            <button key={n.id} className={`notice${n.read_at ? '' : ' unread'}`} onClick={() => open(n)}>
              <span className={`nic ${k.tone}`} aria-hidden="true"><Icon name={k.ico} size={20} /></span>
              <span className="nbody">
                <span className="row"><b className="grow">{n.title}</b><span className="muted small">{when(n.created_at)}</span></span>
                <span className="ntext">{n.body}</span>
                <span className="muted small">{k.label}{n.read_at ? '' : ' · chưa đọc'}</span>
              </span>
            </button>
          );
        })}
        {busy && <Loading />}
        {!busy && rows.length === 0 && !err && <p className="muted">{kind ? 'Không có thông báo loại này.' : 'Chưa có thông báo nào.'}</p>}
      </div>
      {more && <button className="btn" disabled={busy} onClick={() => load(rows[rows.length - 1].created_at)}>Xem cũ hơn</button>}
    </Page>
  );
}
