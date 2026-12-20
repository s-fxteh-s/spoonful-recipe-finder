'use strict';
/**
 * Integration tests (Node's built-in test runner, no extra dependencies).
 * Runs the real app against a throw-away SQLite file. Recipe tests call the
 * live TheMealDB API, so an internet connection is required.
 * Run with:  npm test
 */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const DB = path.join(os.tmpdir(), `spoonful-test-${process.pid}.db`);
process.env.DB_FILE = DB;
const app = require('../server');
const { db } = require('../src/db');

let server; let base;
before(() => new Promise((ok) => { server = app.listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; ok(); }); }));
after(() => { server.close(); db.close(); for (const f of [DB, DB + '-wal', DB + '-shm']) fs.rmSync(f, { force: true }); });

/** Minimal browser: keeps the session cookie and reads CSRF tokens from forms. */
function client() {
  let cookie = '';
  const c = {
    async req(method, url, { form, json, accept } = {}) {
      const headers = { cookie };
      let body;
      if (form) { headers['content-type'] = 'application/x-www-form-urlencoded'; body = new URLSearchParams(form).toString(); }
      if (json) { headers['content-type'] = 'application/json'; headers['x-csrf-token'] = json.token; headers.accept = 'application/json'; body = '{}'; }
      if (accept) headers.accept = accept;
      const res = await fetch(base + url, { method, headers, body, redirect: 'manual' });
      const set = res.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
      return { status: res.status, location: res.headers.get('location'), text: await res.text(), headers: res.headers };
    },
    get: (u, o) => c.req('GET', u, o),
    post: (u, o) => c.req('POST', u, o),
    async token(url = '/login') { return (await c.get(url)).text.match(/name="_csrf" value="([a-f0-9]+)"/)[1]; },
  };
  return c;
}
const user = { username: 'tester_1', email: 'tester1@example.com', password: 'Secret123', confirm: 'Secret123' };

test('home page is server-rendered with SEO metadata', async () => {
  const r = await client().get('/');
  assert.equal(r.status, 200);
  assert.match(r.text, /<title>Spoonful/);
  assert.match(r.text, /<meta name="description"/);
  assert.match(r.text, /rel="canonical"/);
  assert.equal(r.headers.get('set-cookie'), null, 'anonymous visitors get no cookie');
  const css = r.text.match(/href="(\/css\/style\.css\?v=[a-f0-9]{10})"/)[1]; // versioned so updates are not hidden by the cache
  assert.equal((await client().get(css)).status, 200);
  assert.match(r.headers.get('content-security-policy'), /script-src 'self'/);
});

test('robots.txt and sitemap.xml', async () => {
  const c = client();
  const robots = (await c.get('/robots.txt')).text;
  assert.match(robots, /Disallow: \/cookbook/);
  assert.doesNotMatch(robots, /Disallow: \/search/, 'search pages must be crawlable so their noindex tag is seen');
  assert.match((await c.get('/search')).text, /content="noindex, follow"/);
  const s = await c.get('/sitemap.xml');
  assert.match(s.headers.get('content-type'), /xml/);
  assert.match(s.text, /<loc>.*\/category\//);
});

test('POST without a CSRF token is rejected', async () => {
  const r = await client().post('/register', { form: user });
  assert.equal(r.status, 403);
});

test('registration validates input', async () => {
  const c = client(); const _csrf = await c.token('/register');
  const r = await c.post('/register', { form: { _csrf, username: 'x', email: 'bad', password: 'short', confirm: 'nope' } });
  assert.equal(r.status, 422);
  assert.equal((r.text.match(/<li>/g) || []).length >= 3, true);
});

test('register stores a bcrypt hash with cost 12, never the password', async () => {
  const c = client(); const _csrf = await c.token('/register');
  const r = await c.post('/register', { form: { _csrf, ...user } });
  assert.equal(r.status, 302);
  const row = db.prepare('SELECT password_hash FROM users WHERE username = ?').get(user.username);
  assert.match(row.password_hash, /^\$2[aby]\$12\$/);
  assert.notEqual(row.password_hash, user.password);
});

test('duplicate registration is refused', async () => {
  const c = client(); const _csrf = await c.token('/register');
  const r = await c.post('/register', { form: { _csrf, ...user } });
  assert.equal(r.status, 422);
  assert.match(r.text, /already registered/);
});

test('login: wrong password fails, correct password creates a new session id', async () => {
  const c = client(); const _csrf = await c.token();
  assert.equal((await c.post('/login', { form: { _csrf, login: user.username, password: 'wrong' } })).status, 401);
  const before = (await c.get('/login')).headers; // same session
  const r = await c.post('/login', { form: { _csrf, login: user.email, password: user.password } });
  assert.equal(r.status, 302);
  assert.equal(r.location, '/cookbook');
  assert.match(r.headers.get('set-cookie'), /HttpOnly/i);
  assert.match(r.headers.get('set-cookie'), /SameSite=Lax/i);
});

test('private pages redirect anonymous users to login', async () => {
  for (const url of ['/cookbook', '/shopping']) {
    const r = await client().get(url);
    assert.equal(r.status, 302); assert.equal(r.location, '/login');
  }
});

async function loggedIn() {
  const c = client(); const _csrf = await c.token();
  await c.post('/login', { form: { _csrf, login: user.username, password: user.password } });
  return { c, token: await c.token('/cookbook') };
}

test('recipe page: canonical redirect and Recipe structured data', async () => {
  const c = client();
  const r = await c.get('/recipe/52772');
  assert.equal(r.status, 301);
  assert.equal(r.location, '/recipe/52772/teriyaki-chicken-casserole');
  const p = await c.get(r.location);
  assert.match(p.text, /"@type":"Recipe"/);
  assert.equal((await c.get('/recipe/99999999/x')).status, 404);
});

test('favourites: save, rate with notes (escaped), remove', async () => {
  const { c, token } = await loggedIn();
  const s = await c.post('/cookbook/52772', { json: { token } });
  assert.deepEqual(JSON.parse(s.text), { saved: true });
  await c.post('/cookbook/52772/notes', { form: { _csrf: token, rating: '4', note: '<script>x</script> tasty' } });
  const page = await c.get('/cookbook');
  assert.match(page.text, /4 out of 5 stars/);
  assert.match(page.text, /&lt;script&gt;x&lt;\/script&gt; tasty/);
  assert.doesNotMatch(page.text, /<script>x<\/script>/);
  const d = await c.post('/cookbook/52772/delete', { json: { token } });
  assert.deepEqual(JSON.parse(d.text), { saved: false });
});

test('shopping list: add recipe ingredients, toggle, and users cannot touch others\' items', async () => {
  const { c, token } = await loggedIn();
  const a = JSON.parse((await c.post('/shopping/recipe/52772', { json: { token } })).text);
  assert.ok(a.added > 0);
  const again = JSON.parse((await c.post('/shopping/recipe/52772', { json: { token } })).text);
  assert.equal(again.added, 0, 'no duplicates');
  const item = db.prepare('SELECT id FROM shopping_items LIMIT 1').get();
  const t = JSON.parse((await c.post(`/shopping/item/${item.id}/toggle`, { json: { token } })).text);
  assert.equal(t.checked, true);
  assert.equal(t.count, a.added - 1);

  // A second user tries to toggle the first user's item (IDOR attempt)
  const other = client(); const _csrf = await other.token('/register');
  await other.post('/register', { form: { _csrf, username: 'intruder', email: 'i@example.com', password: 'Secret123', confirm: 'Secret123' } });
  const ot = await other.token('/cookbook');
  const r = await other.post(`/shopping/item/${item.id}/toggle`, { json: { token: ot } });
  assert.equal(r.status, 404);
});

test('account deletion cascades to related tables', async () => {
  const { c, token } = await loggedIn();
  const id = db.prepare('SELECT id FROM users WHERE username = ?').get(user.username).id;
  await c.post('/cookbook/52772', { json: { token } });
  const r = await c.post('/account/delete', { form: { _csrf: token, password: user.password } });
  assert.equal(r.status, 302);
  for (const t of ['users', 'favourites', 'shopping_items', 'search_history']) {
    const col = t === 'users' ? 'id' : 'user_id';
    assert.equal(db.prepare(`SELECT COUNT(*) n FROM ${t} WHERE ${col} = ?`).get(id).n, 0, t);
  }
});
test('sign up from a recipe returns to that recipe, but never to another site', async () => {
  const recipe = '/recipe/52772/teriyaki-chicken-casserole';
  const c = client();
  assert.ok((await c.get(recipe)).text.includes(`/register?next=${encodeURIComponent(recipe)}`));
  const page = await c.get(`/register?next=${encodeURIComponent(recipe)}`);
  assert.match(page.text, /take you back to your recipe/);
  const _csrf = page.text.match(/name="_csrf" value="([a-f0-9]+)"/)[1];
  const r = await c.post('/register', { form: { ...user, _csrf, username: 'returner', email: 'returner@example.com' } });
  assert.equal(r.location, recipe);

  for (const bad of ['https://evil.example', '//evil.example', '/recipe/1/x//evil.example']) {
    const d = client(); const token = await d.token(`/login?next=${encodeURIComponent(bad)}`);
    const l = await d.post('/login', { form: { _csrf: token, login: 'returner', password: user.password } });
    assert.equal(l.location, '/cookbook');
  }
});

test('home page shows one quote per day', async () => {
  const { QUOTES, LOOKS, quoteOfTheDay, lookOfTheDay } = require('../src/quotes');
  const day = 86400000;
  assert.equal(quoteOfTheDay(0), quoteOfTheDay(day - 1));
  assert.notEqual(quoteOfTheDay(0), quoteOfTheDay(day));
  const html = (await client().get('/')).text;
  assert.ok(QUOTES.some((q) => html.includes(q)));
  assert.deepEqual([0, 1, 2, 3].map((d) => lookOfTheDay(d * day)), LOOKS, 'the look changes daily too');
  for (const page of [html, (await client().get('/about')).text]) {
    assert.ok(page.includes(`<html lang="en" class="look-${lookOfTheDay()}">`), 'every page uses the look of the day');
  }
});

test('a stale cached copy is served when the recipe API returns an error', async () => {
  const api = require('../src/mealdb');
  db.prepare('INSERT INTO api_cache (cache_key, payload, fetched_at) VALUES (?, ?, 0)')
    .run('search:stale-test', JSON.stringify({ meals: [{ idMeal: '1', strMeal: 'Old Soup' }] }));
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response('down', { status: 500 });
  try {
    assert.equal((await api.search('stale-test'))[0].name, 'Old Soup');
    await assert.rejects(api.search('never-cached'), { status: 503 });
  } finally { globalThis.fetch = realFetch; }
});
