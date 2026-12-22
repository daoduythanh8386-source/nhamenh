import { expect, type Page } from '@playwright/test';
import pg from 'pg';

export async function signUp(page: Page, email: string, password = 'matkhau123') {
  await page.goto('/tu-thuoc/');
  await page.getByRole('tab', { name: 'Tạo tài khoản' }).click();
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Mật khẩu').fill(password);
  await page.getByRole('button', { name: 'Tạo tài khoản' }).last().click();
}
export async function signIn(page: Page, email: string, password = 'matkhau123') {
  await page.goto('/tu-thuoc/');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Mật khẩu').fill(password);
  await page.getByRole('button', { name: 'Đăng nhập' }).last().click();
}
export async function sql(q: string, params: unknown[] = []) {
  const c = new pg.Client({ host: '/tmp/pg', port: 54329, user: 'postgres', database: 'tuthuoc_dev' });
  await c.connect();
  try { return (await c.query(q, params)).rows; } finally { await c.end(); }
}
export const inDays = (n: number) => {
  const d = new Date(Date.now() + 7 * 3600e3 + n * 86400e3);
  return d.toISOString().slice(0, 10);
};
export async function toast(page: Page, text: string | RegExp) {
  await expect(page.locator('.toast')).toContainText(text);
}
