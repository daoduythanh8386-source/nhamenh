import { expect, test, type Page } from '@playwright/test';
import { inDays, signUp, sql } from './helpers';

// Màn Trợ lý AI của app Nhà Tôi, chạy mã máy chủ thật với dịch vụ AI giả (xem dev-server/server.mjs).
test.describe.configure({ mode: 'serial' });
const EMAIL = 'tro-ly-ai@example.com';
const ask = async (page: Page, q: string) => {
  await page.getByLabel('Câu hỏi cho trợ lý').fill(q);
  await page.getByRole('button', { name: 'Gửi' }).click();
};
async function login(page: Page) {
  await page.goto('/tu-thuoc/');
  await page.getByLabel('Email').fill(EMAIL);
  await page.getByLabel('Mật khẩu').fill('matkhau123');
  await page.getByRole('button', { name: 'Đăng nhập' }).last().click();
  await page.waitForFunction(() => localStorage.getItem('tu-thuoc.auth') !== null);
}

test('AI1 chưa đăng nhập: có lối đăng nhập và báo lỗi dễ hiểu', async ({ page }) => {
  await page.goto('/#/ai');
  await expect(page.getByText('Trợ lý AI đã kết nối.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Đăng nhập ở Tủ thuốc để bắt đầu hỏi' })).toBeVisible();
  await ask(page, 'Hôm nay cần làm gì?');
  await expect(page.getByText('Bạn cần đăng nhập để hỏi trợ lý AI')).toBeVisible();
});

test('AI2 đã đăng nhập: trả lời được', async ({ page }) => {
  await signUp(page, EMAIL);
  await page.waitForFunction(() => localStorage.getItem('tu-thuoc.auth') !== null);
  const [u] = await sql('select id from auth.users where email = $1', [EMAIL]);
  await sql(`do $$ begin perform set_config('request.jwt.claim.sub', '${u.id}', true); perform public.create_family('Nhà thử AI'); perform medicine.enable_cabinet(); end $$`);
  const [{ family_id: h }] = await sql('select family_id from public.users where id = $1', [u.id]);
  const [m] = await sql("insert into medicine.medicines (household_id, name, base_unit) values ($1, 'Thuốc thử AI', 'viên') returning id", [h]);
  const [k] = await sql('select id from medicine.cabinets where household_id = $1 limit 1', [h]);
  await sql(`do $$ begin perform set_config('request.jwt.claim.sub', '${u.id}', true); perform medicine.receive_stock(gen_random_uuid(), '${m.id}', '${k.id}', '{"viên": 7}', '${inDays(10)}', null, '${inDays(0)}', null, null); end $$`);
  await page.goto('/#/ai');
  await expect(page.getByRole('link', { name: 'Đăng nhập ở Tủ thuốc để bắt đầu hỏi' })).toHaveCount(0);
  await ask(page, 'Trong tủ còn thuốc gì?');
  await expect(page.getByText('AI GIẢ:')).toBeVisible();
});

test('AI3 tra cứu Tủ thuốc trên máy, không gửi cho dịch vụ AI', async ({ page }) => {
  await login(page);
  const sent: string[] = [];
  page.on('request', (r) => { if (r.url().includes('/functions/v1/')) sent.push(r.postData() ?? ''); });
  await page.goto('/#/ai');
  await page.getByRole('button', { name: 'Thuốc còn trong tủ' }).click();
  await expect(page.getByText('• Thuốc thử AI: 7 viên')).toBeVisible();
  await page.getByRole('button', { name: 'Thuốc sắp hết hạn' }).click();
  await expect(page.getByText(/• Thuốc thử AI \(.+\): hết hạn \d\d\/\d\d\/\d{4}/)).toBeVisible();
  await page.getByRole('button', { name: 'Lịch uống hôm nay' }).click();
  await expect(page.getByText('Hôm nay không có lịch uống thuốc nào.')).toBeVisible();
  expect(sent).toEqual([]);
  // Hỏi AI ngay sau đó: kết quả tra cứu vừa hiện không được đi kèm.
  await ask(page, 'Chào');
  await expect(page.getByText('AI GIẢ:')).toBeVisible();
  const posts = sent.filter(Boolean);
  expect(posts).toHaveLength(1);
  expect(posts[0]).not.toContain('Thuốc thử AI');
  expect(JSON.parse(posts[0]).messages).toEqual([{ role: 'user', content: 'Chào' }]);
});

test('AI4 phiên hết hạn thì tự gia hạn', async ({ page }) => {
  await login(page);
  await page.evaluate(() => {
    const s = JSON.parse(localStorage.getItem('tu-thuoc.auth')!);
    localStorage.setItem('tu-thuoc.auth', JSON.stringify({ ...s, access_token: 'het.han.roi', expires_at: 1 }));
  });
  await page.goto('/#/ai');
  await ask(page, 'Chào');
  await expect(page.getByText('AI GIẢ:')).toBeVisible();
});

test('AI5 quá số lượt trong ngày thì dừng', async ({ page }) => {
  await sql('update public.ai_usage set turns = 5');
  await login(page);
  await page.goto('/#/ai');
  await ask(page, 'Chào');
  await expect(page.getByText('Hôm nay gia đình đã hỏi đủ 5 câu')).toBeVisible();
});
