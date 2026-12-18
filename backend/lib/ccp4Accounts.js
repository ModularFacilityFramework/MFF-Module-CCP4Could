// The CCP4 Cloud (jsCoFE) side of "signed in with the MFF login": one account
// per MFF user (login = MFF user name) and a random password the module keeps.
//
// What jsCoFE 1.7.024 offers (checked in its code): its admin requests cannot
// set a chosen password (resetUser_admin makes a random one and e-mails it).
// So:
//   - a missing account is made with jsCoFE's own "=register" request, with a
//     throw-away password (jsCoFE e-mails and logs that one, so it must be
//     useless afterwards);
//   - the real random password is then written as its md5 hash (jsCoFE's own
//     hashing) into the account file <users folder>/<login>.user, the
//     same field the "change password" page writes. jsCoFE reads that file at
//     every login, so nothing is restarted and no CCP4 Cloud code changes.
// Everything that touches jsCoFE is in this file, so it can be swapped.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const http = require('http');

// jsCoFE's own rule for a login name (its login page): latin letters, numbers,
// underscores, dashes and dots, starting with a letter.
const LOGIN_RE = /^[A-Za-z][A-Za-z0-9._-]{0,63}$/;

const md5 = (text) => crypto.createHash('md5').update(text).digest('hex');
const newPassword = () => crypto.randomBytes(24).toString('base64url');

function validLogin(login) {
  return typeof login === 'string' && LOGIN_RE.test(login);
}

function userFile(usersDir, login) {
  if (!validLogin(login)) throw new Error('This user name cannot be a CCP4 Cloud login.');
  if (!usersDir || !path.isAbsolute(usersDir)) throw new Error('The CCP4 Cloud users folder is not known: set the storage folder on the Setup page.');
  return path.join(usersDir, `${login}.user`);
}

function readUser(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    if (err.code === 'ENOENT') return null;
    throw err;
  }
}

// POST a JSON object to the front end on this machine.
function post(feUrl, command, body, timeoutMs = 20000) {
  return new Promise((resolve, reject) => {
    const url = new URL(`/${command}`, feUrl);
    const data = JSON.stringify(body);
    const req = http.request({
      hostname: url.hostname,
      port: url.port,
      path: url.pathname,
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) },
      timeout: timeoutMs
    }, (res) => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', (d) => { text += d; });
      res.on('end', () => {
        try {
          resolve(JSON.parse(text));
        } catch {
          reject(new Error('CCP4 Cloud gave an answer that is not understood.'));
        }
      });
    });
    req.on('timeout', () => req.destroy(new Error('CCP4 Cloud did not answer in time.')));
    req.on('error', reject);
    req.end(data);
  });
}

// Make the account with jsCoFE's own register request. `user` is
// { login, name, email }. Returns true when it exists afterwards.
async function register(feUrl, user) {
  const res = await post(feUrl, '=register', {
    _type: 'UserData',
    name: user.name || user.login,
    // Empty on purpose: jsCoFE would e-mail the throw-away password to this
    // address (an empty one makes it log "no recipient" and send nothing). The
    // real e-mail is written into the account file with the password.
    email: '',
    login: user.login,
    pwd: newPassword(), // throw-away: replaced at once by setPassword()
    licence: '',
    feedback: ''
  });
  if (res && (res.status === 'ok' || res.status === 'existingLogin')) return true;
  throw new Error(`CCP4 Cloud did not make the account (${(res && res.status) || 'no answer'}).`);
}

// Write the md5 of `password` into the account file; the rest of the file is
// kept as it is. A "change your password" request is cleared, because the
// person never sets a password themselves.
function setPassword(usersDir, login, password, { email } = {}) {
  const file = userFile(usersDir, login);
  const data = readUser(file);
  if (!data) throw new Error('The CCP4 Cloud account file is missing.');
  data.pwd = md5(password);
  if (data.action === 'chpwd') data.action = 'none';
  if (email && !data.email) data.email = email;
  const tmp = `${file}.tmp-${process.pid}`;
  const mode = fs.statSync(file).mode & 0o777;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), { mode });
  fs.renameSync(tmp, file);
}

function passwordMatches(usersDir, login, password) {
  const data = readUser(userFile(usersDir, login));
  return !!data && data.pwd === md5(password);
}

function accountExists(usersDir, login) {
  return !!readUser(userFile(usersDir, login));
}

// The module's one entry point: make the account and the stored password
// right, whatever state they are in, and return the password.
//   secrets: coreApi.secrets; key: where the password is kept
function createAccounts({ secrets, store, getFe, log = console }) {
  const locks = new Map();

  async function ensure(user) {
    const { id, username } = user;
    const { usersDir, feUrl } = await getFe();
    if (!validLogin(username)) {
      const e = new Error(`The user name "${username}" cannot be used as a CCP4 Cloud login (letters, numbers, . _ -, starting with a letter).`);
      e.code = 'BAD_LOGIN';
      throw e;
    }
    const key = `pwd.${id}`;
    let password = await secrets.get(key);
    let changed = false;
    let fresh = false;
    if (!accountExists(usersDir, username)) {
      fresh = true;
      await register(feUrl, { login: username, name: [user.first_name, user.last_name].filter(Boolean).join(' ') });
      if (!accountExists(usersDir, username)) throw new Error('CCP4 Cloud made the account but its file is not there.');
      password = null;
    }
    if (!password) {
      password = newPassword();
      setPassword(usersDir, username, password, { email: fresh ? user.email : undefined });
      if (!(await secrets.set(key, password))) throw new Error('The password could not be kept.');
      changed = true;
    } else if (!passwordMatches(usersDir, username, password)) {
      // Changed inside CCP4 Cloud (or by an admin reset): put ours back.
      setPassword(usersDir, username, password);
      changed = true;
    }
    await store.saveAccount(id, username, { passwordSet: changed });
    return { login: username, password };
  }

  // One at a time per person: two tabs must not make two passwords.
  function ensureAccount(user) {
    const prev = locks.get(user.id) || Promise.resolve();
    const run = prev.catch(() => {}).then(() => ensure(user));
    locks.set(user.id, run);
    run.catch(() => {}).then(() => { if (locks.get(user.id) === run) locks.delete(user.id); });
    return run;
  }

  return { ensureAccount };
}

module.exports = { createAccounts, validLogin, md5, userFile, setPassword, passwordMatches, accountExists, register, LOGIN_RE };
