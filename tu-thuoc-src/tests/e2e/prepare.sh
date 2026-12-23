#!/bin/bash
# Dựng trang thử ở /tmp/e2e-site: app Nhà Tôi (bản trong repo) + Tủ thuốc build trỏ tới máy chủ giả lập.
# KHÔNG ghi vào thư mục tu-thuoc/ thật của repo.
set -e
cd "$(dirname "$0")/../.."
SITE=/tmp/e2e-site
rm -rf $SITE && mkdir -p $SITE
(cd .. && cp -r index.html 404.html sw.js manifest.webmanifest assets icons $SITE/)
VITE_SUPABASE_URL=http://localhost:54321 VITE_SUPABASE_ANON_KEY=anon-dev npx vite build --outDir $SITE/tu-thuoc --emptyOutDir >/dev/null
sed -i "s/__BUILD__/e2e$(date +%s)/" $SITE/tu-thuoc/sw.js
VITE_SUPABASE_URL=http://localhost:54321 VITE_SUPABASE_ANON_KEY=anon-dev node scripts/noi-ai.mjs $SITE
echo "Đã dựng $SITE"
