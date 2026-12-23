/* Cho màn Trợ lý AI của app Nhà Tôi dùng chung phiên đăng nhập với Tủ thuốc (cùng tên miền).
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
  window.NhaToiAI = {
    signedIn: function () { var s = read(); return !!(s && s.access_token); },
    headers: async function () { var t = await token(); return t ? { Authorization: 'Bearer ' + t } : {}; },
  };
})();
