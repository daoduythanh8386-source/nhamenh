import { Zip, ZipPassThrough, unzipSync, strFromU8, strToU8 } from 'fflate';
import { supabase } from './supabase';
import { BUCKET, signedUrls } from './photos';

// Bản sao lưu kèm ảnh: một tệp .zip gồm
//   sao-luu.json            : đúng nội dung bản .json thường
//   anh/<đường dẫn trong kho ảnh>: tệp ảnh lớn và ảnh nhỏ, giữ nguyên (JPEG đã nén, nên chỉ đóng gói, không nén lại)
// Tạo và đọc ngay trên máy; không gửi tệp đi đâu.
export const JSON_NAME = 'sao-luu.json';
const PHOTO_DIR = 'anh/';

interface PhotoRow { medicine_id: string; storage_path: string; thumb_path: string | null }
type Backup = { data?: { medicine_photos?: PhotoRow[]; households?: { id: string }[]; members?: { avatar_path?: string | null }[] } } & Record<string, unknown>;
const photosOf = (b: unknown): PhotoRow[] => {
  const p = (b as Backup)?.data?.medicine_photos;
  return Array.isArray(p) ? p : [];
};
const pathsOf = (r: PhotoRow) => [r.storage_path, ...(r.thumb_path ? [r.thumb_path] : [])];
// Ảnh đại diện người nhà (đường dẫn nằm ngay trên dòng thành viên).
const avatarsOf = (b: unknown): string[] => {
  const m = (b as Backup)?.data?.members;
  return Array.isArray(m) ? m.map((x) => x?.avatar_path).filter((x): x is string => typeof x === 'string' && x.includes('/anh-dai-dien/')) : [];
};

export type Progress = (done: number, total: number) => void;

export async function buildZip(backup: unknown, onProgress?: Progress): Promise<{ blob: Blob; photos: number; missing: number }> {
  const rows = photosOf(backup);
  const paths = [...rows.flatMap(pathsOf), ...avatarsOf(backup)];
  const parts: Uint8Array[] = [];
  let fail: unknown = null;
  const zip = new Zip((err, chunk) => { if (err) fail = err; else parts.push(chunk); });
  const add = (name: string, data: Uint8Array) => { const f = new ZipPassThrough(name); zip.add(f); f.push(data, true); };
  add(JSON_NAME, strToU8(JSON.stringify(backup, null, 1)));
  let done = 0, missing = 0;
  onProgress?.(0, paths.length);
  for (let i = 0; i < paths.length; i += 50) {
    const chunk = paths.slice(i, i + 50);
    const urls = await signedUrls(chunk);
    for (const p of chunk) {
      const u = urls.get(p);
      const res = u ? await fetch(u).catch(() => null) : null;
      if (res?.ok) add(PHOTO_DIR + p, new Uint8Array(await res.arrayBuffer()));
      else missing++;
      onProgress?.(++done, paths.length);
    }
  }
  zip.end();
  if (fail) throw fail;
  return { blob: new Blob(parts as BlobPart[], { type: 'application/zip' }), photos: rows.length, missing };
}

export interface BackupFile { data: unknown; files: Map<string, Uint8Array> | null; photos: number }

// Đọc tệp người dùng chọn: .json thường hoặc .zip kèm ảnh.
export async function readBackupFile(f: File): Promise<BackupFile> {
  const buf = new Uint8Array(await f.arrayBuffer());
  const isZip = buf[0] === 0x50 && buf[1] === 0x4b;
  if (!isZip) {
    if (f.size > 20 * 1024 * 1024) throw new Error('Tệp quá lớn (trên 20 MB), không phải bản sao lưu Tủ thuốc.');
    try { return { data: JSON.parse(strFromU8(buf)), files: null, photos: 0 }; } catch { throw new Error('Tệp này không phải bản sao lưu Tủ thuốc (không đọc được).'); }
  }
  let all: Record<string, Uint8Array>;
  try { all = unzipSync(buf); } catch { throw new Error('Không mở được tệp .zip này.'); }
  if (!all[JSON_NAME]) throw new Error('Tệp .zip này không phải bản sao lưu Tủ thuốc.');
  let data: unknown;
  try { data = JSON.parse(strFromU8(all[JSON_NAME])); } catch { throw new Error('Bản sao lưu trong tệp .zip bị hỏng.'); }
  const files = new Map<string, Uint8Array>();
  for (const [k, v] of Object.entries(all)) if (k.startsWith(PHOTO_DIR) && v.length) files.set(k.slice(PHOTO_DIR.length), v);
  return { data, files, photos: photosOf(data).filter((r) => files.has(r.storage_path)).length };
}

// Chỉ khôi phục dòng ảnh khi có tệp ảnh đi kèm, để không tạo ảnh "trống".
// Bản .json (không có tệp ảnh) thì bỏ hẳn phần ảnh.
export function forRestore(b: BackupFile): unknown {
  const d = b.data as Backup;
  if (!d || typeof d !== 'object' || !d.data || typeof d.data !== 'object') return d;
  const keep = photosOf(d).filter((r) => b.files?.has(r.storage_path));
  return { ...d, data: { ...d.data, medicine_photos: keep } };
}

// Sau khi khôi phục: tải lại tệp ảnh còn thiếu trong kho ảnh. Tệp đã có thì bỏ qua (không ghi đè).
// Khôi phục sang gia đình mới thì thư mục gốc đổi sang gia đình hiện tại, giống cách máy chủ đổi đường dẫn.
export async function uploadMissingPhotos(household: string, b: BackupFile, onProgress?: Progress): Promise<{ uploaded: number; existed: number; failed: number }> {
  const out = { uploaded: 0, existed: 0, failed: 0 };
  if (!b.files) return out;
  const src = (b.data as Backup)?.data?.households?.[0]?.id;
  const rows = photosOf(forRestore(b));
  // Ảnh đại diện chỉ tải lại khi khôi phục vào chính gia đình đó (sang gia đình mới thì người nhà tự đặt lại ảnh).
  const avatars = !src || src === household ? avatarsOf(b.data) : [];
  const paths = [...rows.flatMap(pathsOf), ...avatars].filter((p) => b.files!.has(p));
  const st = supabase.storage.from(BUCKET);
  let done = 0;
  onProgress?.(0, paths.length);
  for (const p of paths) {
    const target = src && p.startsWith(src + '/') ? household + p.slice(src.length) : p;
    const body = b.files.get(p)!;
    const r = await st.upload(target, new Blob([body as BlobPart], { type: 'image/jpeg' }), { contentType: 'image/jpeg', upsert: false, cacheControl: '3600' });
    if (!r.error) out.uploaded++;
    else if (/exists|duplicate|409/i.test(r.error.message + ((r.error as { statusCode?: string }).statusCode ?? ''))) out.existed++;
    else out.failed++;
    onProgress?.(++done, paths.length);
  }
  return out;
}
