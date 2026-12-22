import { Page, SecTitle } from '../components/ui';

// Hướng dẫn cài đặt và dùng hằng ngày. Chỉ nói những gì app làm được thật.
export default function Guide() {
  return (
    <Page title="Hướng dẫn" back="cai-dat">
      <div className="card guide">
        <SecTitle icon="download">Cài lên màn hình chính</SecTitle>
        <h3>Android (Chrome)</h3>
        <ol>
          <li>Mở Tủ thuốc bằng Chrome, đăng nhập.</li>
          <li>Bấm ⋮ ở góc trên bên phải, chọn <b>Thêm vào màn hình chính</b> (hoặc <b>Cài đặt ứng dụng</b>).</li>
          <li>Mở Tủ thuốc từ biểu tượng mới trên màn hình chính.</li>
        </ol>
        <h3>iPhone, iPad (Safari, iOS 16.4 trở lên)</h3>
        <ol>
          <li>Mở Tủ thuốc bằng <b>Safari</b> (không dùng Chrome hay Zalo trên iPhone).</li>
          <li>Bấm nút Chia sẻ (ô vuông có mũi tên lên), chọn <b>Thêm vào MH chính</b>.</li>
          <li>Mở Tủ thuốc từ biểu tượng trên màn hình chính. iPhone chỉ nhận thông báo khi mở theo cách này.</li>
        </ol>
        <h3>Máy tính (Chrome, Edge)</h3>
        <ol><li>Bấm biểu tượng cài đặt ở cuối thanh địa chỉ, hoặc dùng Tủ thuốc ngay trong trình duyệt.</li></ol>
      </div>

      <div className="card guide">
        <SecTitle icon="bell">Bật thông báo</SecTitle>
        <ol>
          <li>Vào <b>Khác</b> → <b>Bật thông báo</b>, cho phép khi trình duyệt hỏi.</li>
          <li>Bấm <b>Gửi thông báo thử</b>. Thông báo đến trong vòng 5 phút.</li>
          <li>Mỗi máy (điện thoại, máy tính) cần bật riêng.</li>
        </ol>
        <p className="muted small">Thông báo gồm: đến giờ uống thuốc, việc được giao, việc quá giờ, thuốc sắp hết (vào các giờ đã đặt) và thuốc sắp hết hạn.
          Một số điện thoại Android tiết kiệm pin có thể làm thông báo đến chậm: hãy cho phép Chrome chạy nền trong cài đặt pin.
          Thông báo chỉ để nhắc. App không bao giờ tự đánh dấu đã uống.</p>
      </div>

      <div className="card guide">
        <SecTitle icon="check">Bắt đầu cho gia đình</SecTitle>
        <ol>
          <li><b>Thuốc</b> → Thêm: tên, đơn vị nhỏ nhất (viên, gói, ml), liều nhỏ nhất (ví dụ nửa viên), quy đổi hộp/vỉ.</li>
          <li><b>Kho</b> → Nhập kho: chọn thuốc, kho, hạn dùng, số lượng, giá (nếu muốn theo dõi chi tiêu).</li>
          <li><b>Người nhà</b>: thêm hồ sơ (kể cả ông bà, trẻ nhỏ không có tài khoản), mời người có tài khoản bằng email.</li>
          <li>Trong hồ sơ một người → <b>Đợt dùng thuốc</b>: nhập theo đơn bác sĩ đã kê (app không kê đơn).</li>
          <li><b>Lịch uống</b>: mỗi lần uống, bấm xác nhận. Lúc đó app mới ghi nhận và trừ kho, lô gần hết hạn được dùng trước.</li>
        </ol>
      </div>

      <div className="card guide">
        <SecTitle icon="alert" tone="amber">Khi mất mạng</SecTitle>
        <ul>
          <li>Vẫn xem được dữ liệu đã mở trước đó trên máy này.</li>
          <li>Ghi nhận liều vẫn làm được: lưu trên máy và tự gửi khi có mạng, không bị trừ kho hai lần.</li>
          <li>Thêm thuốc, nhập kho, đổi cài đặt cần có mạng.</li>
        </ul>
      </div>

      <div className="card guide">
        <SecTitle icon="shield" tone="blue">Giữ dữ liệu an toàn</SecTitle>
        <ul>
          <li>Quản trị viên vào <b>Khác</b> → <b>Sao lưu và khôi phục</b>, tải bản sao lưu mỗi tuần và cất ở nơi khác.</li>
          <li>Không chia sẻ mật khẩu. Mỗi người nhà dùng tài khoản riêng để biết ai đã cho uống.</li>
          <li>Đăng xuất trên máy dùng chung: dữ liệu lưu trên máy đó sẽ được xoá.</li>
        </ul>
      </div>
    </Page>
  );
}
