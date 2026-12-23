import { useEffect, useRef, useState } from 'react';
import { useApp } from '../ctx';
import { useMembers } from '../lib/data';
import { friendlyError } from '../lib/errors';
import { useQuery } from '../lib/useQuery';
import { deletePhoto, listPhotos, PHOTO_KIND, signedUrls, uploadPhoto, type Photo, type PhotoKind } from '../lib/photos';
import { Icon } from './icons';
import { SecTitle, useOnline, useToast } from './ui';

// Ảnh của cả gia đình (một lần tải, dùng cho danh sách và trang chi tiết).
export function usePhotos() {
  const { ctx } = useApp();
  return useQuery(`${ctx.user_id}:${ctx.family_id}:photos`, () => listPhotos(ctx.family_id!));
}

// Đường dẫn xem ảnh (có chữ ký). Trả về map path -> url khi đã có.
export function useSigned(paths: string[]) {
  const [urls, setUrls] = useState<Map<string, string>>(new Map());
  const key = paths.join('|');
  useEffect(() => {
    if (!paths.length) return;
    let alive = true;
    signedUrls(paths).then((m) => alive && setUrls(m)).catch(() => undefined);
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return urls;
}

// Ảnh đại diện tròn; chưa có ảnh thì hiện chữ cái đầu của tên.
export function Avatar({ path, name, size = 40 }: { path: string | null | undefined; name: string; size?: number }) {
  const urls = useSigned(path ? [path] : []);
  const url = path ? urls.get(path) : undefined;
  const ini = name.trim().split(/\s+/).slice(-2).map((x) => x[0] ?? '').join('').toUpperCase() || '?';
  return (
    <span className="avatar" style={{ width: size, height: size, fontSize: Math.round(size * 0.38) }} aria-hidden="true">
      {url ? <img src={url} alt="" decoding="async" /> : ini}
    </span>
  );
}

export function Thumb({ photo, size = 52 }: { photo: Photo | undefined; size?: number }) {
  const path = photo ? photo.thumb_path ?? photo.storage_path : null;
  const urls = useSigned(path ? [path] : []);
  const url = path ? urls.get(path) : undefined;
  return (
    <span className="thumb" style={{ width: size, height: size }}>
      {url ? <img src={url} alt="" loading="lazy" decoding="async" /> : <Icon name="pill" size={Math.round(size * 0.45)} />}
    </span>
  );
}

export function PhotoGallery({ medicineId, medicineName }: { medicineId: string; medicineName: string }) {
  const { ctx } = useApp();
  const online = useOnline();
  const toast = useToast();
  const q = usePhotos();
  const members = useMembers();
  const photos = (q.data ?? []).filter((p) => p.medicine_id === medicineId);
  const urls = useSigned(photos.map((p) => p.thumb_path ?? p.storage_path));
  const [kind, setKind] = useState<PhotoKind>('box');
  const [busy, setBusy] = useState<string | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const cam = useRef<HTMLInputElement>(null), lib = useRef<HTMLInputElement>(null);

  const add = async (files: FileList | null) => {
    if (!files?.length) return;
    const list = [...files].slice(0, 10);
    try {
      for (let i = 0; i < list.length; i++) {
        setBusy(list.length > 1 ? `Đang tải ảnh ${i + 1}/${list.length}…` : 'Đang tải ảnh…');
        await uploadPhoto(ctx.family_id!, medicineId, ctx.member_id!, kind, list[i]);
      }
      toast(list.length > 1 ? `Đã thêm ${list.length} ảnh.` : 'Đã thêm ảnh.');
      q.reload();
    } catch (e) { toast(friendlyError(e), 'error'); } finally {
      setBusy(null);
      if (cam.current) cam.current.value = '';
      if (lib.current) lib.current.value = '';
    }
  };

  return (
    <section className="card" aria-labelledby="h-photos">
      <SecTitle icon="camera" id="h-photos">Ảnh thuốc</SecTitle>
      {q.error && <p className="alert error">{q.error}</p>}
      {photos.length > 0 && (
        <div className="gallery">
          {photos.map((p, i) => (
            <button key={p.id} className="gitem" onClick={() => setOpen(i)} aria-label={`Xem ảnh ${PHOTO_KIND[p.kind]} lớn`}>
              {urls.get(p.thumb_path ?? p.storage_path) ? <img src={urls.get(p.thumb_path ?? p.storage_path)} alt={`${PHOTO_KIND[p.kind]} – ${medicineName}`} loading="lazy" decoding="async" />
                : <span className="ph"><Icon name="image" size={22} /></span>}
              <span className="cap">{PHOTO_KIND[p.kind]}</span>
            </button>
          ))}
        </div>
      )}
      {q.data && photos.length === 0 && <p className="muted">Chưa có ảnh. Chụp hộp, vỉ hoặc hoá đơn để cả nhà dễ nhận ra thuốc.</p>}
      {online ? (
        <>
          <div className="row wrap" role="radiogroup" aria-label="Loại ảnh">
            {(Object.keys(PHOTO_KIND) as PhotoKind[]).map((k) => (
              <button key={k} role="radio" aria-checked={kind === k} className={`chip${kind === k ? ' on' : ''}`} onClick={() => setKind(k)}>{PHOTO_KIND[k]}</button>
            ))}
          </div>
          <div className="row">
            <button className="btn primary grow" disabled={!!busy} onClick={() => cam.current?.click()}><Icon name="camera" size={18} />Chụp ảnh</button>
            <button className="btn secondary grow" disabled={!!busy} onClick={() => lib.current?.click()}><Icon name="image" size={18} />Chọn từ máy</button>
          </div>
          <input ref={cam} type="file" accept="image/*" capture="environment" hidden onChange={(e) => add(e.target.files)} aria-label="Chụp ảnh thuốc" />
          <input ref={lib} type="file" accept="image/*" multiple hidden onChange={(e) => add(e.target.files)} aria-label="Chọn ảnh thuốc" data-testid="photo-input" />
          {busy && <p className="muted" role="status">{busy}</p>}
          <p className="muted small">Ảnh giữ độ nét cao (tối đa 2560 điểm ảnh) để đọc được chữ trên hộp khi phóng to; thông tin vị trí chụp trong ảnh được xoá trước khi tải lên. Chỉ người trong gia đình xem được.</p>
        </>
      ) : <p className="muted small">Cần có mạng để thêm hoặc xem ảnh.</p>}
      {open != null && photos[open] && (
        <Viewer photos={photos} index={open} onIndex={setOpen} onClose={() => setOpen(null)}
          who={(id) => members.data?.find((m) => m.id === id)?.display_name ?? ''}
          canDelete={(p) => ctx.is_admin || p.created_by === ctx.member_id}
          onDeleted={() => { setOpen(null); q.reload(); toast('Đã xoá ảnh.'); }} />
      )}
    </section>
  );
}

// Xem ảnh toàn màn hình: ảnh lớn (bản rõ nét), phóng to 1× / 2× / 4×, kéo để xem từng phần, vuốt hoặc mũi tên để chuyển ảnh.
function Viewer({ photos, index, onIndex, onClose, who, canDelete, onDeleted }: {
  photos: Photo[]; index: number; onIndex: (i: number) => void; onClose: () => void;
  who: (memberId: string) => string; canDelete: (p: Photo) => boolean; onDeleted: () => void;
}) {
  const p = photos[index];
  const urls = useSigned([p.storage_path, p.thumb_path ?? p.storage_path]);
  const full = urls.get(p.storage_path), small = urls.get(p.thumb_path ?? p.storage_path);
  const [zoom, setZoom] = useState(1);
  const [loaded, setLoaded] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const toast = useToast();
  useEffect(() => { setZoom(1); setLoaded(false); }, [index]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight' && index < photos.length - 1) onIndex(index + 1);
      if (e.key === 'ArrowLeft' && index > 0) onIndex(index - 1);
    };
    window.addEventListener('keydown', k);
    const prev = document.body.style.overflow; document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', k); document.body.style.overflow = prev; };
  }, [index, photos.length, onClose, onIndex]);

  const setZ = (z: number, cx = 0.5, cy = 0.5) => {
    setZoom(z);
    requestAnimationFrame(() => { const b = box.current; if (b) { b.scrollLeft = (b.scrollWidth - b.clientWidth) * cx; b.scrollTop = (b.scrollHeight - b.clientHeight) * cy; } });
  };
  const touch = useRef<{ x: number; y: number } | null>(null);
  const del = async () => {
    if (!window.confirm('Xoá ảnh này? Chỉ lấy lại được từ bản sao lưu kèm ảnh (.zip).')) return;
    try { await deletePhoto(p); onDeleted(); } catch (e) { toast(friendlyError(e), 'error'); }
  };

  return (
    <div className="viewer" role="dialog" aria-modal="true" aria-label="Xem ảnh">
      <div className="vbar">
        <button className="vbtn" onClick={onClose} aria-label="Đóng"><Icon name="x" size={22} /></button>
        <div className="grow vtitle"><b>{PHOTO_KIND[p.kind]}</b><span>{index + 1}/{photos.length} · {who(p.created_by ?? '')} · {new Date(p.created_at).toLocaleDateString('vi-VN')}</span></div>
        {canDelete(p) && <button className="vbtn" onClick={del} aria-label="Xoá ảnh"><Icon name="trash" size={20} /></button>}
      </div>
      <div ref={box} className={`vimg z${zoom > 1 ? 'in' : 'fit'}`}
        onDoubleClick={(e) => { const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); setZ(zoom > 1 ? 1 : 2.5, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height); }}
        onTouchStart={(e) => { if (zoom === 1 && e.touches.length === 1) touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY }; }}
        onTouchEnd={(e) => {
          const t = touch.current; touch.current = null;
          if (!t || zoom !== 1) return;
          const dx = e.changedTouches[0].clientX - t.x, dy = e.changedTouches[0].clientY - t.y;
          if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) { if (dx < 0 && index < photos.length - 1) onIndex(index + 1); if (dx > 0 && index > 0) onIndex(index - 1); }
        }}>
        {/* Hiện ảnh nhỏ ngay, rồi thay bằng ảnh lớn khi tải xong để luôn nét. */}
        {(full || small) && (
          <img key={p.id} src={loaded || !small ? full : small} alt={PHOTO_KIND[p.kind]}
            style={zoom > 1 ? { width: `${zoom * 100}%`, maxWidth: 'none', maxHeight: 'none' } : undefined}
            onError={() => setErr('Không tải được ảnh. Kiểm tra mạng rồi thử lại.')} />
        )}
        {full && !loaded && <img src={full} alt="" hidden onLoad={() => setLoaded(true)} />}
        {err && <p className="alert error">{err}</p>}
      </div>
      <div className="vtools">
        <button className="vbtn" disabled={index === 0} onClick={() => onIndex(index - 1)} aria-label="Ảnh trước"><Icon name="back" size={22} /></button>
        {[1, 2, 4].map((z) => <button key={z} className={`vchip${zoom === z ? ' on' : ''}`} onClick={() => setZ(z)}>{z}×</button>)}
        {full && <a className="vchip" href={full} target="_blank" rel="noopener noreferrer">Ảnh gốc</a>}
        <button className="vbtn" disabled={index === photos.length - 1} onClick={() => onIndex(index + 1)} aria-label="Ảnh sau"><Icon name="chevron" size={22} /></button>
      </div>
      {!loaded && full && <p className="vload" role="status">Đang tải ảnh rõ nét…</p>}
    </div>
  );
}
