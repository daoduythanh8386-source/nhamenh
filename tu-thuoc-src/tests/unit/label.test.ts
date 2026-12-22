import { describe, expect, it } from 'vitest';
import { parseDate, parseLabel, type Line } from '../../src/lib/label';

const L = (rows: [string, number?][]): Line[] => rows.map(([text, height = 20]) => ({ text, height, conf: 85 }));

describe('đọc ngày trên vỏ thuốc', () => {
  it('dd/mm/yyyy, dd-mm-yy, dd.mm.yyyy', () => {
    expect(parseDate('15/08/2028')).toEqual({ iso: '2028-08-15', monthOnly: false });
    expect(parseDate('15-08-28')).toEqual({ iso: '2028-08-15', monthOnly: false });
    expect(parseDate('15.08.2028')).toEqual({ iso: '2028-08-15', monthOnly: false });
    expect(parseDate('2028-08-15')).toEqual({ iso: '2028-08-15', monthOnly: false });
  });
  it('chỉ có tháng/năm: lấy ngày cuối tháng', () => {
    expect(parseDate('02/2028')).toEqual({ iso: '2028-02-29', monthOnly: true });
    expect(parseDate('12/28')).toEqual({ iso: '2028-12-31', monthOnly: true });
    expect(parseDate('MAR 2027')).toEqual({ iso: '2027-03-31', monthOnly: true });
  });
  it('sửa nhầm chữ O thành số 0', () => { expect(parseDate('1O/2O28')).toEqual({ iso: '2028-10-31', monthOnly: true }); });
  it('ngày không hợp lệ thì bỏ qua', () => { expect(parseDate('35/13/2028')).toBeNull(); expect(parseDate('không có ngày')).toBeNull(); });
});

describe('tách thông tin vỏ hộp', () => {
  it('hộp thuốc Việt Nam điển hình', () => {
    const f = parseLabel(L([
      ['Rx Thuốc bán theo đơn', 14],
      ['HAPACOL', 60],
      ['650', 40],
      ['Thành phần: Paracetamol 650 mg', 18],
      ['Tá dược vừa đủ 1 viên', 14],
      ['Hộp 10 vỉ x 10 viên nén', 16],
      ['SĐK: VD-21032-14', 14],
      ['Số lô SX: 230415', 14],
      ['NSX: 15/04/2026', 14],
      ['HD: 15/04/2029', 14],
      ['Bảo quản: Nơi khô, nhiệt độ dưới 30°C', 14],
      ['Sản xuất tại: Công ty Cổ phần Dược Hậu Giang - 288 Bis Nguyễn Văn Cừ', 12],
    ]));
    expect(f.name?.value).toBe('HAPACOL');
    expect(f.active_ingredient?.value).toBe('Paracetamol');
    expect(f.strength?.value).toBe('650 mg');
    expect(f.dosage_form?.value).toBe('viên nén');
    expect(f.base_unit?.value).toBe('viên');
    expect(f.registration?.value).toBe('VD-21032-14');
    expect(f.lot_no?.value).toBe('230415');
    expect(f.mfg_date?.value).toBe('2026-04-15');
    expect(f.expiry_date?.value).toBe('2029-04-15');
    expect(f.expiry_date?.note).toBeUndefined();
    expect(f.manufacturer?.value).toBe('Công ty Cổ phần Dược Hậu Giang');
    expect(f.storage?.value).toMatch(/^Nơi khô/);
  });
  it('vỏ tiếng Anh, hạn chỉ có tháng/năm', () => {
    const f = parseLabel(L([
      ['Amoxicillin Capsules BP 500mg', 48],
      ['Each capsule contains: Amoxicillin trihydrate eq. to Amoxicillin 500 mg', 14],
      ['Batch No.: AMX2304B', 12],
      ['Mfg. Date: 03/2026', 12],
      ['Exp. Date: 02/2029', 12],
      ['Manufactured by: XYZ Pharmaceuticals Ltd., India', 12],
      ['Reg. No: VN-20123-16', 12],
    ]));
    expect(f.name?.value).toBe('Amoxicillin Capsules BP 500mg');
    expect(f.strength?.value).toBe('500 mg');
    expect(f.dosage_form?.value).toBe('viên nang');
    expect(f.lot_no?.value).toBe('AMX2304B');
    expect(f.expiry_date?.value).toBe('2029-02-28');
    expect(f.expiry_date?.note).toMatch(/ngày cuối tháng/);
    expect(f.registration?.value).toBe('VN-20123-16');
    expect(f.manufacturer?.value).toMatch(/^XYZ Pharmaceuticals Ltd/);
  });
  it('siro: đơn vị ml, hàm lượng theo thể tích', () => {
    const f = parseLabel(L([
      ['Siro ho trẻ em', 16],
      ['ATUSSIN', 50],
      ['Mỗi 5 ml chứa: Dextromethorphan HBr 5 mg/5 ml', 14],
      ['Lô SX 0123  HSD 12/2027', 12],
    ]));
    expect(f.name?.value).toBe('ATUSSIN');
    expect(f.dosage_form?.value).toBe('siro');
    expect(f.base_unit?.value).toBe('ml');
    expect(f.strength?.value).toBe('5 mg/5 ml');
    expect(f.lot_no?.value).toBe('0123');
    expect(f.expiry_date?.value).toBe('2027-12-31');
  });
  it('không đoán bừa khi không có thông tin', () => {
    const f = parseLabel(L([['xx', 10], ['12345', 30]]));
    expect(f).toEqual({});
  });
});

describe('chữ đọc thật từ ảnh (Tesseract)', () => {
  it('số lô dính liền hoặc đọc nhầm "Số lô" thành "S616"; dòng tá dược không phải tên thuốc', () => {
    const rows: [string, number, number][] = [["Rx Thuốc bán theo đơn",39,94],["CEFADROXIL 500",138,93],["Hộp 10 vi x 10 viên nang cứng",65,96],["Thành phần: Cefadroxil 500 mg",48,94],["Tá dược vừa đủ 1 viên",44,96],["SĐK: VD-25412-16",39,71],["S616 SX: 240815 NSX:15/08/2026 HD. 15/08/2029",56,70]];
    const f = parseLabel(rows.map(([text, height, conf]) => ({ text, height, conf })));
    expect(f.name?.value).toBe('CEFADROXIL 500');
    expect(f.lot_no?.value).toBe('240815');
    expect(f.expiry_date?.value).toBe('2029-08-15');
    const g = parseLabel([{ text: 'SốlôSX:240815 NSX: 15/08/2026', height: 20, conf: 80 }]);
    expect(g.lot_no?.value).toBe('240815');
  });
});

describe('nhãn tiếng Anh', () => {
  it('đọc Batch/Mfg/Exp tháng-năm, dạng bao phim, bảo quản không lẫn nhà sản xuất', () => {
    const rows: [string, number, number][] = [["PANADOL",63,92],["Paracetamol 500 mg — 12 film-coated tablets",39,93],["Each tablet contains: Paracetamol 500 mg",37,93],["Reg. No.: VN-21765-19",28,92],["Batch No.: A23B07 Mfg: 03/2025  Exp: 02/2028",44,92],["Store below 30°C. Manufactured by: GSK Australia",49,94]];
    const f = parseLabel(rows.map(([text, height, conf]) => ({ text, height, conf })));
    expect(f.name?.value).toBe('PANADOL');
    expect(f.lot_no?.value).toBe('A23B07');
    expect(f.expiry_date?.value).toBe('2028-02-29');
    expect(f.mfg_date?.value).toBe('2025-03-31');
    expect(f.registration?.value).toBe('VN-21765-19');
    expect(f.storage?.value).toBe('below 30°C');
    expect(f.manufacturer?.value).toBe('GSK Australia');
  });
});
