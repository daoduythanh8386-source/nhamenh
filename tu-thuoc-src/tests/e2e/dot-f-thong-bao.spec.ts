import { expect, test, type Page } from '@playwright/test';
import { signIn, sql } from './helpers';

// Trung tâm thông báo. Dữ liệu thử.
test.describe.configure({ mode: 'serial' });
const OWNER = 'chu@test.vn';
let owner: Page;

test.beforeAll(async ({ browser }) => {
  // Hộp thư của chủ nhà: 3 thông báo chưa đọc, 1 đã đọc; người khác có 1 thông báo riêng.
  await sql(`delete from medicine.notification_log`);
  await sql(`insert into medicine.notification_log (household_id, member_id, kind, dedupe_key, title, body, url, created_at, read_at)
    select m.household_id, m.id, x.kind, 'e2e-' || x.k, x.title, x.body, x.url, now() - x.ago, x.read
    from medicine.members m join auth.users u on u.id = m.user_id
    cross join (values
      ('a', 'low_stock', 'Thuốc sắp hết!', 'Thành viên: Mẹ' || chr(10) || 'Tên thuốc: Paracetamol 500mg' || chr(10) || 'Dự kiến hết: 3 ngày nữa.', '/tu-thuoc/', interval '5 minutes', null::timestamptz),
      ('b', 'dose', 'Đến giờ dùng thuốc', 'Paracetamol 500mg – 1 viên lúc 08:00', '/tu-thuoc/#/hom-nay', interval '1 hour', null),
      ('c', 'task', 'Bạn được giao cho uống thuốc', 'Cho Bé uống thuốc lúc 20:00', '/tu-thuoc/#/viec', interval '2 hours', null),
      ('d', 'expiry', 'Thuốc đã hết hạn', 'Siro ho – lô 123', '/tu-thuoc/#/kho', interval '2 days', now())
    ) as x(k, kind, title, body, url, ago, read)
    where u.email = '${OWNER}'`);
  await sql(`insert into medicine.notification_log (household_id, member_id, kind, dedupe_key, title, body)
    select m.household_id, m.id, 'dose', 'e2e-khac', 'Của người khác', 'x' from medicine.members m join auth.users u on u.id = m.user_id where u.email = 'me@test.vn'`);
  owner = await (await browser.newContext()).newPage();
  await signIn(owner, OWNER);
  await expect(owner.getByRole('heading', { name: /^Chào/ })).toBeVisible();
});

test('N01 chuông trên mọi trang hiện số chưa đọc; trung tâm thông báo liệt kê đúng của mình', async () => {
  const bell = owner.getByRole('link', { name: 'Thông báo, 3 chưa đọc' });
  await expect(bell).toBeVisible();
  await owner.goto('/tu-thuoc/#/thuoc');
  await expect(owner.getByRole('link', { name: 'Thông báo, 3 chưa đọc' })).toBeVisible();
  await owner.getByRole('link', { name: 'Thông báo, 3 chưa đọc' }).click();
  await expect(owner.getByRole('heading', { name: 'Thông báo' })).toBeVisible();
  await expect(owner.getByText('3 chưa đọc')).toBeVisible();
  await expect(owner.locator('.notice')).toHaveCount(4);
  await expect(owner.locator('.notice.unread')).toHaveCount(3);
  await expect(owner.getByText('Của người khác')).toHaveCount(0);
  await expect(owner.locator('.notice').first()).toContainText('Tên thuốc: Paracetamol 500mg');
  // Lọc theo loại.
  await owner.getByRole('group', { name: 'Lọc theo loại' }).getByRole('button', { name: 'Hạn dùng' }).click();
  await expect(owner.locator('.notice')).toHaveCount(1);
  await expect(owner.locator('.notice')).toContainText('Thuốc đã hết hạn');
  await owner.getByRole('group', { name: 'Lọc theo loại' }).getByRole('button', { name: 'Tất cả' }).click();
  await expect(owner.locator('.notice')).toHaveCount(4);
});

test('N02 bấm một thông báo: mở đúng trang, đánh dấu đã đọc; "Đọc hết" xoá số trên chuông', async () => {
  await owner.locator('.notice', { hasText: 'Đến giờ dùng thuốc' }).click();
  await expect(owner).toHaveURL(/#\/hom-nay$/);
  await expect(owner.getByRole('link', { name: 'Thông báo, 2 chưa đọc' })).toBeVisible();
  await expect.poll(async () => (await sql(`select read_at is not null r from medicine.notification_log where dedupe_key = 'e2e-b'`))[0].r).toBe(true);
  await owner.getByRole('link', { name: /^Thông báo/ }).click();
  await owner.getByRole('button', { name: 'Đọc hết' }).click();
  await expect(owner.getByText('Đã đọc hết')).toBeVisible();
  await expect(owner.locator('.notice.unread')).toHaveCount(0);
  await owner.goto('/tu-thuoc/#/');
  await expect(owner.getByRole('link', { name: 'Thông báo', exact: true })).toBeVisible();
  expect((await sql(`select count(*)::int c from medicine.notification_log where read_at is null`))[0].c).toBe(1); // chỉ còn của người khác
});
