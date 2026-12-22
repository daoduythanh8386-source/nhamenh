import { useCallback, useEffect, useState } from 'react';
import { useApp } from '../ctx';
import { backupStatus, downloadBackup, getAutoBackup, listAutoBackups, restoreHousehold, type AutoBackup, type BackupStatus, type RestoreResult } from '../lib/api';
import { friendlyError } from '../lib/errors';
import { todayISO } from '../lib/format';
import { saveFile } from '../lib/download';
import { ErrorBox, Page, SecTitle, useOnline, useToast } from '../components/ui';

const TABLE: Record<string, string> = {
  members: 'Thành viên', member_permissions: 'Quyền xem', health_profiles: 'Hồ sơ sức khoẻ', cabinets: 'Kho', medicines: 'Thuốc',
  unit_conversions: 'Quy đổi đơn vị', batches: 'Lô thuốc', purchases: 'Lần mua', stock_movements: 'Nhập/xuất kho', regimens: 'Đợt dùng thuốc',
  regimen_slots: 'Khung giờ uống', dose_events: 'Liều theo lịch', dose_logs: 'Ghi nhận liều', tasks: 'Việc cho uống thuốc',
  task_transitions: 'Lịch sử việc', alert_settings: 'Cài đặt cảnh báo',
};
const when = (s: string | null) => (s ? new Date(s).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' }) : 'chưa có');
const DAY = 86400e3;

export default function Backup() {
  const { ctx } = useApp();
  const online = useOnline();
  const toast = useToast();
  const h = ctx.family_id!;
  const [st, setSt] = useState<BackupStatus | null>(null);
  const [autos, setAutos] = useState<AutoBackup[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [file, setFile] = useState<{ name: string; data: unknown } | null>(null);
  const [preview, setPreview] = useState<RestoreResult | null>(null);
  const [ok, setOk] = useState(false);

  const load = useCallback(async () => {
    try { setSt(await backupStatus(h)); setAutos(await listAutoBackups(h)); } catch (e) { setErr(friendlyError(e)); }
  }, [h]);
  useEffect(() => { if (ctx.is_admin) void load(); }, [load, ctx.is_admin]);

  const run = async (f: () => Promise<void>) => { setBusy(true); setErr(null); try { await f(); } catch (e) { setErr(friendlyError(e)); } finally { setBusy(false); } };
  const download = () => run(async () => {
    const j = await downloadBackup(h);
    saveFile(`tu-thuoc-sao-luu-${todayISO()}.json`, JSON.stringify(j, null, 1), 'application/json');
    toast('Đã tải bản sao lưu về máy. Hãy cất tệp ở nơi an toàn (Google Drive, máy tính…).');
    await load();
  });
  const downloadAuto = (b: AutoBackup) => run(async () => {
    const j = await getAutoBackup(b.id);
    saveFile(`tu-thuoc-tu-dong-${b.created_at.slice(0, 10)}.json`, JSON.stringify(j, null, 1), 'application/json');
  });
  const pick = (f: File | undefined) => {
    setPreview(null); setOk(false); setFile(null); setErr(null);
    if (!f) return;
    if (f.size > 20 * 1024 * 1024) return setErr('Tệp quá lớn (trên 20 MB), không phải bản sao lưu Tủ thuốc.');
    f.text().then((t) => {
      let d: unknown;
      try { d = JSON.parse(t); } catch { return setErr('Tệp này không phải bản sao lưu Tủ thuốc (không đọc được).'); }
      setFile({ name: f.name, data: d });
      void run(async () => setPreview(await restoreHousehold(h, d, false)));
    });
  };
  const restoreFrom = (data: unknown, name: string) => { setFile({ name, data }); setOk(false); void run(async () => setPreview(await restoreHousehold(h, data, false))); };
  const apply = () => run(async () => {
    const r = await restoreHousehold(h, file!.data, true);
    toast(r.total ? `Đã khôi phục ${r.total} dòng còn thiếu.` : 'Không có gì cần khôi phục.');
    setFile(null); setPreview(null); setOk(false); await load();
  });

  if (!ctx.is_admin) return <Page title="Sao lưu và khôi phục" back="cai-dat"><p className="muted">Chỉ quản trị viên dùng được phần này.</p></Page>;
  const stale = !st?.last_download || Date.now() - Date.parse(st.last_download) > 7 * DAY;
  return (
    <Page title="Sao lưu và khôi phục" back="cai-dat">
      {err && <ErrorBox msg={err} />}
      <div className="card">
        <SecTitle icon="download">Tải bản sao lưu về máy</SecTitle>
        <p className="muted">Toàn bộ dữ liệu Tủ thuốc của gia đình trong một tệp. Nên tải mỗi tuần và cất ở nơi khác (Google Drive, máy tính).
          Đây là cách duy nhất giữ được dữ liệu nếu chẳng may mất cả tài khoản máy chủ.</p>
        <p>Lần tải gần nhất: <b>{when(st?.last_download ?? null)}</b></p>
        {st && stale && <div className="alert warn">Đã hơn 7 ngày chưa tải bản sao lưu về máy.</div>}
        <button className="btn primary" disabled={!online || busy} onClick={download}>Tải bản sao lưu (.json)</button>
        <p className="muted small">Tệp có thông tin sức khoẻ của người nhà: đừng gửi cho người ngoài.</p>
      </div>

      <div className="card">
        <SecTitle icon="calendar" tone="blue">Bản tự động hằng tuần</SecTitle>
        <p className="muted">Máy chủ tự chụp một bản vào đêm Chủ nhật và giữ 8 bản gần nhất, để cứu khi lỡ tay. Các bản này nằm cùng máy chủ nên không thay được bản tải về máy.</p>
        {autos.length === 0 && <p className="muted">Chưa có bản tự động nào (bản đầu tiên sẽ có vào đêm Chủ nhật tới).</p>}
        {autos.map((b) => (
          <div className="row" key={b.id} style={{ padding: '6px 0' }}>
            <span className="grow">{when(b.created_at)} <span className="muted small">· {Math.max(1, Math.round(b.bytes / 1024))} KB</span></span>
            <button className="btn sm" disabled={busy || !online} onClick={() => downloadAuto(b)}>Tải về</button>
            <button className="btn sm" disabled={busy || !online} onClick={() => getAutoBackup(b.id).then((d) => restoreFrom(d, `bản tự động ${when(b.created_at)}`)).catch((e) => setErr(friendlyError(e)))}>Khôi phục…</button>
          </div>
        ))}
      </div>

      <div className="card">
        <SecTitle icon="shield" tone="amber">Khôi phục</SecTitle>
        <p className="muted">Chỉ <b>thêm lại những gì đang thiếu</b> so với bản sao lưu. Không sửa, không xoá dữ liệu đang có, nên không thể làm trừ kho hay ghi liều hai lần. Luôn xem trước rồi mới khôi phục.</p>
        <label className="field">Chọn tệp sao lưu (.json)
          <input type="file" accept="application/json,.json" disabled={busy || !online} onChange={(e) => pick(e.target.files?.[0])} />
        </label>
        {file && preview && (
          <div className="alert info" role="status">
            <p><b>Xem trước: {file.name}</b>{preview.exported_at && <> · tạo lúc {when(preview.exported_at)}</>}</p>
            {!preview.same_household && <p>Đây là bản của một gia đình khác (ví dụ trước khi tạo lại). Thành viên được khôi phục thành hồ sơ không có tài khoản; người nhà cần được mời lại.</p>}
            {preview.total === 0 ? <p>Không thiếu gì: dữ liệu hiện tại đã có đủ mọi thứ trong bản này.</p> : (
              <>
                <p>Sẽ thêm lại {preview.total} dòng:</p>
                <ul>{Object.entries(preview.added).filter(([, n]) => n > 0).map(([t, n]) => <li key={t}>{TABLE[t] ?? t}: {n}</li>)}</ul>
                <label className="check"><input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} /> Tôi đã xem và muốn thêm lại các dòng trên</label>
                <button className="btn primary" disabled={!ok || busy || !online} onClick={apply}>Khôi phục</button>
              </>
            )}
          </div>
        )}
      </div>
    </Page>
  );
}
