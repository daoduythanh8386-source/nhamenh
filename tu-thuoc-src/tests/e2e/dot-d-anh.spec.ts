import { expect, test, type Page } from '@playwright/test';
import { signIn, sql, toast } from './helpers';

// Ảnh thuốc: tải lên giữ độ nét, xem phóng to, quyền xoá. Chạy sau dot-d.spec.ts. Dữ liệu thử.
test.describe.configure({ mode: 'serial' });
const OWNER = 'chu@test.vn', MEMBER = 'me@test.vn';
let owner: Page, member: Page, medId: string;

// Tạo một ảnh thử 4000×3000 có chữ nhỏ (giống ảnh chụp hộp thuốc bằng điện thoại).
async function bigPhoto(page: Page): Promise<Buffer> {
  const b64 = await page.evaluate(async () => {
    const c = document.createElement('canvas'); c.width = 4000; c.height = 3000;
    const g = c.getContext('2d')!;
    g.fillStyle = '#f4f1ea'; g.fillRect(0, 0, 4000, 3000);
    g.fillStyle = '#0b5'; g.fillRect(200, 200, 3600, 500);
    g.fillStyle = '#111'; g.font = '48px sans-serif';
    for (let i = 0; i < 30; i++) g.fillText(`Thành phần: Paracetamol 500mg – dòng chữ nhỏ số ${i + 1}`, 220, 820 + i * 70);
    const blob: Blob = await new Promise((r) => c.toBlob((b) => r(b!), 'image/jpeg', 0.95));
    const buf = new Uint8Array(await blob.arrayBuffer());
    let s = ''; for (let i = 0; i < buf.length; i++) s += String.fromCharCode(buf[i]);
    return btoa(s);
  });
  return Buffer.from(b64, 'base64');
}

test.beforeAll(async ({ browser }) => {
  owner = await (await browser.newContext()).newPage();
  member = await (await browser.newContext()).newPage();
  medId = (await sql(`select id from medicine.medicines where name = 'Paracetamol 500mg'`))[0].id;
  await signIn(owner, OWNER);
  await expect(owner.getByRole('heading', { name: /^Chào/ })).toBeVisible();
});

test('P01 thêm ảnh hộp thuốc: ảnh lớn 2560px rõ nét + ảnh nhỏ, hiện ở danh sách thuốc', async () => {
  await owner.goto(`/tu-thuoc/#/thuoc/${medId}`);
  await expect(owner.getByText('Chưa có ảnh.', { exact: false })).toBeVisible();
  const img = await bigPhoto(owner);
  await owner.getByTestId('photo-input').setInputFiles({ name: 'hop-thuoc.jpg', mimeType: 'image/jpeg', buffer: img });
  await toast(owner, 'Đã thêm ảnh.');
  await expect(owner.locator('.gitem img')).toHaveCount(1);
  const row = (await sql(`select * from medicine.medicine_photos where medicine_id = $1`, [medId]))[0];
  expect(row.kind).toBe('box');
  expect([row.width, row.height]).toEqual([2560, 1920]);
  const objs = await sql(`select name, metadata from storage.objects where bucket_id = 'tu-thuoc' order by name`);
  expect(objs.map((o: { name: string }) => o.name)).toEqual([row.storage_path, row.thumb_path].sort());
  // Ảnh nhỏ nhẹ hơn nhiều so với ảnh lớn.
  const size = (n: string) => objs.find((o: { name: string }) => o.name === n).metadata.size;
  expect(size(row.thumb_path)).toBeLessThan(size(row.storage_path) / 4);
  await owner.goto('/tu-thuoc/#/thuoc');
  await expect(owner.locator('.list .thumb img')).toHaveCount(1);
});

test('P02 xem ảnh: mở bản lớn rõ nét, phóng to 4× được, đóng bằng nút', async () => {
  await owner.goto(`/tu-thuoc/#/thuoc/${medId}`);
  await owner.locator('.gitem').first().click();
  const dlg = owner.getByRole('dialog', { name: 'Xem ảnh' });
  await expect(dlg).toBeVisible();
  await expect(dlg.getByText('Đang tải ảnh rõ nét…')).toHaveCount(0);
  const nat = await dlg.locator('.vimg img').first().evaluate((i: HTMLImageElement) => [i.naturalWidth, i.naturalHeight]);
  expect(nat).toEqual([2560, 1920]);
  await dlg.getByRole('button', { name: '4×' }).click();
  const w = await dlg.locator('.vimg img').first().evaluate((i) => i.getBoundingClientRect().width);
  const vw = await owner.evaluate(() => window.innerWidth);
  expect(w).toBeGreaterThan(vw * 3);
  await dlg.getByRole('button', { name: 'Đóng' }).click();
  await expect(dlg).toHaveCount(0);
});

test('P03 người khác trong nhà xem được nhưng không xoá được ảnh của người khác; người ngoài không mở được', async () => {
  await signIn(member, MEMBER);
  await expect(member.getByRole('heading', { name: /^Chào/ })).toBeVisible();
  await member.goto(`/tu-thuoc/#/thuoc/${medId}`);
  await member.locator('.gitem').first().click();
  await expect(member.getByRole('dialog', { name: 'Xem ảnh' })).toBeVisible();
  await expect(member.getByRole('button', { name: 'Xoá ảnh' })).toHaveCount(0);
  // Đường dẫn ảnh không có chữ ký thì không xem được.
  const path = (await sql(`select storage_path from medicine.medicine_photos limit 1`))[0].storage_path;
  const r = await member.request.get(`http://localhost:54321/storage/v1/object/sign/tu-thuoc/${path}?token=gia`);
  expect(r.status()).toBe(400);
});

test('P04 người thêm (quản trị) xoá ảnh: xoá cả tệp trong kho ảnh', async () => {
  await owner.goto(`/tu-thuoc/#/thuoc/${medId}`);
  await owner.locator('.gitem').first().click();
  owner.once('dialog', (d) => d.accept());
  await owner.getByRole('button', { name: 'Xoá ảnh' }).click();
  await toast(owner, 'Đã xoá ảnh.');
  expect((await sql(`select count(*)::int c from medicine.medicine_photos`))[0].c).toBe(0);
  expect((await sql(`select count(*)::int c from storage.objects where bucket_id = 'tu-thuoc'`))[0].c).toBe(0);
});

test('P05 tệp không phải ảnh: báo rõ, không tải gì lên', async () => {
  await owner.getByTestId('photo-input').setInputFiles({ name: 'ghi-chu.txt', mimeType: 'text/plain', buffer: Buffer.from('không phải ảnh') });
  await toast(owner, 'Tệp này không phải ảnh.');
  expect((await sql(`select count(*)::int c from storage.objects`))[0].c).toBe(0);
});
