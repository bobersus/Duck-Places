const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { randomBytes, randomUUID, timingSafeEqual } = require('node:crypto');
const { validatePost, applyPost, fail } = require('./editor-posts.cjs');
const { serveFile, isSharedFile } = require('./serve-file.cjs');
const { createEmailLogin, editorSettings } = require('./editor-email.cjs');
const EDITOR_HOST = 'admin.duckplaces.localhost';

const editorFiles = new Map([
  ['/', 'scripts/editor/index.html'],
  ['/editor.css', 'scripts/editor/editor.css'],
  ['/editor.js', 'scripts/editor/editor.js']
]);
const MiB = 1024 * 1024;
const formats = new Map([
  ['image/png', ['png', b => b.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))]],
  ['image/jpeg', ['jpg', b => b.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'))]],
  ['image/gif', ['gif', b => /^GIF8[79]a/.test(b.toString('latin1', 0, 6))]],
  ['image/webp', ['webp', b => b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP']],
  ['video/mp4', ['mp4', b => b.toString('latin1', 4, 8) === 'ftyp' && /isom|iso[2-9]|mp4[12]|avc1|M4V |dash/.test(b.toString('latin1', 8, 64))]],
  ['video/webm', ['webm', b => b.subarray(0, 4).equals(Buffer.from('1a45dfa3', 'hex')) && b.subarray(4, 256).includes('webm')]]
]);

function json(res, status, value) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(value));
}

async function readBody(req, limit) {
  const error = 'Размер файла превышает ' + (limit / MiB) + ' МБ.';
  if (Number(req.headers['content-length']) > limit) fail(413, error);
  const chunks = [];
  let length = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    length += chunk.length;
    if (length > limit) fail(413, error);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, length);
}

function readPosts(file) {
  const posts = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!Array.isArray(posts)) fail(500, 'Проверьте формат updates.json.');
  return posts;
}

// Keep the read/modify/rename synchronous so two tabs can't drop each other's new posts.
function savePost(file, post, existingSlug) {
  const posts = readPosts(file);
  applyPost(posts, post, existingSlug);
  const tmp = file + '.' + randomUUID() + '.tmp';
  try {
    fs.writeFileSync(tmp, JSON.stringify(posts, null, 2) + '\n', { flag: 'wx', flush: true });
    fs.renameSync(tmp, file);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}

async function upload(req, root, type) {
  const format = formats.get(type);
  if (!format) fail(415, 'Допустимы PNG, JPEG, GIF, WebP, MP4 и WebM.');
  const [extension, matches] = format;
  const bytes = await readBody(req, (type.startsWith('video/') ? 50 : 10) * MiB);
  if (!matches(bytes)) fail(415, 'Содержимое файла не соответствует его формату.');
  const url = '/assets/updates/' + randomUUID() + '.' + extension;
  const destination = path.join(root, url);
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  await fs.promises.writeFile(destination, bytes, { flag: 'wx' });
  return { url };
}

async function readJson(req, limit) {
  if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    fail(415, 'Ожидается JSON.');
  }
  const bytes = await readBody(req, limit);
  try { return JSON.parse(bytes.toString('utf8')); }
  catch { fail(400, 'Не удалось прочитать данные.'); }
}

function createEditorServer({ root = path.resolve(__dirname, '..'), key, email, origin, site }) {
  if (!email && (!key || origin)) throw new Error('Missing editor authentication');
  root = fs.realpathSync(root);
  const auth = email ? createEmailLogin(email) : null;
  const expected = auth ? null : Buffer.from('Bearer ' + key);
  const postsFile = path.join(root, 'updates.json');
  const catalogue = ['script.js', 'assets/update-games.js'].map(file => fs.readFileSync(path.join(root, file), 'utf8')).join('\n');
  const games = vm.runInNewContext(catalogue + ';DUCK_PLACES_UPDATE_GAMES');
  const gameIds = new Set(games.map(game => game.universeId));

  const server = http.createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; frame-src 'none'; object-src 'none'; img-src 'self' https:; media-src 'self' https:");
    try {
      const hosts = origin ? [new URL(origin).host] : [EDITOR_HOST, '127.0.0.1'].map(name => name + ':' + req.socket.localPort);
      const expectedOrigin = origin || 'http://' + req.headers.host;
      const read = ['GET', 'HEAD'].includes(req.method);
      if (!hosts.includes(req.headers.host) || ((!read || req.headers.origin !== undefined) && req.headers.origin !== expectedOrigin) ||
          (!read && ![undefined, 'none', 'same-origin'].includes(req.headers['sec-fetch-site']))) fail(403, 'Запрос отклонён.');
      const route = req.url.split('?')[0];
      if (!route.startsWith('/api/')) {
        if (!read) fail(405, 'Метод не поддерживается.');
        const relative = isSharedFile(route) ? route.slice(1) : editorFiles.get(route);
        if (!relative || !await serveFile(req, res, root, relative)) fail(404, 'Файл не найден.');
        return;
      }
      const header = req.headers.authorization || '';
      const token = Buffer.from(header);
      const authenticated = auth ? auth.authenticated(header) :
        token.length === expected.length && timingSafeEqual(token, expected);
      if (authenticated) server.emit('editor-activity');
      if (route === '/api/session' && req.method === 'GET') {
        return json(res, 200, { authenticated, method: auth ? 'email' : 'local', site });
      }
      if (auth && req.method === 'POST' && route === '/api/login/request') {
        const data = await readJson(req, 2048);
        return json(res, 200, auth.request(data?.email));
      }
      if (auth && req.method === 'POST' && route === '/api/login/verify') {
        const data = await readJson(req, 2048);
        return json(res, 200, auth.verify(data?.transaction, data?.code));
      }
      if (!authenticated) fail(401, 'Войдите в редактор.');
      if (route === '/api/logout' && req.method === 'POST') {
        auth?.logout(header);
        server.emit('editor-logout');
        return json(res, 200, { ok: true });
      }

      const type = req.headers['content-type']?.split(';')[0].trim().toLowerCase();
      if (route === '/api/media' && req.method === 'POST') return json(res, 201, await upload(req, root, type));
      if (route === '/api/posts' && req.method === 'GET') return json(res, 200, readPosts(postsFile));
      const edit = /^\/api\/posts\/([a-z0-9-]+)$/.exec(route);
      if (!(route === '/api/posts' && req.method === 'POST') && !(edit && req.method === 'PUT')) fail(405, 'Метод не поддерживается.');
      const input = await readJson(req, MiB);
      const post = validatePost(input, gameIds);
      savePost(postsFile, post, edit?.[1]);
      json(res, edit ? 200 : 201, post);
    } catch (error) {
      if (res.headersSent || res.destroyed) return;
      req.resume();
      json(res, error.status || 500, { error: error.status ? error.message : 'Не удалось прочитать или сохранить файл. Проверьте проект и права доступа.' });
    }
  });
  server.emailEnabled = Boolean(auth);
  return server;
}

function createConfiguredEditor({ key }) {
  const root = path.resolve(__dirname, '..');
  // The desktop shortcut always uses the private loopback hostname.
  const { email } = editorSettings(root);
  return createEditorServer({ root, key, email });
}

module.exports = { createEditorServer, createConfiguredEditor, EDITOR_HOST };
if (require.main === module) {
  const key = randomBytes(32).toString('base64url');
  const settings = editorSettings(path.resolve(__dirname, '..'));
  const server = createEditorServer({ key, ...settings });
  server.on('error', error => {
    console.error(error.code === 'EADDRINUSE' ? 'Порт 4174 уже занят. Закройте предыдущий редактор и повторите запуск.' : error.message);
    process.exitCode = 1;
  });
  server.listen(4174, '127.0.0.1', () => {
    if (settings.origin) {
      console.log('Редактор ожидает HTTPS-запросы от обратного прокси для ' + settings.origin);
      return;
    }
    if (!server.emailEnabled) console.log('Личная ссылка для локального входа. Никому её не передавайте.');
    console.log('http://' + EDITOR_HOST + ':4174/' + (server.emailEnabled ? '' : '#key=' + key));
    console.log('Чтобы закрыть доступ, нажмите Ctrl+C.');

    // Let the editor's "Open on site" link work without a second terminal.
    const preview = require('./preview.cjs').createPreviewServer();
    preview.on('error', error => {
      console.warn(error.code === 'EADDRINUSE'
        ? 'Порт 4173 занят. Если сайт уже запущен через npm run dev, оставьте его открытым.'
        : 'Не удалось запустить предпросмотр. ' + error.message);
    });
    preview.listen(4173, '127.0.0.1', () => console.log('Лента обновлений http://127.0.0.1:4173/updates'));
  });
}
