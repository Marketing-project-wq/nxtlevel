import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createApp } from '../src/server.js';
import { parseFeed, parsePicks } from '../src/news.js';

const item = (n, title) => `<item><title><![CDATA[${title}]]></title><link>https://ex.com/${n}</link><description>&lt;p&gt;Text &amp;amp; more&lt;/p&gt;</description><pubDate>${new Date(Date.now() - n * 1000).toUTCString()}</pubDate></item>`;
const feed = `<rss><channel>${item(1, 'Skills A')}${item(2, 'Skills B')}<item><title>Bad</title><link>javascript:alert(1)</link><pubDate>${new Date().toUTCString()}</pubDate></item></channel></rss>`;
const pick = n => ({ n, category: 'Skills', title_en: 'E' + n, title_id: 'I' + n, summary_en: 's', summary_id: 's' });

async function start(t, env = {}, fetch) {
  const app = createApp({ DATA_DIR: mkdtempSync(join(tmpdir(), 'nl-')), ADMIN_USERS: 'ana:pw:1,budi:pw2', ...env }, { fetch, log() {} });
  await new Promise(r => app.server.listen(0, r));
  t.after(() => { app.server.close(); app.server.closeAllConnections(); app.db.close(); });
  const base = `http://localhost:${app.server.address().port}`;
  const post = (p, body, headers = {}) => globalThis.fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
  return { ...app, base, post };
}

test('brief is stored and visible only to a signed-in admin', async t => {
  const { base, post } = await start(t);
  assert.equal((await post('/api/briefs', { name: 'A', company: 'B', phone: '0812', goal: '<b>x' })).status, 201);
  assert.equal((await post('/api/briefs', { name: 'A' })).status, 400);
  assert.equal((await post('/api/briefs', { name: 'bot', company: 'B', website: 'x' })).status, 201);
  assert.equal((await fetch(base + '/api/admin/data')).status, 401);
  assert.equal((await post('/api/admin/login', { username: 'ana', password: 'pw' })).status, 401);
  assert.equal((await post('/api/admin/login', { username: 'nobody', password: 'undefined' })).status, 401);
  const login = await post('/api/admin/login', { username: 'ana', password: 'pw:1' });
  assert.equal(login.status, 200);
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const data = await (await fetch(base + '/api/admin/data', { headers: { cookie } })).json();
  assert.equal(data.briefs.length, 1);
  assert.equal(data.briefs[0].goal, '<b>x');
  const forged = cookie.replace(Buffer.from('ana').toString('base64url'), Buffer.from('budi').toString('base64url'));
  assert.equal((await fetch(base + '/api/admin/data', { headers: { cookie: forged } })).status, 401);
  assert.equal((await post('/api/admin/brief', { id: data.briefs[0].id, done: true }, { cookie })).status, 200);
});

test('login and briefs are rate limited; bad input is rejected', async t => {
  const { base, post } = await start(t);
  const codes = [];
  for (let i = 0; i < 11; i++) codes.push((await post('/api/admin/login', { username: 'ana', password: 'x' })).status);
  assert.equal(codes.at(-1), 429);
  for (let i = 0; i < 6; i++) await post('/api/briefs', { name: 'A', company: 'B' });
  assert.equal((await post('/api/briefs', { name: 'A', company: 'B' })).status, 429);
  assert.equal((await post('/api/briefs', { name: 'x'.repeat(30000) })).status, 413);
  assert.equal((await fetch(base + '/api/briefs', { method: 'POST', body: 'x' })).status, 415);
  for (const p of ['/../src/server.js', '/constructor', '/data/site.db']) assert.equal((await fetch(base + p)).status, 404);
  assert.equal((await fetch(base + '/')).status, 200);
});

test('admin is closed when ADMIN_USERS is not set', async t => {
  const { post } = await start(t, { ADMIN_USERS: '' });
  assert.equal((await post('/api/admin/login', { username: '', password: '' })).status, 503);
});

test('feeds and model output are validated', () => {
  const items = parseFeed(feed, 'Ex');
  assert.deepEqual(items.map(i => [i.title, i.text]), [['Skills A', 'Text & more'], ['Skills B', 'Text & more']]);
  const out = parsePicks('```json\n' + JSON.stringify([pick(2), pick(2), pick(9), { ...pick(1), category: 'X' }]) + '\n```', items);
  assert.deepEqual(out.map(o => o.url), ['https://ex.com/2']);
  assert.throws(() => parsePicks('sorry', items));
});

test('news run stores articles once and survives a broken feed', async t => {
  let calls = 0;
  const fake = async (url, o) => {
    if (url.endsWith('/chat/completions')) { calls++; assert.equal(o.headers.Authorization, 'Bearer k'); return Response.json({ choices: [{ message: { content: JSON.stringify([pick(1), pick(2)]) } }] }); }
    return url.includes('bad') ? new Response('', { status: 500 }) : new Response(feed);
  };
  const { news, base } = await start(t, { DEPLOOY_AI_KEY: 'k', NEWS_FEEDS: 'Ex|https://ok/,Bad|https://bad/' }, fake);
  const at = Date.parse('2026-12-23T00:05:00Z'); // 07:05 in Jakarta
  assert.equal(news.dueSlot(at), '2026-12-23 07:00');
  assert.equal(news.dueSlot(at - 36e5), null);
  const r = await news.run('2026-12-23 07:00');
  assert.ok(r.ok); assert.match(r.note, /Added 2 .*Bad: HTTP 500/);
  assert.equal(news.dueSlot(at), null);
  assert.equal(news.dueSlot(at + 5 * 36e5), '2026-12-23 12:00');
  await news.run('again');
  assert.equal(calls, 1);
  assert.equal((await (await fetch(base + '/api/news')).json()).filter(a => a.auto).length, 2);
});

test('failed runs retry later, three times at most', async t => {
  const { news } = await start(t, { DEPLOOY_AI_KEY: 'k', NEWS_FEEDS: 'Bad|https://bad/' }, async () => new Response('', { status: 500 }));
  const slot = news.dueSlot(Date.parse('2026-12-23T00:05:00Z')), soon = Date.now();
  for (let i = 0; i < 3; i++) assert.equal((await news.run(slot)).ok, false);
  assert.equal(news.dueSlot(Date.parse('2026-12-23T00:30:00Z')), null);
  assert.ok(soon);
});

test('admin can draft, schedule, publish, edit and delete articles', async t => {
  const { post, base, db } = await start(t);
  const cookie = (await post('/api/admin/login', { username: 'ana', password: 'pw:1' })).headers.get('set-cookie').split(';')[0];
  const save = async b => { const r = await post('/api/admin/article', { title_id: 'Judul', summary_id: 'Isi', category: 'Skills', ...b }, { cookie }); return [r.status, (await r.json()).error]; };
  const site = async () => (await (await fetch(base + '/api/news')).json()).map(a => a.url);
  const before = await site();
  assert.equal(before.length, 18);
  assert.equal((await post('/api/admin/article', {})).status, 401);
  assert.equal((await save({ url: 'javascript:alert(1)', action: 'publish' }))[0], 400);
  assert.equal((await save({ url: 'https://www.a.id/1', action: 'schedule', publish_at: Date.now() - 1 }))[0], 400);
  assert.equal((await save({ url: 'https://www.a.id/1', action: 'draft' }))[0], 200);
  assert.equal((await save({ url: 'https://www.a.id/1', action: 'draft' }))[0], 400); // same link twice
  assert.equal((await save({ url: 'https://a.id/2', action: 'schedule', publish_at: Date.now() + 6e4 }))[0], 200);
  assert.deepEqual(await site(), before);
  db.prepare('UPDATE articles SET publish_at=? WHERE url=?').run(Date.now() - 1, 'https://a.id/2'); // its time comes
  assert.equal((await site())[0], 'https://a.id/2');
  const row = () => db.prepare("SELECT * FROM articles WHERE url='https://www.a.id/1'").get();
  assert.equal(row().source, 'a.id');
  await save({ id: row().id, url: 'https://www.a.id/1', action: 'publish' });
  assert.equal((await site())[0], 'https://www.a.id/1');
  const at = row().publish_at;
  await save({ id: row().id, url: 'https://www.a.id/1', action: 'publish', title_id: 'Baru' });
  assert.deepEqual([row().publish_at, row().title_id], [at, 'Baru']);
  assert.equal((await post('/api/admin/article-delete', { id: row().id }, { cookie })).status, 200);
  assert.ok(!(await site()).includes('https://www.a.id/1'));
});

test('a database from the first release is upgraded', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'nl-'));
  const { DatabaseSync } = await import('node:sqlite');
  const old = new DatabaseSync(join(dir, 'site.db'));
  old.exec("CREATE TABLE articles(id INTEGER PRIMARY KEY, category TEXT, title_en TEXT, title_id TEXT, summary_en TEXT, summary_id TEXT, url TEXT UNIQUE, source TEXT, published INTEGER, created INTEGER, original TEXT, hidden INTEGER DEFAULT 0)");
  old.close();
  const first = createApp({ DATA_DIR: dir }); first.db.exec('DELETE FROM articles WHERE id>1'); first.db.close();
  const again = createApp({ DATA_DIR: dir });
  assert.equal(again.news.list().length, 1); // deleted articles do not come back
  assert.equal(again.news.autoOn(), false);
  again.db.close();
});
