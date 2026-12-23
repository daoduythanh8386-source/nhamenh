import { expect, test, type Page } from '@playwright/test';
import fs from 'node:fs';
import { signIn, sql, toast } from './helpers';

// Kịch bản đợt D, chạy sau dot-c.spec.ts trên cùng CSDL thử. Dữ liệu thử, không phải dữ liệu thật.
test.describe.configure({ mode: 'serial' });
const OWNER = 'chu@test.vn', MEMBER = 'me@test.vn';
let owner: Page, member: Page;

test.beforeAll(async ({ browser }) => {
  owner = await (await browser.newContext({ acceptDownloads: true })).newPage();
  member = await (await browser.newContext()).newPage();
  await signIn(owner, OWNER);
  await expect(owner.getByRole('heading', { name: /^Chào/ })).toBeVisible();
});

test('D01 báo cáo uống thuốc: có Bà nội, số liệu khớp sổ ghi nhận; tải được CSV', async () => {
  await owner.goto('/tu-thuoc/#/cai-dat');
  await owner.getByRole('link', { name: 'Báo cáo uống thuốc và chi tiêu' }).click();
  const card = owner.locator('.card', { has: owner.getByRole('heading', { name: 'Bà nội' }) });
  await expect(card.getByText('Paracetamol 500mg')).toBeVisible();
  const done = Number((await sql(`select count(*) c from medicine.dose_logs l join medicine.members m on m.id = l.member_id
    where m.display_name = 'Bà nội' and l.status in ('taken','given')`))[0].c);
  expect(done).toBeGreaterThan(0);
  await expect(card.locator('tbody tr').first().locator('td').nth(2)).toContainText(String(done));
  const dl = owner.waitForEvent('download');
  await owner.getByRole('button', { name: 'Tải CSV (Excel)' }).click();
  const f = await (await dl).path();
  const csv = fs.readFileSync(f!, 'utf8');
  expect(csv.startsWith('\ufeffNgười dùng;Thuốc;')).toBe(true);
  expect(csv).toContain('Bà nội;Paracetamol 500mg;');
});

test('D02 báo cáo chi tiêu: tổng tiền khớp các lần mua', async () => {
  await owner.getByRole('tab', { name: 'Chi tiêu và tiêu thụ' }).click();
  await owner.getByRole('button', { name: '12 tháng' }).click();
  const total = Number((await sql(`select coalesce(sum(total_price),0) t from medicine.purchases where purchased_on > current_date - 365`))[0].t);
  await expect(owner.locator('.stat .v')).toHaveText(new Intl.NumberFormat('vi-VN').format(total) + ' đ');
});

test('D03 nhật ký: quản trị viên thấy, có người làm; thành viên thường không có mục này', async () => {
  await owner.goto('/tu-thuoc/#/nhat-ky');
  await expect(owner.locator('.audit .item').first()).toBeVisible();
  await expect(owner.getByText(/Người làm: /).first()).toBeVisible();
  await signIn(member, MEMBER);
  await expect(member.getByRole('heading', { name: /^Chào/ })).toBeVisible();
  await member.goto('/tu-thuoc/#/cai-dat');
  await expect(member.getByRole('link', { name: 'Nhật ký hoạt động' })).toHaveCount(0);
  await expect(member.getByRole('link', { name: 'Sao lưu và khôi phục' })).toHaveCount(0);
  await member.goto('/tu-thuoc/#/nhat-ky');
  await expect(member.getByText('Chỉ quản trị viên xem được nhật ký.')).toBeVisible();
});

let backupFile = '';
test('D04 tải bản sao lưu về máy: đúng định dạng, ghi lại lần tải', async () => {
  await owner.goto('/tu-thuoc/#/sao-luu');
  await expect(owner.getByText('Đã hơn 7 ngày chưa tải bản sao lưu về máy.')).toBeVisible();
  const dl = owner.waitForEvent('download');
  await owner.getByRole('button', { name: 'Tải bản sao lưu (.json)' }).click();
  const d = await dl;
  expect(d.suggestedFilename()).toMatch(/^tu-thuoc-sao-luu-\d{4}-\d{2}-\d{2}\.json$/);
  backupFile = '/tmp/e2e-sao-luu.json';
  await d.saveAs(backupFile);
  const j = JSON.parse(fs.readFileSync(backupFile, 'utf8'));
  expect(j.format).toBe('tu-thuoc-backup-v1');
  expect(j.data.medicines.some((m: { name: string }) => m.name === 'Paracetamol 500mg')).toBe(true);
  await toast(owner, 'Đã tải bản sao lưu về máy');
  await expect(owner.getByText('Đã hơn 7 ngày chưa tải bản sao lưu về máy.')).toHaveCount(0);
});

test('D05 khôi phục: xem trước rồi mới thêm lại dòng đã mất; tồn kho không đổi', async () => {
  const before = Number((await sql(`select sum(qty) s from medicine.stock_movements`))[0].s);
  const gone = (await sql(`delete from medicine.member_permissions where id = (select id from medicine.member_permissions limit 1) returning id`));
  expect(gone.length).toBe(1);
  await owner.reload();
  await owner.getByLabel('Chọn tệp sao lưu (.json hoặc .zip)').setInputFiles(backupFile);
  await expect(owner.getByText('Sẽ thêm lại 1 dòng:')).toBeVisible();
  await expect(owner.getByText('Quyền xem: 1')).toBeVisible();
  const btn = owner.getByRole('button', { name: 'Khôi phục', exact: true });
  await expect(btn).toBeDisabled();
  await owner.getByText('Tôi đã xem và muốn thêm lại những gì còn thiếu').click();
  await btn.click();
  await toast(owner, 'Đã khôi phục 1 dòng còn thiếu.');
  expect((await sql(`select 1 from medicine.member_permissions where id = $1`, [gone[0].id])).length).toBe(1);
  expect(Number((await sql(`select sum(qty) s from medicine.stock_movements`))[0].s)).toBe(before);
});

test('D06 tệp không phải bản sao lưu: báo rõ, không ghi gì', async () => {
  fs.writeFileSync('/tmp/e2e-sai.json', '{"format":"khac"}');
  await owner.getByLabel('Chọn tệp sao lưu (.json hoặc .zip)').setInputFiles('/tmp/e2e-sai.json');
  await expect(owner.getByText('Tệp sao lưu không đúng hoặc đã bị sửa. Không có gì được ghi.')).toBeVisible();
});

test('D07 hướng dẫn cài đặt mở được từ Khác', async () => {
  await owner.goto('/tu-thuoc/#/cai-dat');
  await owner.getByRole('link', { name: 'Hướng dẫn cài đặt và sử dụng' }).click();
  await expect(owner.getByRole('heading', { name: 'Cài lên màn hình chính' })).toBeVisible();
  await expect(owner.getByText(/App không bao giờ tự đánh dấu đã uống/)).toBeVisible();
});
