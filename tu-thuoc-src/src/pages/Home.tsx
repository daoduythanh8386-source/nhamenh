import { useState } from 'react';
import { useApp } from '../ctx';
import { lowStock, snoozeAlert } from '../lib/api';
import { friendlyError } from '../lib/errors';
import { useQuery } from '../lib/useQuery';
import { useCabinets, useExpiry, useMedicines, useStock } from '../lib/data';
import { fmtDate, fmtNum, todayISO, daysBetween } from '../lib/format';
import { ErrorBox, Loading, Page, SecTitle, Stale, useOnline, useToast } from '../components/ui';
import { Icon } from '../components/icons';

export default function Home() {
  const { ctx } = useApp();
  const meds = useMedicines(), cabs = useCabinets(), stock = useStock(), exp = useExpiry();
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
        <a className="stat" href="#/kho"><span className="ic blue"><Icon name="cabinet" size={18} /></span><div className="v">{cabs.data?.length ?? '–'}</div><div className="l">Kho bạn xem được</div></a>
        <div className={`stat${expiring.length ? '' : ''}`}><span className="ic amber"><Icon name="calendar" size={18} /></span><div className="v" style={{ color: expiring.length ? 'var(--amber-600)' : undefined }}>{exp.data ? expiring.length : '–'}</div><div className="l">Lô sắp hết hạn ({ctx.settings?.expiry_warn_days ?? 30} ngày)</div></div>
        <div className={`stat${expired.length ? ' alarm' : ''}`}><span className="ic red"><Icon name="alert" size={18} /></span><div className="v" style={{ color: expired.length ? 'var(--red-600)' : undefined }}>{exp.data ? expired.length : '–'}</div><div className="l">Lô đã hết hạn</div></div>
      </div>
      {(meds.loading && !meds.data) && <Loading />}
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
      <LowStockCard />
      {meds.data && meds.data.length === 0 && (
        <div className="card"><h2>Bắt đầu</h2><p>Thêm loại thuốc đầu tiên, rồi nhập kho theo từng lô (có hạn dùng và giá mua).</p></div>
      )}
    </Page>
  );
}

// Sắp hết: theo lịch dùng (còn ≤ N ngày) hoặc dưới mức tồn tối thiểu (thuốc không có lịch). Máy chủ tính.
function LowStockCard() {
  const { ctx } = useApp();
  const online = useOnline();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const q = useQuery(`${ctx.user_id}:${ctx.family_id}:low`, () => lowStock(ctx.family_id!));
  const now = Date.now();
  const list = (q.data ?? []).filter((x) => !x.snoozed_until || Date.parse(x.snoozed_until) <= now);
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
