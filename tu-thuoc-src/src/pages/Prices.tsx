import { useMedicines, usePrices } from '../lib/data';
import { fmtMoney } from '../lib/format';
import { ErrorBox, Loading, Page, Stale } from '../components/ui';

export default function Prices() {
  const prices = usePrices(), meds = useMedicines();
  const unit = (id: string) => meds.data?.find((m) => m.id === id)?.base_unit ?? '';
  const rows = (prices.data ?? []).filter((p) => p.total_spent > 0);
  const total = rows.reduce((s, p) => s + p.total_spent, 0);
  return (
    <Page title="Giá thuốc" back="cai-dat">
      <Stale offline={prices.offline} at={prices.at} />
      {prices.error && <ErrorBox msg={prices.error} retry={prices.reload} />}
      {prices.loading && !prices.data && <Loading />}
      <div className="stat"><div className="v">{fmtMoney(total)}</div><div className="l">Tổng đã chi cho thuốc (các lần mua có ghi giá)</div></div>
      <div className="card">
        <table className="tbl">
          <thead><tr><th>Thuốc</th><th className="num">Gần nhất</th><th className="num">Trung bình</th><th className="num">Tổng chi</th></tr></thead>
          <tbody>{rows.map((p) => (
            <tr key={p.medicine_id}><td><a href={`#/thuoc/${p.medicine_id}`}>{p.name}</a></td>
              <td className="num">{fmtMoney(p.last_unit_price)}/{unit(p.medicine_id)}</td><td className="num">{fmtMoney(p.avg_unit_price)}</td><td className="num">{fmtMoney(p.total_spent)}</td></tr>
          ))}</tbody>
        </table>
        {prices.data && rows.length === 0 && <p className="muted">Chưa có lần mua nào ghi giá.</p>}
      </div>
      <p className="muted small">Giá trung bình tính theo đơn vị cơ sở, gộp mọi lần mua bạn được xem.</p>
    </Page>
  );
}
