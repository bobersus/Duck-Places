const { validatePost, applyPost, fail } = require('../scripts/editor-posts.cjs');

async function bodyOf(req, limit = 2048) {
  if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    fail(415, 'Ожидается JSON.');
  }
  if (Number(req.headers['content-length']) > limit) fail(413, 'Превышен размер запроса.');
  let data = req.body;
  if (data === undefined) {
    const chunks = [];
    let length = 0;
    for await (const chunk of req) {
      length += chunk.length;
      if (length > limit) fail(413, 'Превышен размер запроса.');
      chunks.push(chunk);
    }
    data = Buffer.concat(chunks).toString('utf8');
  }
  if (typeof data === 'string' || Buffer.isBuffer(data)) {
    try { data = JSON.parse(data); } catch { fail(400, 'Не удалось прочитать данные.'); }
  }
  if (Buffer.byteLength(JSON.stringify(data)) > limit) fail(413, 'Превышен размер запроса.');
  return data;
}

function createHandler({ auth, store, baseline, gameIds, media, publish }) {
  const hosts = new Set(['admin.duckplaces.com', 'duckplaces-admin.vercel.app']);
  const readPosts = async () => {
    const saved = await store.read('posts.json');
    if (!saved) return { value: baseline.slice(), etag: null };
    if (!Array.isArray(saved.value)) throw new Error('Invalid feed');
    return saved;
  };

  return async (req, res) => {
    const send = (status, data) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(data));
    };
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    try {
      const url = new URL(req.url, 'https://admin.duckplaces.com');
      const path = url.pathname === '/api/editor' ? '/api/' + url.searchParams.get('route') : url.pathname;
      const { method, headers } = req;
      const read = method === 'GET' || method === 'HEAD';
      if (read && path === '/api/feed') {
        res.setHeader('Access-Control-Allow-Origin', '*');
        const { value } = await readPosts();
        res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
        res.setHeader('Vercel-CDN-Cache-Control', 'public, s-maxage=15');
        return send(200, value);
      }
      if (read && path.startsWith('/api/media/')) {
        return await media.serveMedia(req, res, path.slice('/api/media/'.length));
      }
      if (!hosts.has(headers.host) || ((!read || headers.origin) && headers.origin !== 'https://' + headers.host)) {
        fail(403, 'Откройте редактор на admin.duckplaces.com.');
      }
      const header = headers.authorization || '';
      if (method === 'GET' && path === '/api/session') {
        return send(200, { method: 'email', site: 'https://duckplaces.com', directUpload: true,
          authenticated: await auth.authenticated(header), github: Boolean(publish) });
      }
      if (method === 'POST' && path === '/api/login/request') {
        const input = await bodyOf(req);
        return send(200, await auth.request(input?.email));
      }
      if (method === 'POST' && path === '/api/login/verify') {
        const input = await bodyOf(req);
        return send(200, await auth.verify(input?.transaction, input?.code));
      }
      if (!await auth.authenticated(header)) fail(401, 'Войдите в редактор.');
      if (method === 'POST' && path === '/api/logout') {
        await auth.logout(header);
        return send(200, { ok: true });
      }
      if (method === 'POST' && path === '/api/media') return send(201, await media.uploadToken(await bodyOf(req)));
      if (method === 'POST' && path === '/api/media/complete') {
        return send(201, await media.completeUpload(await bodyOf(req), publish));
      }
      if (method === 'GET' && path === '/api/posts') return send(200, (await readPosts()).value);
      const edit = /^\/api\/posts\/([a-z0-9-]+)$/.exec(path);
      if (!(path === '/api/posts' && method === 'POST') && !(edit && method === 'PUT')) fail(405, 'Метод не поддерживается.');
      const post = validatePost(await bodyOf(req, 1024 * 1024), gameIds);
      const { value, etag } = await readPosts();
      applyPost(value, post, edit?.[1]);
      await store.write('posts.json', value, etag);
      return send(edit ? 200 : 201, post);
    } catch (error) {
      if (res.headersSent || res.destroyed) return res.destroy();
      if ([400, 401, 403, 404, 405, 409, 413, 415, 429, 503].includes(error.status)) {
        return send(error.status, { error: error.message });
      }
      console.error('Editor request failed', error.name);
      return send(500, { error: 'Сервис временно недоступен. Повторите попытку.' });
    }
  };
}

module.exports = { createHandler };
