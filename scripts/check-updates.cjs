// Run with the same Playwright installation as check-local.cjs. All writes are
// made to an isolated copy, using an ephemeral editor key and local ports.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { randomBytes } = require('node:crypto');
const { once } = require('node:events');
const assert = require('node:assert/strict');
const { chromium } = require(require.resolve('playwright', {
  paths: [process.cwd(), path.join(os.homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node')]
}));
const { createEditorServer } = require('./editor-server.cjs');
const { createPreviewServer } = require('./preview.cjs');

async function listen(server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return 'http://127.0.0.1:' + server.address().port;
}

async function main() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'duckplaces-ui-'));
  const key = randomBytes(32).toString('base64url');
  let browser, preview, admin;
  try {
    fs.mkdirSync('preview', { recursive: true });
    for (const file of ['updates.html', 'updates.js', 'updates.json', 'updates.css', '404.html', 'design.css',
      'refinements.css', 'script.js', 'client.js', 'theme.js', 'effects.js', 'markdown.js', 'vendor', 'assets', 'scripts/editor']) {
      fs.cpSync(file, path.join(root, file), { recursive: true });
    }
    preview = createPreviewServer({ root });
    admin = createEditorServer({ root, key });
    const url = await listen(preview);
    const editor = await listen(admin);
    browser = await chromium.launch({ channel: 'msedge', headless: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 960 }, reducedMotion: 'reduce' });
    page.setDefaultTimeout(7000);
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    const capture = async name => {
      await page.evaluate(() => document.fonts.ready);
      // Icons may replace their fallback while the page loads. Ignore off-screen lazy images.
      await page.waitForFunction(() => [...document.images].every(el => {
        const box = el.getBoundingClientRect();
        return !box.height || box.top >= innerHeight || box.bottom <= 0 ||
          box.left >= innerWidth || box.right <= 0 || (el.complete && el.naturalWidth > 0);
      }));
      await page.screenshot({ path: 'preview/' + name + '.png' });
    };
    const checkWidth = async () => assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, page.url());
    const posts = JSON.parse(fs.readFileSync(path.join(root, 'updates.json'), 'utf8'))
      .sort((a, b) => b.date.localeCompare(a.date));
    const game = posts[0];
    const mobilePost = posts.find(post => /\bbeta\b/i.test(post.title) && /^## /m.test(post.body)) || posts[1];
    const gameIds = post => [post.universeId, ...(post.relatedGameIds || [])];
    const ids = [...new Set(posts.flatMap(gameIds))];
    const feedPath = id => id ? '/updates?game=' + id : '/updates';
    const postPath = post => '/updates?post=' + encodeURIComponent(post.slug);
    const games = page.locator('nav#updates-games');
    const gameLink = id => games.locator('a[href="' + feedPath(id) + '"]');
    const iconURL = id => 'https://tr.rbxcdn.com/game-icon/' + id + '.png';
    const avatars = new Map(ids.map(id => [iconURL(id), 'assets/updates/icon-' + id + '.png']));

    async function checkCovers() {
      const failures = await page.locator('.update-card:visible').evaluateAll(cards => cards.filter(card => {
        const cover = card.querySelector('img.update-cover');
        if (!cover) return true;
        const blurred = [card, cover].some(node => getComputedStyle(node).filter.includes('blur('));
        return blurred || card.querySelector('.cover-blur') ||
          Math.abs(cover.clientWidth - card.clientWidth) > 1 ||
          Math.abs(cover.clientHeight - cover.clientWidth * 9 / 16) > 1;
      }).map(card => card.href));
      assert.deepEqual(failures, [], 'Expected a full-width 16:9 cover without blur at ' + page.viewportSize().width + 'px');
    }

    async function checkFeed(id, entries = posts) {
      await page.waitForURL(url + feedPath(id));
      await gameLink(id).waitFor({ state: 'attached' });
      assert.equal(await games.locator('a[aria-current="page"]').getAttribute('href'), feedPath(id));
      assert.equal(await games.locator('a').count(), ids.length + 1);
      assert.match(await gameLink().innerText(), /all games/i);
      const expected = entries.filter(post => !id || gameIds(post).includes(id)).map(post => post.slug);
      const visible = await page.locator('.update-card:visible').evaluateAll(cards =>
        cards.map(card => new URL(card.href).searchParams.get('post')));
      assert.deepEqual(visible.sort(), expected.sort());
    }

    async function checkGames() {
      await checkFeed();
      assert.equal(await page.locator('#updates-feed select').count(), 0);
      const [nav, grid] = await Promise.all([games.boundingBox(), page.locator('#updates-grid').boundingBox()]);
      assert.ok(nav.x + nav.width <= grid.x, 'Game filters should sit to the left of the feed');
      const names = await page.evaluate(() => {
        const saved = new Map(window.DUCK_PLACES_SNAPSHOT.games.map(g => [g.universeId, g.name]));
        return Object.fromEntries(DUCK_PLACES_UPDATE_GAMES.map(g => [g.universeId, (saved.get(g.universeId) || g.name)?.trim()]));
      });
      for (const id of ids) {
        const link = gameLink(id);
        assert.ok(names[id], 'No catalogue name for ' + id);
        assert.equal((await link.locator('span').textContent()).trim(), names[id]);
        const image = link.locator('img[src="' + iconURL(id) + '"]');
        await image.waitFor({ state: 'attached' });
        await image.evaluate(el => { el.loading = 'eager'; return el.decode(); });
      }
    }

    async function checkRelatedGame() {
      const shared = posts.find(post => post.relatedGameIds?.length);
      assert.ok(shared, 'Expected a post shared by several games');
      const [related] = shared.relatedGameIds;
      const base = postPath(shared);
      const filtered = base + '&game=' + related;
      await page.goto(url + '/updates');
      await checkFeed();
      await gameLink(related).click();
      await checkFeed(related);
      await page.locator('.update-card[href="' + filtered + '"]').click();
      await page.waitForURL(url + filtered);
      await page.locator('#update-body').waitFor();
      assert.equal(await page.locator('#update-title').innerText(), shared.title);
      assert.equal(await page.locator('#update-game-link').getAttribute('href'), feedPath(related));
      await page.locator('#update-game-link').click();
      await checkFeed(related);
      // The same post in All games must still link back to its primary game.
      await gameLink().click();
      await checkFeed();
      await page.locator('.update-card[href="' + base + '"]').click();
      await page.waitForURL(url + base);
      await page.locator('#update-body').waitFor();
      assert.equal(await page.locator('#update-game-link').getAttribute('href'), feedPath(shared.universeId));
    }

    // Keep thumbnails offline and return distinct Roblox icon URLs backed by local assets.
    await page.route('**/api/games?*', route => route.fulfill({ json: { data: [] } }));
    await page.route('**/api/game-thumbnails?*', route => route.fulfill({ json: { data: [] } }));
    await page.route('https://*.rbxcdn.com/**', route => route.abort());
    await page.route('**/api/game-icons?*', route => {
      const requested = new URL(route.request().url()).searchParams.get('universeIds').split(',').map(Number);
      const data = requested.reverse().map(targetId => ({ targetId, state: 'Completed', imageUrl: iconURL(targetId) }));
      return route.fulfill({ json: { data } });
    });
    await page.route('https://tr.rbxcdn.com/game-icon/**', route => {
      const file = avatars.get(route.request().url());
      if (!file) return route.abort();
      return route.fulfill({ path: path.join(root, file) });
    });
    for (const theme of ['dark', 'light']) {
      await page.emulateMedia({ colorScheme: theme });
      await page.goto(url + '/updates');
      await page.locator('.update-card').first().waitFor();
      await page.evaluate(() => document.fonts.ready);
      await checkGames();
      await checkCovers();
      assert.equal(await page.locator('.update-card').count(), posts.length);
      assert.equal(await page.locator('.update-card h2').first().innerText(), game.title);
      assert.equal(await page.locator('.update-card p').first().evaluate(el => getComputedStyle(el).webkitLineClamp), '3');
      await capture('updates-' + theme);
      await gameLink(game.universeId).click();
      await checkFeed(game.universeId);
      await page.reload();
      await checkFeed(game.universeId);
      await gameLink().click();
      await checkFeed();
      await page.goBack();
      await checkFeed(game.universeId);
      await page.goForward();
      await checkFeed();
      await page.goto(url + feedPath(game.universeId));
      await checkFeed(game.universeId);
      await page.locator('.update-card:visible').first().click();
      await page.locator('#update-body').waitFor();
      await page.waitForFunction(() => document.querySelector('#game-thumbnail').naturalWidth > 0);
      assert.equal(await page.locator('#update-title').innerText(), game.title);
      assert.equal(await page.locator('#update-game-link').getAttribute('href'), feedPath(game.universeId));
      assert.equal(await page.locator('#update-play').evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(51, 95, 255)');
      assert.match(await page.locator('#update-play').getAttribute('href'), /^https:\/\/www.roblox.com\/games\/\d+$/);
      assert.deepEqual((await page.locator('.update-game dt').allTextContents()), ['Online', 'Visits']);
      assert.match(await page.locator('#update-online').textContent(), /^[\d,]+$/);
      assert.equal(await page.locator('#update-contents a').count(), await page.locator('#update-body [id]').count());
      await capture('article-' + theme);
      await page.locator('#update-contents a').nth(1).click();
      await page.waitForURL(/#section-/);
      await page.reload();
      await page.waitForFunction(() => {
        const top = document.getElementById(decodeURIComponent(location.hash.slice(1)))?.getBoundingClientRect().top;
        return top > 85 && top < 200;
      });
      await checkWidth();
      await page.locator('#update-game-link').click();
      await checkFeed(game.universeId);
    }

    await checkRelatedGame();
    for (const width of [320, 390, 768, 861, 1024, 1366, 1440]) {
      await page.setViewportSize({ width, height: width === 1366 ? 768 : 860 });
      await page.goto(url + '/updates');
      await page.locator('#updates-feed').waitFor();
      await checkFeed();
      await checkCovers();
      await checkWidth();
      if (width === 390) {
        await capture('updates-mobile');
        await gameLink(mobilePost.universeId).click();
        await checkFeed(mobilePost.universeId);
        await checkWidth();
        await page.locator('#navToggle').click();
        assert.ok(await page.locator('#mainNav a[href="/updates"]').isVisible());
      }
      await page.goto(url + postPath(mobilePost));
      await page.locator('#update-body').waitFor();
      assert.equal(await page.locator('#update-title').innerText(), mobilePost.title);
      await checkWidth();
      if (width === 1366) {
        await capture('article-laptop');
        assert.equal(await page.locator('#update-contents a').count(), await page.locator('#update-body [id]').count());
      }
      if (width === 390) {
        await capture('article-mobile');
        await page.locator('#mobile-contents summary').click();
        await page.locator('#mobile-contents a').first().click();
        await page.waitForURL(/#section-/);
        await page.locator('#update-game-link').click();
        await checkFeed(mobilePost.universeId);
      }
    }
    await page.goto(url + '/updates?post=missing');
    await page.locator('.updates-back').waitFor();
    await page.goto(editor);
    assert.ok(await page.locator('#article-form').isHidden());
    await page.goto(editor + '/#key=' + key);
    await page.locator('#article-form').waitFor();
    assert.equal(page.url(), editor + '/');
    await capture('updates-editor');
    const shared = posts.find(post => post.relatedGameIds?.length);
    await page.selectOption('#posts', shared.slug);
    await page.locator('#related-games summary').click();
    assert.equal(await page.locator('#related-list button').count(), shared.relatedGameIds.length);
    await page.selectOption('#add-game', String(mobilePost.universeId));
    assert.equal(await page.locator('#related-list button').count(), shared.relatedGameIds.length + 1);
    await page.locator('#related-list button').last().click();
    assert.equal(await page.locator('#related-list button').count(), shared.relatedGameIds.length);
    assert.ok(await page.locator('#save').isDisabled());
    await page.locator('#new-post').click();
    await page.fill('#title', 'Моя статья');
    await page.selectOption('#game', String(game.universeId));
    await page.fill('#date', '2000-01-01');
    await page.setInputFiles('#cover-file', path.join(root, 'assets/favicon.png'));
    await page.waitForFunction(() => document.querySelector('#cover').value.startsWith('/assets/updates/'));
    await page.fill('#body', '🌋 A **lava egg** rolled out of the volcano! Dodge the falling rocks, find the hidden trail through the caves and beat the dragon to the hatchery.\n\n## Раздел\n\nMore text');
    await page.setInputFiles('#image-file', 'assets/favicon.png');
    await page.locator('#preview-body img').waitFor();
    await page.click('#save');
    await page.locator('#open-post').waitFor();
    const slug = await page.inputValue('#slug');
    await page.reload();
    await page.selectOption('#posts', slug);
    await page.fill('#title', 'Lava Egg Hunt!');
    await page.click('#save');
    await page.waitForFunction(() => document.querySelector('#status').textContent === 'Сохранено локально');
    await page.goto(url + '/updates?post=' + slug);
    await page.locator('#update-body strong').waitFor();
    assert.equal(await page.locator('#update-title').innerText(), 'Lava Egg Hunt!');
    assert.equal(await page.locator('#update-contents a').innerText(), 'Раздел');
    const added = [...posts, { slug, universeId: game.universeId }];
    await page.locator('#update-game-link').click();
    await checkFeed(game.universeId, added);
    await gameLink().click();
    await checkFeed(null, added);
    assert.equal(await page.locator('.update-card').count(), posts.length + 1);
    await page.emulateMedia({ colorScheme: 'dark' });
    for (const width of [390, 768, 1024, 1279, 1280, 1366, 1440, 1900]) {
      await page.setViewportSize({ width, height: 940 });
      await checkWidth();
      await checkCovers();
      const columns = width >= 1280 ? 3 : width > 680 ? 2 : 1;
      const cards = await page.locator('.update-card:visible').evaluateAll(nodes =>
        nodes.map(node => node.getBoundingClientRect().toJSON()));
      const row = cards.filter(card => card.y === cards[0].y);
      assert.equal(row.length, columns, 'Cards per row at ' + width + 'px');
      assert.ok(row.every((card, index) => !index || row[index - 1].right <= card.left));
      assert.ok(await page.locator('#updates-games span, .update-meta .update-tag').evaluateAll(labels =>
        labels.every(label => label.scrollWidth <= label.clientWidth + 1)), 'Game name overflow at ' + width + 'px');
      if (width >= 1280) {
        const nav = await games.boundingBox();
        const heading = await page.locator('.updates-heading').boundingBox();
        assert.ok(nav.x + nav.width <= row[0].x);
        assert.equal(heading.x, nav.x);
        assert.ok(nav.x <= width * 0.08, 'Game list too far from the left margin');
        console.log(width + 'px: ' + row.length + ' cards, game list at x=' + nav.x);
      }
      if (width === 1900) await capture('updates-three');
    }
    assert.deepEqual(errors, []);
    console.log('PASS: ' + posts.length + ' posts, ' + ids.length + ' game filters, related games, avatars, 16:9 covers, history, article links, Play, contents, themes, mobile, editor lock, create, upload and edit.');
  } finally {
    await browser?.close();
    preview?.close();
    admin?.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
