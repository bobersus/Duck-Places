const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { serveFile, isSharedFile } = require('./serve-file.cjs');

const publicFiles = new Set(['/style.css', '/client.js', '/effects.js', '/updates.js', '/updates.json']);
const pages = /^\/(index|games|careers|privacy-policy|404|updates)(?:\.html)?$/;
const media = /^\/assets\/(?:[a-z0-9_-]+\/)*[a-z0-9_-]+\.(?:png|jpe?g|gif|webp|svg|mp4|webm|pdf)$/i;

function createPreviewServer({ root = path.resolve(__dirname, '..') } = {}) {
  root = fs.realpathSync(root);
  return http.createServer(async (req, res) => {
    try {
      // Match the raw path to reject encoded slashes, dot segments and private files.
      const route = req.url.split('?')[0];
      if (/^\/api\/(games|game-icons|game-thumbnails)$/.test(route)) {
        res.status = code => { res.statusCode = code; return res; };
        res.json = body => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(body)); };
        return await require('..' + route + '.js')(req, res);
      }
      if (!['GET', 'HEAD'].includes(req.method)) return res.writeHead(405).end();
      const page = pages.exec(route);
      let file;
      if (route === '/') file = 'index.html';
      else if (page) file = page[1] + '.html';
      else if (isSharedFile(route) || publicFiles.has(route) || media.test(route)) file = route.slice(1);
      if (file && await serveFile(req, res, root, file)) return;
      if (!await serveFile(req, res, root, '404.html', 404)) res.writeHead(404).end();
    } catch {
      if (!res.headersSent && !res.destroyed) res.writeHead(500).end();
    }
  });
}

module.exports = { createPreviewServer };
if (require.main === module) {
  const port = Number(process.env.PORT || 4173);
  createPreviewServer().listen(port, '127.0.0.1', () => console.log('Duck Places local preview: http://127.0.0.1:' + port));
}
