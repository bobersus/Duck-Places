const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { once } = require('node:events');
const { createHandler } = require('../admin/handler.cjs');
const { createLogin } = require('../admin/login.cjs');

const origin = 'https://admin.duckplaces.com';
const site = 'https://duckplaces.com';
const owner = 'editor@example.test';
const original = {
  slug: 'first-post', title: 'First update', universeId: 123, date: '2026-11-02',
  cover: 'https://example.test/first.png', version: 'Update 1', body: '## First section\n\nNew games!'
};
const article = {
  ...original, slug: 'snow-day', title: 'Snow day', date: '2026-12-01',
  version: 'Update 2', relatedGameIds: [456], body: '❄️ Snow!\n\n## New reward\n\n**Снеговик**'
};

async function fixture(t, publish) {
  const inbox = [];
  const blobs = new Map();
  const store = {
    async read(key) { return structuredClone(blobs.get(key) ?? null); },
    async write(key, value, etag) {
      const current = blobs.get(key)?.etag ?? null;
      if (current !== etag) throw Object.assign(new Error('Conflict'), { status: 409 });
      blobs.set(key, { value: structuredClone(value), etag: (current ?? 0) + 1 });
    }
  };
  const auth = createLogin({
    owner, store, secret: 'test-only-key-for-in-memory-store',
    sendCode: async code => inbox.push(code)
  });
  const filename = 'b8145a6f-6dd8-4b79-9cce-462851db11de.png';
  const upload = {
    pathname: 'media/' + filename, url: origin + '/api/media/' + filename,
    presignedUrl: 'https://example.test/put'
  };
  const uploads = [];
  const media = {
    async uploadToken(body) { uploads.push(body); return upload; },
    async completeUpload(body, publisher) {
      assert.equal(body.pathname, upload.pathname);
      await publisher(filename, Buffer.from('image'));
      return { github: true, assetPath: '/assets/updates/' + filename, url: upload.url };
    },
    async serveMedia(req, res, name) {
      if (name !== filename) return res.writeHead(404).end();
      res.writeHead(200, { 'Content-Type': 'image/png' }).end('sample image');
    }
  };
  const handler = createHandler({
    auth, store, baseline: [structuredClone(original)], gameIds: new Set([123, 456]), media, publish
  });
  const server = http.createServer((req, res) => {
    req.headers.host = 'admin.duckplaces.com';
    return handler(req, res);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = 'http://127.0.0.1:' + server.address().port;

  async function send(path, { method = 'GET', body, token, from = origin } = {}) {
    const headers = { Origin: from };
    if (token) headers.Authorization = 'Bearer ' + token;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const response = await fetch(base + path, { method, headers, body: JSON.stringify(body), redirect: 'manual' });
    const text = await response.text();
    const data = text && response.headers.get('content-type')?.includes('application/json') ? JSON.parse(text) : text;
    return { status: response.status, headers: response.headers, data };
  }
  async function login() {
    const requested = await send('/api/login/request', { method: 'POST', body: { email: owner } });
    assert.equal(requested.status, 200);
    assert.deepEqual(Object.keys(requested.data), ['transaction']);
    assert.match(inbox[0], /^\d{6}$/);
    const body = { transaction: requested.data.transaction, code: inbox[0] };
    const verified = await send('/api/login/verify', { method: 'POST', body });
    assert.equal(verified.status, 200);
    assert.ok(verified.data.token);
    return verified.data.token;
  }
  return { send, login, store, inbox, uploads, upload };
}

test('hosted feed is public while editor reads, writes and upload grants require authentication', async t => {
  const { send, store, uploads } = await fixture(t);
  const feed = await send('/api/feed', { from: site });
  assert.equal(feed.status, 200);
  assert.equal(feed.headers.get('access-control-allow-origin'), '*');
  assert.deepEqual(feed.data, [original]);
  const privateFeed = await send('/api/posts');
  assert.equal(privateFeed.status, 401);
  assert.notEqual(privateFeed.headers.get('access-control-allow-origin'), '*');
  for (const [path, method] of [
    ['/api/posts', 'POST'], ['/api/posts/first-post', 'PUT'], ['/api/media', 'POST'],
    ['/api/media/complete', 'POST'], ['/api/logout', 'POST']
  ]) {
    assert.equal((await send(path, { method, body: article })).status, 401, path);
  }
  assert.deepEqual(uploads, []);
  assert.equal(await store.read('posts.json'), null);
});

test('the hosted editor reports email login, checks the write origin and revokes sessions on logout', async t => {
  const { send, login, inbox, store } = await fixture(t);
  const before = await send('/api/session');
  assert.equal(before.status, 200);
  assert.equal(before.data.method, 'email');
  assert.equal(before.data.authenticated, false);
  const blocked = await send('/api/login/request', { method: 'POST', from: site, body: { email: owner } });
  assert.equal(blocked.status, 403);
  assert.deepEqual(inbox, []);
  const token = await login();
  const active = await send('/api/session', { token });
  assert.equal(active.data.authenticated, true);
  assert.equal(active.data.directUpload, true);
  assert.equal(active.data.github, false);
  assert.equal((await send('/api/posts', { token })).status, 200);
  const rejected = await send('/api/posts', { method: 'POST', from: site, body: article, token });
  assert.equal(rejected.status, 403);
  assert.equal(await store.read('posts.json'), null);
  assert.equal((await send('/api/logout', { method: 'POST', token })).status, 200);
  assert.equal((await send('/api/session', { token })).data.authenticated, false);
  assert.equal((await send('/api/posts', { token })).status, 401);
});

test('only an authenticated same-origin completion can trigger GitHub publication', async t => {
  const published = [];
  const { send, login, upload, store } = await fixture(t, async filename => published.push(filename));
  const token = await login();
  assert.equal((await send('/api/session', { token })).data.github, true);
  const finish = (key, from = origin) => send('/api/media/complete', {
    method: 'POST', from, token: key, body: { pathname: upload.pathname }
  });
  assert.equal((await finish('fake')).status, 401);
  assert.equal((await finish(token, site)).status, 403);
  assert.deepEqual(published, []);
  const result = await finish(token);
  assert.equal(result.status, 201);
  assert.equal(result.data.github, true);
  assert.equal(result.data.url, upload.url);
  assert.deepEqual(published, [upload.pathname.slice(6)]);
  assert.equal(result.data.assetPath, '/assets/updates/' + published[0]);
  assert.equal(await store.read('posts.json'), null);
});

test('hosted creation and edits persist Markdown and game associations in both views', async t => {
  const { send, login, store } = await fixture(t);
  const token = await login();
  const create = () => send('/api/posts', { method: 'POST', body: article, token });
  const created = await create();
  assert.equal(created.status, 201);
  assert.deepEqual(created.data, article);
  assert.ok(await store.read('posts.json'));
  assert.equal((await create()).status, 409);
  const edit = body => send('/api/posts/' + article.slug, { method: 'PUT', body, token });
  assert.equal((await edit({ ...article, relatedGameIds: [999] })).status, 400);
  const revised = { ...article, title: 'Snow day returns', body: '## Revision\n\nMore snow!' };
  const updated = await edit(revised);
  assert.equal(updated.status, 200);
  assert.deepEqual(updated.data, revised);
  const posts = await send('/api/posts', { token });
  const feed = await send('/api/feed', { from: site });
  assert.deepEqual(feed.data, posts.data);
  assert.equal(posts.data.length, 2);
  assert.deepEqual(posts.data.find(item => item.slug === original.slug), original);
  assert.deepEqual(posts.data.find(item => item.slug === article.slug), revised);
});

test('only an authorized owner can request direct upload credentials, published media is readable', async t => {
  const { send, login, uploads, upload } = await fixture(t);
  const token = await login();
  const body = { contentType: 'image/png', size: 8192 };
  const grant = from => send('/api/media', { method: 'POST', from, token, body });
  assert.equal((await grant(site)).status, 403);
  assert.deepEqual(uploads, []);
  const result = await grant(origin);
  assert.ok([200, 201].includes(result.status));
  assert.deepEqual(result.data, upload);
  assert.deepEqual(uploads, [body]);
  const image = await send(new URL(result.data.url).pathname, { from: site });
  assert.equal(image.status, 200);
  assert.equal(image.headers.get('content-type'), 'image/png');
  assert.equal(image.data, 'sample image');
});
