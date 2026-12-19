// Produce a standalone Vercel project. Never copy the local settings or the repository root.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const esbuild = require('esbuild');
require('./build-editor.cjs');
const root = path.resolve(__dirname, '..');
const out = path.join(root, 'preview/hosted');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const publicFiles = [
  'design.css', 'refinements.css', 'updates.css', 'theme.js', 'script.js', 'markdown.js',
  'assets/update-games.js', 'assets/games-data.js', 'assets/favicon.png', 'assets/logo-duck-places.png',
  'assets/game-placeholder.svg', 'vendor/markdown-it.min.js', 'vendor/markdown-it.LICENSE'
];
function copy(src, dest) {
  const target = path.join(out, dest);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.copyFileSync(path.join(root, src), target);
}
for (const file of publicFiles) copy(file, 'public/' + file);
for (const file of ['index.html', 'editor.css', 'editor.js', 'rich-text.min.js', 'rich-text.LICENSE.txt']) {
  copy('scripts/editor/' + file, 'public/' + file);
}
copy('admin/upload.js', 'public/upload.js');
copy('admin/vercel.json', 'vercel.json');
fs.writeFileSync(path.join(out, '.vercelignore'), '.env*\n.git*\n.vercel\nnode_modules\n');
fs.writeFileSync(path.join(out, 'package.json'), '{"name":"duckplaces-admin","private":true,"engines":{"node":"24.x"}}\n');
const games = vm.runInNewContext(read('script.js') + '\n' + read('assets/update-games.js') + '\n;DUCK_PLACES_UPDATE_GAMES');
esbuild.buildSync({
  entryPoints: [path.join(__dirname, 'entry.cjs')],
  outfile: path.join(out, 'api/editor.js'),
  bundle: true, platform: 'node', target: 'node24', format: 'cjs',
  define: { EDITOR_GAME_IDS: JSON.stringify(games.map(game => game.universeId)) }
});
