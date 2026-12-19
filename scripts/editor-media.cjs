const { fail } = require('./editor-posts.cjs');

const MiB = 1024 * 1024;
const formats = {
  png: ['image/png', b => b.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))],
  jpg: ['image/jpeg', b => b.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'))],
  gif: ['image/gif', b => /^GIF8[79]a/.test(b.toString('latin1', 0, 6))],
  webp: ['image/webp', b => b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP'],
  mp4: ['video/mp4', b => b.toString('latin1', 4, 8) === 'ftyp' && /isom|iso[2-9]|mp4[12]|avc1|M4V |dash/.test(b.toString('latin1', 8, 64))],
  webm: ['video/webm', b => b.subarray(0, 4).equals(Buffer.from('1a45dfa3', 'hex')) && b.subarray(4, 256).includes('webm')]
};

function mediaType(filename) {
  const match = typeof filename === 'string' &&
    /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}\.([a-z0-9]+)$/.exec(filename);
  return match && Object.hasOwn(formats, match[1]) ? formats[match[1]][0] : null;
}

function mediaFormat(type, size) {
  const extension = Object.keys(formats).find(key => formats[key][0] === type);
  if (!extension) fail(415, 'Допустимы PNG, JPEG, GIF, WebP, MP4 и WebM.');
  const limit = (type.startsWith('video/') ? 50 : 10) * MiB;
  if (size !== undefined && (!Number.isSafeInteger(size) || size <= 0 || size > limit)) {
    fail(413, 'Выберите непустой файл до ' + limit / MiB + ' МБ.');
  }
  return { extension, limit };
}

// Keep the same allowlist and signature checks on both sides of the direct Blob upload.
function checkMedia(filename, bytes) {
  const { extension } = mediaFormat(mediaType(filename), bytes.length);
  if (!formats[extension][1](bytes)) fail(415, 'Содержимое файла не соответствует его формату.');
}

module.exports = { mediaType, mediaFormat, checkMedia };
