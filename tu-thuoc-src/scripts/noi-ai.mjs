// Nối màn Trợ lý AI trong bản build của app Nhà Tôi (kho không có mã nguồn gốc của app này).
// Thay đúng vài đoạn cố định, ghi ra tệp có tên băm mới, cập nhật index.html và 404.html.
// Đoạn nào không tìm thấy đúng một lần thì dừng, không ghi gì. Chạy lại nhiều lần vẫn được.
// Dùng: VITE_SUPABASE_URL=... VITE_SUPABASE_ANON_KEY=... node scripts/noi-ai.mjs [thư mục trang, mặc định ..]
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const esc = (s) => s.replace(/[\u007f-\uffff]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0'));
export const PATCHES = [
  ['gửi token đăng nhập', /function R2\(\)\{let t=\{\};.*?return e&&\(t\["x-family-code"\]=e\),t\}/s,
    'async function R2(){return window.NhaToiAI?await window.NhaToiAI.headers():{}}'],
  ['chờ token', '"Content-Type":"application/json",...R2()}', '"Content-Type":"application/json",...await R2()}'],
  ['báo lỗi chưa đăng nhập', /if\(l\.status===401\)throw new Error\("(?:[^"\\]|\\.)*"\)/,
    esc('if(l.status===401)throw new Error("Bạn cần đăng nhập để hỏi trợ lý AI: mở Tủ thuốc, đăng nhập, rồi quay lại đây.")')],
  ['quyền Tủ thuốc mặc định tắt', 'aiPermissions:{members:!0,tasks:!0,calendar:!0,education:!0,finance:!1}',
    'aiPermissions:{members:!0,tasks:!0,calendar:!0,education:!0,finance:!1,medicine:!1}'],
  ['gửi quyền Tủ thuốc', 'n={today:e,family:t.family.name};if(a.members&&', 'n={today:e,family:t.family.name};if(a.medicine&&(n.medicine=!0),a.members&&'],
  ['ô bật quyền Tủ thuốc', /(\{key:"finance",label:"(?:[^"\\]|\\.)*"\})\]/,
    `$1,{key:"medicine",label:"${esc('Tủ thuốc (tồn kho, hạn dùng, lịch uống hôm nay)')}"}]`],
  ['khung trạng thái', /children:a\?\(0,V\.jsxs\)\(V\.Fragment,\{children:\[.*?\]\}\):(?=\(0,V\.jsx\)\(V\.Fragment)/s,
    esc('children:a?(0,V.jsxs)("p",{children:[(0,V.jsx)("strong",{children:"Trợ lý AI đã kết nối."})," Khi bạn hỏi, câu hỏi và các nhóm dữ liệu bạn cho phép ở cuối trang được gửi tới dịch vụ AI. Trợ lý chỉ trả lời, không sửa gì trong app, và không tư vấn liều thuốc.",window.NhaToiAI?.signedIn()?null:(0,V.jsx)("a",{className:"block mt-2 font-bold underline",href:"/tu-thuoc/",children:"Đăng nhập ở Tủ thuốc để bắt đầu hỏi"})]}):')],
  ['câu gợi ý về thuốc', /("H\\u00F4m nay gia \\u0111\\u00ECnh c\\u1EA7n l\\u00E0m g\\u00EC\?"|"H\\xF4m nay gia \\u0111\\xECnh c\\u1EA7n l\\xE0m g\\xEC\?")\]/,
    `$1,"${esc('Thuốc nào trong tủ sắp hết hạn?')}","${esc('Hôm nay còn ai chưa uống thuốc?')}"]`],
];

export function patchBundle(src, endpoint) {
  let out = src;
  for (const [name, find, put] of PATCHES) {
    const done = put.replace(/^\$1/, '');
    if (out.includes(done)) continue;
    const n = typeof find === 'string' ? out.split(find).length - 1 : [...out.matchAll(new RegExp(find.source, find.flags + 'g'))].length;
    if (n !== 1) throw new Error(`Bản build đã đổi: đoạn "${name}" có ${n} chỗ khớp, cần đúng 1.`);
    out = out.replace(find, typeof find === 'string' ? () => put : (_m, g1) => put.replace(/^\$1/, () => g1));
  }
  if (!/VITE_AI_ENDPOINT:"[^"]*"/.test(out)) throw new Error('Không thấy VITE_AI_ENDPOINT trong bản build.');
  return out.replace(/VITE_AI_ENDPOINT:"[^"]*"/, () => `VITE_AI_ENDPOINT:${JSON.stringify(endpoint)}`);
}

export function patchHtml(html, oldName, newName, url, key) {
  const tag = `<script src="./tu-thuoc/tro-ly-ai.js" data-url="${url}" data-key="${key}"></script>`;
  const clean = html.replace(/<script src="\.\/tu-thuoc\/tro-ly-ai\.js"[^>]*><\/script>/, '');
  const mod = `<script type="module" src="./assets/${oldName}"></script>`;
  if (!clean.includes(mod)) throw new Error('Không thấy thẻ script của app trong trang.');
  return clean.replace(mod, () => `${tag}<script type="module" src="./assets/${newName}"></script>`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const site = path.resolve(process.argv[2] ?? fileURLToPath(new URL('../..', import.meta.url)));
  const url = process.env.VITE_SUPABASE_URL, key = process.env.VITE_SUPABASE_ANON_KEY;
  if (!url || !key) throw new Error('Cần VITE_SUPABASE_URL và VITE_SUPABASE_ANON_KEY (khoá công khai).');
  const pages = ['index.html', '404.html'].map((f) => path.join(site, f));
  const html = pages.map((f) => readFileSync(f, 'utf8'));
  const oldName = /src="\.\/assets\/(app-[0-9a-f]+\.js)"/.exec(html[0])?.[1];
  if (!oldName) throw new Error('Không thấy tệp app-*.js trong index.html.');
  const js = patchBundle(readFileSync(path.join(site, 'assets', oldName), 'utf8'), `${url}/functions/v1/tro-ly-ai`);
  const newName = `app-${createHash('sha256').update(js).digest('hex').slice(0, 10)}.js`;
  const next = html.map((h) => patchHtml(h, oldName, newName, url, key));
  writeFileSync(path.join(site, 'assets', newName), js);
  pages.forEach((f, i) => writeFileSync(f, next[i]));
  console.log(`Đã nối trợ lý AI: ${oldName} -> ${newName}`);
}
