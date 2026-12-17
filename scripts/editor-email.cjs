const { mailSender } = require('./mail-sender.cjs');
const { randomInt, randomBytes, timingSafeEqual, createHmac } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const minute = 60_000;
const randomToken = () => randomBytes(32).toString('base64url');
function deny(status, message) {
  throw Object.assign(new Error(message), { status });
}

// Single-owner, single-process login. Restarting invalidates codes and sessions.
function createEmailLogin({ owner, sendCode, now = Date.now }) {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(owner) || typeof sendCode !== 'function') {
    throw new Error('Проверьте адрес владельца и настройки отправки почты.');
  }
  const sessions = new Map();
  const pepper = randomBytes(32);
  const digest = value => createHmac('sha256', pepper).update(value).digest();
  const recipient = digest(owner.trim().toLowerCase());
  let pending;
  const cooldowns = new Map();
  const ownerId = recipient.toString('hex');
  let sent = [];

  function request(address) {
    const time = now();
    sent = sent.filter(stamp => stamp > time - 60 * minute);
    const candidate = typeof address === 'string' ? address.trim().toLowerCase() : '';
    const id = digest(candidate).toString('hex');
    // A typo or an unrelated visitor must not block the owner's sign-in.
    if (time < cooldowns.get(id)) {
      deny(429, 'Слишком много запросов. Попробуйте позже.');
    }
    // Bound the cache equally for all addresses. Delivery limits survive eviction.
    cooldowns.delete(id);
    if (cooldowns.size >= 256) cooldowns.delete(cooldowns.keys().next().value);
    cooldowns.set(id, time + minute);
    const transaction = randomToken();
    // Unknown addresses get an indistinguishable response and never receive mail.
    // The destination is fixed in the server configuration, never supplied by a browser.
    if (id === ownerId && sent.length < 10 && (!sent.length || time - sent.at(-1) >= minute)) {
      const code = String(randomInt(1_000_000)).padStart(6, '0');
      pending = { transaction, hash: digest(code), expires: time + 10 * minute, attempts: 5 };
      sent.push(time);
      Promise.resolve().then(() => sendCode(code)).catch(() => {
        if (pending?.transaction === transaction) pending = null;
        console.warn('Не удалось отправить код редактора. Проверьте отправителя и ключ почтового сервиса.');
      });
    }
    return { transaction };
  }

  function verify(transaction, code) {
    const time = now();
    const message = 'Неверный или просроченный код. Проверьте письмо или запросите новый код.';
    if (!pending || transaction !== pending.transaction || time >= pending.expires) deny(403, message);
    if (typeof code !== 'string' || !/^\d{6}$/.test(code) || !timingSafeEqual(digest(code), pending.hash)) {
      if (--pending.attempts <= 0) pending = null;
      deny(403, message);
    }
    pending = null;
    const token = randomToken();
    if (sessions.size >= 16) sessions.delete(sessions.keys().next().value);
    sessions.set('Bearer ' + token, time + 8 * 60 * minute);
    return { token };
  }

  return {
    request, verify,
    authenticated: header => sessions.get(header) > now(),
    logout: header => sessions.delete(header)
  };
}

function editorSettings(root, env = process.env) {
  const configFile = path.join(root, '.editor-private', 'config.json');
  const local = fs.existsSync(configFile) ? JSON.parse(fs.readFileSync(configFile, 'utf8')) : {};
  const owner = env.EDITOR_OWNER_EMAIL || local.owner;
  const apiKey = env.RESEND_API_KEY || local.resendApiKey;
  const from = env.EDITOR_MAIL_FROM || local.from || 'Duck Places <onboarding@resend.dev>';
  const origin = env.EDITOR_ORIGIN || local.origin;
  const site = env.EDITOR_SITE_URL || local.site;
  // An internet-facing origin may never fall back to a desktop launch key.
  if (origin && (!apiKey || !owner || !site)) {
    throw new Error('Для внешнего доступа настройте почту владельца, отправку писем и адрес сайта.');
  }
  for (const address of [origin, site]) {
    if (address && (new URL(address).protocol !== 'https:' || new URL(address).origin !== address)) {
      throw new Error('Укажите HTTPS-адрес без пути и завершающего слеша.');
    }
  }
  if (!apiKey) return {};
  return { origin, site, email: { owner, sendCode: mailSender(owner, apiKey, from) } };
}

module.exports = { createEmailLogin, editorSettings };
