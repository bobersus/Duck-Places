const { createHash } = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');
const { fail } = require('./editor-posts.cjs');
const { checkMedia } = require('./editor-media.cjs');

const contents = 'https://api.github.com/repos/bobersus/Duck-Places/contents/';

// Only the server has the fine-grained token. No branch, path, commit message or
// GitHub credentials are accepted from the browser.
function githubPublisher(token, send = fetch) {
  if (!token?.trim()) return null;
  const headers = {
    Authorization: 'Bearer ' + token.trim(),
    Accept: 'application/vnd.github+json',
    'User-Agent': 'Duck-Places-Editor',
    'Content-Type': 'application/json',
    'X-GitHub-Api-Version': '2026-03-10'
  };
  return async (filename, bytes) => {
    checkMedia(filename, bytes);
    const path = 'assets/updates/' + filename;
    const url = contents + path;
    const sha = createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex');
    const options = { headers, redirect: 'error', signal: AbortSignal.timeout(90_000) };
    // Omitting sha makes this create-only. Never replace an existing asset.
    const body = JSON.stringify({ message: 'Add update media ' + filename, branch: 'main', content: bytes.toString('base64') });
    const sameFile = item => item?.path === path && item.sha === sha && item.size === bytes.length;
    const unavailable = 'Не удалось сохранить файл в GitHub. Повторите загрузку.';
    async function request(target, init) {
      try {
        const response = await send(target, { ...options, ...init });
        if (response.ok) return { status: response.status, data: await response.json() };
        await response.body?.cancel();
        return { status: response.status };
      } catch {
        fail(503, unavailable);
      }
    }

    for (let attempt = 0; attempt < 3; attempt++) {
      const { status, data } = await request(url, { method: 'PUT', body });
      if (status === 201 && sameFile(data?.content)) return;
      if ([401, 403, 404].includes(status)) {
        fail(503, 'GitHub отклонил загрузку. Проверьте права на запись в bobersus/Duck-Places и ветку main.');
      }
      if (status !== 409 && status !== 422) fail(503, unavailable);
      // Another request may have moved main, or this upload may have already
      // completed. Retrying is safe only when the path is still unused.
      const existing = await request(url + '?ref=main', {
        method: 'GET', headers: { ...headers, Accept: 'application/vnd.github.object+json' }
      });
      if (sameFile(existing.data)) return;
      if (existing.data) fail(409, 'Файл с этим именем уже есть в GitHub. Загрузите файл заново.');
      if (existing.status !== 404 || status !== 409) fail(503, unavailable);
      if (attempt < 2) await delay(150 * (attempt + 1));
    }
    fail(503, unavailable);
  };
}

module.exports = { githubPublisher };
