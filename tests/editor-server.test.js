const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const { once } = require('node:events');
const { createEditorServer } = require('../scripts/editor-server.cjs');
const { createPreviewServer } = require('../scripts/preview.cjs');

const post = {
  slug: 'snow-day', title: 'Snow day', universeId: 123, date: '2026-12-01',
  cover: 'https://example.com/cover.jpg', version: 'Update 3', body: 'Hello! 🦆\n\n## Снег\n\n**Играем!**'
};

async function fixture(t, publish) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'duckplaces-editor-'));
  const file = path.join(root, 'updates.json');
  fs.writeFileSync(file, '[]');
  fs.mkdirSync(path.join(root, 'assets'));
  fs.writeFileSync(path.join(root, 'script.js'), 'const DUCK_PLACES_GAMES = [{universeId:123}];');
  fs.writeFileSync(path.join(root, 'assets/update-games.js'), `
    const DUCK_PLACES_UPDATE_GAMES = DUCK_PLACES_GAMES.concat([
      {universeId:456, name:'Extra game'}, {universeId:789, name:'Another game'}
    ]);
  `);
  fs.mkdirSync(path.join(root, 'scripts/editor'), { recursive: true });
  fs.writeFileSync(path.join(root, 'scripts/editor/index.html'), '<main>test</main>');
  const server = createEditorServer({ root, key: 'test-key', publish });
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    fs.rmSync(root, { recursive: true, force: true });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  const auth = { Authorization: 'Bearer test-key' };
  const list = () => fetch(origin + '/api/posts', { headers: auth });
  const save = (article, slug) => fetch(origin + '/api/posts' + (slug ? '/' + slug : ''), {
    method: slug ? 'PUT' : 'POST',
    headers: { ...auth, origin, 'Content-Type': 'application/json' },
    body: JSON.stringify(article)
  });
  const upload = (body, type) => fetch(origin + '/api/media', {
    method: 'POST', headers: { ...auth, origin, 'Content-Type': type }, body
  });
  return { root, file, origin, auth, list, save, upload };
}

test('editor serves a locked shell, rejects unauthorized API access and checks Host and Origin', async t => {
  const { origin, auth, list } = await fixture(t);
  const page = await fetch(origin);
  assert.equal(await page.text(), '<main>test</main>');
  assert.equal((await fetch(origin + '/assets/update-games.js')).status, 200);
  assert.match(page.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.equal(page.headers.get('cache-control'), 'no-store');
  assert.equal(page.headers.has('access-control-allow-origin'), false);
  assert.equal((await fetch(origin + '/api/posts')).status, 401);
  assert.equal((await fetch(origin + '/api/posts', { headers: { Authorization: 'Bearer fake-key' } })).status, 401);
  for (const route of ['/api/posts', '/api/media']) {
    assert.equal((await fetch(origin + route, { method: 'POST', headers: { origin } })).status, 401);
    for (const headers of [auth, { ...auth, origin: 'https://example.org' }]) {
      assert.equal((await fetch(origin + route, { method: 'POST', headers })).status, 403);
    }
  }
  const forged = http.get(origin + '/api/posts', { headers: { ...auth, Host: 'wrong.example.org' } });
  const [response] = await once(forged, 'response');
  response.resume();
  assert.equal(response.statusCode, 403);
  for (const route of ['/updates.json', '/.editor-private/config.json', '/scripts/editor/index.html', '/assets/updates/..%2f..%2fupdates.json', '/assets/updates/a.js']) {
    assert.equal((await fetch(origin + route)).status, 404);
  }
  assert.deepEqual(await (await list()).json(), []);
});

test('server persists Markdown, edits in place and preserves simultaneous new articles', async t => {
  const { file, save, list } = await fixture(t);
  const created = await save(post);
  assert.equal(created.status, 201);
  assert.deepEqual(await created.json(), post);
  assert.equal((await save(post)).status, 409);
  assert.equal((await save(post, 'other')).status, 400);
  assert.equal((await save({ ...post, slug: 'other' }, 'other')).status, 404);
  const revised = { ...post, body: '## A new section\n\n![snow](/assets/updates/snow.jpg)' };
  assert.equal((await save(revised, post.slug)).status, 200);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), [revised]);
  const added = await Promise.all(['one', 'two'].map(slug => save({ ...post, slug })));
  assert.ok(added.every(res => res.status === 201));
  assert.deepEqual((await (await list()).json()).map(p => p.slug).sort(), ['one', 'snow-day', 'two']);
  fs.writeFileSync(file, 'invalid');
  assert.equal((await save(post)).status, 500);
  assert.equal(fs.readFileSync(file, 'utf8'), 'invalid');
});

test('editor saves related games in order and can return a post to a single game', async t => {
  const { save, list } = await fixture(t);
  const article = { ...post, universeId: 456, relatedGameIds: [789, 123] };
  const created = await save(article);
  assert.equal(created.status, 201);
  assert.deepEqual(await created.json(), article);
  const edited = { ...article, title: 'Revised' };
  assert.equal((await save(edited, article.slug)).status, 200);
  assert.deepEqual(await (await list()).json(), [edited]);
  const single = await save({ ...post, relatedGameIds: [] }, post.slug);
  assert.equal(single.status, 200);
  assert.deepEqual(await single.json(), post);
  assert.deepEqual(await (await list()).json(), [post]);
});

test('related games must be unique catalogue IDs distinct from the main game', async t => {
  const { save, list } = await fixture(t);
  assert.equal((await save(post)).status, 201);
  for (const relatedGameIds of [null, 456, ['456'], [456, 123], [456, 456], [999]]) {
    assert.equal((await save({ ...post, relatedGameIds }, post.slug)).status, 400);
  }
  assert.deepEqual(await (await list()).json(), [post]);
});

test('invalid article fields leave storage unchanged', async t => {
  const { save, file } = await fixture(t);
  for (const fields of [
    { title: '   ' }, { universeId: 999 }, { date: '2026-02-29' }, { version: 3 },
    { slug: '../test' }, { cover: 'javascript:alert(1)' }, { cover: '/assets/updates/../test.png' },
    { cover: 'http://example.org/test.png' }, { body: 'x'.repeat(100001) }
  ]) {
    const response = await save({ ...post, ...fields });
    assert.equal(response.status, 400);
    assert.ok((await response.json()).error);
  }
  assert.equal(fs.readFileSync(file, 'utf8'), '[]');
});

test('uploads enforce media types and size limits and serve generated paths with video seeking', async t => {
  const { origin, auth, upload, save } = await fixture(t);
  assert.equal((await upload('<script>', 'image/png')).status, 415);
  assert.equal((await upload('<svg/>', 'image/svg+xml')).status, 415);
  const tooBig = http.request(origin + '/api/media', {
    method: 'POST', headers: { ...auth, origin, Connection: 'close', 'Content-Type': 'image/png', 'Content-Length': 10 * 1024 * 1024 + 1 }
  });
  tooBig.end();
  const [response] = await once(tooBig, 'response');
  response.resume();
  assert.equal(response.statusCode, 413);
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFgAI/ScL6KQAAAABJRU5ErkJggg==', 'base64');
  const image = await upload(png, 'image/png');
  assert.equal(image.status, 201);
  const { url, github } = await image.json();
  assert.equal(github, false);
  assert.match(url, /^\/assets\/updates\/[a-f0-9-]+\.png$/);
  assert.equal((await save({ ...post, cover: url })).status, 201);
  assert.deepEqual(Buffer.from(await (await fetch(origin + url)).arrayBuffer()), png);
  const header = Buffer.from('000000186674797069736f6d0000020069736f6d6d703432', 'hex');
  const video = await (await upload(header, 'video/mp4')).json();
  const part = await fetch(origin + video.url, { headers: { Range: 'bytes=4-7' } });
  assert.equal(part.status, 206);
  assert.equal(part.headers.get('content-type'), 'video/mp4');
  assert.equal(await part.text(), 'ftyp');
});

test('configured uploads publish one validated asset, keep previews isolated and surface GitHub failures', async t => {
  const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
  const files = [];
  const { root, origin, auth, upload, list } = await fixture(t, async (name, data) => {
    assert.match(name, /^[a-f0-9-]{36}\.png$/);
    assert.deepEqual(data, png);
    if (files.length) throw Object.assign(new Error('GitHub unavailable'), { status: 503 });
    files.push(name);
  });
  assert.equal((await (await fetch(origin + '/api/session', { headers: auth })).json()).github, true);
  assert.equal((await upload('fake', 'image/png')).status, 415);
  assert.deepEqual(files, []);
  const saved = await upload(png, 'image/png');
  assert.equal(saved.status, 201);
  assert.equal(files.length, 1);
  const url = '/assets/updates/' + files[0];
  assert.deepEqual(await saved.json(), { url, assetPath: url, github: true });
  assert.equal(fs.existsSync(path.join(root, url)), false);
  assert.deepEqual(await (await list()).json(), []);
  const preview = createPreviewServer({ root });
  preview.listen(0, '127.0.0.1');
  await once(preview, 'listening');
  t.after(() => new Promise(resolve => preview.close(resolve)));
  const dir = path.join(root, '.editor-private/media');
  assert.equal((await upload(png, 'image/png')).status, 503);
  assert.deepEqual(fs.readdirSync(dir), files);
  fs.writeFileSync(path.join(dir, 'unpublished.png'), 'not public');
  for (const host of [origin, 'http://127.0.0.1:' + preview.address().port]) {
    assert.deepEqual(Buffer.from(await (await fetch(host + url)).arrayBuffer()), png);
    for (const route of ['/.editor-private/media/' + files[0], '/assets/updates/unpublished.png',
      '/assets/updates/..%2f.editor-private%2fmedia%2f' + files[0]]) {
      assert.equal((await fetch(host + route)).status, 404);
    }
  }
  fs.mkdirSync(path.join(root, 'assets/updates'));
  fs.writeFileSync(path.join(root, url), 'from checkout');
  assert.equal(await (await fetch(origin + url)).text(), 'from checkout');
});

test('public preview serves saved posts and seekable media, never the editor or its write API', async t => {
  const { root, save, upload } = await fixture(t);
  fs.mkdirSync(path.join(root, 'vendor'));
  for (const file of ['index.html', 'games.html', '404.html', 'updates.html', 'updates.css', 'updates.js',
    'markdown.js', 'vendor/markdown-it.min.js', 'scripts/editor/editor.js']) {
    fs.writeFileSync(path.join(root, file), file);
  }
  const preview = createPreviewServer({ root });
  preview.listen(0, '127.0.0.1');
  await once(preview, 'listening');
  const read = (route, options) => fetch('http://127.0.0.1:' + preview.address().port + route, options);
  try {
    for (const route of ['/', '/games', '/updates', '/updates.html?post=snow-day', '/updates.css', '/updates.js',
      '/markdown.js', '/vendor/markdown-it.min.js', '/assets/update-games.js']) {
      assert.equal((await read(route)).status, 200, route);
    }
    assert.equal((await read('/api/games?universeIds=invalid')).status, 400);
    assert.equal((await read('/api/game-thumbnails', { method: 'OPTIONS' })).status, 204);
    assert.deepEqual(await (await read('/updates.json')).json(), []);
    assert.equal((await save(post)).status, 201);
    const updated = await read('/updates.json');
    assert.match(updated.headers.get('content-type'), /application\/json/);
    assert.equal(updated.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await updated.json(), [post]);

    const header = Buffer.from('1a45dfa3874282847765626d', 'hex');
    const video = await (await upload(header, 'video/webm')).json();
    const head = await read(video.url, { method: 'HEAD' });
    assert.equal(head.headers.get('content-type'), 'video/webm');
    assert.equal(head.headers.get('accept-ranges'), 'bytes');
    const tail = await read(video.url, { headers: { Range: 'bytes=-4' } });
    assert.equal(tail.status, 206);
    assert.equal(tail.headers.get('content-range'), 'bytes 8-11/12');
    assert.equal(await tail.text(), 'webm');
    assert.equal((await read(video.url, { headers: { Range: 'bytes=100-' } })).status, 416);

    for (const route of ['/editor.js', '/scripts/editor/editor.js', '/scripts/editor/index.html', '/api/posts', '/.editor-private/config.json',
      '/assets/..%2fscripts%2feditor%2feditor.js', '/assets/%2e%2e%5cscripts%5ceditor%5cindex.html', '/assets/%ZZ']) {
      const response = await read(route);
      assert.equal(response.status, 404, route);
      assert.equal(await response.text(), '404.html');
    }
    for (const route of ['/updates.json', '/api/media', '/api/posts']) {
      assert.equal((await read(route, { method: 'POST' })).status, 405, route);
    }
  } finally {
    await new Promise(resolve => preview.close(resolve));
  }
});
