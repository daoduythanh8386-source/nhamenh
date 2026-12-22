/* Service worker của Tủ thuốc. Phạm vi: /tu-thuoc/ (không đụng tới service worker của app Nhà Tôi ở "/").
   - Trang: lấy mạng trước, mất mạng thì dùng bản đã lưu của CHÍNH Tủ thuốc.
   - Tệp tĩnh trong /tu-thuoc/: dùng bản lưu, đồng thời cập nhật nền.
   - Không lưu dữ liệu từ máy chủ khác (Supabase): dữ liệu offline do app tự lưu trong IndexedDB. */
const CACHE = 'tu-thuoc-__BUILD__';
// Bộ đọc chữ vỏ thuốc (~16 MB) chỉ tải khi dùng lần đầu, lưu riêng để không phải tải lại mỗi lần app cập nhật.
// Đổi tên này khi thay phiên bản tesseract hoặc dữ liệu ngôn ngữ.
const OCR_CACHE = 'tu-thuoc-ocr-v7';
const SHELL = ['./', './index.html', './manifest.webmanifest', './icons/icon-192.png', './icons/favicon-32.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).catch(() => undefined));
  self.skipWaiting();
});
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((ks) => Promise.all(ks.filter((k) => k.startsWith('tu-thuoc-') && k !== CACHE && k !== OCR_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  const scope = new URL(self.registration.scope).pathname;
  if (!url.pathname.startsWith(scope)) return;
  if (url.pathname.startsWith(scope + 'ocr/')) {
    e.respondWith(
      caches.open(OCR_CACHE).then((c) => c.match(req).then((hit) => hit || fetch(req).then((res) => {
        if (res.ok) e.waitUntil(c.put(req, res.clone()));
        return res;
      }))),
    );
    return;
  }
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req)
        .then((res) => { if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put('./', copy)); } return res; })
        .catch(() => caches.match('./', { cacheName: CACHE }).then((r) => r || caches.match('./index.html', { cacheName: CACHE }))),
    );
    return;
  }
  e.respondWith(
    caches.match(req, { cacheName: CACHE }).then((hit) => {
      const net = fetch(req).then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
        return res;
      });
      return hit || net;
    }),
  );
});

// ---------- Thông báo đẩy (đợt C) ----------
// Máy chủ gửi {title, body, url, tag}. Chỉ hiển thị, không ghi nhận gì: người dùng phải mở app và bấm xác nhận.
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data ? e.data.text() : '' }; }
  const title = d.title || 'Tủ thuốc gia đình';
  e.waitUntil(self.registration.showNotification(title, {
    body: d.body || '', tag: d.tag, data: { url: d.url || './' },
    icon: './icons/icon-192.png', badge: './icons/icon-96.png', lang: 'vi',
  }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const target = new URL((e.notification.data && e.notification.data.url) || './', self.location.origin).href;
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of all) {
      if (c.url.startsWith(self.registration.scope)) { await c.focus(); if ('navigate' in c) await c.navigate(target); return; }
    }
    await self.clients.openWindow(target);
  })());
});
