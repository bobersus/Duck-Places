// Isolated browser test. The injected inbox only captures codes in memory.
const assert = require('node:assert/strict');
const { once } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require(require.resolve('playwright', {
  paths: [process.cwd(), path.join(os.homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node')]
}));
const { createEditorServer } = require('./editor-server.cjs');

async function main() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'duckplaces-email-'));
  const owner = 'owner@example.test';
  const inbox = [];
  let now = Date.now();
  let browser, server;
  try {
    for (const file of ['design.css', 'refinements.css', 'updates.css', 'theme.js', 'script.js', 'markdown.js',
      'assets/games-data.js', 'assets/update-games.js', 'assets/logo-duck-places.png', 'assets/favicon.png', 'vendor', 'scripts/editor']) {
      fs.cpSync(file, path.join(root, file), { recursive: true });
    }
    fs.writeFileSync(path.join(root, 'updates.json'), '[]');
    server = createEditorServer({
      root, email: { owner, now: () => now, sendCode: async code => { inbox.push(code); } }
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const origin = 'http://admin.duckplaces.localhost:' + server.address().port;

    browser = await chromium.launch({ channel: 'msedge', headless: true });
    const page = await browser.newPage({ reducedMotion: 'reduce', colorScheme: 'dark' });
    fs.mkdirSync('preview', { recursive: true });
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const gate = page.locator('#gate');
    const form = page.locator('#article-form');

    // Let Edge resolve the .localhost host. Only send credentials explicitly under test.
    async function api(route, { token, data } = {}) {
      return page.evaluate(async ({ route, token, data }) => {
        const headers = { 'Content-Type': 'application/json' };
        if (token) headers.Authorization = 'Bearer ' + token;
        const response = await fetch(route, {
          method: data ? 'POST' : 'GET', headers, credentials: 'omit', body: JSON.stringify(data)
        });
        return { status: response.status, body: await response.json() };
      }, { route, token, data });
    }

    async function checkSession(token, authenticated) {
      const session = await api('/api/session', { token });
      assert.equal(session.body.method, 'email');
      assert.equal(session.body.authenticated, authenticated);
      const posts = await api('/api/posts', { token });
      if (authenticated) {
        assert.equal(posts.status, 200);
      } else {
        assert.ok([401, 403].includes(posts.status));
        const write = await api('/api/posts', { token, data: {} });
        assert.ok([401, 403].includes(write.status));
      }
    }

    async function requestCode(email) {
      await gate.waitFor();
      assert.ok(await form.isHidden());
      const count = inbox.length;
      await page.fill('#email', email);
      const [response] = await Promise.all([
        page.waitForResponse(origin + '/api/login/request'), page.click('#send-code')
      ]);
      assert.ok(response.ok());
      const body = await response.json();
      assert.ok(body.transaction && !body.code && !body.token);
      await page.locator('#code').waitFor();
      assert.equal(inbox.length, count + Number(email === owner));
      return { status: response.status(), keys: Object.keys(body).sort(), transaction: body.transaction };
    }

    async function rejectCode(transaction, code) {
      const response = await api('/api/login/verify', { data: { transaction, code } });
      assert.ok(response.status >= 400 && response.status < 500 && !response.body.token);
    }

    async function login() {
      const request = await requestCode(owner);
      assert.equal(request.status, unknown.status);
      assert.deepEqual(request.keys, unknown.keys);
      const code = inbox.at(-1);
      assert.match(code, /^\d{6}$/);
      await page.fill('#code', code);
      const [response] = await Promise.all([
        page.waitForResponse(origin + '/api/login/verify'), page.click('#verify-code')
      ]);
      assert.ok(response.ok());
      const { token } = await response.json();
      assert.ok(token);
      await form.waitFor();
      assert.ok(await gate.isHidden());
      await checkSession(token, true);
      return { token, transaction: request.transaction, code };
    }

    await page.goto(origin + '/');
    await checkSession(undefined, false);
    await page.locator('#email').waitFor();
    await page.screenshot({ path: 'preview/email-login.png' });
    const unknown = await requestCode('visitor@example.test');
    assert.equal(inbox.length, 0);
    await page.click('#change-email');
    const first = await login();
    await rejectCode(first.transaction, first.code);
    await page.reload();
    await form.waitFor();
    await page.click('#logout');
    await gate.waitFor();
    await checkSession(first.token, false);

    now += 61_000;
    await page.reload();
    const second = await login();
    assert.ok(second.token !== first.token);
    now += 8 * 60 * 60_000 + 1;
    await checkSession(second.token, false);
    await page.reload();
    const expired = await requestCode(owner);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: 'preview/email-code.png' });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    now += 10 * 60_000 + 1;
    await rejectCode(expired.transaction, inbox.at(-1));
    assert.ok(await form.isHidden());
    assert.deepEqual(errors, []);
    console.log('PASS: owner-only email delivery, login, reload, replay rejection, logout, session and code expiry.');
  } finally {
    await browser?.close();
    if (server?.listening) await new Promise(resolve => server.close(resolve));
    fs.rmSync(root, { recursive: true, force: true });
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
