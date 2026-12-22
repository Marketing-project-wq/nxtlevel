import http from 'node:http';
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { CATEGORIES, createNews } from './news.js';

const PUBLIC = fileURLToPath(new URL('../public/', import.meta.url));
const FILES = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/admin': ['admin.html', 'text/html; charset=utf-8'],
  '/admin.js': ['admin.js', 'text/javascript; charset=utf-8'],
  '/logo.png': ['logo.png', 'image/png'],
};
const LIMITS = { name: 120, company: 160, phone: 30, program: 60, format: 60, participants: 20, month: 60, goal: 3000 };
const SESSION_MS = 12 * 36e5;
const sha = s => createHash('sha256').update(s).digest();

// Allows `max` hits per key within `ms`.
function limiter(max, ms) {
  const hits = new Map();
  return key => {
    const now = Date.now();
    if (hits.size > 5000) for (const [k, v] of hits) if (v.at(-1) < now - ms) hits.delete(k);
    const recent = (hits.get(key) ?? []).filter(t => t > now - ms);
    if (recent.length >= max) return false;
    recent.push(now); hits.set(key, recent);
    return true;
  };
}

export function createApp(env = process.env, deps = {}) {
  const dir = env.DATA_DIR || env.DEPLOOY_VOLUME_MOUNT_PATH || 'data';
  mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(join(dir, 'site.db'));
  db.exec(`PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS briefs(id INTEGER PRIMARY KEY, created INTEGER, lang TEXT, name TEXT, company TEXT, phone TEXT, program TEXT, format TEXT, participants TEXT, month TEXT, goal TEXT, done INTEGER DEFAULT 0);
    CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT);`);
  db.prepare('INSERT OR IGNORE INTO settings VALUES(?,?)').run('secret', randomBytes(32).toString('hex'));
  const secret = db.prepare("SELECT value FROM settings WHERE key='secret'").get().value;
  const news = createNews(db, env, deps);

  // ADMIN_USERS="name:password,other:password"
  const users = new Map((env.ADMIN_USERS || '').split(',').map(u => u.trim()).filter(u => u.indexOf(':') > 0).map(u => [u.slice(0, u.indexOf(':')), u.slice(u.indexOf(':') + 1)]));
  const sign = (user, exp) => createHmac('sha256', secret).update(`${user}|${exp}|${users.get(user)}`).digest('base64url');
  const same = (a, b) => timingSafeEqual(sha(a), sha(b));
  const session = req => {
    const raw = /(?:^|;\s*)nl_admin=([^;]+)/.exec(req.headers.cookie ?? '')?.[1];
    if (!raw) return null;
    const [u, exp, mac] = raw.split('.');
    const user = Buffer.from(u ?? '', 'base64url').toString();
    return users.has(user) && +exp > Date.now() && mac && same(mac, sign(user, exp)) ? user : null;
  };
  const cookie = (req, value, age) => `nl_admin=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : ''}`;

  const briefLimit = limiter(6, 10 * 60e3), loginIp = limiter(10, 15 * 60e3), loginUser = limiter(40, 15 * 60e3);
  const ip = req => (req.headers['x-forwarded-for'] ?? '').split(',').at(-1).trim() || req.socket.remoteAddress;

  const files = Object.fromEntries(Object.entries(FILES).map(([path, [name, type]]) => {
    const body = readFileSync(join(PUBLIC, name));
    return [path, { type, body, gz: type.startsWith('image') ? null : gzipSync(body), etag: `"${sha(body).toString('hex').slice(0, 20)}"` }];
  }));

  const send = (res, status, data, headers = {}) => {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
    res.end(JSON.stringify(data));
  };
  async function readJson(req) {
    if (!/^application\/json\b/.test(req.headers['content-type'] ?? '')) throw Object.assign(new Error('JSON expected'), { status: 415 });
    let size = 0; const chunks = [];
    for await (const c of req) { if ((size += c.length) > 20000) throw Object.assign(new Error('Too large'), { status: 413 }); chunks.push(c); }
    let data; try { data = JSON.parse(Buffer.concat(chunks)); } catch { /* handled below */ }
    if (!data || typeof data !== 'object') throw Object.assign(new Error('Invalid JSON'), { status: 400 });
    return data;
  }

  async function handle(req, res) {
    const url = new URL(req.url, 'http://x'), path = url.pathname.replace(/(.)\/$/, '$1'), route = `${req.method} ${path}`;
    const host = req.headers.host ?? '';
    if (host.startsWith('www.nextlevelearning.com')) { res.writeHead(301, { Location: `https://nextlevelearning.com${path.replace(/^\/+/, '/')}${url.search}` }); return res.end(); }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('X-Frame-Options', 'DENY');

    const file = Object.hasOwn(files, path) ? files[path] : null;
    if (file && (req.method === 'GET' || req.method === 'HEAD')) {
      const head = { 'Content-Type': file.type, ETag: file.etag, Vary: 'Accept-Encoding', 'Cache-Control': path === '/logo.png' ? 'public, max-age=86400' : 'no-cache' };
      if (path.startsWith('/admin')) {
        head['X-Robots-Tag'] = 'noindex';
        head['Content-Security-Policy'] = "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'";
      }
      if (req.headers['if-none-match'] === file.etag) { res.writeHead(304, head); return res.end(); }
      const gz = file.gz && /\bgzip\b/.test(req.headers['accept-encoding'] ?? '');
      if (gz) head['Content-Encoding'] = 'gzip';
      const body = gz ? file.gz : file.body;
      res.writeHead(200, { ...head, 'Content-Length': body.length });
      return res.end(req.method === 'HEAD' ? undefined : body);
    }
    if (route === 'GET /health') return send(res, 200, { ok: true });
    if (route === 'GET /api/news') return send(res, 200, news.list(), { 'Cache-Control': 'public, max-age=30' });

    if (route === 'POST /api/briefs') {
      const d = await readJson(req);
      if (d.website) return send(res, 201, { ok: true }); // honeypot field, filled only by bots
      const b = {};
      for (const [k, max] of Object.entries(LIMITS)) b[k] = String(d[k] ?? '').trim().slice(0, max);
      if (!b.name || !b.company) return send(res, 400, { error: 'Name and company are required' });
      if (!briefLimit(ip(req))) return send(res, 429, { error: 'Too many briefs, try again later' });
      db.prepare('INSERT INTO briefs(created,lang,name,company,phone,program,format,participants,month,goal) VALUES(?,?,?,?,?,?,?,?,?,?)')
        .run(Date.now(), d.lang === 'id' ? 'id' : 'en', b.name, b.company, b.phone, b.program, b.format, b.participants, b.month, b.goal);
      return send(res, 201, { ok: true });
    }

    if (route === 'POST /api/admin/login') {
      const d = await readJson(req), user = String(d.username ?? ''), pass = String(d.password ?? '');
      if (!users.size) return send(res, 503, { error: 'ADMIN_USERS belum diisi di Variables Deplooy.' });
      if (!loginIp(ip(req)) || !loginUser(user)) return send(res, 429, { error: 'Terlalu banyak percobaan. Coba lagi 15 menit lagi.' });
      const good = same(pass, users.get(user) ?? randomBytes(16).toString('hex'));
      if (!good) return send(res, 401, { error: 'Username atau password salah.' });
      const exp = Date.now() + SESSION_MS;
      return send(res, 200, { user }, { 'Set-Cookie': cookie(req, `${Buffer.from(user).toString('base64url')}.${exp}.${sign(user, exp)}`, SESSION_MS / 1000) });
    }

    if (path.startsWith('/api/admin/')) {
      const user = session(req);
      if (!user) return send(res, 401, { error: 'Silakan masuk.' });
      if (route === 'POST /api/admin/logout') return send(res, 200, { ok: true }, { 'Set-Cookie': cookie(req, '', 0) });
      if (route === 'GET /api/admin/data') {
        return send(res, 200, {
          user, persistent: !!(env.DATA_DIR || env.DEPLOOY_VOLUME_MOUNT_PATH),
          briefs: db.prepare('SELECT * FROM briefs ORDER BY id DESC').all(),
          news: { enabled: news.enabled, auto: news.autoOn(), categories: CATEGORIES, last: news.lastRun(), articles: news.all() },
        });
      }
      if (route === 'POST /api/admin/brief') {
        const d = await readJson(req);
        const { changes } = db.prepare('UPDATE briefs SET done=? WHERE id=?').run(d.done ? 1 : 0, Number(d.id) || 0);
        return send(res, changes ? 200 : 404, { ok: !!changes });
      }
      if (route === 'POST /api/admin/article') {
        const out = news.save(await readJson(req));
        return send(res, out.error ? 400 : 200, out);
      }
      if (route === 'POST /api/admin/article-delete') {
        const n = news.remove(Number((await readJson(req)).id) || 0);
        return send(res, n ? 200 : 404, n ? { ok: true } : { error: 'Artikel tidak ditemukan.' });
      }
      if (route === 'POST /api/admin/news-auto') { news.setAuto((await readJson(req)).on === true); return send(res, 200, { ok: true }); }
      if (route === 'POST /api/admin/news-run') { await readJson(req); return send(res, 200, await news.run('manual')); }
    }
    send(res, 404, { error: 'Not found' });
  }

  const server = http.createServer((req, res) => {
    handle(req, res).catch(e => {
      if (!e.status) console.error(e);
      if (!res.headersSent) send(res, e.status ?? 500, { error: e.status ? e.message : 'Server error' }); else res.end();
    });
  });
  return { server, news, db };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { server, news, db } = createApp();
  const port = Number(process.env.PORT) || 8080;
  server.listen(port, '0.0.0.0', () => console.log(`listening on ${port}`));
  news.start();
  process.on('SIGTERM', () => { server.close(() => { db.close(); process.exit(0); }); server.closeIdleConnections(); setTimeout(() => process.exit(0), 5000).unref(); });
}
