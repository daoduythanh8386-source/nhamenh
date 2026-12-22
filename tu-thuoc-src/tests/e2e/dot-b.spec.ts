import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { inDays, signIn, sql, toast } from './helpers';

// Kịch bản đợt B, chạy sau dot-a.spec.ts trên cùng CSDL thử. Dữ liệu thử, không phải dữ liệu thật.
test.describe.configure({ mode: 'serial' });
const OWNER = 'chu@test.vn', MEMBER = 'me@test.vn';
let page: Page, ctx: BrowserContext, ownerMember: string, medId: string, cabChung: string;

const stock = async () => Number((await sql(
  `select medicine.available_qty($1, $2) as q`, [medId, cabChung]))[0].q);
const logs = async () => Number((await sql(`select count(*) as n from medicine.dose_logs where medicine_id = $1`, [medId]))[0].n);

test.beforeAll(async ({ browser }) => {
  ctx = await browser.newContext();
  page = await ctx.newPage();
  ownerMember = (await sql(`select m.id from medicine.members m join auth.users u on u.id = m.user_id where u.email = $1`, [OWNER]))[0].id;
  medId = (await sql(`select id from medicine.medicines where name = 'Paracetamol 500mg'`))[0].id;
  cabChung = (await sql(`select id from medicine.cabinets where kind = 'shared'`))[0].id;
  // Lô ở đợt A đã hết hạn và bị huỷ: nhập lô mới 30 viên (dữ liệu thử) dưới tên chủ nhà.
  const uid = (await sql(`select id from auth.users where email = $1`, [OWNER]))[0].id;
  await sql(`select set_config('request.jwt.claim.sub', '${uid}', false);
    select medicine.receive_stock(gen_random_uuid(), '${medId}', '${cabChung}', '{"viên":30}', current_date + 200, 60000);`);
});

test('B01 tạo đợt dùng: bắt buộc nguồn liều, xác nhận, đúng bước 0,5', async () => {
  await signIn(page, OWNER);
  await expect(page.getByRole('heading', { name: /^Chào/ })).toBeVisible();
  await page.getByRole('link', { name: 'Người nhà' }).click();
  await page.goto(`/tu-thuoc/#/thanh-vien/${ownerMember}`);
  await page.getByRole('link', { name: /Đợt dùng thuốc của bạn/ }).click();
  await expect(page.getByText('Chưa có đợt nào đang dùng.')).toBeVisible();
  await page.getByRole('button', { name: '＋ Thêm đợt dùng thuốc' }).click();
  const dlg = page.getByRole('dialog');
  await dlg.getByRole('combobox', { name: 'Thuốc', exact: true }).selectOption({ label: 'Paracetamol 500mg' });
  await expect(dlg.getByText('đã từng dùng thuốc này')).toHaveCount(0); // chưa có đợt trước => tạo mới
  await dlg.getByRole('combobox', { name: 'Lấy thuốc từ kho' }).selectOption({ label: 'Kho chung' });
  await dlg.getByRole('button', { name: '＋ Thêm giờ dùng' }).click();
  await dlg.getByRole('textbox', { name: 'Liều', exact: true }).nth(1).fill('0,3');
  await dlg.getByRole('button', { name: 'Lưu đợt dùng thuốc' }).click();
  await toast(page, 'Cần chọn nguồn của liều.');
  await dlg.getByRole('combobox', { name: /Liều này theo nguồn nào/ }).selectOption('prescription');
  await dlg.getByLabel('Chi tiết nguồn', { exact: false }).fill('Đơn thử nghiệm');
  await dlg.getByRole('button', { name: 'Lưu đợt dùng thuốc' }).click();
  await toast(page, 'Cần đánh dấu xác nhận liều.');
  await dlg.getByText('Tôi đã kiểm tra liều trên').click();
  await dlg.getByRole('button', { name: 'Lưu đợt dùng thuốc' }).click();
  await toast(page, /phải là bội của 0,5/);
  await dlg.getByRole('textbox', { name: 'Liều', exact: true }).nth(1).fill('0,5');
  const before = await stock();
  await dlg.getByRole('button', { name: 'Lưu đợt dùng thuốc' }).click();
  await toast(page, 'Đã tạo đợt dùng thuốc.');
  await expect(page.getByText('07:00 · Sáng: 1 viên · Hằng ngày')).toBeVisible();
  await expect(page.getByText('20:00 · Tối: 0,5 viên · Hằng ngày')).toBeVisible();
  await expect(page.getByText(/Nguồn liều: Theo đơn thuốc \(Đơn thử nghiệm\)/)).toBeVisible();
  expect(await stock()).toBe(before); // chỉ tạo lịch, không trừ kho
});

test('B02 lịch hôm nay: 2 liều "chưa ghi nhận", không tự đánh dấu; bấm xác nhận thì trừ kho đúng 1 lần', async () => {
  await page.getByRole('link', { name: 'Lịch uống', exact: true }).click();
  await expect(page.getByText('không tự đánh dấu')).toBeVisible();
  const doses = page.locator('.dose');
  await expect(doses).toHaveCount(2);
  await expect(page.getByText('Chưa ghi nhận')).toHaveCount(2);
  expect(await logs()).toBe(0);
  const before = await stock();
  await doses.first().getByRole('button', { name: 'Ghi nhận liều này' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Xác nhận' }).dblclick();
  await toast(page, 'Đã ghi nhận và trừ kho.');
  await expect(doses.first().getByText('Đã uống')).toBeVisible();
  expect(await stock()).toBe(before - 1);
  expect(await logs()).toBe(1);
});

test('B03 khác liều thì phải có lý do', async () => {
  await page.locator('.dose').nth(1).getByRole('button', { name: 'Ghi nhận liều này' }).click();
  const dlg = page.getByRole('dialog');
  await dlg.getByText('Dùng khác liều').click();
  await dlg.getByLabel(/Số lượng thực tế/).fill('1');
  await dlg.getByRole('button', { name: 'Xác nhận' }).click();
  await toast(page, 'Cần ghi lý do khi dùng khác liều.');
  await dlg.getByRole('button', { name: 'Đóng' }).click();
  expect(await logs()).toBe(1);
});

test('B04 mất mạng: ghi liều vẫn được, lưu trên máy; có mạng lại tự gửi, trừ kho đúng 1 lần', async () => {
  await ctx.setOffline(true);
  const before = await stock();
  await page.locator('.dose').nth(1).getByRole('button', { name: 'Ghi nhận liều này' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Xác nhận' }).click();
  await toast(page, 'Đang mất mạng: đã lưu trên máy');
  await expect(page.getByText('1 ghi nhận đang chờ gửi')).toBeVisible();
  await expect(page.locator('.dose').nth(1).getByText('Đã lưu trên máy, chờ gửi')).toBeVisible();
  expect(await logs()).toBe(1);
  await ctx.setOffline(false);
  await toast(page, 'Đã gửi 1 ghi nhận');
  await expect(page.getByText('1 ghi nhận đang chờ gửi')).toHaveCount(0);
  expect(await logs()).toBe(2);
  expect(await stock()).toBe(before - 0.5);
});

test('B05 ngày mai: chưa ghi nhận được', async () => {
  await page.getByRole('button', { name: 'Ngày sau' }).click();
  await expect(page.locator('.dose')).toHaveCount(2);
  await expect(page.getByText('Chưa đến ngày, chưa ghi nhận được.')).toHaveCount(2);
  await expect(page.getByRole('button', { name: 'Ghi nhận liều này' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Về hôm nay' }).click();
});

test('B06 dùng lẻ khi mất mạng, sai bước bị chặn khi gửi', async () => {
  await page.reload();
  await expect(page.locator('.dose')).toHaveCount(2);
  await ctx.setOffline(true);
  const before = await stock();
  await page.getByRole('button', { name: '＋ Dùng lẻ' }).click();
  const dlg = page.getByRole('dialog');
  await dlg.getByRole('combobox', { name: 'Thuốc', exact: true }).selectOption({ label: 'Paracetamol 500mg' });
  await dlg.getByRole('combobox', { name: /^Lấy từ kho/ }).selectOption({ index: 1 });
  await dlg.getByLabel(/^Số lượng/).fill('1');
  await dlg.getByLabel('Lý do / ghi chú').fill('Sốt (thử nghiệm)');
  await dlg.getByRole('button', { name: 'Ghi nhận' }).click();
  await toast(page, 'Đang mất mạng: đã lưu trên máy');
  await ctx.setOffline(false);
  await toast(page, 'Đã gửi 1 ghi nhận');
  expect(await stock()).toBe(before - 1);
  // Có mạng: liều sai bước bị máy chủ chặn và báo ngay
  await page.getByRole('button', { name: '＋ Dùng lẻ' }).click();
  await dlg.getByRole('combobox', { name: 'Thuốc', exact: true }).selectOption({ label: 'Paracetamol 500mg' });
  await dlg.getByRole('combobox', { name: /^Lấy từ kho/ }).selectOption({ index: 1 });
  await dlg.getByLabel(/^Số lượng/).fill('0,2');
  await dlg.getByRole('button', { name: 'Ghi nhận' }).click();
  await toast(page, 'Số lượng phải là bội số của bước nhỏ nhất.');
  await dlg.getByRole('button', { name: 'Đóng' }).click();
});

test('B07 kết thúc đợt rồi dùng lại cấu hình cũ: phải xem cấu hình cũ và chọn 1 trong 3 cách', async () => {
  await page.goto(`/tu-thuoc/#/thanh-vien/${ownerMember}/dot-dung`);
  await page.getByRole('button', { name: 'Kết thúc / huỷ đợt' }).click();
  await page.getByRole('button', { name: 'Kết thúc hôm nay' }).click();
  await toast(page, /Đã kết thúc đợt/);
  await expect(page.locator('.badge', { hasText: 'Đã kết thúc' })).toBeVisible();
  await page.getByRole('button', { name: '＋ Thêm đợt dùng thuốc' }).click();
  const dlg = page.getByRole('dialog');
  await dlg.getByRole('combobox', { name: 'Thuốc', exact: true }).selectOption({ label: 'Paracetamol 500mg' });
  await expect(dlg.getByText('đã từng dùng thuốc này')).toBeVisible();
  await expect(dlg.getByText('Hãy kiểm tra với đơn thuốc hoặc bác sĩ hiện tại')).toBeVisible();
  await expect(dlg.getByRole('combobox', { name: 'Lấy thuốc từ kho' })).toHaveCount(0); // chưa chọn cách thì chưa điền tiếp được
  await dlg.getByRole('button', { name: 'Dùng lại y nguyên' }).click();
  await expect(dlg.getByRole('textbox', { name: 'Liều', exact: true }).first()).toBeDisabled();
  await dlg.getByRole('combobox', { name: 'Lấy thuốc từ kho' }).selectOption({ label: 'Kho chung' });
  await dlg.getByLabel('Bắt đầu').fill(inDays(1));
  await dlg.getByText('Tôi đã kiểm tra liều trên').click();
  await dlg.getByRole('button', { name: 'Lưu đợt dùng thuốc' }).click();
  await toast(page, 'Đã tạo đợt dùng thuốc.');
  await expect(page.getByText('dùng lại cấu hình đợt trước')).toBeVisible();
  const r = await sql(`select copy_mode, copied_from_regimen_id is not null as has_src, dose_source from medicine.regimens where status = 'active'`);
  expect(r).toEqual([{ copy_mode: 'reuse', has_src: true, dose_source: 'prescription' }]);
});

test('B08 thành viên chỉ có quyền XEM (cấp ở đợt A): thấy lịch nhưng không ghi nhận, không sửa đợt', async ({ browser }) => {
  const c2 = await browser.newContext();
  const p2 = await c2.newPage();
  await signIn(p2, MEMBER);
  await expect(p2.getByRole('heading', { name: /^Chào/ })).toBeVisible();
  await p2.getByRole('link', { name: 'Lịch uống', exact: true }).click();
  await expect(p2.locator('.dose')).toHaveCount(2);
  await expect(p2.locator('.badge', { hasText: 'Đã uống' })).toHaveCount(2);
  await p2.getByRole('button', { name: 'Ngày sau' }).click();
  await expect(p2.getByText('Bạn chỉ được xem liều này.')).toHaveCount(2);
  await expect(p2.getByRole('button', { name: 'Ghi nhận liều này' })).toHaveCount(0);
  await p2.goto(`/tu-thuoc/#/thanh-vien/${ownerMember}/dot-dung`);
  await expect(p2.getByText('Paracetamol 500mg').first()).toBeVisible();
  await expect(p2.getByRole('button', { name: '＋ Thêm đợt dùng thuốc' })).toHaveCount(0);
  await expect(p2.getByRole('button', { name: 'Kết thúc / huỷ đợt' })).toHaveCount(0);
  // Gọi thẳng máy chủ cũng bị chặn
  const r = await p2.evaluate(async (ev) => {
    const tok = JSON.parse(localStorage.getItem('tu-thuoc.auth')!).access_token;
    return (await fetch('http://localhost:54321/rest/v1/rpc/record_dose', { method: 'POST', body: JSON.stringify({ p_tx: crypto.randomUUID(), p_dose_event: ev, p_status: 'given' }),
      headers: { Authorization: `Bearer ${tok}`, apikey: 'x', 'Content-Profile': 'medicine', 'Content-Type': 'application/json' } })).text();
  }, (await sql(`select id from medicine.dose_events where status = 'pending' and scheduled_date <= current_date + 1 order by scheduled_date limit 1`))[0]?.id);
  expect(r).toMatch(/forbidden|dose_in_future/);
  await c2.close();
});
