// Đổi mã lỗi từ máy chủ sang câu tiếng Việt dễ hiểu. Mã không biết thì hiện nguyên văn để dễ báo lỗi.
const MESSAGES: Record<string, string> = {
  forbidden: 'Bạn không có quyền làm việc này.',
  not_authenticated: 'Bạn cần đăng nhập lại.',
  no_family: 'Tài khoản chưa thuộc gia đình nào.',
  invalid_email: 'Email không hợp lệ.',
  invalid_role: 'Vai trò không hợp lệ.',
  already_in_a_family: 'Email này đã thuộc một gia đình khác.',
  expired_on_receive: 'Thuốc đã hết hạn, không nhập vào kho.',
  only_expired_stock: 'Chỉ còn thuốc đã hết hạn, không được dùng.',
  insufficient_stock: 'Không đủ thuốc trong kho.',
  invalid_qty: 'Số lượng không hợp lệ.',
  unknown_unit: 'Đơn vị chưa được khai báo quy đổi cho thuốc này.',
  reason_required: 'Cần ghi lý do.',
  household_mismatch: 'Thuốc và kho không cùng gia đình.',
  user_not_in_family: 'Tài khoản này không thuộc gia đình.',
  family_member_not_found: 'Không tìm thấy hồ sơ gia phả.',
  display_name_required: 'Cần nhập tên.',
  invalid_alert_times: 'Giờ cảnh báo không hợp lệ (1 đến 6 mốc).',
  same_cabinet: 'Kho nhận phải khác kho hiện tại.',
  invalid_date: 'Ngày không hợp lệ.',
  last_admin: 'Gia đình cần ít nhất một quản trị viên.',
  qty_not_multiple_of_step: 'Số lượng phải là bội số của bước nhỏ nhất.',
  dose_source_required: 'Cần chọn nguồn của liều (đơn thuốc, nhãn thuốc hoặc lời dặn của bác sĩ).',
  slots_required: 'Cần ít nhất một giờ dùng.',
  invalid_slot: 'Mỗi giờ dùng cần tên và giờ.',
  invalid_dates: 'Ngày kết thúc phải sau ngày bắt đầu.',
  copied_from_mismatch: 'Đợt gốc không thuộc người này hoặc thuốc này.',
  copied_from_required: 'Thiếu đợt gốc để dùng lại.',
  forbidden_cabinet: 'Bạn không có quyền lấy thuốc từ kho này.',
  forbidden_patient: 'Bạn không có quyền ghi nhận cho người này.',
  regimen_not_active: 'Đợt này đã kết thúc hoặc đã huỷ.',
  dose_cancelled: 'Lần uống này đã huỷ vì đợt đã kết thúc.',
  dose_in_future: 'Chưa đến ngày của lần uống này, chưa ghi được.',
  conflict_already_recorded: 'Lần uống này đã được người khác ghi nhận trước. Không trừ kho thêm.',
  invalid_range: 'Khoảng ngày không hợp lệ.',
  not_found: 'Không tìm thấy dữ liệu (có thể đã bị xoá).',
  assignee_no_account: 'Người được giao cần có tài khoản để nhận việc.',
  duplicate_primary_task: 'Liều này đã giao cho người khác rồi.',
  dose_not_pending: 'Liều này đã được ghi nhận, không giao được nữa.',
  invalid_transition: 'Không đổi được trạng thái việc này (có thể đã được người khác xử lý).',
  task_not_active: 'Cần bấm "Nhận việc" trước khi xác nhận đã cho uống.',
  task_mismatch: 'Việc này không khớp với liều thuốc.',
  new_assignee_required: 'Chọn người nhận việc mới.',
  invalid_subscription: 'Trình duyệt này trả về thông tin đăng ký thông báo không hợp lệ hoặc dùng dịch vụ thông báo không được hỗ trợ. Hãy dùng Chrome, Safari, Firefox hoặc Edge.',
  no_device: 'Máy này chưa bật thông báo.',
  too_many_requests: 'Đợi 1 phút rồi thử lại.',
  invalid_backup: 'Tệp sao lưu không đúng hoặc đã bị sửa. Không có gì được ghi.',
  restore_target_not_empty: 'Chỉ khôi phục bản của gia đình khác vào một gia đình mới chưa có thuốc nào.',
  db_blocked: 'Tủ thuốc đang mở ở thẻ khác bằng bản cũ. Hãy đóng thẻ đó rồi tải lại.',
  'Invalid login credentials': 'Sai email hoặc mật khẩu.',
  'User already registered': 'Email này đã có tài khoản. Hãy đăng nhập.',
  'Failed to fetch': 'Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.',
};

export function friendlyError(e: unknown): string {
  const raw = e instanceof Error ? e.message : typeof e === 'object' && e && 'message' in e ? String((e as { message: unknown }).message) : String(e);
  for (const [code, msg] of Object.entries(MESSAGES)) {
    if (raw === code || raw.startsWith(code + ':') || raw.includes(code)) return msg;
  }
  if (/duplicate key/.test(raw)) return 'Dữ liệu bị trùng.';
  if (/Bucket not found/i.test(raw)) return 'Kho ảnh chưa được bật trên máy chủ. Cần chạy bản cập nhật ảnh trên Supabase.';
  if (/exceeded the maximum allowed size|Payload too large/i.test(raw)) return 'Ảnh quá lớn (tối đa 10 MB).';
  if (/mime type .* is not supported/i.test(raw)) return 'Chỉ nhận ảnh JPEG, PNG hoặc WebP.';
  if (/row-level security|permission denied/.test(raw)) return MESSAGES.forbidden;
  return raw || 'Có lỗi xảy ra.';
}

export function unwrap<T>(r: { data: T | null; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message);
  return r.data as T;
}
