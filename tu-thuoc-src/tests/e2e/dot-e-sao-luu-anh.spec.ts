import { expect, test, type Page } from '@playwright/test';
import { unzipSync } from 'fflate';
import { readFileSync } from 'fs';
import { signIn, sql, toast } from './helpers';

// Sao lưu kèm ảnh (.zip) và khôi phục ảnh đã xoá. Dữ liệu thử.
test.describe.configure({ mode: 'serial' });
const OWNER = 'chu@test.vn';
let owner: Page, medId: string;
const ZIP = '/tmp/e2e-sao-luu-kem-anh.zip';

async function photo(page: Page): Promise<Buffer> {
  const b64 = await page.evaluate(async () => {
    const c = document.createElement('canvas'); c.width = 3000; c.height = 2000;
    const g = c.getContext('2d')!; g.fillStyle = '#e8f2ee'; g.fillRect(0, 0, 3000, 2000);
    g.fillStyle = '#123'; g.font = '80px sans-serif'; g.fillText('Ảnh để thử sao lưu', 200, 400);
    const blob: Blob = await new Promise((r) => c.toBlob((b) => r(b!), 'image/jpeg', 0.9));
    const u = new Uint8Array(await blob.arrayBuffer()); let s = ''; for (let i = 0; i < u.length; i++) s += String.fromCharCode(u[i]); return btoa(s);
  });
  return Buffer.from(b64, 'base64');
}

test.beforeAll(async ({ browser }) => {
  owner = await (await browser.newContext({ acceptDownloads: true })).newPage();
  medId = (await sql(`select id from medicine.medicines where name = 'Paracetamol 500mg'`))[0].id;
  await signIn(owner, OWNER);
  await expect(owner.getByRole('heading', { name: /^Chào/ })).toBeVisible();
});

test('Z01 tải bản sao lưu kèm ảnh: tệp .zip có dữ liệu và đủ tệp ảnh lớn + nhỏ', async () => {
  await owner.goto(`/tu-thuoc/#/thuoc/${medId}`);
  await owner.getByTestId('photo-input').setInputFiles({ name: 'sl.jpg', mimeType: 'image/jpeg', buffer: await photo(owner) });
  await toast(owner, 'Đã thêm ảnh.');
  const rows = await sql(`select storage_path, thumb_path from medicine.medicine_photos where household_id = (select household_id from medicine.medicines where id = $1)`, [medId]);
  expect(rows.length).toBeGreaterThan(0);
  await owner.goto('/tu-thuoc/#/sao-luu');
  const dl = owner.waitForEvent('download');
  await owner.getByRole('button', { name: 'Tải kèm ảnh (.zip)' }).click();
  const d = await dl;
  expect(d.suggestedFilename()).toMatch(/^tu-thuoc-sao-luu-kem-anh-\d{4}-\d{2}-\d{2}\.zip$/);
  await d.saveAs(ZIP);
  await toast(owner, /Đã tải bản sao lưu kèm \d+ ảnh/);
  const z = unzipSync(new Uint8Array(readFileSync(ZIP)));
  const j = JSON.parse(Buffer.from(z['sao-luu.json']).toString('utf8'));
  expect(j.format).toBe('tu-thuoc-backup-v1');
  expect(j.data.medicine_photos.length).toBe(rows.length);
  for (const r of rows) {
    expect(z['anh/' + r.storage_path]?.length).toBeGreaterThan(10_000);
    expect(z['anh/' + r.thumb_path]?.length).toBeGreaterThan(1_000);
    expect([z['anh/' + r.storage_path][0], z['anh/' + r.storage_path][1]]).toEqual([0xff, 0xd8]); // JPEG nguyên vẹn
  }
});

test('Z02 xoá ảnh rồi khôi phục từ .zip: ảnh quay lại, rõ nét như cũ; khôi phục lần hai không thêm gì', async () => {
  const before = (await sql(`select id, storage_path from medicine.medicine_photos where medicine_id = $1 order by created_at desc limit 1`, [medId]))[0];
  await owner.goto(`/tu-thuoc/#/thuoc/${medId}`);
  const n0 = (await sql(`select count(*)::int c from medicine.medicine_photos where medicine_id = $1`, [medId]))[0].c;
  await expect(owner.locator('.gitem img')).toHaveCount(n0);
  await owner.locator('.gitem').first().click();
  owner.once('dialog', (dg) => dg.accept());
  await owner.getByRole('button', { name: 'Xoá ảnh' }).click();
  await expect(owner.locator('.gitem img')).toHaveCount(n0 - 1);
  expect((await sql(`select count(*)::int c from storage.objects where name = $1`, [before.storage_path]))[0].c).toBe(0);

  // Tệp .json không đem ảnh về (không tạo ảnh trống).
  await owner.goto('/tu-thuoc/#/sao-luu');
  await owner.getByLabel('Chọn tệp sao lưu (.json hoặc .zip)').setInputFiles({ name: 'x.json', mimeType: 'application/json',
    buffer: Buffer.from(unzipSync(new Uint8Array(readFileSync(ZIP)))['sao-luu.json']) });
  await expect(owner.getByText('Tệp .json không có ảnh', { exact: false })).toBeVisible();
  await expect(owner.getByText('Không thiếu gì', { exact: false })).toBeVisible();

  await owner.getByLabel('Chọn tệp sao lưu (.json hoặc .zip)').setInputFiles(ZIP);
  await expect(owner.getByText(/Tệp có kèm \d+ ảnh thuốc/)).toBeVisible();
  await expect(owner.getByText('Sẽ thêm lại 1 dòng:')).toBeVisible();
  await expect(owner.getByText('Ảnh thuốc: 1')).toBeVisible();
  await owner.getByText('Tôi đã xem và muốn thêm lại những gì còn thiếu').click();
  await owner.getByRole('button', { name: 'Khôi phục', exact: true }).click();
  await toast(owner, /Đã khôi phục 1 dòng còn thiếu\. Tệp ảnh: tải lại 2, đã có sẵn \d+\./);
  expect((await sql(`select count(*)::int c from medicine.medicine_photos where id = $1`, [before.id]))[0].c).toBe(1);
  expect((await sql(`select count(*)::int c from storage.objects where name = $1`, [before.storage_path]))[0].c).toBe(1);

  await owner.goto(`/tu-thuoc/#/thuoc/${medId}`);
  await expect(owner.locator('.gitem img')).toHaveCount(n0);
  await owner.locator('.gitem').first().click();
  const dlg = owner.getByRole('dialog', { name: 'Xem ảnh' });
  await expect(dlg.getByText('Đang tải ảnh rõ nét…')).toHaveCount(0);
  expect(await dlg.locator('.vimg img').first().evaluate((i: HTMLImageElement) => [i.naturalWidth, i.naturalHeight])).toEqual([2560, 1707]);
  await owner.keyboard.press('Escape');

  // Lần hai: không thêm dòng nào, không ghi đè tệp nào.
  await owner.goto('/tu-thuoc/#/sao-luu');
  await owner.getByLabel('Chọn tệp sao lưu (.json hoặc .zip)').setInputFiles(ZIP);
  await expect(owner.getByText('Dữ liệu đã đủ; chỉ kiểm tra và tải lại tệp ảnh còn thiếu.')).toBeVisible();
  await owner.getByText('Tôi đã xem và muốn thêm lại những gì còn thiếu').click();
  await owner.getByRole('button', { name: 'Khôi phục', exact: true }).click();
  await toast(owner, /Không có dòng nào cần khôi phục\. Tệp ảnh: tải lại 0, đã có sẵn \d+\./);
});
