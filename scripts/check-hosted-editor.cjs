// Exercise the compiled admin site and the signed upload flow entirely offline.
// Intercept every request, including the mock Blob and GitHub completion responses.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { chromium } = require(require.resolve('playwright', {
  paths: [process.cwd(), path.join(require('node:os').homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node')]
}));

async function check() {
  const browser = await chromium.launch({ channel: 'msedge' });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    page.setDefaultTimeout(5000);
    const publicRoot = path.resolve('preview/hosted/public');
    const config = require('../preview/hosted/vercel.json');
    const csp = config.headers[0].headers.find(item => item.key === 'Content-Security-Policy').value;
    const url = 'https://editor.test';
    const png = fs.readFileSync('assets/favicon.png');
    const file = 'f77de921-cc3e-4e8d-91af-6206655c9d73.png';
    const pathname = 'media/' + file;
    const grant = { pathname, presignedUrl: url + '/test-upload', url: url + '/api/' + pathname };
    const calls = [];
    let attempts = 0;
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', message => {
      if (/content security policy/i.test(message.text())) errors.push(message.text().slice(0, 160));
    });
    await page.route('**/*', async route => {
      const request = route.request();
      const dest = new URL(request.url());
      if (dest.origin !== url) return route.abort();
      const p = dest.pathname;
      if (request.method() !== 'GET') calls.push(p);
      if (p === '/api/session') return route.fulfill({ json: { method: 'email', authenticated: true, github: true, directUpload: true, site: url } });
      if (p === '/api/posts' && request.method() === 'GET') return route.fulfill({ json: [] });
      if (p === '/api/media') {
        assert.deepEqual(request.postDataJSON(), { contentType: 'image/png', size: png.length });
        return route.fulfill({ json: grant });
      }
      if (p === '/test-upload') {
        assert.equal(request.method(), 'PUT');
        assert.equal(request.headers().authorization, undefined);
        // Edge can omit File-backed bodies from intercepted requests.
        assert.equal(request.headers()['content-type'], 'image/png');
        if (request.postDataBuffer()) assert.ok(request.postDataBuffer().equals(png));
        return route.fulfill({ json: { pathname } });
      }
      if (p === '/api/media/complete') {
        assert.deepEqual(request.postDataJSON(), { pathname });
        if (!attempts++) return route.fulfill({ status: 503, json: { error: 'GitHub отклонил загрузку.' } });
        return route.fulfill({ json: { url: grant.url, github: true, assetPath: '/assets/updates/' + file } });
      }
      if (p === '/api/' + pathname) return route.fulfill({ contentType: 'image/png', body: png });
      const local = path.join(publicRoot, p === '/' ? 'index.html' : p);
      if (!local.startsWith(publicRoot + path.sep) || !fs.existsSync(local)) return route.abort();
      return route.fulfill({ path: local, headers: { 'Content-Security-Policy': csp } });
    });
    await page.goto(url);
    const doc = page.locator('#body [contenteditable=true]');
    await doc.waitFor();
    await page.locator('#post-settings > summary').click();
    await doc.locator('p').first().click();
    await page.keyboard.insertText('First');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await page.keyboard.insertText('Last');
    await doc.locator('p').nth(1).click();
    await page.locator('#camera').waitFor();
    await page.setInputFiles('#media-file', 'assets/favicon.png');
    await page.getByText('GitHub отклонил загрузку.').waitFor();
    assert.equal(await doc.locator('img').count(), 0);
    assert.deepEqual(await doc.locator('p').allTextContents(), ['First', '', 'Last']);
    await page.setInputFiles('#media-file', 'assets/favicon.png');
    await doc.locator('img').waitFor();
    assert.match(await page.locator('#status').textContent(), /GitHub/);
    const blocks = await doc.evaluate(el => [...el.children].map(c => c.tagName + ':' + c.innerText));
    assert.deepEqual(blocks, ['P:First', 'IMG:', 'P:Last']);
    assert.deepEqual(calls, [...Array(2)].flatMap(() => ['/api/media', '/test-upload', '/api/media/complete']));
    await doc.locator('p').last().click();
    await page.keyboard.press('End');
    await page.keyboard.press('Shift+Home');
    await page.keyboard.press('Control+k');
    await page.fill('#edit-input', 'javascript:alert(1)');
    await page.click('#edit-value [type=submit]');
    assert.equal(await doc.locator('a').count(), 0);
    await page.fill('#edit-input', 'https://example.test/guide');
    await page.click('#edit-value [type=submit]');
    assert.equal(await doc.locator('a').getAttribute('href'), 'https://example.test/guide');
    await page.click('[data-command=undo]');
    assert.equal(await doc.locator('a').count(), 0);
    assert.deepEqual(errors, []);
    console.log('PASS: hosted editor, media failure and retry, cursor position, link validation, undo, no automatic article publication.');
  } finally { await browser.close(); }
}

check().catch(error => { console.error(error); process.exitCode = 1; });
