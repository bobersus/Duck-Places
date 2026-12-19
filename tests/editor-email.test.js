const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { once } = require('node:events');
const { createEmailLogin, editorSettings } = require('../scripts/editor-email.cjs');
const { createEditorServer } = require('../scripts/editor-server.cjs');

const owner = 'owner@example.test';
const origin = 'https://editor.example.test';
const site = 'https://example.test';

test('only owner gets mail, requests are throttled, challenge expires after five attempts or ten minutes', async () => {
  let time = 0;
  const codes = [];
  const login = createEmailLogin({ owner, now: () => time, sendCode: code => codes.push(code) });
  const unknown = login.request('visitor@example.test');
  await Promise.resolve();
  assert.deepEqual(Object.keys(unknown), ['transaction']);
  assert.equal(codes.length, 0);
  assert.throws(() => login.request('visitor@example.test'), { status: 429 });
  const first = login.request(owner.toUpperCase());
  assert.throws(() => login.request(owner), { status: 429 });
  await Promise.resolve();
  assert.match(codes[0], /^\d{6}$/);
  const wrong = codes[0] === '123456' ? '123457' : '123456';
  for (let i = 0; i < 5; i++) assert.throws(() => login.verify(first.transaction, wrong), { status: 403 });
  assert.throws(() => login.verify(first.transaction, codes[0]), { status: 403 });
  time += 60_000;
  const second = login.request(owner);
  await Promise.resolve();
  time += 600_000;
  assert.throws(() => login.verify(second.transaction, codes[1]), { status: 403 });
});

test('delivery limits hold even if unrelated requests fill the cooldown cache', async () => {
  let time = 0;
  const inbox = [];
  const login = createEmailLogin({ owner, now: () => time, sendCode: code => inbox.push(code) });
  login.request(owner);
  for (let i = 0; i < 260; i++) login.request('visitor' + i + '@example.test');
  login.request(owner);
  await Promise.resolve();
  assert.equal(inbox.length, 1);
  for (let i = 0; i < 10; i++) {
    time += 60_000;
    login.request(owner);
  }
  await Promise.resolve();
  assert.equal(inbox.length, 10);
  time = 3_600_000;
  login.request(owner);
  await Promise.resolve();
  assert.equal(inbox.length, 11);
});

test('a new code invalidates the previous challenge, replay is rejected and logout revokes the session', async () => {
  let time = 0, code;
  const login = createEmailLogin({ owner, now: () => time, sendCode: value => { code = value; } });
  const first = login.request(owner);
  await Promise.resolve();
  const old = code;
  time += 60_000;
  const next = login.request(owner);
  await Promise.resolve();
  assert.throws(() => login.verify(first.transaction, old), { status: 403 });
  const { token } = login.verify(next.transaction, code);
  assert.throws(() => login.verify(next.transaction, code), { status: 403 });
  const header = 'Bearer ' + token;
  assert.equal(login.authenticated(header), true);
  login.logout(header);
  assert.equal(login.authenticated(header), false);
});

test('HTTPS mode fails closed without mail settings and fixes the recipient in the provider request', async t => {
  const env = { EDITOR_OWNER_EMAIL: owner, EDITOR_ORIGIN: origin, EDITOR_SITE_URL: site };
  assert.throws(() => editorSettings(__dirname, env));
  assert.throws(() => createEditorServer({ key: 'secret', origin }));
  env.RESEND_API_KEY = 'test-only';
  assert.throws(() => editorSettings(__dirname, { ...env, EDITOR_ORIGIN: 'http://example.test' }));
  const config = editorSettings(__dirname, env);
  const sender = t.mock.method(global, 'fetch', async () => ({ ok: true }));
  await config.email.sendCode('013532');
  const [url, options] = sender.mock.calls[0].arguments;
  assert.equal(url, 'https://api.resend.com/emails');
  assert.equal(options.headers.Authorization, 'Bearer test-only');
  assert.equal(options.redirect, 'error');
  const body = JSON.parse(options.body);
  assert.deepEqual(body.to, [owner]);
  assert.match(body.text, /013532/);
});

test('HTTPS editor behind a proxy enforces hostname, origin, and email-only authentication', async t => {
  const inbox = [];
  const server = createEditorServer({ origin, site, key: 'local-key', email: { owner, sendCode: code => inbox.push(code) } });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  async function send(path, data, extra = {}) {
    const request = http.request({
      host: '127.0.0.1', port: server.address().port, method: data ? 'POST' : 'GET', path,
      headers: { Host: new URL(origin).host, Origin: origin, 'Content-Type': 'application/json', ...extra }
    });
    request.end(data ? JSON.stringify(data) : undefined);
    const [response] = await once(request, 'response');
    let body = '';
    for await (const chunk of response) body += chunk;
    return { status: response.statusCode, data: JSON.parse(body) };
  }
  assert.equal((await send('/api/posts', null, { Authorization: 'Bearer local-key' })).status, 401);
  assert.equal((await send('/api/login/request', { email: owner }, { Origin: site })).status, 403);
  assert.equal((await send('/api/login/request', { email: owner }, { Host: 'untrusted.test' })).status, 403);
  assert.equal(inbox.length, 0);
  assert.deepEqual((await send('/api/session')).data, { authenticated: false, method: 'email', site, github: false });
  const { transaction } = (await send('/api/login/request', { email: owner })).data;
  const { token } = (await send('/api/login/verify', { transaction, code: inbox[0] })).data;
  assert.ok(token);
  assert.equal((await send('/api/posts', null, { Authorization: 'Bearer ' + token })).status, 200);
});
