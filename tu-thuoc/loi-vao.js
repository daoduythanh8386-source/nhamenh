/* Lối vào Tủ thuốc từ app Nhà Tôi: một nút nổi nhỏ ở góc phải, phía trên thanh điều hướng.
   File này độc lập với bản build của Nhà Tôi; lỗi ở đây không ảnh hưởng app cũ.
   Gỡ: xoá dòng <script src="./tu-thuoc/loi-vao.js"> trong index.html và 404.html. */
(function () {
  try {
    if (location.pathname.indexOf('/tu-thuoc') === 0 || document.getElementById('tu-thuoc-loi-vao')) return;
    var a = document.createElement('a');
    a.id = 'tu-thuoc-loi-vao';
    a.href = '/tu-thuoc/';
    a.setAttribute('aria-label', 'Mở Tủ thuốc gia đình');
    a.innerHTML = '<span aria-hidden="true" style="font-size:18px;line-height:1">💊</span><span>Tủ thuốc</span>';
    a.style.cssText = [
      'position:fixed', 'right:14px', 'bottom:calc(78px + env(safe-area-inset-bottom))', 'z-index:45',
      'display:flex', 'align-items:center', 'gap:6px', 'padding:10px 14px', 'border-radius:999px',
      'background:#059669', 'color:#fff', 'font:600 14px/1 "Be Vietnam Pro","Segoe UI",Roboto,Arial,sans-serif',
      'text-decoration:none', 'box-shadow:0 4px 14px rgba(5,150,105,.35)', '-webkit-tap-highlight-color:transparent'
    ].join(';');
    var add = function () { if (document.body && !document.getElementById('tu-thuoc-loi-vao')) document.body.appendChild(a); };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', add); else add();
  } catch (e) { /* không làm gì: app Nhà Tôi vẫn chạy bình thường */ }
})();
