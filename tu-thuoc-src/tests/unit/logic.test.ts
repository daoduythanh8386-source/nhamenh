import { describe, expect, it } from 'vitest';
import { describe as describeQty, isMultipleOfStep, toBase } from '../../src/lib/units';
import { daysBetween, fmtDate, fmtMoney, fmtNum, parseNum, todayISO } from '../../src/lib/format';
import { parseMoney } from '../../src/pages/Receive';
import { friendlyError } from '../../src/lib/errors';
import { cabinetLevel } from '../../src/lib/perm';

const conv = [{ unit: 'hộp', base_qty: 20 }, { unit: 'vỉ', base_qty: 10 }];

describe('quy đổi đơn vị', () => {
  it('cộng hộp, vỉ, viên về đơn vị cơ sở', () => expect(toBase({ 'hộp': 2, 'vỉ': 1, 'viên': 3 }, 'viên', conv)).toBe(53));
  it('liều lẻ 2,5 ml', () => expect(toBase({ ml: 2.5 }, 'ml', [])).toBe(2.5));
  it('đơn vị chưa khai báo thì báo lỗi', () => expect(() => toBase({ chai: 1 }, 'viên', conv)).toThrow(/unknown_unit/));
  it('bội số bước nhỏ nhất, không lỗi số thực', () => {
    expect(isMultipleOfStep(1.5, 0.5)).toBe(true);
    expect(isMultipleOfStep(0.3, 0.1)).toBe(true);
    expect(isMultipleOfStep(0.75, 0.5)).toBe(false);
  });
  it('diễn giải theo đơn vị lớn', () => {
    expect(describeQty(25, 'viên', conv)).toBe('1 hộp, 5 viên');
    expect(describeQty(30.5, 'viên', conv)).toBe('1 hộp, 1 vỉ, 0,5 viên');
  });
});

describe('định dạng kiểu Việt Nam', () => {
  it('số thập phân dùng dấu phẩy', () => expect(fmtNum(2.5)).toBe('2,5'));
  it('tiền có dấu chấm nghìn', () => expect(fmtMoney(120000)).toMatch(/^120\.000\s?đ$/));
  it('ngày dd/mm/yyyy', () => expect(fmtDate('2026-12-09')).toBe('09/12/2026'));
  it('đọc "0,5" và "0.5"', () => { expect(parseNum('0,5')).toBe(0.5); expect(parseNum('0.5')).toBe(0.5); expect(parseNum('abc')).toBeNull(); });
  it('đọc tiền "120.000"', () => { expect(parseMoney('120.000')).toBe(120000); expect(parseMoney('')).toBeNull(); expect(parseMoney('-5')).toBeNaN(); });
  it('ngày hôm nay theo giờ Việt Nam', () => {
    expect(todayISO(new Date('2026-12-08T17:30:00Z'))).toBe('2026-12-09'); // 00:30 ngày 9 ở VN
    expect(todayISO(new Date('2026-12-08T16:30:00Z'))).toBe('2026-12-08');
  });
  it('số ngày giữa hai ngày', () => expect(daysBetween('2026-12-09', '2027-01-08')).toBe(30));
});

describe('thông báo lỗi', () => {
  it('đổi mã sang tiếng Việt', () => {
    expect(friendlyError(new Error('expired_on_receive'))).toMatch(/hết hạn/);
    expect(friendlyError({ message: 'new row violates row-level security policy for table "x"' })).toMatch(/không có quyền/);
  });
});

describe('quyền trên kho (để ẩn/hiện nút)', () => {
  const ctx = { is_admin: false, member_id: 'me' } as never;
  it('kho chung: ghi nhận', () => expect(cabinetLevel({ id: 'c', kind: 'shared', owner_member_id: null } as never, ctx, [])).toBe('log'));
  it('kho riêng của mình: quản lý', () => expect(cabinetLevel({ id: 'c', kind: 'personal', owner_member_id: 'me' } as never, ctx, [])).toBe('manage'));
  it('kho riêng người khác, không được cấp: không có quyền', () => expect(cabinetLevel({ id: 'c', kind: 'personal', owner_member_id: 'x' } as never, ctx, [])).toBe('none'));
  it('được cấp xem trên chủ kho', () => expect(cabinetLevel({ id: 'c', kind: 'personal', owner_member_id: 'x' } as never, ctx,
    [{ grantee_member_id: 'me', subject_member_id: 'x', cabinet_id: null, level: 'view' } as never])).toBe('view'));
});
