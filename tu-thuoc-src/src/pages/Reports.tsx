import { useEffect, useState } from 'react';
import { useApp } from '../ctx';
import { adherenceReport, memberCostReport, spendingReport, type AdherenceRow, type MemberCostRow, type SpendingRow } from '../lib/api';
import { friendlyError } from '../lib/errors';
import { fmtDate, fmtMoney, fmtNum, todayISO } from '../lib/format';
import { saveFile, toCsv } from '../lib/download';
import { ErrorBox, Loading, Page } from '../components/ui';

const RANGES = [{ d: 7, l: '7 ngày' }, { d: 30, l: '30 ngày' }, { d: 90, l: '3 tháng' }, { d: 365, l: '12 tháng' }];
const minus = (iso: string, days: number) => new Date(Date.parse(iso) - days * 86400e3).toISOString().slice(0, 10);
const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) : null);

export default function Reports() {
  const { ctx } = useApp();
  const [tab, setTab] = useState<'adh' | 'spend'>('adh');
  const [days, setDays] = useState(30);
  const to = todayISO(), from = minus(to, days - 1);
  const [adh, setAdh] = useState<AdherenceRow[] | null>(null);
  const [sp, setSp] = useState<SpendingRow[] | null>(null);
  const [mc, setMc] = useState<MemberCostRow[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [n, setN] = useState(0);
  useEffect(() => {
    let alive = true; setErr(null); setAdh(null); setSp(null); setMc(null);
    const h = ctx.family_id!;
    (tab === 'adh' ? adherenceReport(h, from, to).then((r) => alive && setAdh(r))
      : Promise.all([spendingReport(h, from, to), memberCostReport(h, from, to)]).then(([a, b]) => { if (alive) { setSp(a); setMc(b); } }))
      .catch((e) => alive && setErr(friendlyError(e)));
    return () => { alive = false; };
  }, [tab, from, to, ctx.family_id, n]);

  const exportCsv = () => {
    if (tab === 'adh' && adh) {
      saveFile(`bao-cao-uong-thuoc-${from}-${to}.csv`, toCsv(
        ['Người dùng', 'Thuốc', 'Số liều theo lịch', 'Đã uống', 'Uống khác liều', 'Bỏ qua (có lý do)', 'Bỏ lỡ', 'Còn chờ (hôm nay)', 'Lượng đã dùng', 'Đơn vị'],
        adh.map((r) => [r.member_name, r.medicine_name, r.planned, r.done, r.adjusted, r.skipped, r.missed, r.waiting, r.qty_used, r.base_unit])), 'text/csv;charset=utf-8');
    } else if (sp) {
      saveFile(`bao-cao-chi-tieu-${from}-${to}.csv`, toCsv(
        ['Tháng', 'Thuốc', 'Số lượng mua', 'Tiền mua (đ)', 'Đã dùng', 'Đã huỷ', 'Đơn vị'],
        [...sp.map((r) => [r.month, r.medicine_name, r.bought_qty, r.spent, r.used_qty, r.disposed_qty, r.base_unit]),
         [], ['Theo người nhà', 'Tiền đã mua (đ)', 'Giá trị thuốc đã dùng (đ)', 'Số lần dùng', 'Lần dùng chưa có giá'],
         ...(mc ?? []).map((r) => [r.member_name, r.bought, Math.round(r.used_value), r.used_count, r.unpriced_count])]), 'text/csv;charset=utf-8');
    }
  };

  const members = adh ? [...new Set(adh.map((r) => r.member_name))] : [];
  const months = sp ? [...new Set(sp.map((r) => r.month))] : [];
  return (
    <Page title="Báo cáo" back="cai-dat" sub={`${tab === 'adh' ? 'Uống thuốc' : 'Chi tiêu và tiêu thụ'} · ${fmtDate(from)} – ${fmtDate(to)}`}>
      <div className="print-only print-head"><b>{ctx.family_name ?? 'Tủ thuốc gia đình'}</b> · Báo cáo {tab === 'adh' ? 'uống thuốc' : 'chi tiêu và tiêu thụ'} từ {fmtDate(from)} đến {fmtDate(to)} · in lúc {new Date().toLocaleString('vi-VN')}</div>
      <div className="tabs no-print" role="tablist">
        <button role="tab" aria-selected={tab === 'adh'} className={tab === 'adh' ? 'on' : ''} onClick={() => setTab('adh')}>Uống thuốc</button>
        <button role="tab" aria-selected={tab === 'spend'} className={tab === 'spend' ? 'on' : ''} onClick={() => setTab('spend')}>Chi tiêu và tiêu thụ</button>
      </div>
      <div className="row no-print" style={{ flexWrap: 'wrap', gap: 6, margin: '10px 0' }}>
        {RANGES.map((r) => <button key={r.d} className={`chip${days === r.d ? ' on' : ''}`} onClick={() => setDays(r.d)}>{r.l}</button>)}
        <button className="btn sm" disabled={!(tab === 'adh' ? adh?.length : sp?.length)} onClick={exportCsv}>Tải CSV (Excel)</button>
        <button className="btn sm" disabled={!(tab === 'adh' ? adh : sp)} onClick={() => window.print()}>In / Lưu PDF</button>
      </div>
      {err && <ErrorBox msg={err} retry={() => setN((x) => x + 1)} />}
      {!err && (tab === 'adh' ? !adh : !sp) && <Loading />}

      {tab === 'adh' && adh && (
        <>
          {adh.length === 0 && <p className="muted">Chưa có liều nào theo lịch trong khoảng này (chỉ tính các đợt dùng thuốc bạn được xem).</p>}
          {members.map((m) => {
            const rows = adh.filter((r) => r.member_name === m);
            const plan = rows.reduce((s, r) => s + r.planned - r.waiting, 0), ok = rows.reduce((s, r) => s + r.done + r.adjusted, 0);
            return (
              <div className="card" key={m}>
                <div className="row"><h2 className="grow">{m}</h2>{pct(ok, plan) != null && <span className={`badge ${pct(ok, plan)! >= 90 ? 'green' : pct(ok, plan)! >= 70 ? 'amber' : 'red'}`}>Đã ghi nhận uống {pct(ok, plan)}%</span>}</div>
                <table className="tbl">
                  <thead><tr><th>Thuốc</th><th className="num">Theo lịch</th><th className="num">Đã uống</th><th className="num">Bỏ qua</th><th className="num">Bỏ lỡ</th><th className="num">Đã dùng</th></tr></thead>
                  <tbody>{rows.map((r) => (
                    <tr key={r.medicine_id}>
                      <td>{r.medicine_name}{r.waiting > 0 && <div className="muted small">{r.waiting} liều hôm nay còn chờ</div>}</td>
                      <td className="num">{r.planned}</td>
                      <td className="num">{r.done}{r.adjusted > 0 && <div className="muted small">+{r.adjusted} khác liều</div>}</td>
                      <td className="num">{r.skipped}</td>
                      <td className="num">{r.missed > 0 ? <b style={{ color: 'var(--red-700)' }}>{r.missed}</b> : 0}</td>
                      <td className="num">{fmtNum(r.qty_used)} {r.base_unit}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            );
          })}
          <p className="muted small">"Bỏ lỡ" là liều đã qua ngày mà không ai ghi nhận; có thể người nhà đã uống nhưng quên bấm. Báo cáo chỉ để theo dõi trong gia đình, không thay lời khuyên của bác sĩ.</p>
        </>
      )}

      {tab === 'spend' && sp && (
        <>
          <div className="stat"><div className="v">{fmtMoney(sp.reduce((s, r) => s + r.spent, 0))}</div><div className="l">Tổng tiền mua thuốc (các lần nhập có ghi giá)</div></div>
          {sp.length === 0 && <p className="muted">Chưa có lần mua, dùng hay huỷ thuốc nào trong khoảng này.</p>}
          {mc && mc.length > 0 && (
            <div className="card">
              <h2>Theo người nhà</h2>
              <table className="tbl">
                <thead><tr><th>Người</th><th className="num">Tiền đã mua</th><th className="num">Giá trị thuốc đã dùng</th><th className="num">Số lần dùng</th></tr></thead>
                <tbody>{mc.map((r) => (
                  <tr key={r.member_name}><td>{r.member_name}</td><td className="num">{fmtMoney(r.bought)}</td>
                    <td className="num">{fmtMoney(Math.round(r.used_value))}{r.unpriced_count > 0 && <div className="muted small">{r.unpriced_count} lần chưa có giá</div>}</td>
                    <td className="num">{r.used_count}</td></tr>
                ))}</tbody>
              </table>
              <p className="muted small">Tiền đã mua: theo người được ghi là người mua khi nhập kho. Giá trị đã dùng: lượng mỗi người đã dùng nhân đơn giá của chính lô đó; lô không ghi giá thì chưa tính tiền.
                "Không rõ người": nhập kho không ghi người mua, hoặc xuất dùng không gắn với người dùng. "Người nhà khác": người bạn không được xem thông tin.</p>
            </div>
          )}
          {months.map((mo) => {
            const rows = sp.filter((r) => r.month === mo);
            const [y, m] = mo.split('-');
            return (
              <div className="card" key={mo}>
                <div className="row"><h2 className="grow">Tháng {m}/{y}</h2><b>{fmtMoney(rows.reduce((s, r) => s + r.spent, 0))}</b></div>
                <table className="tbl">
                  <thead><tr><th>Thuốc</th><th className="num">Mua</th><th className="num">Tiền</th><th className="num">Đã dùng</th><th className="num">Đã huỷ</th></tr></thead>
                  <tbody>{rows.map((r) => (
                    <tr key={r.medicine_id}><td>{r.medicine_name}</td><td className="num">{fmtNum(r.bought_qty)}</td><td className="num">{fmtMoney(r.spent)}</td>
                      <td className="num">{fmtNum(r.used_qty)}</td><td className="num">{fmtNum(r.disposed_qty)}</td></tr>
                  ))}</tbody>
                </table>
                <p className="muted small">Số lượng tính theo đơn vị cơ sở của từng thuốc.</p>
              </div>
            );
          })}
        </>
      )}
    </Page>
  );
}
