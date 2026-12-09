import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { inDays, signIn, signUp, sql, toast } from './helpers';

// Kịch bản đợt A, chạy nối tiếp trên cùng CSDL thử (tạo lại ở global-setup). Dữ liệu thử, không phải dữ liệu thật.
test.describe.configure({ mode: 'serial' });

const OWNER = 'chu@test.vn', MEMBER = 'me@test.vn', STRANGER = 'nguoila@test.vn';
let owner: Page, ownerCtx: BrowserContext;

async function newPage(browser: Browser) {
  const ctx = await browser.newContext();
  return { ctx, page: await ctx.newPage() };
}

test('A01 chưa đăng nhập thì thấy màn hình đăng nhập, không thấy dữ liệu', async ({ page }) => {
  await page.goto('/tu-thuoc/');
  await expect(page.getByRole('heading', { name: 'Tủ thuốc gia đình' })).toBeVisible();
  await expect(page.getByLabel('Email')).toBeVisible();
});

test('A02 người đầu tiên tạo tài khoản, tạo gia đình, bật Tủ thuốc', async ({ browser }) => {
  ({ ctx: ownerCtx, page: owner } = await newPage(browser));
  await signUp(owner, OWNER);
  await expect(owner.getByText('Tài khoản này chưa thuộc gia đình nào.')).toBeVisible();
  const create = owner.getByRole('button', { name: 'Tạo gia đình' });
  await expect(create).toBeDisabled(); // phải tick xác nhận trước
  await owner.getByLabel('Tên gia đình').fill('Nhà Đào');
  await owner.getByText('Tôi chưa được ai mời').click();
  await create.click();
  await owner.getByRole('button', { name: 'Bật Tủ thuốc' }).click();
  await expect(owner.getByRole('heading', { name: /^Chào/ })).toBeVisible();
  await owner.getByRole('link', { name: 'Kho', exact: true }).click();
  await expect(owner.getByText('Kho chung').first()).toBeVisible();
  await expect(owner.getByText('Kho dự phòng').first()).toBeVisible();
});

test('A03 thêm thuốc có liều lẻ và quy đổi hộp = 20 viên', async () => {
  await owner.getByRole('link', { name: 'Thuốc', exact: true }).click();
  await owner.getByRole('button', { name: '＋ Thêm' }).click();
  await owner.getByLabel('Tên thuốc (bắt buộc)').fill('Paracetamol 500mg');
  await owner.getByLabel('Hoạt chất').fill('Paracetamol');
  await owner.getByLabel('Bước nhỏ nhất').fill('0,5');
  await owner.getByLabel('Tồn tối thiểu (tuỳ chọn)').fill('10');
  await owner.getByRole('button', { name: 'Lưu' }).click();
  await toast(owner, 'Đã thêm thuốc.');
  await expect(owner.getByRole('heading', { name: 'Paracetamol 500mg' })).toBeVisible();
  await owner.getByRole('button', { name: '＋ Thêm' }).click();
  await owner.getByRole('combobox', { name: 'Đơn vị', exact: true }).fill('hộp');
  await owner.getByLabel('Bằng bao nhiêu viên').fill('20');
  await owner.getByRole('button', { name: 'Lưu' }).click();
  await expect(owner.getByText('1 hộp = 20 viên')).toBeVisible();
});

test('A04 nhập kho: chặn thuốc đã hết hạn; nhập 2 hộp + 5 viên giá 120.000 đ', async () => {
  await owner.getByRole('link', { name: '＋ Nhập kho thuốc này' }).click();
  await owner.getByLabel('Vào kho').selectOption({ label: 'Kho chung' });
  await owner.getByLabel('hộp', { exact: true }).fill('2');
  await owner.getByLabel('viên', { exact: true }).fill('5');
  await expect(owner.getByText('Tổng: 45 viên')).toBeVisible();
  await owner.getByLabel('Hạn dùng in trên hộp (bắt buộc)').fill(inDays(-1));
  await owner.getByRole('button', { name: 'Nhập kho' }).click();
  await expect(owner.getByRole('alert')).toContainText('đã hết hạn');
  await owner.getByLabel('Hạn dùng in trên hộp (bắt buộc)').fill(inDays(200));
  await owner.getByLabel('Số lô').fill('LO-01');
  await owner.getByLabel('Tổng tiền (đồng)').fill('120.000');
  await owner.getByLabel('Nơi mua').fill('Nhà thuốc A');
  await owner.getByRole('button', { name: 'Nhập kho' }).click();
  await toast(owner, 'Đã nhập 45 viên Paracetamol 500mg.');
  await expect(owner.getByRole('heading', { name: 'Kho chung' })).toBeVisible();
  await expect(owner.getByRole('region', { name: 'Paracetamol 500mg' })).toContainText('45 viên');
  const rows = await sql("select count(*)::int n from medicine.stock_movements where kind = 'receive' and qty = 45");
  expect(rows[0].n).toBe(1);
});

test('A05 máy chủ tự chặn nhập thuốc hết hạn kể cả khi gọi thẳng (không qua giao diện)', async () => {
  const r = await owner.evaluate(async (exp) => {
    const tok = JSON.parse(localStorage.getItem('tu-thuoc.auth')!).access_token;
    const med = await (await fetch('http://localhost:54321/rest/v1/medicines?select=id', { headers: { Authorization: `Bearer ${tok}`, apikey: 'x', 'Accept-Profile': 'medicine' } })).json();
    const cab = await (await fetch('http://localhost:54321/rest/v1/cabinets?select=id&kind=eq.shared', { headers: { Authorization: `Bearer ${tok}`, apikey: 'x', 'Accept-Profile': 'medicine' } })).json();
    const res = await fetch('http://localhost:54321/rest/v1/rpc/receive_stock', { method: 'POST', headers: { Authorization: `Bearer ${tok}`, apikey: 'x', 'Content-Profile': 'medicine', 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_tx: crypto.randomUUID(), p_medicine: med[0].id, p_cabinet: cab[0].id, p_parts: { 'viên': 10 }, p_expiry: exp }) });
    return { status: res.status, body: await res.json() };
  }, inDays(-3));
  expect(r.status).toBe(400);
  expect(r.body.message).toBe('expired_on_receive');
});

test('A06 kiểm kê cần lý do; giá thuốc hiện đúng', async () => {
  await owner.getByRole('button', { name: 'Kiểm kê' }).click();
  await owner.getByLabel('Số đếm thực tế (viên)').fill('44,5');
  await expect(owner.getByRole('button', { name: 'Xác nhận' })).toBeDisabled();
  await owner.getByLabel('Lý do (bắt buộc)').fill('Bẻ nửa viên bị rơi');
  await owner.getByRole('button', { name: 'Xác nhận' }).click();
  await toast(owner, 'Đã cập nhật số kiểm kê.');
  await expect(owner.getByRole('region', { name: 'Paracetamol 500mg' })).toContainText('44,5 viên');
  await owner.goto('/tu-thuoc/#/gia');
  await expect(owner.getByText(/120\.000\s?đ/).first()).toBeVisible();
  await expect(owner.getByRole('cell', { name: /2\.667\s?đ\/viên/ })).toBeVisible(); // 120.000 / 45
});

test('A07 mời thành viên bằng email: người được mời tự vào gia đình, thấy kho chung', async ({ browser }) => {
  await owner.goto('/tu-thuoc/#/thanh-vien');
  await owner.getByRole('button', { name: '＋ Mời bằng email' }).click();
  await owner.getByLabel('Email của người được mời').fill(' Me@Test.vn ');
  await owner.getByRole('button', { name: 'Mời', exact: true }).click();
  await toast(owner, 'Đã mời me@test.vn.');
  await expect(owner.getByText('Lời mời đang chờ')).toBeVisible();

  const { ctx, page } = await newPage(browser);
  await signUp(page, MEMBER);
  await expect(page.getByRole('heading', { name: /^Chào/ })).toBeVisible();
  await page.getByRole('link', { name: 'Kho', exact: true }).click();
  await page.getByRole('link', { name: /Kho chung/ }).click();
  await expect(page.getByRole('region', { name: 'Paracetamol 500mg' })).toContainText('44,5 viên');
  await expect(page.getByRole('button', { name: 'Huỷ' })).toHaveCount(0); // thành viên thường không quản lý kho chung
  await page.goto('/tu-thuoc/#/kho');
  await expect(page.getByRole('button', { name: '＋ Thêm kho' })).toHaveCount(0);
  await ctx.close();
});

test('A08 kho riêng: người khác không thấy, trừ khi được cấp quyền', async ({ browser }) => {
  await owner.goto('/tu-thuoc/#/kho');
  await owner.getByRole('button', { name: '＋ Thêm kho' }).click();
  await owner.getByLabel('Của ai').selectOption({ index: 1 });
  await owner.getByLabel('Tên kho').fill('Ngăn riêng của Chủ');
  await owner.getByRole('button', { name: 'Lưu' }).click();
  await toast(owner, 'Đã thêm kho.');
  // đặt chủ kho là chính chủ gia đình để kiểm tra
  await sql(`update medicine.cabinets set owner_member_id = (select m.id from medicine.members m join auth.users u on u.id = m.user_id where u.email = $1) where name = 'Ngăn riêng của Chủ'`, [OWNER]);

  const { ctx, page } = await newPage(browser);
  await signIn(page, MEMBER);
  await page.getByRole('link', { name: 'Kho', exact: true }).click();
  await expect(page.getByText('Kho chung').first()).toBeVisible();
  await expect(page.getByText('Ngăn riêng của Chủ')).toHaveCount(0);

  await owner.goto('/tu-thuoc/#/thanh-vien');
  await owner.getByRole('link', { name: /chu/ }).first().click();
  await owner.getByRole('button', { name: '＋ Cấp quyền' }).click();
  await owner.getByLabel('Cấp cho').selectOption({ label: 'me' });
  await owner.getByRole('button', { name: 'Cấp quyền', exact: true }).click();
  await expect(owner.getByText('Xem', { exact: true })).toBeVisible();

  await page.reload();
  await expect(page.getByText('Ngăn riêng của Chủ')).toBeVisible();
  await ctx.close();
});

test('A09 hồ sơ sức khoẻ chỉ người có quyền mới xem', async ({ browser }) => {
  await owner.goto('/tu-thuoc/#/thanh-vien');
  await owner.getByRole('button', { name: '＋ Hồ sơ không có tài khoản' }).click();
  await owner.getByLabel('Tên hiển thị').fill('Bà nội');
  await owner.getByRole('button', { name: 'Thêm' }).click();
  await owner.getByRole('link', { name: /Bà nội/ }).click();
  await owner.getByRole('button', { name: 'Sửa' }).click();
  await owner.getByLabel('Dị ứng đã xác nhận').fill('Dị ứng thử nghiệm X');
  await owner.getByRole('button', { name: 'Lưu' }).click();
  await toast(owner, 'Đã lưu hồ sơ sức khoẻ.');
  await owner.reload();
  await expect(owner.getByText('Dị ứng thử nghiệm X')).toBeVisible();

  const { ctx, page } = await newPage(browser);
  await signIn(page, MEMBER);
  await page.goto('/tu-thuoc/#/thanh-vien');
  await page.getByRole('link', { name: /Bà nội/ }).click();
  await expect(page.getByText('Bạn không có quyền xem hồ sơ sức khoẻ của người này.')).toBeVisible();
  await expect(page.getByText('Dị ứng thử nghiệm X')).toHaveCount(0);
  const leaked = await page.evaluate(async () => {
    const tok = JSON.parse(localStorage.getItem('tu-thuoc.auth')!).access_token;
    return (await fetch('http://localhost:54321/rest/v1/health_profiles?select=*', { headers: { Authorization: `Bearer ${tok}`, apikey: 'x', 'Accept-Profile': 'medicine' } })).json();
  });
  expect(leaked).toEqual([]);
  await ctx.close();
});

test('A10 người ngoài gia đình không thấy gì', async ({ browser }) => {
  const { ctx, page } = await newPage(browser);
  await signUp(page, STRANGER);
  await expect(page.getByText('Tài khoản này chưa thuộc gia đình nào.')).toBeVisible();
  const r = await page.evaluate(async () => {
    const tok = JSON.parse(localStorage.getItem('tu-thuoc.auth')!).access_token;
    const h = { Authorization: `Bearer ${tok}`, apikey: 'x', 'Accept-Profile': 'medicine' };
    const [meds, batches, members] = await Promise.all(['medicines', 'batch_stock', 'members'].map((t) => fetch(`http://localhost:54321/rest/v1/${t}?select=*`, { headers: h }).then((x) => x.json())));
    return { meds: meds.length, batches: batches.length, members: members.length };
  });
  expect(r).toEqual({ meds: 0, batches: 0, members: 0 });
  await ctx.close();
});

test('A11 lô hết hạn: hiện cảnh báo đỏ, không được dùng, huỷ có lý do', async () => {
  await sql(`update medicine.batches set expiry_date = current_date - 2 where lot_no = 'LO-01'`);
  await owner.goto('/tu-thuoc/#/');
  await expect(owner.getByRole('heading', { name: 'Đã hết hạn: không được dùng' })).toBeVisible();
  await owner.goto('/tu-thuoc/#/kho');
  await owner.getByRole('link', { name: /Kho chung/ }).click();
  await expect(owner.getByText('Hết hạn', { exact: true })).toBeVisible();
  await owner.getByRole('button', { name: 'Huỷ' }).click();
  await owner.getByRole('button', { name: 'Huỷ cả lô' }).click();
  await expect(owner.getByLabel('Lý do (bắt buộc)')).toHaveValue('Hết hạn');
  await owner.getByRole('button', { name: 'Xác nhận' }).click();
  await toast(owner, 'Đã ghi huỷ thuốc.');
  const rows = await sql(`select sum(qty)::float s from medicine.stock_movements m join medicine.batches b on b.id = m.batch_id where b.lot_no = 'LO-01'`);
  expect(rows[0].s).toBe(0);
  const moves = await sql(`select kind from medicine.stock_movements order by created_at`);
  expect(moves.map((x) => x.kind)).toEqual(['receive', 'adjust', 'dispose']);
});

test('A12 mất mạng: mở lại Tủ thuốc vẫn xem được dữ liệu đã lưu, không ghi được', async () => {
  await owner.goto('/tu-thuoc/#/kho');
  await expect(owner.getByText('Kho chung').first()).toBeVisible();
  await owner.evaluate(() => navigator.serviceWorker.ready);
  await owner.reload(); // để service worker điều khiển trang
  await expect(owner.getByText('Kho chung').first()).toBeVisible();
  await ownerCtx.setOffline(true);
  await owner.reload();
  await expect(owner.getByRole('heading', { name: 'Kho thuốc' })).toBeVisible();
  await expect(owner.getByText('Kho chung').first()).toBeVisible();
  await expect(owner.getByText(/Đang xem bản lưu lúc/)).toBeVisible();
  await expect(owner.getByText(/Đang mất mạng/)).toBeVisible();
  await owner.goto('/tu-thuoc/#/nhap-kho');
  await expect(owner.getByRole('button', { name: 'Nhập kho' })).toBeDisabled();
  await ownerCtx.setOffline(false);
});

test('A13 đăng xuất xoá dữ liệu đã lưu trên máy', async () => {
  await owner.goto('/tu-thuoc/#/cai-dat');
  await owner.getByRole('button', { name: /Đăng xuất/ }).click();
  await expect(owner.getByLabel('Email')).toBeVisible();
  const left = await owner.evaluate(() => new Promise<number>((res) => {
    const r = indexedDB.open('tu-thuoc');
    r.onsuccess = () => { const tx = r.result.transaction('cache', 'readonly'); const c = tx.objectStore('cache').count(); c.onsuccess = () => res(c.result); };
  }));
  expect(left).toBe(0);
  expect(await owner.evaluate(() => localStorage.getItem('tu-thuoc.auth'))).toBeNull();
});
