const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { once } = require('node:events');
const { randomBytes, createHash } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { createConfiguredEditor, EDITOR_HOST } = require('./editor-server.cjs');
const { createPreviewServer } = require('./preview.cjs');

function openBrowser(url) {
  const powershell = path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  // Pass the local link through stdin so the launcher command line has no key.
  execFileSync(powershell, ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command',
    "$ErrorActionPreference = 'Stop'; Start-Process -FilePath ([Console]::In.ReadToEnd())"
  ], { input: url, windowsHide: true, timeout: 15000, stdio: ['pipe', 'ignore', 'pipe'] });
}

async function listen(server, ...args) {
  server.listen(...args);
  await once(server, 'listening');
}

// An existing instance opens the browser itself. The pipe only carries a signal and an acknowledgement.
function requestOpen(pipe) {
  return new Promise((resolve, reject) => {
    const client = net.connect(pipe, () => client.write('O'));
    client.setTimeout(20000, () => client.destroy());
    client.on('error', reject);
    client.on('close', () => reject(new Error('The editor did not respond.')));
    client.once('data', reply => {
      if (reply.toString() === 'Y') resolve();
      client.destroy();
    });
  });
}

async function openEditor({
  open = openBrowser, makeEditor = createConfiguredEditor, editorPort = 4174, previewPort = 4173,
  idleMs = 30 * 60 * 1000, instance = __dirname
} = {}) {
  const id = createHash('sha256').update(os.homedir()).update(instance).digest('hex').slice(0, 24);
  const pipe = process.platform === 'win32' ? '\\\\.\\pipe\\duck-places-' + id : path.join(os.tmpdir(), 'duck-places-' + id + '.sock');
  const key = randomBytes(32).toString('base64url');
  let editor, preview, ready, timer;

  function close() {
    clearTimeout(timer);
    editor?.off('editor-activity', resetIdle);
    for (const server of [channel, editor, preview]) {
      if (server?.listening) server.close();
    }
  }
  function resetIdle() {
    clearTimeout(timer);
    timer = setTimeout(close, idleMs);
  }
  async function start() {
    editor = makeEditor({ key });
    await listen(editor, editorPort, '127.0.0.1');
    editor.on('editor-activity', resetIdle);
    preview = createPreviewServer();
    try { await listen(preview, previewPort, '127.0.0.1'); }
    catch (error) {
      if (error.code !== 'EADDRINUSE') throw error;
      preview = null; // An independently launched preview keeps its own lifetime.
    }
  }
  async function show() {
    await ready;
    const fragment = editor.emailEnabled ? '' : '#key=' + key;
    await open('http://' + EDITOR_HOST + ':' + editor.address().port + '/' + fragment);
    resetIdle();
  }

  const channel = net.createServer(socket => {
    socket.setTimeout(20000, () => socket.destroy());
    socket.on('error', () => socket.destroy());
    socket.once('data', async request => {
      if (request.toString() !== 'O') return socket.destroy();
      try { await show(); socket.end('Y'); }
      catch { socket.end('N'); }
    });
  });
  try { await listen(channel, pipe); }
  catch (error) {
    if (!['EADDRINUSE', 'EACCES'].includes(error.code)) throw error;
    return requestOpen(pipe);
  }
  try {
    ready = start();
    await show();
    return { editor, preview, close };
  } catch (error) {
    close();
    throw error;
  }
}

module.exports = { openEditor };
if (require.main === module) {
  openEditor().catch(() => { process.exitCode = 1; });
}
