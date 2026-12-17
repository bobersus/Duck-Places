const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createLogin } = require('../admin/login.cjs');

const owner = 'owner@example.test';
const minute = 60_000;

function fixture() {
  let time = 0;
  const inbox = [];
  const blobs = new Map();
  const store = {
    async read(key) { return structuredClone(blobs.get(key) ?? null); },
    async write(key, value, etag) {
      const current = blobs.get(key)?.etag ?? null;
      if (current !== etag) throw Object.assign(new Error('Conflict'), { status: 409 });
      blobs.set(key, { value: structuredClone(value), etag: (current ?? 0) + 1 });
    }
  };
  const login = overrides => createLogin({
    owner, secret: 'test-only-key-for-in-memory-store', store, now: () => time,
    sendCode: async code => inbox.push(code), ...overrides
  });
  return { login, inbox, blobs, store, advance(ms) { time += ms; } };
}

test('hosted sign-in survives restarts without storing plaintext credentials', async () => {
  const { login, inbox, blobs } = fixture();
  const { transaction } = await login().request('  ' + owner.toUpperCase() + '  ');
  assert.match(inbox[0], /^\d{6}$/);
  const stored = JSON.stringify([...blobs]);
  for (const value of [owner, transaction, inbox[0]]) assert.ok(!stored.includes(JSON.stringify(value)));
  const { token } = await login().verify(transaction, inbox[0]);
  const header = 'Bearer ' + token;
  assert.ok(!JSON.stringify([...blobs]).includes(token));
  assert.equal(await login().authenticated(header), true);
  assert.equal(await login().authenticated(token), false);
  assert.equal(await login({ secret: 'rotated-test-key' }).authenticated(header), false);
  assert.equal(await login({ owner: 'other@example.test' }).authenticated(header), false);
  await assert.rejects(login().verify(transaction, inbox[0]), { status: 403 });
  assert.equal(await login().logout(header), true);
  assert.equal(await login().authenticated(header), false);
  assert.equal(await login().logout(header), false);
});

test('unrelated addresses get matching responses and independent cooldowns, delivery caps survive eviction', async () => {
  const { login, inbox, advance } = fixture();
  const unknown = await login().request('visitor@example.test');
  assert.deepEqual(Object.keys(unknown), ['transaction']);
  assert.equal(inbox.length, 0);
  await assert.rejects(login().request('visitor@example.test'), { status: 429 });
  await login().request(owner);
  await assert.rejects(login().request(owner), { status: 429 });
  for (let i = 0; i < 260; i++) await login().request('visitor' + i + '@example.test');
  await login().request(owner);
  assert.equal(inbox.length, 1);
  for (let i = 0; i < 10; i++) {
    advance(minute);
    await login().request(owner);
  }
  assert.equal(inbox.length, 10);
  advance(50 * minute);
  await login().request(owner);
  assert.equal(inbox.length, 11);
});

test('concurrent requests send one email and only one verification can consume the code', async () => {
  const { login, inbox } = fixture();
  const requests = await Promise.allSettled([login().request(owner), login().request(owner)]);
  assert.equal(inbox.length, 1);
  assert.equal(requests.find(result => result.status === 'rejected').reason.status, 429);
  const { transaction } = requests.find(result => result.status === 'fulfilled').value;
  const attempts = await Promise.allSettled([login().verify(transaction, inbox[0]), login().verify(transaction, inbox[0])]);
  assert.equal(attempts.find(result => result.status === 'rejected').reason.status, 403);
  const { token } = attempts.find(result => result.status === 'fulfilled').value;
  assert.equal(await login().authenticated('Bearer ' + token), true);
});

test('failed attempts are counted atomically, fresh codes replace old ones and expire in ten minutes', async () => {
  const { login, inbox, advance } = fixture();
  const first = await login().request(owner);
  const wrong = inbox[0] === '123456' ? '123457' : '123456';
  await Promise.all(Array.from({ length: 5 }, () =>
    assert.rejects(login().verify(first.transaction, wrong), { status: 403 })));
  await assert.rejects(login().verify(first.transaction, inbox[0]), { status: 403 });
  advance(minute);
  const second = await login().request(owner);
  advance(minute);
  const third = await login().request(owner);
  await assert.rejects(login().verify(second.transaction, inbox[1]), { status: 403 });
  advance(10 * minute);
  await assert.rejects(login().verify(third.transaction, inbox[2]), { status: 403 });
});

test('sessions are capped at sixteen, expire after eight hours and survive unrelated logouts', async () => {
  const { login, inbox, advance } = fixture();
  const headers = [];
  for (let i = 0; i < 17; i++) {
    advance(6 * minute);
    const { transaction } = await login().request(owner);
    const { token } = await login().verify(transaction, inbox[i]);
    headers.push('Bearer ' + token);
  }
  assert.equal(await login().authenticated(headers[0]), false);
  assert.equal(await login().authenticated(headers[1]), true);
  await Promise.all([login().logout(headers[1]), login().logout(headers[2])]);
  for (const header of headers.slice(1, 3)) assert.equal(await login().authenticated(header), false);
  advance(8 * 60 * minute - 1);
  assert.equal(await login().authenticated(headers.at(-1)), true);
  advance(1);
  assert.equal(await login().authenticated(headers.at(-1)), false);
});

test('mail is awaited after committing and a late delivery failure leaves the newer challenge intact', async t => {
  t.mock.method(console, 'warn', () => {});
  const { login, inbox, blobs, advance } = fixture();
  const started = Promise.withResolvers();
  const delivery = Promise.withResolvers();
  let finished = false;
  const slow = login({ sendCode() { started.resolve(blobs.size); return delivery.promise; } });
  const first = slow.request(owner).then(() => { finished = true; });
  assert.equal(await started.promise, 1);
  advance(minute);
  const next = await login().request(owner);
  assert.equal(finished, false);
  delivery.reject(new Error('Delivery failed'));
  await first;
  assert.ok((await login().verify(next.transaction, inbox[0])).token);
});

test('a failed delivery cancels its challenge and a failed write cannot send a code', async t => {
  t.mock.method(console, 'warn', () => {});
  const { login, store, inbox, advance } = fixture();
  let undelivered;
  const failed = login({ sendCode(code) { undelivered = code; throw new Error('No mail'); } });
  const { transaction } = await failed.request(owner);
  await assert.rejects(login().verify(transaction, undelivered), { status: 403 });
  advance(minute);
  store.write = async () => { throw Object.assign(new Error('Conflict'), { status: 409 }); };
  await assert.rejects(login().request(owner), { status: 503 });
  assert.equal(inbox.length, 0);
});
