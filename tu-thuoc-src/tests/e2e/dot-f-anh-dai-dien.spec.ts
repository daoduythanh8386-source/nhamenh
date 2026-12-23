import { expect, test, type Page } from '@playwright/test';
import { signIn, sql, toast } from './helpers';

// Ảnh đại diện người nhà. Dữ liệu thử.
test.describe.configure({ mode: 'serial' });
const OWNER = 'chu@test.vn', MEMBER = 'me@test.vn';
let owner: Page, member: Page, ownerMid: string;

async function face(page: Page, w: number, h: number): Promise<Buffer> {
  const b64 = await page.evaluate(async ([w, h]) => {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d')!; g.fillStyle = '#9cd'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#c33'; g.beginPath(); g.arc(w / 2, h / 2, Math.min(w, h) / 3, 0, 7); g.fill();
    const blob: Blob = await new Promise((r) => c.toBlob((b) => r(b!), 'image/jpeg', 0.9));
    const u = new Uint8Array(await blob.arrayBuffer()); let s = ''; for (let i = 0; i < u.length; i++) s += String.fromCharCode(u[i]); return btoa(s);
  }, [w, h]);
  return Buffer.from(b64, 'base64');
}

test.beforeAll(async ({ browser }) => {
  owner = await (await browser.newContext()).newPage();
  member = await (await browser.newContext()).newPage();
  ownerMid = (await sql(`select m.id from medicine.members m join auth.users u on u.id = m.user_id where u.email = '${OWNER}'`))[0].id;
  await signIn(owner, OWNER); await expect(owner.getByRole('heading', { name: /^Chào/ })).toBeVisible();
  await signIn(member, MEMBER); await expect(member.getByRole('heading', { name: /^Chào/ })).toBeVisible();
});

test('V01 tự đặt ảnh đại diện: cắt vuông 512px, hiện ở danh sách người nhà; người khác không có nút đổi', async () => {
  await owner.goto(`/tu-thuoc/#/thanh-vien/${ownerMid}`);
  await expect(owner.locator('.avatar').first()).not.toContainText(/^$/); // chữ cái đầu khi chưa có ảnh
  await owner.getByTestId('avatar-input').setInputFiles({ name: 'mat.jpg', mimeType: 'image/jpeg', buffer: await face(owner, 3000, 2000) });
  await toast(owner, 'Đã đổi ảnh đại diện.');
  const img = owner.locator('.avatar img').first();
  await expect(img).toBeVisible();
  expect(await img.evaluate((i: HTMLImageElement) => [i.naturalWidth, i.naturalHeight])).toEqual([512, 512]);
  const p1 = (await sql(`select avatar_path from medicine.members where id = $1`, [ownerMid]))[0].avatar_path;
  expect(p1).toMatch(new RegExp(`/anh-dai-dien/${ownerMid}/[0-9a-f-]+\\.jpg$`));
  await owner.goto('/tu-thuoc/#/thanh-vien');
  await expect(owner.locator('.list .item .avatar img')).toHaveCount(1);
  // Thành viên thường xem trang của chủ nhà: thấy ảnh, không có nút đổi.
  await member.goto(`/tu-thuoc/#/thanh-vien/${ownerMid}`);
  await expect(member.locator('.avatar img').first()).toBeVisible();
  await expect(member.getByTestId('avatar-input')).toHaveCount(0);
});

test('V02 đổi ảnh: ảnh cũ bị xoá khỏi kho ảnh; bỏ ảnh: về chữ cái đầu', async () => {
  const p1 = (await sql(`select avatar_path from medicine.members where id = $1`, [ownerMid]))[0].avatar_path;
  await owner.goto(`/tu-thuoc/#/thanh-vien/${ownerMid}`);
  await owner.getByTestId('avatar-input').setInputFiles({ name: 'mat2.jpg', mimeType: 'image/jpeg', buffer: await face(owner, 300, 300) });
  await expect.poll(async () => (await sql(`select avatar_path from medicine.members where id = $1`, [ownerMid]))[0].avatar_path).not.toBe(p1);
  await expect(owner.locator('.avatar img').first()).toHaveAttribute('src', /./);
  await expect.poll(async () => (await sql(`select count(*)::int c from storage.objects where name = $1`, [p1]))[0].c).toBe(0);
  await expect.poll(() => owner.locator('.avatar img').first().evaluate((i: HTMLImageElement) => i.complete ? i.naturalWidth : 0)).toBe(300); // ảnh nhỏ không phóng to
  await owner.getByRole('button', { name: 'Bỏ ảnh' }).click();
  await toast(owner, 'Đã bỏ ảnh đại diện.');
  await expect(owner.locator('.avatar img')).toHaveCount(0);
  expect((await sql(`select avatar_path from medicine.members where id = $1`, [ownerMid]))[0].avatar_path).toBeNull();
  await expect.poll(async () => (await sql(`select count(*)::int c from storage.objects where name like '%/anh-dai-dien/%'`))[0].c).toBe(0);
});
