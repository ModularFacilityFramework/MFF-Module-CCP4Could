const test = require('node:test');
const assert = require('node:assert');
const vm = require('vm');
const { createTickets, buildSigninScript } = require('../backend/lib/signin');

test('a code works once, for the person it was made for', () => {
  const t = createTickets();
  const code = t.issue(5, { login: 'a', password: 'p' });
  assert.strictEqual(t.redeem(code, 6), null);
  assert.strictEqual(t.redeem(code, 5), null, 'a wrong try uses it up');
  const c2 = t.issue(5, { login: 'a', password: 'p' });
  assert.deepStrictEqual(t.redeem(c2, 5), { login: 'a', password: 'p' });
  assert.strictEqual(t.redeem(c2, 5), null);
});

test('a code ends after 60 seconds', () => {
  let now = 1000;
  const t = createTickets({ now: () => now });
  const code = t.issue(5, { login: 'a', password: 'p' });
  now += 61000;
  assert.strictEqual(t.redeem(code, 5), null);
  assert.strictEqual(t.size(), 0);
});

// Runs the script the way the page does: CCP4 Cloud's globals, a fake XHR.
function runScript({ loginPageAfterMs, answer }) {
  const calls = { login: [], posts: [] };
  let pageReady = false;
  const sandbox = {
    JSON,
    Date,
    setTimeout: (f) => { sandbox._queue.push(f); },
    _queue: [],
    login: (...a) => calls.login.push(a),
    XMLHttpRequest: function XHR() {
      this.open = (m, u) => { this.m = m; this.u = u; };
      this.setRequestHeader = () => {};
      this.send = (body) => {
        calls.posts.push({ m: this.m, u: this.u, body });
        this.status = answer.status;
        this.responseText = answer.text;
        setImmediate(() => this.onload());
      };
    }
  };
  Object.defineProperty(sandbox, '__current_page', { get: () => (pageReady ? { _type: 'LoginPage', sceneId: 'scene-1' } : null) });
  vm.createContext(sandbox);
  vm.runInContext(buildSigninScript({ credentialsUrl: '/x/credentials', code: 'CODE' }), sandbox);
  return { sandbox, calls, ready: () => { pageReady = true; }, drain: async () => { sandbox._queue.splice(0).forEach((f) => f()); await new Promise((r) => setImmediate(r)); } };
}

test('the script waits for the login page, asks once, then calls CCP4 Cloud login()', async () => {
  const r = runScript({ answer: { status: 200, text: JSON.stringify({ login: 'ntm109', password: 'secret-pw' }) } });
  await r.drain();
  assert.strictEqual(r.calls.posts.length, 0, 'login page not there yet');
  r.ready();
  await r.drain();
  await r.drain();
  assert.deepStrictEqual(r.calls.posts, [{ m: 'POST', u: '/x/credentials', body: JSON.stringify({ code: 'CODE' }) }]);
  assert.deepStrictEqual(r.calls.login, [['ntm109', 'secret-pw', 'scene-1', 0]]);
  await r.drain();
  assert.strictEqual(r.calls.posts.length, 1, 'only once');
});

test('the page text holds the code, never the password', () => {
  const text = buildSigninScript({ credentialsUrl: '/u', code: 'abc' });
  assert.ok(text.includes('abc'));
  assert.ok(!/password":/.test(text.replace(/c\.password/g, '')));
});

test('a refused request does not call login()', async () => {
  const r = runScript({ answer: { status: 404, text: '' } });
  r.ready();
  await r.drain();
  await r.drain();
  assert.strictEqual(r.calls.login.length, 0);
});
