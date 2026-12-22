import { expect, test, type Page, type Browser } from '@playwright/test';
import { signIn, sql } from './helpers';

// Chụp vỏ thuốc → đọc chữ ngay trên máy → người dùng soát rồi mới điền. Chạy sau các kịch bản khác. Dữ liệu thử.
test.describe.configure({ mode: 'serial' });
test.setTimeout(180_000);
const OWNER = 'chu@test.vn';
let owner: Page;

// Dựng "ảnh chụp" vỏ hộp thuốc: hộp màu, chữ nhiều cỡ, nghiêng nhẹ, nén JPEG như ảnh điện thoại.
async function boxPhoto(browser: Browser, html: string): Promise<Buffer> {
  const p = await (await browser.newContext({ viewport: { width: 1600, height: 1100 }, deviceScaleFactor: 1.5 })).newPage();
  await p.setContent(`<html><body style="margin:0;background:#8a8f87;display:grid;place-items:center;height:1100px">
    <div style="transform:rotate(-1.5deg);width:1300px;background:linear-gradient(#fff,#f1f6f2);border-radius:12px;box-shadow:0 20px 50px #0006;
      font-family:Arial, 'DejaVu Sans', sans-serif;color:#1b1b1b;padding:40px 50px">${html}</div></body></html>`);
  const b = await p.screenshot({ type: 'jpeg', quality: 82 });
  await p.context().close();
  return b;
}

test.beforeAll(async ({ browser }) => {
  owner = await (await browser.newContext()).newPage();
  await signIn(owner, OWNER);
  await expect(owner.getByRole('heading', { name: /^Chào/ })).toBeVisible();
});

test('E01 chụp hộp thuốc khi thêm thuốc: đọc được tên, hoạt chất, hàm lượng, dạng, số lô, hạn dùng; soát rồi điền; lưu kèm ảnh', async ({ browser }) => {
  const img = await boxPhoto(browser, `
    <div style="background:#0a7a4b;color:#fff;margin:-40px -50px 24px;padding:24px 50px;border-radius:12px 12px 0 0;font-size:30px">Rx Thuốc bán theo đơn</div>
    <div style="font-size:110px;font-weight:800;color:#0a5f3b;letter-spacing:2px">CEFADROXIL 500</div>
    <div style="font-size:38px;margin:8px 0 26px">Hộp 10 vỉ x 10 viên nang cứng</div>
    <div style="font-size:30px;line-height:1.6">Thành phần: Cefadroxil 500 mg<br>Tá dược vừa đủ 1 viên<br>
    SĐK: VD-25412-16<br>Số lô SX: 240815 &nbsp;&nbsp; NSX: 15/08/2026 &nbsp;&nbsp; HD: 15/08/2029<br>
    Bảo quản: Nơi khô, tránh ánh sáng, nhiệt độ dưới 30°C<br>Sản xuất tại: Công ty Cổ phần Dược phẩm Minh Hải</div>`);
  await owner.goto('/tu-thuoc/#/thuoc?moi=1');
  const dlg = owner.getByRole('dialog');
  await dlg.getByTestId('label-input').setInputFiles({ name: 'vo-hop.jpg', mimeType: 'image/jpeg', buffer: img });
  await expect(dlg.getByText(/Kiểm tra từng ô với chữ trên vỏ thuốc/)).toBeVisible({ timeout: 150_000 });
  const rv = dlg.locator('.scan-review');
  const v = async (label: string) => rv.getByRole('textbox', { name: label, exact: true }).inputValue();
  console.log('ĐỌC ĐƯỢC:', JSON.stringify({ name: await v('Tên thuốc').catch(() => null), act: await v('Hoạt chất').catch(() => null),
    str: await v('Hàm lượng').catch(() => null), lot: await v('Số lô').catch(() => null) }));
  expect(await v('Tên thuốc')).toMatch(/CEFADROXIL/i);
  expect(await v('Hoạt chất')).toMatch(/Cefadroxil/i);
  expect(await v('Hàm lượng')).toBe('500 mg');
  expect(await v('Dạng bào chế')).toBe('viên nang');
  expect(await v('Số lô')).toBe('240815');
  expect(await rv.getByLabel('Hạn dùng', { exact: true }).inputValue()).toBe('2029-08-15');
  expect(await v('Số đăng ký')).toBe('VD-25412-16');
  // Không gì được lưu trước khi người dùng bấm.
  expect((await sql(`select count(*)::int c from medicine.medicines where name ilike '%cefadroxil%'`))[0].c).toBe(0);
  // Người dùng sửa tên trước khi điền.
  await rv.getByRole('textbox', { name: 'Tên thuốc', exact: true }).fill('Cefadroxil 500mg');
  await dlg.getByRole('button', { name: 'Điền vào biểu mẫu' }).click();
  await expect(dlg.getByLabel('Tên thuốc (bắt buộc)')).toHaveValue('Cefadroxil 500mg');
  await expect(dlg.getByLabel('Hàm lượng')).toHaveValue('500 mg');
  await expect(dlg.getByLabel('Ghi chú')).toHaveValue(/Số đăng ký: VD-25412-16/);
  await dlg.getByRole('button', { name: 'Lưu', exact: true }).click();
  await expect(owner.getByRole('heading', { name: 'Cefadroxil 500mg' })).toBeVisible();
  const med = (await sql(`select id, active_ingredient, dosage_form, base_unit from medicine.medicines where name = 'Cefadroxil 500mg'`))[0];
  expect(med.dosage_form).toBe('viên nang'); expect(med.base_unit).toBe('viên');
  await expect(owner.locator('.gitem img')).toHaveCount(1); // ảnh vỏ được lưu vào ảnh thuốc
  // Nhập kho thuốc này: số lô và hạn dùng đã điền sẵn.
  await owner.getByRole('link', { name: /Nhập kho thuốc này/ }).click();
  await expect(owner.getByText('Số lô và hạn dùng được điền từ ảnh vỏ thuốc vừa chụp.', { exact: false })).toBeVisible();
  await expect(owner.getByLabel('Số lô')).toHaveValue('240815');
  await expect(owner.getByLabel('Hạn dùng in trên hộp (bắt buộc)')).toHaveValue('2029-08-15');
});

test('E02 ảnh mờ, không đọc được: không điền bừa, báo chụp lại', async ({ browser }) => {
  const img = await boxPhoto(browser, `<div style="filter:blur(9px);font-size:40px">Thuốc gì đó 250 mg HD 01/2030</div>`);
  await owner.goto('/tu-thuoc/#/thuoc?moi=1');
  const dlg = owner.getByRole('dialog');
  await dlg.getByTestId('label-input').setInputFiles({ name: 'mo.jpg', mimeType: 'image/jpeg', buffer: img });
  await expect(dlg.getByText(/Kiểm tra từng ô/)).toBeVisible({ timeout: 150_000 });
  await expect(dlg.getByLabel('Tên thuốc (bắt buộc)')).toHaveValue('');
  const hd = dlg.locator('.scan-review').getByLabel('Hạn dùng', { exact: true });
  if (await hd.count()) expect(await hd.inputValue()).not.toBe('2030-01-31');
});
