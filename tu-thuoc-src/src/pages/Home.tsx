import { useApp } from '../ctx';
import { useCabinets, useExpiry, useMedicines, useStock, totals } from '../lib/data';
import { fmtDate, fmtNum, todayISO, daysBetween } from '../lib/format';
import { ErrorBox, Loading, Page, Stale } from '../components/ui';

export default function Home() {
  const { ctx } = useApp();
  const meds = useMedicines(), cabs = useCabinets(), stock = useStock(), exp = useExpiry();
  const today = todayISO();
  const { byMed } = totals(stock.data, today);
  const expired = (exp.data ?? []).filter((x) => x.state === 'expired');
  const expiring = (exp.data ?? []).filter((x) => x.state === 'expiring');
  const low = (meds.data ?? []).filter((m) => m.min_stock != null && m.low_stock_alert_enabled && (byMed.get(m.id) ?? 0) < m.min_stock);
  const err = meds.error || cabs.error || stock.error || exp.error;

  return (
    <Page title={`Chào ${ctx.display_name ?? ''}`}>
      <Stale offline={meds.offline || stock.offline} at={stock.at} />
      {err && <ErrorBox msg={err} retry={() => { meds.reload(); stock.reload(); exp.reload(); cabs.reload(); }} />}
      <div className="stats">
        <a className="stat" href="#/thuoc" style={{ textDecoration: 'none', color: 'inherit' }}><div className="v">{meds.data?.length ?? '–'}</div><div className="l">Loại thuốc</div></a>
        <a className="stat" href="#/kho" style={{ textDecoration: 'none', color: 'inherit' }}><div className="v">{cabs.data?.length ?? '–'}</div><div className="l">Kho bạn xem được</div></a>
        <div className="stat"><div className="v" style={{ color: expiring.length ? 'var(--amber-600)' : undefined }}>{exp.data ? expiring.length : '–'}</div><div className="l">Lô sắp hết hạn ({ctx.settings?.expiry_warn_days ?? 30} ngày)</div></div>
        <div className="stat"><div className="v" style={{ color: expired.length ? 'var(--red-600)' : undefined }}>{exp.data ? expired.length : '–'}</div><div className="l">Lô đã hết hạn</div></div>
      </div>
      <div className="row wrap">
        <a className="btn primary" href="#/nhap-kho">＋ Nhập kho</a>
        <a className="btn" href="#/thuoc?moi=1">＋ Thêm thuốc</a>
        <a className="btn" href="#/hom-nay">⏰ Lịch uống hôm nay</a>
      </div>
      {(meds.loading && !meds.data) && <Loading />}
      {expired.length > 0 && (
        <section className="card" aria-labelledby="h-expired">
          <h2 id="h-expired">Đã hết hạn: không được dùng</h2>
          <div className="list">{expired.map((x) => (
            <div key={x.batch_id} className="row between"><div className="grow"><b>{x.medicine_name}</b><div className="muted">{x.cabinet_name} · còn {fmtNum(x.available)}</div></div>
              <span className="badge red">Hết hạn {fmtDate(x.effective_expiry)}</span></div>
          ))}</div>
          <p className="muted small">Vào kho tương ứng để huỷ lô này và ghi lý do.</p>
        </section>
      )}
      {expiring.length > 0 && (
        <section className="card" aria-labelledby="h-expiring">
          <h2 id="h-expiring">Sắp hết hạn</h2>
          <div className="list">{expiring.map((x) => (
            <div key={x.batch_id} className="row between"><div className="grow"><b>{x.medicine_name}</b><div className="muted">{x.cabinet_name} · còn {fmtNum(x.available)}</div></div>
              <span className="badge amber">còn {daysBetween(today, x.effective_expiry)} ngày</span></div>
          ))}</div>
        </section>
      )}
      {low.length > 0 && (
        <section className="card" aria-labelledby="h-low">
          <h2 id="h-low">Dưới mức tồn tối thiểu</h2>
          <div className="list">{low.map((m) => (
            <a key={m.id} className="item" href={`#/thuoc/${m.id}`}><div className="grow"><b>{m.name}</b><div className="muted">còn {fmtNum(byMed.get(m.id) ?? 0)} / tối thiểu {fmtNum(m.min_stock)} {m.base_unit}</div></div><span className="badge amber">Cần mua</span></a>
          ))}</div>
        </section>
      )}
      {meds.data && meds.data.length === 0 && (
        <div className="card"><h2>Bắt đầu</h2><p>Thêm loại thuốc đầu tiên, rồi nhập kho theo từng lô (có hạn dùng và giá mua).</p></div>
      )}
      <p className="muted small">Cảnh báo theo số ngày còn lại theo lịch dùng sẽ có khi làm phần đợt dùng thuốc (đợt B).</p>
    </Page>
  );
}
