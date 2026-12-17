const fs = require('node:fs');
const path = require('node:path');
const { pipeline } = require('node:stream/promises');

const mime = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'application/javascript',
  '.json': 'application/json; charset=utf-8', '.pdf': 'application/pdf', '.svg': 'image/svg+xml',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif',
  '.webp': 'image/webp', '.mp4': 'video/mp4', '.webm': 'video/webm'
};
const sharedFiles = new Set([
  '/design.css', '/refinements.css', '/updates.css', '/theme.js', '/script.js',
  '/vendor/markdown-it.min.js', '/markdown.js', '/assets/games-data.js', '/assets/update-games.js',
  '/assets/logo-duck-places.png', '/assets/favicon.png', '/assets/game-placeholder.svg'
]);
const imagePath = /^\/assets\/updates\/[a-z0-9][a-z0-9_-]*\.(?:png|jpe?g|gif|webp)$/i;
const videoPath = /^\/assets\/updates\/[a-z0-9][a-z0-9_-]*\.(?:mp4|webm)$/i;
function isSharedFile(route) {
  return sharedFiles.has(route) || imagePath.test(route) || videoPath.test(route);
}

// Each server allowlists its routes first. Never follow links to a different file.
async function serveFile(req, res, root, relative, status = 200) {
  const file = path.resolve(root, relative);
  const type = mime[path.extname(file).toLowerCase()];
  if (!type || !file.startsWith(root + path.sep)) return false;
  const stat = fs.statSync(file, { throwIfNoEntry: false });
  if (!stat?.isFile() || fs.realpathSync(file) !== file) return false;
  const headers = {
    'Content-Type': type, 'Content-Length': stat.size,
    'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'
  };
  let range;
  if (type.startsWith('video/')) {
    headers['Accept-Ranges'] = 'bytes';
    const match = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
    if (req.method === 'GET' && match && (match[1] || match[2])) {
      const start = match[1] ? Number(match[1]) : Math.max(0, stat.size - Number(match[2]));
      const end = match[1] && match[2] ? Math.min(Number(match[2]), stat.size - 1) : stat.size - 1;
      if (start > end) {
        res.writeHead(416, { 'Content-Range': 'bytes */' + stat.size });
        res.end();
        return true;
      }
      headers['Content-Length'] = end - start + 1;
      headers['Content-Range'] = 'bytes ' + start + '-' + end + '/' + stat.size;
      range = { start, end };
    }
  }
  res.writeHead(range ? 206 : status, headers);
  if (req.method === 'HEAD') res.end();
  else await pipeline(fs.createReadStream(file, range), res);
  return true;
}

module.exports = { serveFile, isSharedFile, imagePath };
