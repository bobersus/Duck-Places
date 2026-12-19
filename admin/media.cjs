const { randomUUID } = require('node:crypto');
const { pipeline } = require('node:stream/promises');
const blob = require('@vercel/blob');
const { mediaType, mediaFormat, checkMedia } = require('../scripts/editor-media.cjs');
const { fail } = require('../scripts/editor-posts.cjs');

// The Blob SDK uses Vercel OIDC and BLOB_STORE_ID. Keep the signing material on
// the server and delegate only PUT for this one fresh, size-limited pathname.
async function uploadToken(body) {
  const { size = 0, contentType } = body || {};
  const { extension } = mediaFormat(contentType, size);
  const filename = randomUUID() + '.' + extension;
  const pathname = 'media/' + filename;
  const scope = {
    pathname, allowedContentTypes: [contentType], maximumSizeInBytes: size, validUntil: Date.now() + 10 * 60000
  };
  const signing = await blob.issueSignedToken({ ...scope, operations: ['put'] });
  const { presignedUrl } = await blob.presignUrl(signing, {
    ...scope, access: 'private', operation: 'put', addRandomSuffix: false, allowOverwrite: false
  });
  return { pathname, presignedUrl, url: 'https://admin.duckplaces.com/api/media/' + filename };
}

// The browser uploads large files straight to Blob. Read back only an immutable,
// generated media key, never a URL, a filesystem path or client-supplied bytes.
async function completeUpload(input, publish) {
  const pathname = input?.pathname;
  const filename = typeof pathname === 'string' && pathname.startsWith('media/') && pathname.slice(6);
  const type = mediaType(filename);
  if (!type) fail(400, 'Неизвестный путь вложения.');
  const result = await blob.get(pathname, { access: 'private', useCache: false });
  if (!result) fail(404, 'Файл не найден. Повторите загрузку.');
  const { blob: metadata, stream } = result;
  if (!stream || metadata.pathname !== pathname || metadata.contentType !== type) {
    await stream?.cancel();
    fail(415, 'Проверьте тип загруженного файла.');
  }
  const { limit } = mediaFormat(type);
  if (metadata.size > limit) {
    await stream.cancel();
    fail(413, 'Превышен допустимый размер файла.');
  }
  const chunks = [];
  let length = 0;
  for await (const chunk of stream) {
    length += chunk.byteLength;
    if (length > limit) fail(413, 'Превышен допустимый размер файла.');
    chunks.push(chunk);
  }
  if (metadata.size && metadata.size !== length) fail(503, 'Файл загружен не полностью. Повторите загрузку.');
  const bytes = Buffer.concat(chunks, length);
  checkMedia(filename, bytes);
  const url = 'https://admin.duckplaces.com/api/' + pathname;
  if (!publish) return { url, github: false };
  await publish(filename, bytes);
  // Blob is immediately available even while GitHub Pages is rebuilding.
  return { url, github: true, assetPath: '/assets/updates/' + filename };
}

function byteRange(header, size) {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(header);
  if (!match || (!match[1] && !match[2])) return null;
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  return start <= end ? { start, end } : null;
}

async function serveMedia(req, res, filename) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (!['GET', 'HEAD'].includes(req.method)) {
    res.writeHead(405, { Allow: 'GET, HEAD' });
    return res.end();
  }
  const type = mediaType(filename);
  if (!type) return res.writeHead(404).end();

  const pathname = 'media/' + filename;
  const headers = {
    'Content-Type': type,
    'Content-Security-Policy': "default-src 'none'; sandbox",
    'Cross-Origin-Resource-Policy': 'cross-origin',
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'public, max-age=31536000, immutable'
  };
  const options = { access: 'private' };
  if (req.method === 'HEAD' || req.headers.range) {
    let metadata;
    try { metadata = await blob.head(pathname); }
    catch (error) {
      if (error instanceof blob.BlobNotFoundError) return res.writeHead(404).end();
      throw error;
    }
    if (req.method === 'HEAD') return res.writeHead(200, { ...headers, 'Content-Length': metadata.size }).end();
    const range = byteRange(req.headers.range, metadata.size);
    if (!range) return res.writeHead(416, { 'Content-Range': 'bytes */' + metadata.size }).end();
    options.headers = { Range: 'bytes=' + range.start + '-' + range.end };
  }

  const result = await blob.get(pathname, options);
  if (!result) return res.writeHead(404).end();
  // SDK 2.x normalizes successful GETs to 200 but retains the upstream range headers.
  const range = result.headers.get('content-range');
  if (range) headers['Content-Range'] = range;
  const length = result.headers.get('content-length');
  if (length) headers['Content-Length'] = length;
  res.writeHead(range ? 206 : 200, headers);
  await pipeline(result.stream, res);
}

module.exports = { uploadToken, completeUpload, serveMedia };
