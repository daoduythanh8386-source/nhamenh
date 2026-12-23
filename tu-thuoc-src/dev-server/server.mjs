// MÁY CHỦ GIẢ LẬP SUPABASE – CHỈ DÙNG KHI PHÁT TRIỂN VÀ KIỂM THỬ TRÊN MÁY.
// Không triển khai file này. Trên thật, app nói chuyện với Supabase (GoTrue + PostgREST).
// Giả lập đúng phần app dùng: đăng ký/đăng nhập/lấy user/đăng xuất/gia hạn phiên,
// GET/POST/PATCH/DELETE bảng với bộ lọc eq/neq/lt/lte/gt/gte/is/in, order, limit,
// và POST rpc/<hàm>. Mỗi yêu cầu chạy trong 1 giao dịch với role authenticated/anon
// và request.jwt.claim.sub = id người dùng, nên RLS và quyền được kiểm tra thật.
import http from 'node:http';
import crypto from 'node:crypto';
import pg from 'pg';
import fs from 'node:fs';
import pathMod from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { handle } from '../supabase/functions/tro-ly-ai/core.ts';

const PORT = Number(process.env.PORT || 54321);
const SECRET = process.env.JWT_SECRET || 'chi-dung-khi-phat-trien';
const pool = new pg.Pool({
  host: process.env.PGHOST || '/tmp/pg',
  port: Number(process.env.PGPORT || 54329),
  user: 'postgres',
  database: process.env.PGDATABASE || 'tuthuoc_dev',
});
const IDENT = /^[a-z_][a-z0-9_]*$/;
const b64u = (b) => Buffer.from(b).toString('base64url');

function sign(payload) {
  const h = b64u(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const p = b64u(JSON.stringify(payload));
  const s = crypto.createHmac('sha256', SECRET).update(`${h}.${p}`).digest('base64url');
  return `${h}.${p}.${s}`;
}
function verify(token) {
  const [h, p, s] = String(token || '').split('.');
  if (!s) return null;
  const good = crypto.createHmac('sha256', SECRET).update(`${h}.${p}`).digest('base64url');
  if (good.length !== s.length || !crypto.timingSafeEqual(Buffer.from(good), Buffer.from(s))) return null;
  const claims = JSON.parse(Buffer.from(p, 'base64url').toString());
  if (claims.exp && claims.exp < Date.now() / 1000) return null;
  return claims;
}

const refreshTokens = new Map();
function session(user) {
  const now = Math.floor(Date.now() / 1000);
  const expires_in = Number(process.env.TOKEN_TTL || 3600);
  const access_token = sign({ sub: user.id, email: user.email, role: 'authenticated', aud: 'authenticated', iat: now, exp: now + expires_in });
  const refresh_token = crypto.randomBytes(24).toString('hex');
  refreshTokens.set(refresh_token, user);
  return {
    access_token, token_type: 'bearer', expires_in, expires_at: now + expires_in, refresh_token,
    user: { id: user.id, aud: 'authenticated', role: 'authenticated', email: user.email,
      app_metadata: { provider: 'email' }, user_metadata: {}, created_at: new Date().toISOString() },
  };
}

function send(res, status, body, extra = {}) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': '*',
    'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
    'Access-Control-Expose-Headers': 'Content-Range',
    ...extra,
  });
  res.end(body === undefined ? '' : JSON.stringify(body));
}
const pgError = (e) => ({ code: e.code || 'P0001', message: e.message, details: e.detail ?? null, hint: e.hint ?? null });

async function readBody(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const t = Buffer.concat(chunks).toString();
  return t ? JSON.parse(t) : undefined;
}

async function withRole(claims, fn) {
  const c = await pool.connect();
  try {
    await c.query('begin');
    await c.query(`set local role ${claims ? 'authenticated' : 'anon'}`);
    await c.query("select set_config('request.jwt.claim.sub', $1, true)", [claims?.sub ?? '']);
    const r = await fn(c);
    await c.query('commit');
    return r;
  } catch (e) {
    await c.query('rollback').catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}

// ---------- Auth (giống GoTrue) ----------
async function auth(req, res, path, url) {
  const body = req.method === 'POST' ? (await readBody(req)) ?? {} : {};
  if (path === 'signup' || (path === 'token' && url.searchParams.get('grant_type') === 'password')) {
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    if (!email || password.length < 6) return send(res, 400, { code: 'weak_password', msg: 'Mật khẩu tối thiểu 6 ký tự', error_description: 'Mật khẩu tối thiểu 6 ký tự' });
    const c = await pool.connect();
    try {
      if (path === 'signup') {
        const ex = await c.query('select 1 from auth.users where lower(email) = $1', [email]);
        if (ex.rowCount) return send(res, 422, { code: 'user_already_exists', msg: 'User already registered' });
        const id = crypto.randomUUID();
        await c.query('begin');
        await c.query('insert into auth.users (id, email) values ($1, $2)', [id, email]);
        await c.query("insert into auth_dev.passwords values ($1, crypt($2, gen_salt('bf')))", [id, password]);
        await c.query('commit');
        return send(res, 200, session({ id, email }));
      }
      const r = await c.query('select u.id, u.email from auth.users u join auth_dev.passwords p on p.user_id = u.id where lower(u.email) = $1 and p.hash = crypt($2, p.hash)', [email, password]);
      if (!r.rowCount) return send(res, 400, { error: 'invalid_grant', code: 'invalid_credentials', error_description: 'Invalid login credentials', msg: 'Invalid login credentials' });
      return send(res, 200, session(r.rows[0]));
    } catch (e) {
      await c.query('rollback').catch(() => {});
      return send(res, 500, { msg: e.message });
    } finally {
      c.release();
    }
  }
  if (path === 'token' && url.searchParams.get('grant_type') === 'refresh_token') {
    const user = refreshTokens.get(body.refresh_token);
    if (!user) return send(res, 400, { error: 'invalid_grant', error_description: 'Invalid Refresh Token' });
    refreshTokens.delete(body.refresh_token);
    return send(res, 200, session(user));
  }
  const claims = verify((req.headers.authorization || '').replace(/^Bearer /i, ''));
  if (path === 'user') {
    if (!claims) return send(res, 401, { msg: 'invalid JWT' });
    return send(res, 200, { id: claims.sub, aud: 'authenticated', role: 'authenticated', email: claims.email, app_metadata: { provider: 'email' }, user_metadata: {} });
  }
  if (path === 'logout') return send(res, 204);
  return send(res, 404, { msg: 'not found' });
}

// ---------- REST (giống PostgREST, phần app dùng) ----------
const OPS = { eq: '=', neq: '<>', lt: '<', lte: '<=', gt: '>', gte: '>=' };
function buildWhere(url, params) {
  const parts = [];
  for (const [k, v] of url.searchParams) {
    if (['select', 'order', 'limit', 'offset', 'on_conflict', 'columns'].includes(k)) continue;
    if (!IDENT.test(k)) throw Object.assign(new Error(`bad column ${k}`), { status: 400 });
    const m = /^(not\.)?(eq|neq|lt|lte|gt|gte|is|in)\.(.*)$/s.exec(v);
    if (!m) throw Object.assign(new Error(`bad filter ${k}=${v}`), { status: 400 });
    const [, not, op, raw] = m;
    let sql;
    if (op === 'is') {
      const val = { null: 'null', true: 'true', false: 'false' }[raw];
      if (!val) throw Object.assign(new Error('bad is'), { status: 400 });
      sql = `"${k}" is ${val}`;
    } else if (op === 'in') {
      const items = raw.replace(/^\(|\)$/g, '').split(',').map((s) => s.replace(/^"|"$/g, ''));
      params.push(items);
      sql = `"${k}"::text = any($${params.length}::text[])`;
    } else {
      params.push(raw);
      sql = `"${k}" ${OPS[op]} $${params.length}`;
    }
    parts.push(not ? `not (${sql})` : sql);
  }
  return parts.length ? ` where ${parts.join(' and ')}` : '';
}
function buildOrder(url) {
  const o = url.searchParams.get('order');
  if (!o) return '';
  return ' order by ' + o.split(',').map((p) => {
    const [col, dir, nulls] = p.split('.');
    if (!IDENT.test(col)) throw Object.assign(new Error('bad order'), { status: 400 });
    return `"${col}" ${dir === 'desc' ? 'desc' : 'asc'}${nulls === 'nullsfirst' ? ' nulls first' : nulls === 'nullslast' ? ' nulls last' : ''}`;
  }).join(', ');
}
function selectList(url) {
  const s = url.searchParams.get('select') || '*';
  if (s === '*') return '*';
  return s.split(',').map((c) => {
    if (!IDENT.test(c)) throw Object.assign(new Error(`select không hỗ trợ: ${c}`), { status: 400 });
    return `"${c}"`;
  }).join(', ');
}

async function rest(req, res, name, url) {
  const claims = verify((req.headers.authorization || '').replace(/^Bearer /i, ''));
  const schema = (req.method === 'GET' ? req.headers['accept-profile'] : req.headers['content-profile']) || 'public';
  if (!IDENT.test(schema)) return send(res, 400, { message: 'bad schema' });
  const prefer = String(req.headers.prefer || '');
  const single = String(req.headers.accept || '').includes('vnd.pgrst.object');
  const body = ['POST', 'PATCH'].includes(req.method) ? await readBody(req) : undefined;
  try {
    const rows = await withRole(claims, async (c) => {
      if (name.startsWith('rpc/')) {
        const fn = name.slice(4);
        if (!IDENT.test(fn)) throw Object.assign(new Error('bad fn'), { status: 400 });
        const meta = await c.query(
          `select p.proretset, t.typname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            join pg_type t on t.oid = p.prorettype where n.nspname = $1 and p.proname = $2 limit 1`, [schema, fn]);
        if (!meta.rowCount) throw Object.assign(new Error(`Không có hàm ${schema}.${fn}`), { status: 404, code: 'PGRST202' });
        const args = body || {};
        const params = [];
        // Như PostgREST: mảng JSON gửi vào tham số kiểu mảng (uuid[], text[]…) thành mảng Postgres; còn lại (jsonb) gửi dạng JSON.
        const arrArgs = new Set((await c.query(
          `select a.n from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace,
             unnest(p.proargnames, p.proargtypes::oid[]) a(n, t) join pg_type ty on ty.oid = a.t
           where ns.nspname = $1 and p.proname = $2 and ty.typcategory = 'A'`, [schema, fn])).rows.map((x) => x.n));
        const list = Object.entries(args).map(([k, v]) => {
          if (!IDENT.test(k)) throw Object.assign(new Error('bad arg'), { status: 400 });
          params.push(Array.isArray(v) && arrArgs.has(k) ? v : v !== null && typeof v === 'object' ? JSON.stringify(v) : v);
          return `"${k}" => $${params.length}`;
        }).join(', ');
        const call = `"${schema}"."${fn}"(${list})`;
        if (meta.rows[0].proretset) return { many: (await c.query(`select * from ${call}`, params)).rows };
        if (meta.rows[0].typname === 'void') { await c.query(`select ${call}`, params); return { scalar: null }; }
        return { scalar: (await c.query(`select ${call} as r`, params)).rows[0].r };
      }
      if (!IDENT.test(name)) throw Object.assign(new Error('bad table'), { status: 400 });
      const tbl = `"${schema}"."${name}"`;
      const params = [];
      if (req.method === 'GET') {
        const where = buildWhere(url, params);
        const lim = Number(url.searchParams.get('limit')) || 0;
        return { many: (await c.query(`select ${selectList(url)} from ${tbl}${where}${buildOrder(url)}${lim ? ` limit ${lim}` : ''}`, params)).rows };
      }
      if (req.method === 'POST') {
        const items = Array.isArray(body) ? body : [body];
        params.push(JSON.stringify(items));
        let sql = `insert into ${tbl} select * from json_populate_recordset(null::${tbl}, $1)`;
        // chỉ đưa vào các cột có trong dữ liệu gửi lên (để cột mặc định hoạt động)
        const cols = Object.keys(items[0] || {});
        if (cols.some((k) => !IDENT.test(k))) throw Object.assign(new Error('bad column'), { status: 400 });
        sql = `insert into ${tbl} (${cols.map((k) => `"${k}"`).join(', ')}) select ${cols.map((k) => `"${k}"`).join(', ')} from json_populate_recordset(null::${tbl}, $1)`;
        if (prefer.includes('resolution=merge-duplicates')) {
          const pk = (url.searchParams.get('on_conflict') || '').split(',').filter(Boolean);
          if (!pk.length || pk.some((k) => !IDENT.test(k))) throw Object.assign(new Error('cần on_conflict'), { status: 400 });
          const upd = cols.filter((k) => !pk.includes(k)).map((k) => `"${k}" = excluded."${k}"`).join(', ');
          sql += ` on conflict (${pk.map((k) => `"${k}"`).join(', ')}) do ${upd ? `update set ${upd}` : 'nothing'}`;
        }
        return { many: (await c.query(sql + ' returning *', params)).rows };
      }
      if (req.method === 'PATCH') {
        const cols = Object.keys(body || {});
        if (!cols.length || cols.some((k) => !IDENT.test(k))) throw Object.assign(new Error('bad patch'), { status: 400 });
        params.push(JSON.stringify(body));
        const set = cols.map((k) => `"${k}" = r."${k}"`).join(', ');
        const where = buildWhere(url, params);
        const w = where ? where.replace(' where ', ' and ') : '';
        return { many: (await c.query(`update ${tbl} t set ${set} from json_populate_record(null::${tbl}, $1) r where true${w.replace(/"([a-z_0-9]+)" /g, 't."$1" ')} returning t.*`, params)).rows };
      }
      if (req.method === 'DELETE') {
        const where = buildWhere(url, params);
        return { many: (await c.query(`delete from ${tbl}${where} returning *`, params)).rows };
      }
      throw Object.assign(new Error('method'), { status: 405 });
    });
    if ('scalar' in rows) return send(res, 200, rows.scalar);
    if (name.startsWith('rpc/')) return send(res, 200, rows.many);
    if (req.method !== 'GET' && !prefer.includes('return=representation')) return send(res, 201);
    if (single) {
      if (rows.many.length !== 1) return send(res, 406, { code: 'PGRST116', message: `Cần đúng 1 dòng, có ${rows.many.length}` });
      return send(res, 200, rows.many[0]);
    }
    return send(res, 200, rows.many, { 'Content-Range': `0-${Math.max(rows.many.length - 1, 0)}/*` });
  } catch (e) {
    const status = e.status || (e.code === '42501' ? (claims ? 403 : 401) : 400);
    return send(res, status, pgError(e));
  }
}


// ---------- Storage (giống Supabase Storage, phần app dùng: tải lên, đường dẫn có chữ ký, xoá) ----------
// Quyền kiểm tra bằng RLS thật trên bảng storage.objects; tệp lưu ở thư mục tạm trên máy.
const STORE = process.env.STORAGE_DIR || '/tmp/tu-thuoc-storage';
async function rawBody(req) { const ch = []; for await (const c of req) ch.push(c); return Buffer.concat(ch); }
const safePath = (b, n) => {
  const f = pathMod.resolve(STORE, b, n);
  if (!f.startsWith(pathMod.resolve(STORE) + pathMod.sep)) throw Object.assign(new Error('đường dẫn không hợp lệ'), { status: 400 });
  return f;
};
async function storage(req, res, path, url) {
  const claims = verify((req.headers.authorization || '').replace(/^Bearer /, ''));
  const stErr = (status, message) => send(res, status, { statusCode: String(status), error: message, message });
  try {
    let m;
    if (req.method === 'GET' && (m = path.match(/^object\/sign\/([^/]+)\/(.+)$/))) {
      const tok = verify(url.searchParams.get('token'));
      const name = decodeURIComponent(m[2]);
      if (!tok || tok.url !== `${m[1]}/${name}`) return stErr(400, 'InvalidSignature');
      const f = safePath(m[1], name);
      if (!fs.existsSync(f)) return stErr(404, 'not_found');
      res.writeHead(200, { 'Content-Type': tok.type || 'application/octet-stream', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'private, max-age=3600' });
      return fs.createReadStream(f).pipe(res);
    }
    if (!claims) return stErr(401, 'Unauthorized');
    if (req.method === 'POST' && (m = path.match(/^object\/sign\/([^/]+)\/(.+)$/))) {
      const b = m[1], name = decodeURIComponent(m[2]);
      const body = await readBody(req);
      const row = await withRole(claims, async (c) => (await c.query('select metadata from storage.objects where bucket_id = $1 and name = $2', [b, name])).rows[0]);
      if (!row) return stErr(400, 'Object not found');
      const now = Math.floor(Date.now() / 1000);
      const token = sign({ url: `${b}/${name}`, type: row.metadata?.mimetype, iat: now, exp: now + Number(body?.expiresIn || 60) });
      return send(res, 200, { signedURL: `/object/sign/${b}/${encodeURI(name)}?token=${token}` });
    }
    if (req.method === 'POST' && (m = path.match(/^object\/sign\/([^/]+)$/))) {
      const b = m[1]; const body = await readBody(req);
      const rows = await withRole(claims, async (c) => (await c.query('select name, metadata from storage.objects where bucket_id = $1 and name = any($2)', [b, body.paths])).rows);
      const now = Math.floor(Date.now() / 1000);
      return send(res, 200, body.paths.map((p) => {
        const r = rows.find((x) => x.name === p);
        if (!r) return { path: p, error: 'Either the object does not exist or you do not have access to it', signedURL: null };
        const token = sign({ url: `${b}/${p}`, type: r.metadata?.mimetype, iat: now, exp: now + Number(body.expiresIn || 60) });
        return { path: p, error: null, signedURL: `/object/sign/${b}/${encodeURI(p)}?token=${token}` };
      }));
    }
    if (req.method === 'POST' && (m = path.match(/^object\/([^/]+)\/(.+)$/))) {
      const b = m[1], name = decodeURIComponent(m[2]);
      let data = await rawBody(req);
      let type = String(req.headers['content-type'] || '').split(';')[0];
      // supabase-js gửi Blob/File dạng multipart/form-data (giống Supabase thật): lấy phần chứa tệp.
      const bm = String(req.headers['content-type'] || '').match(/boundary=(?:"([^"]+)"|([^;]+))/);
      if (type === 'multipart/form-data' && bm) {
        const sep = Buffer.from(`--${bm[1] || bm[2]}`);
        let pos = data.indexOf(sep), file = null;
        while (pos !== -1) {
          const next = data.indexOf(sep, pos + sep.length);
          if (next === -1) break;
          const part = data.subarray(pos + sep.length + 2, next - 2);
          const he = part.indexOf('\r\n\r\n');
          const head = part.subarray(0, he).toString();
          if (/filename=/.test(head) || /Content-Type:/i.test(head)) {
            file = { body: part.subarray(he + 4), type: (head.match(/Content-Type:\s*([^\r\n;]+)/i) || [])[1] };
          }
          pos = next;
        }
        if (!file) return stErr(400, 'missing file');
        data = file.body; type = file.type || 'application/octet-stream';
      }
      const bucket = (await pool.query('select * from storage.buckets where id = $1', [b])).rows[0];
      if (!bucket) return stErr(400, 'Bucket not found');
      if (bucket.file_size_limit && data.length > Number(bucket.file_size_limit)) return stErr(413, 'The object exceeded the maximum allowed size');
      if (bucket.allowed_mime_types && !bucket.allowed_mime_types.includes(type)) return stErr(415, `mime type ${type} is not supported`);
      const id = await withRole(claims, async (c) => (await c.query(
        'insert into storage.objects (bucket_id, name, owner_id, metadata) values ($1, $2, $3, $4) returning id',
        [b, name, claims.sub, { mimetype: type, size: data.length }])).rows[0].id).catch((e) => {
        if (e.code === '23505') throw Object.assign(new Error('The resource already exists'), { status: 409 });
        if (/row-level security/.test(e.message)) throw Object.assign(new Error('new row violates row-level security policy'), { status: 403 });
        throw e;
      });
      const f = safePath(b, name); fs.mkdirSync(pathMod.dirname(f), { recursive: true }); fs.writeFileSync(f, data);
      return send(res, 200, { Key: `${b}/${name}`, Id: id });
    }
    if (req.method === 'DELETE' && (m = path.match(/^object\/([^/]+)$/))) {
      const b = m[1]; const body = await readBody(req);
      const rows = await withRole(claims, async (c) => (await c.query('delete from storage.objects where bucket_id = $1 and name = any($2) returning name', [b, body.prefixes])).rows);
      for (const r of rows) { try { fs.unlinkSync(safePath(b, r.name)); } catch { /* đã xoá */ } }
      return send(res, 200, rows.map((r) => ({ name: r.name, bucket_id: b })));
    }
    return stErr(404, 'not found');
  } catch (e) {
    return stErr(e.status || 400, e.message);
  }
}

// ---------- Edge Function tro-ly-ai: chạy mã thật, chỉ thay dịch vụ AI bằng câu trả lời giả ----------
// Câu trả lời giả là phần DỮ LIỆU mà AI thật sẽ nhận, để kiểm thử thấy đúng những gì được gửi đi.
async function troLyAi(req, res) {
  const r = await handle(new Request(`http://localhost:${PORT}${req.url}`, {
    method: req.method, headers: { authorization: req.headers.authorization ?? '' }, body: req.method === 'POST' ? await rawBody(req) : undefined,
  }), {
    dailyLimit: Number(process.env.AI_DAILY_LIMIT || 5),
    ask: async (system) => `AI GIẢ: ${system.split('DỮ LIỆU (JSON):\n')[1]}`,
    userClient: (token) => createClient(`http://localhost:${PORT}`, 'anon-dev', { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: `Bearer ${token}` } } }),
  });
  return send(res, r.status, await r.json());
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') return send(res, 204);
  const url = new URL(req.url, `http://localhost:${PORT}`);
  try {
    if (url.pathname.startsWith('/auth/v1/')) return await auth(req, res, url.pathname.slice(9), url);
    if (url.pathname.startsWith('/rest/v1/')) return await rest(req, res, url.pathname.slice(9), url);
    if (url.pathname.startsWith('/storage/v1/')) return await storage(req, res, url.pathname.slice(12), url);
    if (url.pathname === '/functions/v1/tro-ly-ai') return await troLyAi(req, res);
    if (url.pathname === '/health') return send(res, 200, { ok: true });
    send(res, 404, { message: 'not found' });
  } catch (e) {
    send(res, 500, { message: e.message });
  }
});
server.listen(PORT, () => console.log(`Máy chủ giả lập Supabase: http://localhost:${PORT}`));
