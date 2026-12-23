// Chép bộ đọc chữ (Tesseract, chạy ngay trên máy người dùng) vào public/ocr để tự phục vụ từ /tu-thuoc/ocr/,
// không tải từ CDN bên ngoài và không gửi ảnh đi đâu. Chạy lại sau khi nâng cấp tesseract.js.
import fs from 'node:fs';
const out = 'public/ocr';
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(`${out}/lang`, { recursive: true });
const cp = (a, b) => fs.copyFileSync(a, `${out}/${b}`);
cp('node_modules/tesseract.js/dist/worker.min.js', 'worker.min.js');
for (const v of ['tesseract-core-lstm.wasm.js', 'tesseract-core-simd-lstm.wasm.js', 'tesseract-core-relaxedsimd-lstm.wasm.js']) cp(`node_modules/tesseract.js-core/${v}`, v);
cp('node_modules/@tesseract.js-data/vie/4.0.0_best_int/vie.traineddata.gz', 'lang/vie.traineddata.gz');
cp('node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz', 'lang/eng.traineddata.gz');
console.log('Đã chép bộ đọc chữ vào', out);
