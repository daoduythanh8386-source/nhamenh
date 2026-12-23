/* Cho màn Trợ lý AI của app Nhà Tôi dùng chung phiên đăng nhập với Tủ thuốc (cùng tên miền).
   Tra cứu Tủ thuốc ở đây đọc thẳng dữ liệu nhà bạn theo quyền của người xem, không gửi cho dịch vụ AI.
   Địa chỉ và khoá công khai của Supabase nằm ở data-url, data-key của thẻ script. Khoá AI không có ở đây. */
(function () {
  var KEY = 'tu-thuoc.auth', cfg = document.currentScript.dataset;
  function read() { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { return null; } }
  async function token() {
    var s = read();
    if (!s || !s.access_token) return null;
    if (s.expires_at * 1000 - Date.now() > 60000) return s.access_token;
    var r = await fetch(cfg.url + '/auth/v1/token?grant_type=refresh_token', {
      method: 'POST', headers: { apikey: cfg.key, 'Content-Type': 'application/json' }, body: JSON.stringify({ refresh_token: s.refresh_token }),
    });
    if (!r.ok) return null;
    var n = await r.json();
    if (!n.expires_at) n.expires_at = Math.floor(Date.now() / 1000) + n.expires_in;
    // Người dùng đăng xuất trong lúc chờ thì không ghi phiên trở lại.
    if (!read()) return null;
    localStorage.setItem(KEY, JSON.stringify(n));
    return n.access_token;
  }
  async function call(tok, path, args) {
    var r = await fetch(cfg.url + '/rest/v1/' + path, {
      method: args ? 'POST' : 'GET', body: args && JSON.stringify(args),
      headers: { apikey: cfg.key, Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json', 'Accept-Profile': 'medicine', 'Content-Profile': 'medicine' },
    });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.json();
  }
  var date = function (iso) { return iso.slice(0, 10).split('-').reverse().join('/'); };
  var num = function (x) { return Number(x).toLocaleString('vi-VN', { maximumFractionDigits: 2 }); };
  var STATUS = { taken: 'đã uống', given: 'đã cho uống', skipped: 'bỏ qua', adjusted: 'uống khác liều', awaiting_confirmation: 'chờ xác nhận' };
  var LOOKUP = {
    stock: async function (tok, h, today) {
      var d = await Promise.all([call(tok, 'medicines?select=id,name,base_unit&order=name'), call(tok, 'batch_stock?select=medicine_id,available,effective_expiry_date')]);
      var rows = d[0].map(function (m) {
        var n = d[1].filter(function (b) { return b.medicine_id === m.id && b.effective_expiry_date >= today; }).reduce(function (s, b) { return s + Number(b.available); }, 0);
        return { n: n, text: '• ' + m.name + ': ' + num(n) + ' ' + m.base_unit };
      }).filter(function (x) { return x.n > 0; });
      return rows.length ? 'Thuốc còn hạn trong các kho bạn được xem:\n' + rows.map(function (x) { return x.text; }).join('\n') : 'Chưa có thuốc nào còn hạn trong các kho bạn được xem.';
    },
    expiry: async function (tok, h) {
      var a = await call(tok, 'rpc/expiry_alerts', { p_household: h });
      return a.length ? a.map(function (x) { return '• ' + x.medicine_name + ' (' + x.cabinet_name + '): ' + (x.state === 'expired' ? 'ĐÃ HẾT HẠN ' : 'hết hạn ') + date(x.effective_expiry); }).join('\n')
        : 'Không có thuốc nào hết hạn hoặc sắp hết hạn.';
    },
    doses: async function (tok, h, today) {
      // Giống màn "Hôm nay" của Tủ thuốc: sinh lịch dự kiến trong ngày rồi đọc, không ghi nhận ai đã uống.
      await call(tok, 'rpc/ensure_dose_events', { p_household: h, p_from: today, p_to: today });
      var a = await call(tok, 'rpc/day_doses', { p_household: h, p_date: today });
      return a.length ? 'Lịch gia đình đã ghi cho hôm nay:\n' + a.map(function (x) {
        var t = new Date(x.scheduled_at).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' });
        return '• ' + t + ' ' + x.member_name + ': ' + x.medicine_name + ' ' + num(x.log_qty == null ? x.planned_qty : x.log_qty) + ' ' + x.base_unit + ' – ' + (STATUS[x.log_status || x.status] || 'chưa ghi nhận');
      }).join('\n') : 'Hôm nay không có lịch uống thuốc nào.';
    },
  };
  window.NhaToiAI = {
    medicine: async function (kind) {
      try {
        var tok = await token();
        if (!tok) return 'Bạn cần đăng nhập ở Tủ thuốc để xem mục này.';
        var c = await call(tok, 'rpc/my_context', {});
        if (!c.cabinet_enabled) return 'Gia đình chưa bật Tủ thuốc.';
        return await LOOKUP[kind](tok, c.family_id, new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10));
      } catch (e) { return 'Chưa đọc được Tủ thuốc. Bạn kiểm tra mạng rồi thử lại nhé.'; }
    },
    signedIn: function () { var s = read(); return !!(s && s.access_token); },
    headers: async function () { var t = await token(); return t ? { Authorization: 'Bearer ' + t } : {}; },
  };
})();
