import { med, supabase } from './supabase';
import { unwrap } from './errors';

// Ảnh thuốc lưu trong kho ảnh riêng tư "tu-thuoc" của Supabase Storage.
// Mỗi ảnh có 2 tệp: ảnh lớn (giữ nét để đọc chữ trên hộp/hoá đơn) và ảnh nhỏ (cho danh sách, tải nhanh).
// Gói miễn phí không có dịch vụ đổi cỡ ảnh, nên app tự làm ảnh nhỏ ngay trên máy trước khi tải lên.
export const BUCKET = 'tu-thuoc';
export const FULL_MAX = 2560;      // cạnh dài tối đa của ảnh lớn: đủ đọc chữ nhỏ khi phóng to trên điện thoại
export const THUMB_MAX = 480;      // ảnh nhỏ: nét trên màn hình mật độ cao ở cỡ hiển thị ~160px

export type PhotoKind = 'box' | 'blister' | 'bottle' | 'invoice' | 'other';
export const PHOTO_KIND: Record<PhotoKind, string> = { box: 'Hộp thuốc', blister: 'Vỉ thuốc', bottle: 'Chai, lọ', invoice: 'Hoá đơn', other: 'Khác' };

export interface Photo {
  id: string; household_id: string; medicine_id: string; kind: PhotoKind; storage_path: string; thumb_path: string | null;
  width: number | null; height: number | null; caption: string | null; created_by: string | null; created_at: string;
}

async function decode(file: Blob): Promise<ImageBitmap | HTMLImageElement> {
  try {
    return await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    // Trình duyệt cũ (hoặc ảnh HEIC trên Safari): giải mã bằng thẻ <img>.
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.decoding = 'async';
      img.src = url;
      await img.decode();
      return img;
    } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
  }
}
const dims = (im: ImageBitmap | HTMLImageElement) => ('naturalWidth' in im ? { w: im.naturalWidth, h: im.naturalHeight } : { w: im.width, h: im.height });

function draw(im: ImageBitmap | HTMLImageElement, max: number, quality: number): Promise<{ blob: Blob; w: number; h: number }> {
  const { w, h } = dims(im);
  const k = Math.min(1, max / Math.max(w, h));
  const W = Math.round(w * k), H = Math.round(h * k);
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d')!;
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = 'high';
  g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); // ảnh PNG trong suốt: nền trắng thay vì đen
  g.drawImage(im, 0, 0, W, H);
  return new Promise((res, rej) => c.toBlob((b) => (b ? res({ blob: b, w: W, h: H }) : rej(new Error('Không xử lý được ảnh này.'))), 'image/jpeg', quality));
}

// Ảnh lớn: cạnh dài tối đa 2560px, JPEG chất lượng 92% (gần như không thấy khác bản gốc, chữ nhỏ vẫn đọc được khi phóng to).
// Luôn vẽ lại ảnh để XOÁ thông tin kèm theo ảnh (toạ độ GPS nơi chụp, đời máy…) trước khi tải lên.
export async function prepare(file: File): Promise<{ full: Blob; fullType: string; thumb: Blob; width: number; height: number }> {
  if (!file.type.startsWith('image/') && !/\.(jpe?g|png|webp|heic|heif)$/i.test(file.name)) throw new Error('Tệp này không phải ảnh.');
  const im = await decode(file);
  const { w, h } = dims(im);
  if (w < 2 || h < 2) throw new Error('Ảnh quá nhỏ.');
  const full = await draw(im, FULL_MAX, 0.92);
  const thumb = await draw(im, THUMB_MAX, 0.85);
  if ('close' in im) im.close();
  return { full: full.blob, fullType: 'image/jpeg', thumb: thumb.blob, width: full.w, height: full.h };
}

export async function uploadPhoto(household: string, medicine: string, memberId: string, kind: PhotoKind, file: File): Promise<Photo> {
  const p = await prepare(file);
  const id = crypto.randomUUID();
  const base = `${household}/${medicine}/${id}`;
  const fullPath = `${base}.jpg`, thumbPath = `${base}-nho.jpg`;
  const st = supabase.storage.from(BUCKET);
  const up1 = await st.upload(fullPath, p.full, { contentType: p.fullType, upsert: false, cacheControl: '3600' });
  if (up1.error) throw new Error(up1.error.message);
  const up2 = await st.upload(thumbPath, p.thumb, { contentType: 'image/jpeg', upsert: false, cacheControl: '3600' });
  if (up2.error) { await st.remove([fullPath]); throw new Error(up2.error.message); }
  try {
    return unwrap<Photo>(await med().from('medicine_photos').insert({
      household_id: household, medicine_id: medicine, kind, storage_path: fullPath, thumb_path: thumbPath,
      width: p.width, height: p.height, created_by: memberId,
    }).select().single());
  } catch (e) {
    await st.remove([fullPath, thumbPath]); // không để tệp mồ côi
    throw e;
  }
}

export const listPhotos = async (household: string) =>
  unwrap<Photo[]>(await med().from('medicine_photos').select('*').eq('household_id', household).order('created_at', { ascending: false }));

export async function deletePhoto(p: Photo) {
  unwrap(await med().from('medicine_photos').delete().eq('id', p.id).select());
  await supabase.storage.from(BUCKET).remove([p.storage_path, ...(p.thumb_path ? [p.thumb_path] : [])]);
}

// Đường dẫn xem có chữ ký (hết hạn sau 1 giờ), lưu tạm trong bộ nhớ để không xin lại liên tục.
const signed = new Map<string, { url: string; exp: number }>();
const TTL = 3600;
export async function signedUrls(paths: string[]): Promise<Map<string, string>> {
  const now = Date.now();
  const need = [...new Set(paths)].filter((p) => { const s = signed.get(p); return !s || s.exp < now + 60_000; });
  if (need.length) {
    const r = await supabase.storage.from(BUCKET).createSignedUrls(need, TTL);
    if (r.error) throw new Error(r.error.message);
    for (const x of r.data ?? []) if (x.signedUrl && x.path) signed.set(x.path, { url: x.signedUrl, exp: now + TTL * 1000 });
  }
  const out = new Map<string, string>();
  for (const p of paths) { const s = signed.get(p); if (s) out.set(p, s.url); }
  return out;
}

// ---------- Ảnh đại diện người nhà ----------
// Cắt vuông ở giữa, 512px, JPEG 88%: đủ nét cho ảnh tròn trên màn hình mật độ cao, nhẹ để tải nhanh. Vẽ lại nên xoá thông tin GPS.
export const AVATAR_PX = 512;
export async function uploadAvatar(household: string, memberId: string, file: File, oldPath: string | null): Promise<string> {
  if (!file.type.startsWith('image/') && !/\.(jpe?g|png|webp|heic|heif)$/i.test(file.name)) throw new Error('Tệp này không phải ảnh.');
  const im = await decode(file);
  const { w, h } = dims(im);
  const side = Math.min(w, h);
  const c = document.createElement('canvas');
  c.width = c.height = Math.min(AVATAR_PX, side);
  const g = c.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  g.drawImage(im, (w - side) / 2, (h - side) / 2, side, side, 0, 0, c.width, c.height);
  if ('close' in im) im.close();
  const blob: Blob = await new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Không xử lý được ảnh này.'))), 'image/jpeg', 0.88));
  const path = `${household}/anh-dai-dien/${memberId}/${crypto.randomUUID()}.jpg`;
  const st = supabase.storage.from(BUCKET);
  const up = await st.upload(path, blob, { contentType: 'image/jpeg', upsert: false, cacheControl: '3600' });
  if (up.error) throw new Error(up.error.message);
  try { unwrap(await med().rpc('set_member_avatar', { p_member: memberId, p_path: path })); }
  catch (e) { await st.remove([path]); throw e; }
  if (oldPath) await st.remove([oldPath]).catch(() => undefined); // ảnh cũ: xoá nếu được (không được thì để lại, không lỗi)
  return path;
}
export async function removeAvatar(memberId: string, oldPath: string | null) {
  unwrap(await med().rpc('set_member_avatar', { p_member: memberId, p_path: null }));
  if (oldPath) await supabase.storage.from(BUCKET).remove([oldPath]).catch(() => undefined);
}
