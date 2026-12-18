const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { detect, suggestions } = require('../backend/lib/liveFrontEnd');
const { readFrontEnd, createTarget } = require('../backend/lib/frontEnd');

const quiet = { error() {} };

// A /proc with one front end started with the config at `config`.
function fakeProc(argv, cwd) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-proc-'));
  fs.mkdirSync(path.join(root, '4242'));
  fs.writeFileSync(path.join(root, '4242', 'cmdline'), `${argv.join('\0')}\0`);
  if (cwd) fs.symlinkSync(cwd, path.join(root, '4242', 'cwd'));
  fs.mkdirSync(path.join(root, 'self'));
  return root;
}

function fakeInstall(extra = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-inst-'));
  fs.mkdirSync(path.join(dir, 'fe'));
  const config = path.join(dir, 'fe', 'config.json');
  fs.writeFileSync(config, JSON.stringify({
    FrontEnd: { host: 'localhost', port: 19743, externalURL: 'https://x.example/ccp4cloud/', userDataPath: path.join(dir, 'storage', 'cofe-users'), ...extra },
    NumberCrunchers: [{ name: 'nc1', host: 'localhost', port: 19744 }]
  }));
  return { dir, config };
}

test('the running front end is found and its config read', () => {
  const inst = fakeInstall();
  const root = fakeProc(['node', 'js-server/fe_server.js', inst.config]);
  const d = detect({ procRoot: root });
  assert.strictEqual(d.found, true);
  assert.strictEqual(d.port, 19743);
  assert.strictEqual(d.usersDir, path.join(inst.dir, 'storage', 'cofe-users'));
  assert.strictEqual(d.installDir, inst.dir);
  assert.deepStrictEqual(suggestions(d), {
    'fe-host': 'localhost', 'fe-port': '19743', 'fe-url': 'https://x.example/ccp4cloud/',
    'install-dir': inst.dir, storage: path.join(inst.dir, 'storage'), 'nc1-host': 'localhost', 'nc1-port': '19744'
  });
});

test('a relative config path is read against the process folder', () => {
  const inst = fakeInstall();
  const root = fakeProc(['node', 'js-server/fe_server.js', 'fe/config.json'], inst.dir);
  assert.strictEqual(detect({ procRoot: root }).config, inst.config);
});

test('not running, or unreadable, is said plainly', () => {
  const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-proc-'));
  const a = detect({ procRoot: empty });
  assert.strictEqual(a.found, false);
  assert.match(a.why, /not running/);
  const root = fakeProc(['node', 'js-server/fe_server.js', '/nonexistent/config.json']);
  const b = detect({ procRoot: root });
  assert.strictEqual(b.found, false);
  assert.match(b.why, /cannot be read/);
});

test('a saved value wins; what is missing comes from the running front end', async () => {
  const live = () => detect({ procRoot: fakeProc(['node', 'js-server/fe_server.js', FE.config]) });
  const FE = fakeInstall();
  let settings = {};
  const store = { getSettings: async () => settings };
  let fe = await readFrontEnd(store, live);
  assert.strictEqual(fe.feUrl, 'http://localhost:19743');
  assert.strictEqual(fe.usersDir, path.join(FE.dir, 'storage', 'cofe-users'));
  settings = { 'fe-port': '19800', storage: '/s' };
  fe = await readFrontEnd(store, live);
  assert.strictEqual(fe.feUrl, 'http://localhost:19800');
  assert.strictEqual(fe.usersDir, '/s/cofe-users');
  // not running and nothing saved: the plain message
  settings = {};
  await assert.rejects(readFrontEnd(store, () => ({ found: false, why: 'CCP4 Cloud\'s front end is not running on this machine, so its settings cannot be read.' })), (e) => e.code === 'NOT_SET_UP' && /not running/.test(e.message));
});

test('the proxy address is read from the running front end too', async () => {
  const FE = fakeInstall({ port: 19750 });
  const t = createTarget({ getSettings: async () => ({}) }, quiet, () => detect({ procRoot: fakeProc(['node', 'js-server/fe_server.js', FE.config]) }));
  await t.refresh();
  assert.strictEqual(t.get(), 'http://localhost:19750');
  t.stop();
});
