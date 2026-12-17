const { createHmac, randomBytes, randomInt, timingSafeEqual } = require('node:crypto');

const stateKey = 'login.json';
const minute = 60_000;
const randomToken = () => randomBytes(32).toString('base64url');
const invalidCode = 'Неверный или просроченный код. Проверьте письмо или запросите новый код.';

function deny(status, message) {
  throw Object.assign(new Error(message), { status });
}

function createLogin({ owner, sendCode, secret, store, now = Date.now }) {
  if (typeof owner !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(owner) || typeof sendCode !== 'function') {
    throw new Error('Проверьте адрес владельца и настройки отправки почты.');
  }
  if ((!Buffer.isBuffer(secret) && typeof secret !== 'string') || !secret.length ||
      typeof store?.read !== 'function' || typeof store?.write !== 'function') {
    throw new Error('Проверьте секрет и хранилище редактора.');
  }
  const recipient = owner.trim().toLowerCase();
  const digest = (purpose, value) => createHmac('sha256', secret)
    .update(recipient).update('\0').update(purpose).update('\0').update(value).digest('base64url');
  const ownerId = digest('email', recipient);
  const sessionId = header => typeof header === 'string' && /^Bearer [\w-]{43}$/.test(header)
    ? digest('session', header) : null;

  // Keep the challenge, attempt counter and sessions in one conditional write.
  // On a conflict, retry against fresh state before sending mail or returning a token.
  async function update(change) {
    for (let attempt = 0; attempt < 8; attempt++) {
      const current = await store.read(stateKey);
      const state = current ? structuredClone(current.value) : { cooldowns: [], sent: [], pending: null, sessions: [] };
      const time = now();
      state.cooldowns = state.cooldowns.filter(entry => entry.until > time);
      state.sent = state.sent.filter(stamp => stamp > time - 60 * minute);
      state.sessions = state.sessions.filter(entry => entry.expires > time);
      if (state.pending?.expires <= time) state.pending = null;
      const result = change(state, time);
      if (result === undefined) return;
      try {
        await store.write(stateKey, state, current ? current.etag : null);
        return result;
      } catch (error) {
        if (error.status !== 409) throw error;
      }
    }
    deny(503, 'Сервис входа временно занят. Попробуйте ещё раз.');
  }

  async function request(address) {
    const emailId = digest('email', typeof address === 'string' ? address.trim().toLowerCase() : '');
    const transaction = randomToken();
    const id = digest('transaction', transaction);
    const code = await update((state, time) => {
      if (state.cooldowns.some(entry => entry.id === emailId)) {
        deny(429, 'Слишком много запросов. Попробуйте позже.');
      }
      if (state.cooldowns.length >= 256) state.cooldowns.shift();
      state.cooldowns.push({ id: emailId, until: time + minute });
      if (emailId !== ownerId || state.sent.length >= 10 ||
          (state.sent.length && time - state.sent.at(-1) < minute)) return null;

      const digits = String(randomInt(1_000_000)).padStart(6, '0');
      state.pending = { id, hash: digest('code', transaction + digits), expires: time + 10 * minute, attempts: 5 };
      state.sent.push(time);
      return digits;
    });
    if (code) {
      try { await sendCode(code); }
      catch {
        await update(state => {
          if (state.pending?.id !== id) return;
          state.pending = null;
          return true;
        });
        console.warn('Не удалось отправить код редактора. Проверьте отправителя и ключ почтового сервиса.');
      }
    }
    return { transaction };
  }

  async function verify(transaction, code) {
    if (typeof transaction !== 'string' || !/^[\w-]{43}$/.test(transaction)) deny(403, invalidCode);
    const id = digest('transaction', transaction);
    const token = await update((state, time) => {
      if (state.pending?.id !== id) deny(403, invalidCode);
      if (typeof code !== 'string' || !/^\d{6}$/.test(code) ||
          !timingSafeEqual(Buffer.from(digest('code', transaction + code)), Buffer.from(state.pending.hash))) {
        if (--state.pending.attempts <= 0) state.pending = null;
        return null;
      }
      state.pending = null;
      const token = randomToken();
      if (state.sessions.length >= 16) state.sessions.shift();
      state.sessions.push({ id: sessionId('Bearer ' + token), expires: time + 8 * 60 * minute });
      return token;
    });
    if (!token) deny(403, invalidCode);
    return { token };
  }

  async function authenticated(header) {
    const id = sessionId(header);
    if (!id) return false;
    const current = await store.read(stateKey);
    return Boolean(current?.value.sessions.some(entry => entry.id === id && entry.expires > now()));
  }

  async function logout(header) {
    const id = sessionId(header);
    if (!id) return false;
    return Boolean(await update(state => {
      const index = state.sessions.findIndex(entry => entry.id === id);
      if (index < 0) return;
      state.sessions.splice(index, 1);
      return true;
    }));
  }

  return { request, verify, authenticated, logout };
}

module.exports = { createLogin };
