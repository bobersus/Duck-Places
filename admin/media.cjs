const { randomUUID } = require('node:crypto');
const { pipeline } = require('node:stream/promises');
const blob = require('@vercel/blob');

const types = {
  jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp',
  gif: 'image/gif', mp4: 'video/mp4', webm: 'video/webm'
};
const mediaName = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}\.([a-z0-9]+)$/;

// The Blob SDK uses Vercel OIDC and BLOB_STORE_ID. Keep the signing material on
// the server and delegate only PUT for this one fresh, size-limited pathname.
async function uploadToken(body) {
  const extension = Object.keys(types).find(key => types[key] === body?.contentType);
  if (!extension) throw Object.assign(new Error('Формат файла не поддерживается.'), { status: 415 });
  const { size, contentType } = body;
  const limit = contentType.startsWith('video/') ? 50 : 10;
  if (!Number.isSafeInteger(size) || size <= 0 || size > limit * 1024 * 1024) {
    throw Object.assign(new Error('Выберите непустой файл до ' + limit + ' МБ.'), { status: 413 });
  }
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
  const match = typeof filename === 'string' && mediaName.exec(filename);
  if (!match || !Object.hasOwn(types, match[1])) return res.writeHead(404).end();

  const pathname = 'media/' + filename;
  const headers = {
    'Content-Type': types[match[1]],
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

module.exports = { uploadToken, serveMedia };
