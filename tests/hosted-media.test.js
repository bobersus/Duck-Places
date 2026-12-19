// Use the editor's installed SDK with the network-facing methods replaced.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { createRequire } = require('node:module');
const { createHash } = require('node:crypto');
const http = require('node:http');
const vm = require('node:vm');
const fromAdmin = createRequire(require.resolve('../admin/media.cjs'));
const blob = fromAdmin('@vercel/blob');
const { uploadToken, completeUpload, serveMedia } = require('../admin/media.cjs');
const { githubPublisher } = require('../scripts/editor-github.cjs');

test('upload grants are restricted to a fresh media path, one MIME type and the file size', async t => {
  // Mock only the OIDC control-plane call. The SDK still validates the delegation and signs the URL.
  const sign = t.mock.method(blob, 'issueSignedToken', async scope => ({
    delegationToken: Buffer.from(JSON.stringify({ ...scope, storeId: 'localtest' })).toString('base64url') + '.test',
    clientSigningToken: 'server-only-test-key', validUntil: scope.validUntil
  }));
  const image = { contentType: 'image/png', size: 10 * 1024 * 1024 };
  for (const data of [null, { contentType: 'image/png' }, { ...image, contentType: 'text/html' }, { ...image, contentType: 'image/svg+xml' },
    { ...image, size: 0 }, { ...image, size: image.size + 1 }, { contentType: 'video/webm', size: 50 * 1024 * 1024 + 1 }]) {
    await assert.rejects(uploadToken(data), error => [413, 415].includes(error.status));
  }
  assert.equal(sign.mock.callCount(), 0);
  const result = await uploadToken({ ...image, pathname: 'login.json', allowOverwrite: true });
  assert.match(result.pathname, /^media\/[a-f0-9-]{36}\.png$/);
  assert.equal(result.url, 'https://admin.duckplaces.com/api/' + result.pathname);
  assert.deepEqual(Object.keys(result).sort(), ['pathname', 'presignedUrl', 'url']);
  assert.ok(!result.presignedUrl.includes('server-only-test-key'));
  const [constraints] = sign.mock.calls[0].arguments;
  assert.equal(constraints.pathname, result.pathname);
  assert.deepEqual(constraints.operations, ['put']);
  assert.equal(constraints.token, undefined);
  assert.deepEqual(constraints.allowedContentTypes, ['image/png']);
  assert.equal(constraints.maximumSizeInBytes, image.size);
  assert.ok(constraints.validUntil > Date.now() && constraints.validUntil <= Date.now() + 600000);
  const params = new URL(result.presignedUrl).searchParams;
  assert.equal(params.get('pathname'), result.pathname);
  assert.equal(params.get('vercel-blob-add-random-suffix'), 'false');
  assert.equal(params.get('vercel-blob-allow-overwrite'), 'false');
  assert.equal(params.get('vercel-blob-maximum-size-in-bytes'), String(image.size));
  assert.equal(params.get('vercel-blob-allowed-content-types'), 'image/png');
  assert.ok(params.has('vercel-blob-signature'));
  assert.notEqual((await uploadToken(image)).pathname, result.pathname);
  assert.match((await uploadToken({ contentType: 'video/mp4', size: 50 * 1024 * 1024 })).pathname, /\.mp4$/);
});

const name = 'b8145a6f-6dd8-4b79-9cce-462851db11de.mp4';
const pathname = 'media/' + name;
const film = Buffer.from('000000186674797069736f6d0000020069736f6d6d703432', 'hex');
const asset = 'assets/updates/' + name;
const githubUrl = 'https://api.github.com/repos/bobersus/Duck-Places/contents/' + asset;
const committed = {
  path: asset,
  size: film.length,
  sha: createHash('sha1').update('blob ' + film.length + '\0').update(film).digest('hex')
};

test('finalization reads the actual bytes of a private upload and commits them to a fixed GitHub path', async t => {
  const get = t.mock.method(blob, 'get', async (key, options) => {
    assert.equal(key, pathname);
    assert.deepEqual(options, { access: 'private', useCache: false });
    return { stream: new Response(film).body, blob: { pathname, size: film.length, contentType: 'video/mp4' } };
  });
  const request = t.mock.fn(async (url, init) => Response.json({ content: committed }, { status: 201 }));
  const publish = githubPublisher('fake-secret', request);
  const url = 'https://admin.duckplaces.com/api/' + pathname;
  assert.equal(githubPublisher('   '), null);
  assert.deepEqual(await completeUpload({ pathname }), { url, github: false });
  assert.equal(request.mock.callCount(), 0);
  const result = await completeUpload({ pathname, content: 'fake', branch: 'test', path: 'index.html' }, publish);
  assert.deepEqual(result, { url, github: true, assetPath: '/' + asset });
  assert.equal(get.mock.callCount(), 2);
  assert.equal(request.mock.callCount(), 1);
  const [target, init] = request.mock.calls[0].arguments;
  assert.equal(target, githubUrl);
  assert.equal(init.redirect, 'error');
  assert.equal(init.method, 'PUT');
  assert.equal(init.headers.Authorization, 'Bearer fake-secret');
  const input = JSON.parse(init.body);
  assert.equal(input.branch, 'main');
  assert.equal(input.sha, undefined);
  assert.deepEqual(Buffer.from(input.content, 'base64'), film);
  assert.ok(!JSON.stringify(result).includes('fake-secret'));
});

test('finalization rejects path traversal, spoofed extensions, incomplete and oversized Blobs', async t => {
  const publish = t.mock.fn();
  let result;
  const get = t.mock.method(blob, 'get', async () => result);
  for (const item of [null, {}, { pathname: 15 }, ...['posts.json', 'media/../login.json', 'media/x.png',
    'https://example.test/' + pathname, pathname + '.svg', pathname + '?x', pathname + '/file'].map(pathname => ({ pathname }))]) {
    await assert.rejects(completeUpload(item, publish), { status: 400 });
  }
  assert.equal(get.mock.callCount(), 0);
  await assert.rejects(completeUpload({ pathname }, publish), { status: 404 });
  for (const [metadata, bytes, status] of [
    [{ pathname: 'login.json' }, film, 415], [{ contentType: 'text/html' }, film, 415],
    [{}, Buffer.from('<script>'), 415], [{ size: 50 * 1024 * 1024 + 1 }, film, 413],
    [{ size: film.length + 1 }, film, 503]
  ]) {
    result = { stream: new Response(bytes).body, blob: { pathname, contentType: 'video/mp4', size: bytes.length, ...metadata } };
    await assert.rejects(completeUpload({ pathname }, publish), { status });
  }
  assert.equal(publish.mock.callCount(), 0);
});

test('GitHub create is idempotent and safe across branch races, conflicting files and upstream errors', async t => {
  const absent = () => new Response(null, { status: 404 });
  const conflict = () => new Response(null, { status: 409 });
  const created = () => Response.json({ content: committed }, { status: 201 });
  const sequence = [];
  const send = t.mock.fn(async () => sequence.shift()());
  const publish = githubPublisher('test-token', send);
  await assert.rejects(publish('../' + name, film), { status: 415 });
  await assert.rejects(publish(name, Buffer.from('invalid')), { status: 415 });
  assert.equal(send.mock.callCount(), 0);
  sequence.push(conflict, absent, created);
  await publish(name, film);
  assert.deepEqual(send.mock.calls.map(({ arguments: [url, { method }] }) => [method, url]),
    [['PUT', githubUrl], ['GET', githubUrl + '?ref=main'], ['PUT', githubUrl]]);
  sequence.push(() => new Response(null, { status: 422 }), () => Response.json(committed));
  await publish(name, film);
  sequence.push(conflict, () => Response.json({ ...committed, sha: 'different' }));
  await assert.rejects(publish(name, film), { status: 409 });
  for (const failure of [
    () => new Response('secret details', { status: 403 }), () => new Response(null, { status: 500 }),
    () => Response.json({ content: { ...committed, sha: 'wrong' } }, { status: 201 }),
    () => { throw new Error('test-token'); }
  ]) {
    sequence.push(failure);
    await assert.rejects(publish(name, film), err =>
      err.status === 503 && /GitHub/.test(err.message) && !/test-token|secret details/.test(err.message));
  }
  assert.deepEqual(sequence, []);
});

test('browser PUT uses the signed URL without editor credentials and returns only the stable public URL', async () => {
  const grant = { pathname: 'media/test.jpg', presignedUrl: 'https://blob.example.test/?signature=test', url: 'https://admin.duckplaces.com/api/media/test.jpg' };
  const file = new Blob(['image'], { type: 'image/jpeg' });
  let status = 200;
  class LocalRequest {
    upload = {};
    headers = {};
    open(method, url) {
      assert.equal(method, 'PUT');
      assert.equal(url, grant.presignedUrl);
    }
    setRequestHeader(name, value) { this.headers[name.toLowerCase()] = value; }
    send(body) {
      assert.equal(this.headers.authorization, undefined);
      assert.equal(this.headers['x-vercel-blob-access'], 'private');
      assert.equal(this.headers['content-type'], file.type);
      assert.equal(body, file);
      this.upload.onprogress({ loaded: 2, total: 4 });
      this.status = status;
      this.response = { pathname: grant.pathname };
      this.onload();
    }
  }
  const bundle = fromAdmin('esbuild').buildSync({
    entryPoints: [require.resolve('../admin/upload.js')], platform: 'browser',
    bundle: true, write: false, format: 'iife', globalName: 'uploader'
  });
  const { uploadMedia } = vm.runInNewContext(bundle.outputFiles[0].text + '\n;uploader', { XMLHttpRequest: LocalRequest });
  let percent;
  const result = await uploadMedia(file, grant, event => { percent = event.percentage; });
  assert.equal(percent, 50);
  assert.equal(result.url, grant.url);
  assert.deepEqual(Object.keys(result), ['url']);
  status = 403;
  await assert.rejects(uploadMedia(file, grant), /Не удалось загрузить файл/);
});

test('public media streams only UUID uploads and supports HEAD, seeking and suffix ranges', async t => {
  const name = '5bd07aee-3507-4e51-9b2c-9889a2c61ccd.mp4';
  const data = Buffer.from('0123456789');
  const head = t.mock.method(blob, 'head', async pathname => {
    if (pathname !== 'media/' + name) throw new blob.BlobNotFoundError();
    return { size: data.length };
  });
  const get = t.mock.method(blob, 'get', async (pathname, options) => {
    if (pathname !== 'media/' + name) return null;
    assert.equal(options.access, 'private');
    let bytes = data;
    const headers = new Headers();
    if (options.headers?.Range) {
      const [start, end] = options.headers.Range.slice(6).split('-').map(Number);
      bytes = data.subarray(start, end + 1);
      headers.set('content-range', 'bytes ' + start + '-' + end + '/' + data.length);
    }
    headers.set('content-length', String(bytes.length));
    return { statusCode: 200, headers, stream: new Response(bytes).body };
  });
  const server = http.createServer((req, res) => serveMedia(req, res, req.url.slice(1)));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const read = (file, options) => fetch('http://127.0.0.1:' + server.address().port + '/' + file, options);
  for (const invalid of ['login.json', 'posts.json', '..%2flogin.json', 'sub/' + name, name + '.svg', name + '.json']) {
    assert.equal((await read(invalid)).status, 404);
    assert.equal((await read(invalid, { method: 'HEAD' })).status, 404);
  }
  assert.equal((await read(name, { method: 'POST' })).status, 405);
  assert.equal(head.mock.callCount() + get.mock.callCount(), 0);
  const metadata = await read(name, { method: 'HEAD' });
  assert.equal(metadata.headers.get('content-length'), '10');
  assert.equal(metadata.headers.get('content-type'), 'video/mp4');
  assert.equal(metadata.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(get.mock.callCount(), 0);
  assert.equal(await (await read(name)).text(), data.toString());
  for (const [range, expected, span] of [['2-4', '234', '2-4'], ['8-', '89', '8-9'], ['-3', '789', '7-9']]) {
    const response = await read(name, { headers: { Range: 'bytes=' + range } });
    assert.equal(response.status, 206);
    assert.equal(response.headers.get('content-range'), 'bytes ' + span + '/10');
    assert.equal(await response.text(), expected);
  }
  const invalid = await read(name, { headers: { Range: 'bytes=11-' } });
  assert.equal(invalid.status, 416);
  assert.equal(invalid.headers.get('content-range'), 'bytes */10');
  const absent = name.replace('.mp4', '.jpg');
  assert.equal((await read(absent)).status, 404);
  assert.equal((await read(absent, { method: 'HEAD' })).status, 404);
});
