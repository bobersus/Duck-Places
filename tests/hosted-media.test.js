// Use the editor's installed SDK with the network-facing methods replaced.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { createRequire } = require('node:module');
const http = require('node:http');
const vm = require('node:vm');
const fromAdmin = createRequire(require.resolve('../admin/media.cjs'));
const blob = fromAdmin('@vercel/blob');
const { uploadToken, serveMedia } = require('../admin/media.cjs');

test('upload grants are restricted to a fresh media path, one MIME type and the file size', async t => {
  // Mock only the OIDC control-plane call. The SDK still validates the delegation and signs the URL.
  const sign = t.mock.method(blob, 'issueSignedToken', async scope => ({
    delegationToken: Buffer.from(JSON.stringify({ ...scope, storeId: 'localtest' })).toString('base64url') + '.test',
    clientSigningToken: 'server-only-test-key', validUntil: scope.validUntil
  }));
  const image = { contentType: 'image/png', size: 10 * 1024 * 1024 };
  for (const data of [null, { ...image, contentType: 'text/html' }, { ...image, contentType: 'image/svg+xml' },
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
