// Đọc chữ trên ảnh vỏ thuốc NGAY TRÊN MÁY (Tesseract, tiếng Việt + tiếng Anh).
// Ảnh không gửi đi đâu; bộ đọc chữ tải từ chính trang /tu-thuoc/ocr/ (lần đầu ~6 MB, sau đó dùng lại).
import { parseLabel, type LabelFields, type Line } from './label';

const BASE = `${import.meta.env.BASE_URL}ocr/`;
type Worker = Awaited<ReturnType<typeof import('tesseract.js')['createWorker']>>;
let workerP: Promise<Worker> | null = null;
let progressCb: ((p: number, stage: string) => void) | null = null;

async function getWorker(): Promise<Worker> {
  workerP ??= (async () => {
    const T = await import('tesseract.js');
    return T.createWorker(['vie', 'eng'], T.OEM.LSTM_ONLY, {
      workerPath: `${BASE}worker.min.js`,
      corePath: BASE,
      langPath: `${BASE}lang`,
      gzip: true,
      workerBlobURL: false,
      logger: (m: { status: string; progress: number }) => {
        const stage = m.status.includes('recogniz') ? 'Đang đọc chữ' : 'Đang chuẩn bị bộ đọc chữ (chỉ lần đầu)';
        progressCb?.(m.progress, stage);
      },
    });
  })().catch((e) => { workerP = null; throw e; });
  return workerP;
}

// Chuẩn bị ảnh: xoay đúng chiều theo thông tin máy ảnh, thu về cạnh dài cho trước.
// (Bộ đọc tự chuyển đen trắng; đã thử thêm tăng tương phản nhưng không tốt hơn nên không dùng.)
async function scaled(bmp: ImageBitmap, max: number): Promise<{ c: HTMLCanvasElement; k: number }> {
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  const g = c.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  g.drawImage(bmp, 0, 0, c.width, c.height);
  return { c, k };
}
const key = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');

export interface ReadResult { fields: LabelFields; text: string; lines: Line[]; ms: number }

export async function readLabel(file: Blob, onProgress?: (p: number, stage: string) => void): Promise<ReadResult> {
  const t0 = performance.now();
  progressCb = onProgress ?? null;
  onProgress?.(0, 'Đang chuẩn bị ảnh');
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const w = await getWorker();
  // Chế độ "chữ rải rác" (PSM 11): vỏ hộp có chữ nhiều cỡ, nhiều chỗ; chế độ trang thường bỏ sót tên thuốc in rất to.
  await w.setParameters({ tessedit_pageseg_mode: '11' as never, preserve_interword_spaces: '1' });
  const lines: Line[] = [];
  const seen = new Set<string>();
  // Lượt 1 ở 2200px cho chữ nhỏ; lượt 2 ở 1100px để bắt chữ rất to (tên thuốc chiếm cả mặt hộp).
  for (const max of [2200, 1100]) {
    const { c, k } = await scaled(bmp, max);
    const r = await w.recognize(c, {}, { text: true, blocks: true });
    for (const b of r.data.blocks ?? []) for (const p of b.paragraphs) for (const l of p.lines) {
      const t = l.text.trim(), id = key(t);
      if (!id || seen.has(id)) continue;
      seen.add(id);
      lines.push({ text: t, height: (l.bbox.y1 - l.bbox.y0) / k, conf: l.confidence });
    }
  }
  bmp.close();
  progressCb = null;
  const text = lines.map((l) => l.text).join('\n');
  return { fields: parseLabel(lines), text, lines, ms: Math.round(performance.now() - t0) };
}

// Giải phóng bộ nhớ khi không dùng nữa (điện thoại yếu).
export async function releaseOcr() { const w = workerP; workerP = null; if (w) (await w).terminate(); }
