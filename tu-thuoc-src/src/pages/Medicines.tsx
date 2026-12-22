import { Thumb, usePhotos } from '../components/Photos';
import { useState } from 'react';
import { useApp } from '../ctx';
import { useMedicines, useStock, totals } from '../lib/data';
import { fmtNum, todayISO } from '../lib/format';
import MedicineForm from '../components/MedicineForm';
import { ErrorBox, go, hashQuery, Loading, Page, Stale } from '../components/ui';

export default function Medicines() {
  const { ctx } = useApp();
  const meds = useMedicines(), stock = useStock();
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(hashQuery().get('moi') === '1');
  const { byMed } = totals(stock.data, todayISO());
  const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').toLowerCase();
  const photos = usePhotos();
  // Ảnh đại diện: ưu tiên ảnh hộp thuốc, sau đó ảnh bất kỳ (trừ hoá đơn).
  const firstPhoto = (id: string) => {
    const ps = (photos.data ?? []).filter((p) => p.medicine_id === id && p.kind !== 'invoice');
    return ps.find((p) => p.kind === 'box') ?? ps[0];
  };
  const list = (meds.data ?? []).filter((m) => !q || norm(`${m.name} ${m.active_ingredient ?? ''}`).includes(norm(q)));

  return (
    <Page title="Danh mục thuốc" actions={<button className="btn sm" onClick={() => setAdding(true)}>＋ Thêm</button>}>
      <Stale offline={meds.offline} at={meds.at} />
      {meds.error && <ErrorBox msg={meds.error} retry={meds.reload} />}
      <input className="input" type="search" placeholder="Tìm theo tên hoặc hoạt chất" aria-label="Tìm thuốc" value={q} onChange={(e) => setQ(e.target.value)} />
      {meds.loading && !meds.data && <Loading />}
      <div className="card"><div className="list">
        {list.map((m) => {
          const n = byMed.get(m.id) ?? 0;
          return (
            <a key={m.id} className="item" href={`#/thuoc/${m.id}`}>
              <Thumb photo={firstPhoto(m.id)} />
              <div className="grow"><b>{m.name}</b>{m.strength && <span className="muted"> · {m.strength}</span>}
                <div className="muted">{m.active_ingredient || m.dosage_form || ''}</div></div>
              <span className={`badge ${n === 0 ? 'red' : m.min_stock != null && n < m.min_stock ? 'amber' : 'green'}`}>{fmtNum(n)} {m.base_unit}</span>
            </a>
          );
        })}
        {meds.data && list.length === 0 && <p className="muted">{q ? 'Không tìm thấy thuốc nào.' : 'Chưa có thuốc nào. Bấm “Thêm”.'}</p>}
      </div></div>
      <p className="muted small">Số lượng là tổng thuốc còn hạn trong các kho bạn được xem.</p>
      {adding && <MedicineForm householdId={ctx.family_id!} memberId={ctx.member_id!} onClose={() => { setAdding(false); if (hashQuery().get('moi')) go('thuoc'); }}
        onSaved={(m) => { setAdding(false); meds.reload(); go(`thuoc/${m.id}`); }} />}
    </Page>
  );
}
