const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const child = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { localGitPublisher } = require('../scripts/editor-git.cjs');

const repo = 'https://github.com/bobersus/Duck-Places.git';
const name = 'b8145a6f-6dd8-4b79-9cce-462851db11de.png';
const png = Buffer.from('89504e470d0a1a0a', 'hex');
const asset = 'assets/updates/' + name;

function fixture(t) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'duckplaces-git-test-'));
  const root = path.join(tmp, 'checkout');
  const remote = path.join(tmp, 'origin.git');
  // No network protocols, real credential helpers or user hooks in any test Git process.
  const old = process.env;
  process.env = { ...old, GIT_ALLOW_PROTOCOL: 'file', GIT_CONFIG_GLOBAL: path.join(tmp, 'empty'),
    GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_COUNT: '0' };
  t.after(() => {
    process.env = old;
    fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 3 });
  });
  const git = (cwd, ...args) => child.execFileSync('git', [
    '-c', 'user.name=Test', '-c', 'user.email=test@example.test', ...args
  ], { cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }).toString().trim();
  const local = (...args) => git(root, ...args);
  const origin = (...args) => git(remote, ...args);
  git(tmp, 'init', '--template=', '-b', 'main', root);
  fs.writeFileSync(path.join(root, 'updates.json'), '[]');
  local('add', 'updates.json');
  local('commit', '-m', 'Initial');
  git(tmp, 'clone', '--bare', '--template=', root, remote);
  origin('config', 'uploadpack.allowFilter', 'true');
  local('remote', 'add', 'origin', repo);
  const calls = [];
  const execFile = child.execFile;
  const fixture = { root, local, origin, calls };
  t.mock.method(child, 'execFile', (command, args, options, done) => {
    calls.push({ args, options });
    if (args.includes('push')) fixture.beforePush?.();
    const isolated = args.map(arg => arg === repo ? pathToFileURL(remote).href : arg);
    return execFile(command, isolated, options, done);
  });
  return fixture;
}

test('only the exact Duck Places origin with no other push destination enables publishing', t => {
  const { root, local } = fixture(t);
  for (const url of [repo, repo.slice(0, -4)]) {
    local('remote', 'set-url', 'origin', url);
    assert.equal(typeof localGitPublisher(root), 'function');
  }
  local('remote', 'set-url', '--push', 'origin', 'https://example.test/other');
  assert.equal(localGitPublisher(root), null);
  local('remote', 'remove', 'origin');
  assert.equal(localGitPublisher(root), null);
  local('remote', 'add', 'origin', repo + '/other');
  assert.equal(localGitPublisher(root), null);
});

test('a concurrent main update is preserved, and only the selected media is committed', async t => {
  const scope = fixture(t);
  const { root, local, origin, calls } = scope;
  fs.writeFileSync(path.join(root, 'updates.json'), 'staged draft');
  local('add', 'updates.json');
  fs.writeFileSync(path.join(root, 'updates.json'), 'unfinished draft');
  const before = [local('rev-parse', 'HEAD'), local('status', '--porcelain'), local('write-tree')];
  let concurrent;
  scope.beforePush = () => {
    if (concurrent) return;
    concurrent = origin('commit-tree', 'main^{tree}', '-p', 'main', '-m', 'Concurrent update');
    origin('update-ref', 'refs/heads/main', concurrent);
  };
  const publish = localGitPublisher(root);
  await assert.rejects(publish('../' + name, png), { status: 415 });
  await assert.rejects(publish(name, Buffer.from('not an image')), { status: 415 });
  assert.equal(calls.length, 0);
  await publish(name, png);
  assert.equal(origin('rev-parse', 'main^'), concurrent);
  assert.equal(origin('diff', '--name-only', 'main^', 'main'), asset);
  assert.equal(origin('show', 'main:updates.json'), '[]');
  const expectedBlob = createHash('sha1').update('blob ' + png.length + '\0').update(png).digest('hex');
  assert.equal(origin('rev-parse', 'main:' + asset), expectedBlob);
  assert.equal(origin('show', '-s', '--format=%ae', 'main'), 'bobersus@users.noreply.github.com');
  assert.deepEqual([local('rev-parse', 'HEAD'), local('status', '--porcelain'), local('write-tree')], before);
  assert.equal(fs.readFileSync(path.join(root, 'updates.json'), 'utf8'), 'unfinished draft');
  assert.equal(fs.existsSync(path.join(root, asset)), false);
  const tip = origin('rev-parse', 'main');
  await publish(name, png);
  await assert.rejects(publish(name, Buffer.concat([png, png])), { status: 409 });
  assert.equal(origin('rev-parse', 'main'), tip);
  assert.equal(calls.filter(c => c.args.includes('push')).length, 2);
  for (const { args, options } of calls) {
    assert.equal(fs.existsSync(options.cwd), false);
    assert.equal(options.env.GIT_TERMINAL_PROMPT, '0');
    assert.ok(!args.includes('--force'));
  }
});

test('ordinary push failures are reported without raw Git output or any lasting changes', async t => {
  const { root, origin, calls } = fixture(t);
  const tip = origin('rev-parse', 'main');
  origin('config', 'receive.hideRefs', 'refs/heads/main');
  await assert.rejects(localGitPublisher(root)(name, png), error =>
    error.status === 503 && error.message.includes('GitHub') && !error.message.includes(root));
  assert.equal(origin('rev-parse', 'main'), tip);
  assert.equal(calls.filter(c => c.args.includes('push')).length, 1);
  assert.ok(calls.every(c => !fs.existsSync(c.options.cwd)));
});
