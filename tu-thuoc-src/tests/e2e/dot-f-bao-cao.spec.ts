import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'fs';
import { signIn, sql } from './helpers';

// Bảng điều khiển có bộ lọc; báo cáo chi phí theo người, in / lưu PDF. Dữ liệu thử.
test.describe.configure({ mode: 'serial' });
const OWNER = 'chu@test.vn';
let owner: Page;

test.beforeAll(async ({ browser }) => {
  owner = await (await browser.newContext({ acceptDownloads: true })).newPage();
  await signIn(owner, OWNER);
  await expect(owner.getByRole('heading', { name: /^Chào/ })).toBeVisible();
});

test('F01 tổng quan: số người nhà, lịch và việc hôm nay, lọc theo người nhà / dạng thuốc / trạng thái / ngày', async () => {
  const nMembers = (await sql(`select count(*)::int c from medicine.members m join medicine.households h on h.id = m.household_id
    join auth.users u on u.email = '${OWNER}' join public.users pu on pu.id = u.id and pu.family_id = h.id where m.active`))[0].c;
  await expect(owner.locator('a.stat', { hasText: 'Thành viên' }).locator('.v')).toHaveText(String(nMembers));
  const board = owner.locator('section', { has: owner.getByRole('heading', { name: /Lịch dùng thuốc và việc hôm nay/ }) });
  await expect(board).toBeVisible();
  await expect(board.locator('.mini-stats')).toContainText('Việc quá giờ');
  const rowsAll = await board.locator('.dash-dose').count();
  // Lọc theo một người: chỉ còn liều của người đó.
  const sel = board.getByLabel('Người nhà');
  const opts = await sel.locator('option').allTextContents();
  expect(opts[0]).toBe('Cả nhà');
  for (const name of opts.slice(1)) {
    await sel.selectOption({ label: name });
    const rows = board.locator('.dash-dose');
    const n = await rows.count();
    for (let i = 0; i < n; i++) await expect(rows.nth(i)).toContainText(name);
  }
  await sel.selectOption({ label: 'Cả nhà' });
  await expect(board.locator('.dash-dose')).toHaveCount(rowsAll);
  // Trạng thái "Bỏ qua": mọi dòng còn lại đều là bỏ qua.
  await board.getByLabel('Trạng thái').selectOption({ label: 'Bỏ qua' });
  const sk = board.locator('.dash-dose');
  for (let i = 0; i < await sk.count(); i++) await expect(sk.nth(i)).toContainText('Bỏ qua');
  await board.getByLabel('Trạng thái').selectOption({ label: 'Mọi trạng thái' });
  // Đổi ngày: tiêu đề và liên kết đi theo ngày đã chọn.
  const d = new Date(Date.now() + 864e5).toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' });
  await board.getByLabel('Ngày').fill(d);
  await expect(owner.getByRole('heading', { name: /Lịch dùng thuốc và việc ngày/ })).toBeVisible();
  await expect(owner.getByRole('link', { name: /Mở lịch dùng thuốc|Xem cả/ })).toHaveAttribute('href', `#/hom-nay?d=${d}`);
});

test('F02 báo cáo chi tiêu có bảng theo người nhà, CSV có phần theo người, bản in ẩn thanh điều hướng', async () => {
  await owner.goto('/tu-thuoc/#/bao-cao');
  await owner.getByRole('tab', { name: 'Chi tiêu và tiêu thụ' }).click();
  await owner.getByRole('button', { name: '12 tháng' }).click();
  const card = owner.locator('.card', { has: owner.getByRole('heading', { name: 'Theo người nhà' }) });
  await expect(card).toBeVisible();
  await expect(card.locator('tbody tr').first()).toBeVisible();
  const dl = owner.waitForEvent('download');
  await owner.getByRole('button', { name: 'Tải CSV (Excel)' }).click();
  const f = await (await dl).path();
  const csv = readFileSync(f!, 'utf8');
  expect(csv).toContain('Theo người nhà;Tiền đã mua (đ);Giá trị thuốc đã dùng (đ)');
  await expect(owner.getByRole('button', { name: 'In / Lưu PDF' })).toBeEnabled();
  await owner.emulateMedia({ media: 'print' });
  await expect(owner.locator('.nav')).toBeHidden();
  await expect(owner.locator('.topbar')).toBeHidden();
  await expect(owner.locator('.print-head')).toBeVisible();
  await expect(owner.locator('.print-head')).toContainText('Báo cáo chi tiêu và tiêu thụ');
  const pdf = await owner.pdf({ format: 'A4' });
  expect(pdf.subarray(0, 4).toString()).toBe('%PDF');
  expect(pdf.length).toBeGreaterThan(5000);
  await owner.emulateMedia({ media: 'screen' });
});
