const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { randomUUID } = require('node:crypto');
const http = require('node:http');
const { openEditor } = require('../scripts/open-editor.cjs');
const { createEditorServer } = require('../scripts/editor-server.cjs');

function options() {
  const opened = [];
  return {
    opened, open: url => opened.push(new URL(url)), instance: randomUUID(),
    editorPort: 0, previewPort: 0,
    makeEditor: createEditorServer
  };
}

test('shortcut starts loopback servers and repeat clicks reopen the existing instance', async t => {
  const config = options();
  const app = await openEditor(config);
  t.after(app.close);
  const { address, port } = app.editor.address();
  assert.equal(address, '127.0.0.1');
  assert.equal(app.preview.address().address, address);
  const [url] = config.opened;
  assert.equal(url.origin, 'http://admin.duckplaces.localhost:' + port);
  assert.equal(url.search, '');
  assert.match(url.hash, /^#key=[a-zA-Z0-9_-]{43}$/);
  async function getPosts(headers) {
    const request = http.get({ host: address, port, path: '/api/posts', headers: { Host: url.host, ...headers } });
    const [response] = await once(request, 'response');
    response.resume();
    return response.statusCode;
  }
  assert.equal(await getPosts(), 401);
  assert.equal(await getPosts({ Authorization: 'Bearer ' + url.hash.slice(5) }), 200);
  await openEditor({ ...config, open: () => assert.fail('Only the original process can open a private link') });
  assert.equal(config.opened.length, 2);
  assert.equal(config.opened[1].href, url.href);
});

test('email login never includes the local key, even when reopening after logout', async t => {
  const config = options();
  config.makeEditor = settings => {
    assert.deepEqual(Object.keys(settings), ['key']);
    return Object.assign(http.createServer(), { emailEnabled: true });
  };
  const app = await openEditor(config);
  t.after(app.close);
  app.editor.emit('editor-logout');
  await openEditor(config);
  assert.equal(config.opened.length, 2);
  for (const url of config.opened) assert.equal(url.href, 'http://admin.duckplaces.localhost:' + app.editor.address().port + '/');
});

test('authenticated activity extends the 30-minute idle deadline', async t => {
  const config = options();
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const app = await openEditor(config);
  t.after(app.close);
  t.mock.timers.tick(25 * 60000);
  app.editor.emit('editor-activity');
  t.mock.timers.tick(29 * 60000);
  assert.ok(app.editor.listening);
  t.mock.timers.tick(60000);
  assert.ok(!app.editor.listening && !app.preview.listening);
});

test('unknown editor port owner receives no key, existing preview survives shutdown', async t => {
  const external = http.createServer().listen(0, '127.0.0.1');
  await once(external, 'listening');
  t.after(() => external.close());
  const config = options();
  const port = external.address().port;
  await assert.rejects(openEditor({ ...config, editorPort: port }), { code: 'EADDRINUSE' });
  assert.equal(config.opened.length, 0);
  const app = await openEditor({ ...config, previewPort: port });
  assert.equal(app.preview, null);
  app.close();
  assert.ok(external.listening);
});
