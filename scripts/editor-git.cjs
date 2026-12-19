const child = require('node:child_process');
const fs = require('node:fs/promises');
const { existsSync } = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { checkMedia } = require('./editor-media.cjs');
const { fail } = require('./editor-posts.cjs');

const repo = 'https://github.com/bobersus/Duck-Places.git';
const branch = 'refs/heads/main';

function localGitPublisher(root) {
  const env = {
    ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never', GIT_ASKPASS: '',
    GIT_AUTHOR_NAME: 'Duck Places Editor', GIT_COMMITTER_NAME: 'Duck Places Editor',
    GIT_AUTHOR_EMAIL: 'bobersus@users.noreply.github.com', GIT_COMMITTER_EMAIL: 'bobersus@users.noreply.github.com'
  };
  // An editor launched from another Git command must never inherit its index or objects.
  for (const key of ['GIT_DIR', 'GIT_COMMON_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_OBJECT_DIRECTORY',
    'GIT_ALTERNATE_OBJECT_DIRECTORIES', 'GIT_SHALLOW_FILE', 'GIT_NAMESPACE']) delete env[key];
  // The desktop shortcut starts outside the developer shell. Use the same
  // bundled Git when Git for Windows is not on the desktop's search path.
  let executable = 'git';
  if (process.platform === 'win32') {
    const bundled = path.join(os.homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/native/git/cmd/git.exe');
    const installed = (process.env.PATH || '').split(path.delimiter)
      .filter(dir => path.isAbsolute(dir)).map(dir => path.join(dir, 'git.exe'));
    executable = [...installed, bundled].find(file => existsSync(file));
    if (!executable) return null;
  }
  const options = { env, windowsHide: true, encoding: 'utf8' };
  let url;
  try {
    const origin = (...args) => child.execFileSync(executable, args, {
      ...options, cwd: root, timeout: 5000, stdio: ['ignore', 'pipe', 'ignore']
    }).trim();
    url = origin('config', '--local', '--get-all', 'remote.origin.url');
    if ((url !== repo && url !== repo.slice(0, -4)) || origin('remote', 'get-url', '--push', '--all', 'origin') !== url) return null;
  } catch { return null; }

  return async (filename, bytes) => {
    checkMedia(filename, bytes);
    const asset = 'assets/updates/' + filename;
    const cwd = await fs.mkdtemp(path.join(os.tmpdir(), 'duckplaces-upload-'));
    const git = (args, input) => new Promise((resolve, reject) => {
      const command = child.execFile(executable, [
        '-c', 'credential.interactive=false', '-c', 'core.askPass=', '-c', 'core.hooksPath=' + path.join(cwd, 'hooks'),
        ...args
      ], { ...options, cwd, timeout: 120000 }, (error, stdout) => error ? reject(error) : resolve(stdout.trim()));
      // If Git exits early the callback above reports the failure.
      command.stdin.on('error', () => {});
      command.stdin.end(input);
    });
    try {
      // Only a private bare repository sees the uploaded bytes. Never stage the user's edits.
      await git(['init', '--bare', '--template=']);
      const blob = await git(['hash-object', '-w', '--stdin'], bytes);
      let previous;
      for (let attempt = 0; attempt < 3; attempt++) {
        await git(['fetch', '--depth=1', '--filter=blob:none', '--no-tags', url, branch]);
        const head = await git(['rev-parse', 'FETCH_HEAD']);
        if (head === previous) break;
        const existing = await git(['ls-tree', head, '--', asset]);
        if (existing === '100644 blob ' + blob + '\t' + asset) return;
        if (existing) fail(409, 'Файл с таким именем уже есть в GitHub.');
        await git(['read-tree', head]);
        await git(['update-index', '--add', '--cacheinfo', '100644,' + blob + ',' + asset]);
        const tree = await git(['write-tree', '--missing-ok']);
        const commit = await git(['commit-tree', tree, '-p', head, '-m', 'Add ' + asset]);
        try {
          await git(['push', '--no-follow-tags', url, commit + ':' + branch]);
          return;
        } catch { previous = head; } // Rebase just this upload if main advanced during the push.
      }
    } catch (error) {
      if (error.status === 409) throw error;
    } finally {
      await fs.rm(cwd, { recursive: true, force: true, maxRetries: 3 });
    }
    fail(503, 'Не удалось отправить файл в GitHub. Проверьте подключение и право записи в Duck-Places.');
  };
}

module.exports = { localGitPublisher };
