const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { createAccounts, md5, validLogin, userFile: userFileIn } = require('../backend/lib/ccp4Accounts');
const userFile = (storage, login) => userFileIn(path.join(storage, 'cofe-users'), login);

// A stand-in for jsCoFE's front end: "=register" makes <storage>/cofe-users/<login>.user
// the way jsCoFE's makeNewUser does (md5 of the given password, action chpwd).
function fakeFrontEnd(storage, { mails, mailBodies }) {
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => { body += d; });
    req.on('end', () => {
      const u = JSON.parse(body || '{}');
      res.setHeader('Content-Type', 'application/json');
      if (req.url !== '/=register') return res.end(JSON.stringify({ status: 'wrongRequest' }));
      const file = path.join(storage, 'cofe-users', `${u.login}.user`);
      if (fs.existsSync(file)) return res.end(JSON.stringify({ status: 'existingLogin' }));
      // jsCoFE mails the registration (with the password) to the given address.
      if (u.email) mails.push(u.pwd);
      mailBodies.push(u);
      fs.writeFileSync(file, JSON.stringify({ _type: 'UserData', name: u.name, email: u.email, login: u.login, pwd: md5(u.pwd), action: 'chpwd', role: 'user', settings: { onlogin: 'all_projects' } }, null, 2));
      return res.end(JSON.stringify({ status: 'ok' }));
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

async function setup() {
  const storage = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-st-'));
  fs.mkdirSync(path.join(storage, 'cofe-users'));
  const mails = [];
  const mailBodies = [];
  const server = await fakeFrontEnd(storage, { mails, mailBodies });
  const kept = new Map();
  const secrets = { get: async (k) => kept.get(k) || null, set: async (k, v) => { kept.set(k, v); return true; } };
  const saved = [];
  const store = { saveAccount: async (id, login, o) => { saved.push({ id, login, ...o }); } };
  const accounts = createAccounts({ secrets, store, getFe: async () => ({ usersDir: path.join(storage, 'cofe-users'), feUrl: `http://127.0.0.1:${server.address().port}` }) });
  return { storage, server, kept, saved, mails, mailBodies, accounts };
}

const user = { id: 7, username: 'ntm109', first_name: 'Ada', last_name: 'Lovelace', email: 'ada@example.org' };
const readUser = (storage, login) => JSON.parse(fs.readFileSync(userFile(storage, login), 'utf8'));

test('a missing account is made, the throw-away password is replaced, the real one is kept', async () => {
  const t = await setup();
  try {
    const r = await t.accounts.ensureAccount(user);
    assert.strictEqual(r.login, 'ntm109');
    assert.ok(r.password.length >= 24);
    const file = readUser(t.storage, 'ntm109');
    assert.strictEqual(file.pwd, md5(r.password));
    assert.strictEqual(file.action, 'none');
    assert.strictEqual(file.name, 'Ada Lovelace');
    assert.strictEqual(t.kept.get('pwd.7'), r.password);
    assert.strictEqual(t.mails.length, 0, 'jsCoFE was given no e-mail address, so it mails nobody');
    assert.notStrictEqual(file.pwd, md5(t.mailBodies[0].pwd), 'the throw-away password is not the real one');
    assert.strictEqual(file.email, 'ada@example.org', 'the real e-mail is written with the password');
    assert.strictEqual(t.saved[0].passwordSet, true);
  } finally { t.server.close(); }
});

test('a second sign-in changes nothing', async () => {
  const t = await setup();
  try {
    const a = await t.accounts.ensureAccount(user);
    const before = fs.readFileSync(userFile(t.storage, 'ntm109'), 'utf8');
    const b = await t.accounts.ensureAccount(user);
    assert.strictEqual(b.password, a.password);
    assert.strictEqual(fs.readFileSync(userFile(t.storage, 'ntm109'), 'utf8'), before);
    assert.strictEqual(t.mailBodies.length, 1);
    assert.strictEqual(t.saved[1].passwordSet, false);
  } finally { t.server.close(); }
});

test('two tabs at once make one account and one password', async () => {
  const t = await setup();
  try {
    const [a, b] = await Promise.all([t.accounts.ensureAccount(user), t.accounts.ensureAccount(user)]);
    assert.strictEqual(a.password, b.password);
    assert.strictEqual(t.mailBodies.length, 1);
  } finally { t.server.close(); }
});

test('an existing account of the facility (unknown password) gets the module password and keeps its data', async () => {
  const t = await setup();
  try {
    const file = userFile(t.storage, 'ntm109');
    fs.writeFileSync(file, JSON.stringify({ login: 'ntm109', pwd: md5('old secret'), action: 'none', licence: 'academic', feedback: 'accepted (2)', settings: { a: 1 } }), { mode: 0o640 });
    const r = await t.accounts.ensureAccount(user);
    const after = readUser(t.storage, 'ntm109');
    assert.strictEqual(after.pwd, md5(r.password));
    assert.strictEqual(after.licence, 'academic');
    assert.strictEqual(after.feedback, 'accepted (2)');
    assert.deepStrictEqual(after.settings, { a: 1 });
    assert.strictEqual(fs.statSync(file).mode & 0o777, 0o640);
    assert.strictEqual(t.mailBodies.length, 0, 'no registration, so no mail');
    assert.strictEqual(after.email, undefined, 'an existing account keeps its own e-mail data');
  } finally { t.server.close(); }
});

test('a password changed inside CCP4 Cloud is put back at the next sign-in', async () => {
  const t = await setup();
  try {
    const a = await t.accounts.ensureAccount(user);
    const file = userFile(t.storage, 'ntm109');
    const d = readUser(t.storage, 'ntm109');
    d.pwd = md5('chosen by the person');
    fs.writeFileSync(file, JSON.stringify(d));
    const b = await t.accounts.ensureAccount(user);
    assert.strictEqual(b.password, a.password);
    assert.strictEqual(readUser(t.storage, 'ntm109').pwd, md5(a.password));
  } finally { t.server.close(); }
});

test('a user name that CCP4 Cloud cannot use is refused before anything is written', async () => {
  const t = await setup();
  try {
    for (const bad of ['../etc/passwd', '1abc', 'a b', '', 'x'.repeat(65), 'a/b']) {
      await assert.rejects(t.accounts.ensureAccount({ ...user, username: bad }), /cannot be used as a CCP4 Cloud login/);
    }
    assert.deepStrictEqual(fs.readdirSync(path.join(t.storage, 'cofe-users')), []);
    assert.ok(validLogin('ntm109') && validLogin('a.b-c_d') && !validLogin('9x'));
  } finally { t.server.close(); }
});

test('when CCP4 Cloud is not running the sign-in says so and writes nothing', async () => {
  const t = await setup();
  t.server.close();
  const accounts = createAccounts({ secrets: { get: async () => null, set: async () => true }, store: { saveAccount: async () => {} },
    getFe: async () => ({ usersDir: path.join(t.storage, 'cofe-users'), feUrl: 'http://127.0.0.1:1' }) });
  await assert.rejects(accounts.ensureAccount(user));
  assert.deepStrictEqual(fs.readdirSync(path.join(t.storage, 'cofe-users')), []);
});
