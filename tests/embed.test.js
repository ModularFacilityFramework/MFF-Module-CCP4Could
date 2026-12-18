const test = require('node:test');
const assert = require('node:assert');
const vm = require('vm');
const { buildSigninScript } = require('../backend/lib/signin');
const { createEmbedHooks } = require('../backend/lib/embed');
const { createTarget } = require('../backend/lib/frontEnd');

const quiet = { error() {} };

test('prepare makes the account and keeps the credentials for the session; injectScript gives them to that page', async () => {
  const seen = [];
  const hooks = createEmbedHooks({
    coreApi: { listUsers: async () => [{ id: 3, username: 'ntm109', first_name: 'Ada', last_name: 'L', email: 'a@b' }] },
    accounts: { ensureAccount: async (u) => { seen.push(u); return { login: u.username, password: 'pw-1' }; } },
    log: quiet
  });
  const r = await hooks.prepare({ user: { id: 3, username: 'ntm109' } });
  assert.deepStrictEqual(r.data, { login: 'ntm109', password: 'pw-1' });
  assert.strictEqual(seen[0].first_name, 'Ada');
  const text = hooks.injectScript({ session: { data: r.data } });
  assert.ok(text.includes('pw-1'));
  assert.strictEqual(hooks.injectScript({ session: { data: null } }), '', 'nothing for a page without a session');
});

test('prepare refuses with a plain message and a status, never internals', async () => {
  const mk = (err) => createEmbedHooks({ coreApi: { listUsers: async () => [] }, accounts: { ensureAccount: async () => { throw err; } }, log: quiet });
  const bad = Object.assign(new Error('The user name "1x" cannot be used'), { code: 'BAD_LOGIN' });
  await assert.rejects(mk(bad).prepare({ user: { id: 1, username: '1x' } }), (e) => e.status === 409 && /cannot be used/.test(e.message));
  await assert.rejects(mk(new Error('ECONNREFUSED 127.0.0.1:19743 /home/x')).prepare({ user: { id: 1, username: 'a' } }),
    (e) => e.status === 502 && !/ECONNREFUSED|127\.0|\/home/.test(e.message));
});

// Runs the script as the page does: CCP4 Cloud's globals and a clock we move.
function page() {
  let clock = 1000;
  const logins = [];
  const timers = [];
  let current = null;
  const sandbox = {
    Date: { now: () => clock },
    setTimeout: (f) => { timers.push(f); },
    login: (...a) => logins.push(a)
  };
  Object.defineProperty(sandbox, '__current_page', { get: () => current });
  vm.createContext(sandbox);
  vm.runInContext(buildSigninScript({ login: 'ntm109', password: 'pw</script>"1' }), sandbox);
  const step = (ms = 500) => { clock += ms; timers.splice(0).forEach((f) => f()); };
  return { logins, step, show: (type) => { current = type ? { _type: type, sceneId: 'scene-1' } : null; } };
}

test('the script signs in when CCP4 Cloud shows its login page, and again after Log out', () => {
  const p = page();
  p.step();
  assert.strictEqual(p.logins.length, 0, 'no login page yet');
  p.show('LoginPage');
  p.step();
  assert.deepStrictEqual(p.logins, [['ntm109', 'pw</script>"1', 'scene-1', 0]]);
  p.step();
  assert.strictEqual(p.logins.length, 1, 'waits while the login is going on');
  p.show('ProjectListPage');
  p.step();
  p.show('LoginPage'); // the person clicked Log out
  p.step();
  assert.strictEqual(p.logins.length, 2);
});

test('a refused password does not loop: three tries, then a rest', () => {
  const p = page();
  p.show('LoginPage');
  for (let i = 0; i < 40; i++) p.step(1000);
  assert.strictEqual(p.logins.length, 3);
});

test('the password cannot end the script early', () => {
  const text = buildSigninScript({ login: 'a', password: '</script><script>alert(1)' });
  assert.ok(!text.includes('</script>'));
});

test('the front end address follows the Setup page', async () => {
  let settings = {};
  const store = { getSettings: async () => settings };
  const t = createTarget(store, quiet, () => ({ found: false }));
  assert.strictEqual(t.get(), 'http://127.0.0.1:19743');
  settings = { 'fe-host': 'localhost', 'fe-port': '19800', storage: '/s' };
  await t.refresh();
  assert.strictEqual(t.get(), 'http://localhost:19800');
  settings = { 'fe-port': '', storage: '/s' };
  await t.refresh();
  assert.strictEqual(t.get(), 'http://localhost:19800', 'an unusable setting keeps the last good address');
});
