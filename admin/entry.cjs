const { createHandler } = require('./handler.cjs');
const { createLogin } = require('./login.cjs');
const { mailSender } = require('../scripts/mail-sender.cjs');
const { githubPublisher } = require('../scripts/editor-github.cjs');
const store = require('./store.cjs');
const media = require('./media.cjs');
const baseline = require('../updates.json');

const owner = process.env.EDITOR_OWNER_EMAIL;
const secret = process.env.EDITOR_LOGIN_SECRET;
const key = process.env.RESEND_API_KEY;
const from = process.env.EDITOR_MAIL_FROM;
if (!owner || !secret || !key || !from || !process.env.BLOB_STORE_ID) throw new Error('Incomplete editor configuration');
const auth = createLogin({ owner, secret, store, sendCode: mailSender(owner, key, from) });
// The build supplies only public universe IDs. Secrets are resolved at runtime.
module.exports = createHandler({
  auth, store, baseline, gameIds: new Set(EDITOR_GAME_IDS), media,
  publish: githubPublisher(process.env.EDITOR_GITHUB_TOKEN)
});
