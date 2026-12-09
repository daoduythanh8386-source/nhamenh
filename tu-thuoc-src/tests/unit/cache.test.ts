import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { cacheClear, cachedFetch } from '../../src/lib/cache';

describe('bản lưu khi mất mạng', () => {
  it('lấy mạng thành công thì lưu lại', async () => {
    const r = await cachedFetch('k1', async () => [1, 2]);
    expect(r).toMatchObject({ data: [1, 2], offline: false });
  });
  it('mất mạng thì trả bản đã lưu, có cờ offline', async () => {
    const r = await cachedFetch('k1', async () => { throw new TypeError('Failed to fetch'); });
    expect(r).toMatchObject({ data: [1, 2], offline: true });
  });
  it('lỗi khác (không phải mất mạng) thì báo lỗi, không dùng bản cũ', async () => {
    await expect(cachedFetch('k1', async () => { throw new Error('forbidden'); })).rejects.toThrow('forbidden');
  });
  it('đăng xuất thì xoá sạch bản lưu', async () => {
    await cacheClear();
    await expect(cachedFetch('k1', async () => { throw new TypeError('Failed to fetch'); })).rejects.toThrow();
  });
});
