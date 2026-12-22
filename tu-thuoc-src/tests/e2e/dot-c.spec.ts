import { expect, test, type Page } from '@playwright/test';
import { signIn, sql, toast } from './helpers';

// Kịch bản đợt C, chạy sau dot-b.spec.ts trên cùng CSDL thử. Dữ liệu thử, không phải dữ liệu thật.
test.describe.configure({ mode: 'serial' });
const OWNER = 'chu@test.vn', MEMBER = 'me@test.vn';
let owner: Page, member: Page, medId: string, cabChung: string, baNoi: string;
const stock = async () => Number((await sql(`select medicine.available_qty($1, $2) as q`, [medId, cabChung]))[0].q);

test.beforeAll(async ({ browser }) => {
  owner = await (await browser.newContext()).newPage();
  member = await (await browser.newContext()).newPage();
  medId = (await sql(`select id from medicine.medicines where name = 'Paracetamol 500mg'`))[0].id;
  cabChung = (await sql(`select id from medicine.cabinets where kind = 'shared'`))[0].id;
  baNoi = (await sql(`select id from medicine.members where display_name = 'Bà nội'`))[0].id;
});

test('C01 tạo đợt cho Bà nội (không có tài khoản), giao việc cho thành viên khác', async () => {
  await signIn(owner, OWNER);
  await expect(owner.getByRole('heading', { name: /^Chào/ })).toBeVisible();
  await owner.goto(`/tu-thuoc/#/thanh-vien/${baNoi}/dot-dung`);
  await owner.getByRole('button', { name: '＋ Thêm đợt dùng thuốc' }).click();
  const dlg = owner.getByRole('dialog');
  await dlg.getByRole('combobox', { name: 'Thuốc', exact: true }).selectOption({ label: 'Paracetamol 500mg' });
  await dlg.getByRole('combobox', { name: 'Lấy thuốc từ kho' }).selectOption({ label: 'Kho chung' });
  await dlg.getByRole('textbox', { name: 'Tên', exact: true }).fill('Khuya');
  await dlg.getByLabel('Giờ', { exact: true }).fill('23:59');
  await dlg.getByRole('combobox', { name: /Liều này theo nguồn nào/ }).selectOption('label');
  await dlg.getByText('Tôi đã kiểm tra liều trên').click();
  await dlg.getByRole('button', { name: 'Lưu đợt dùng thuốc' }).click();
  await toast(owner, 'Đã tạo đợt dùng thuốc.');

  await owner.getByRole('link', { name: 'Lịch uống', exact: true }).click();
  const card = owner.locator('section', { hasText: 'Bà nội' }).locator('.dose');
  await expect(card).toHaveCount(1);
  await card.getByRole('button', { name: 'Giao cho người khác cho uống' }).click();
  const a = owner.getByRole('dialog');
  await expect(a.getByRole('option', { name: 'Bà nội' })).toHaveCount(0); // không có tài khoản => không nhận việc được
  await a.getByRole('combobox', { name: /Giao cho/ }).selectOption({ label: 'me' });
  await a.getByRole('button', { name: 'Giao việc' }).click();
  await toast(owner, 'Đã giao việc.');
  await expect(card.getByText('Chờ nhận')).toBeVisible();
  await expect(card.getByRole('button', { name: 'Giao cho người khác cho uống' })).toHaveCount(0);
});

test('C02 người được giao: phải nhận việc trước, rồi "Đã cho uống" mới trừ kho (đúng 1 lần)', async () => {
  await signIn(member, MEMBER);
  await expect(member.getByRole('heading', { name: /^Chào/ })).toBeVisible();
  await member.getByRole('link', { name: 'Lịch uống', exact: true }).click();
  await member.getByRole('link', { name: /Việc cho uống thuốc \(1 việc của bạn\)/ }).click();
  const row = member.locator('.dose', { hasText: 'Bà nội' });
  await expect(row.getByText('Chờ nhận')).toBeVisible();
  await expect(row.getByRole('button', { name: 'Đã cho uống' })).toHaveCount(0);
  await row.getByRole('button', { name: 'Nhận việc' }).click();
  await toast(member, 'Đã nhận việc.');
  const before = await stock();
  await row.getByRole('button', { name: 'Đã cho uống' }).click();
  await member.getByRole('dialog').getByRole('button', { name: 'Đúng, đã cho uống' }).dblclick();
  await toast(member, 'Đã ghi nhận đã cho uống và trừ kho.');
  await expect(row.getByText('Đã cho uống')).toBeVisible();
  expect(await stock()).toBe(before - 1);
  const log = await sql(`select l.performed_by = m.id as by_member from medicine.dose_logs l join medicine.members m on m.display_name = 'me'
    where l.member_id = $1`, [baNoi]);
  expect(log).toEqual([{ by_member: true }]);

  await owner.reload();
  await expect(owner.locator('section', { hasText: 'Bà nội' }).locator('.dose').locator('.badge', { hasText: 'Đã cho uống' }).first()).toBeVisible();
});

test('C03 thuốc sắp hết hiện ở Tổng quan; "Nhắc lại sau 1 ngày" thì ẩn', async () => {
  const uid = (await sql(`select id from auth.users where email = $1`, [OWNER]))[0].id;
  const batch = (await sql(`select id from medicine.batch_stock where medicine_id = $1 and cabinet_id = $2 and available > 0 limit 1`, [medId, cabChung]))[0].id;
  await sql(`select set_config('request.jwt.claim.sub', '${uid}', false);
    select medicine.adjust_stock(gen_random_uuid(), '${batch}', 2, 'thử nghiệm: kiểm kê còn 2');`);
  await owner.getByRole('link', { name: 'Tổng quan' }).click();
  const sec = owner.locator('section', { has: owner.getByRole('heading', { name: 'Thuốc sắp hết' }) });
  await expect(sec.getByText('Paracetamol 500mg')).toBeVisible();
  await expect(sec.getByText(/đang dùng: .*Bà nội/)).toBeVisible();
  await expect(sec.getByText(/Còn 2 viên · dùng .* dự kiến hết sau \d ngày/)).toBeVisible();
  await expect(sec.getByRole('link', { name: 'Nhập thêm' })).toHaveAttribute('href', `#/nhap-kho?thuoc=${medId}&kho=${cabChung}`);
  await sec.getByRole('button', { name: 'Nhắc lại sau 1 ngày' }).click();
  await toast(owner, 'Sẽ nhắc lại sau 1 ngày.');
  await expect(owner.getByRole('heading', { name: 'Thuốc sắp hết' })).toHaveCount(0);
});

test('C04 thông báo: máy chủ chưa có bộ gửi thì báo rõ, không giả vờ đã bật', async () => {
  await owner.getByRole('link', { name: 'Khác' }).click();
  const card = owner.locator('.card', { has: owner.getByRole('heading', { name: 'Thông báo trên máy này' }) });
  await expect(card.getByText('Chưa bật trên máy này.')).toBeVisible();
  await card.getByRole('button', { name: 'Bật thông báo' }).click();
  await toast(owner, 'Máy chủ chưa bật bộ gửi thông báo.');
  await expect(card.getByText('Chưa bật trên máy này.')).toBeVisible();
  expect(Number((await sql(`select count(*) as n from medicine.notification_devices`))[0].n)).toBe(0);
});
