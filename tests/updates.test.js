const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const window = { markdownit: require('../vendor/markdown-it.min.js') };
vm.runInNewContext(fs.readFileSync('markdown.js', 'utf8'), { window });
const { render } = window.DuckMarkdown;

test('Markdown produces plain excerpts and stable, unique links for repeated headings', () => {
  const { html, excerpt, sections, minutes } = render([
    '# Новая **игра**!', 'The *first* [update](/updates).', '![cover](/assets/updates/cover.jpg)',
    '## Новая игра!', '### More', '- Hello', '- World'
  ].join('\n\n'));
  assert.equal(excerpt, 'The first update.\nHello\nWorld');
  assert.match(html, /The <em>first<\/em> <a href="\/updates">update<\/a>/);
  assert.doesNotMatch(html, /<h1/);
  assert.equal(sections.length, 3);
  assert.equal(sections[0].id, 'section-новая-игра');
  assert.equal(sections[0].text, 'Новая игра!');
  assert.equal(sections[1].id, 'section-новая-игра-2');
  assert.equal(sections[2].level, 3);
  for (const { id } of sections) assert.ok(html.includes('id="' + id + '"'));
  assert.equal(minutes, 1);
  assert.equal(render('test '.repeat(221)).minutes, 2);
});

test('image syntax embeds images and playable local or HTTPS video without accepting raw HTML', () => {
  const { html } = render([
    '![Level](/assets/updates/level.webp)', '![Gameplay](/assets/updates/game.mp4)',
    '![Trailer](https://example.com/trailer.webm?t=123&v=1)', '<script>alert(1)</script>',
    '<iframe src="https://example.com"></iframe>', '[bad](javascript:alert(1))',
    '![bad](data:text/html;base64,YQ==)', '![bad](//example.com/test.jpg)',
    '![bad](http://example.com/photo.png)', '![bad](/api/posts)'
  ].join('\n\n'));
  assert.equal(html.match(/<img /g).length, 1);
  assert.match(html, /src="\/assets\/updates\/level.webp" alt="Level"/);
  assert.equal(html.match(/<video controls playsinline/g).length, 2);
  assert.match(html, /src="https:\/\/example.com\/trailer.webm\?t=123&amp;v=1"/);
  assert.doesNotMatch(html, /<script|<iframe|href="javascript:|src="data:|src="\/api/);
});

const updateGames = fs.readFileSync('assets/update-games.js', 'utf8') + '\n;DUCK_PLACES_UPDATE_GAMES';

test('Home, Updates and the editor load the same archive after the main catalogue', () => {
  for (const file of ['index.html', 'updates.html', 'scripts/editor/index.html']) {
    const markup = fs.readFileSync(file, 'utf8');
    assert.match(markup, /src="\/script\.js"[\s\S]*src="\/assets\/update-games\.js"/, file);
  }
  assert.match(fs.readFileSync('updates.html', 'utf8'), /Online<\/dt><dd id="update-online"/);
  const archive = vm.runInNewContext(updateGames, { DUCK_PLACES_GAMES: [] });
  assert.ok(archive.length > 0);
  assert.equal(new Set(archive.map(game => game.universeId)).size, archive.length);
  for (const game of archive) {
    assert.deepEqual(Object.keys(game).sort(), ['name', 'placeId', 'playing', 'universeId', 'visits']);
    assert.ok(game.name.trim() && Number.isSafeInteger(game.placeId) && Number.isSafeInteger(game.universeId));
    assert.ok(Number.isFinite(game.playing) && Number.isFinite(game.visits));
  }
  const configured = Object.freeze([{ universeId: archive[0].universeId, placeId: 123 }]);
  const merged = vm.runInNewContext(updateGames, { DUCK_PLACES_GAMES: configured });
  assert.equal(merged.length, archive.length);
  assert.equal(merged[0], configured[0]);
});

test('the public feed links to configured games, available artwork and unique article addresses', () => {
  const posts = JSON.parse(fs.readFileSync('updates.json', 'utf8'));
  const games = vm.runInNewContext(fs.readFileSync('script.js', 'utf8') + '\n' + updateGames);
  const catalogue = new Set(games.map(game => game.universeId));
  assert.equal(catalogue.size, games.length);
  assert.equal(new Set(posts.map(p => p.slug)).size, posts.length);
  for (const post of posts) {
    assert.match(post.slug, /^[a-z0-9]+(-[a-z0-9]+)*$/);
    assert.ok(post.title && post.body);
    assert.equal(new Date(post.date).toISOString().slice(0, 10), post.date);
    const ids = [post.universeId, ...(post.relatedGameIds || [])];
    assert.equal(new Set(ids).size, ids.length, post.slug);
    for (const id of ids) assert.ok(catalogue.has(id), post.slug + ' references a missing game ' + id);
    const { html } = render(post.body);
    for (const [, id] of html.matchAll(/href="\/updates\?game=(\d+)"/g)) {
      assert.ok(posts.some(p => p.universeId === Number(id) || p.relatedGameIds?.includes(Number(id))), post.slug);
    }
    const sources = [...html.matchAll(/src="(\/assets\/[^"]+)"/g)].map(m => m[1]);
    for (const src of [post.cover, ...sources]) {
      if (src.startsWith('/assets/')) assert.ok(fs.existsSync('.' + src), src);
    }
  }
});
