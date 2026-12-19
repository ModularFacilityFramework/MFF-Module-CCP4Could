const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { createOpenPaths, cleanPath } = require('../backend/lib/openPaths');

const quiet = { error() {} };
const JOB = 'job0123456789abcdef';
const LOGIN = 'login0123456789abc';

// A stand-in front end: records what reaches it.
async function setup() {
  const seen = [];
  const fe = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      seen.push({ method: req.method, url: req.url, headers: req.headers, body: Buffer.concat(chunks).toString() });
      res.writeHead(200, { 'content-type': 'text/plain', 'set-cookie': 'x=1' });
      res.end(req.url === '/whoareyou' ? 'CCP4 Cloud FE 1.7.024' : 'ok');
    });
  });
  await new Promise((r) => fe.listen(0, '127.0.0.1', r));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-open-'));
  const projectsDir = path.join(dir, 'projects');
  const usersDir = path.join(dir, 'users');
  fs.mkdirSync(projectsDir);
  fs.mkdirSync(usersDir);
  fs.writeFileSync(path.join(projectsDir, 'fe_job_register.meta'), JSON.stringify({ job_map: { [JOB]: {} } }));
  fs.writeFileSync(path.join(usersDir, 'login.hash'), JSON.stringify({ loggedUsers: { [LOGIN]: { login: 'ntm109' } } }));
  const open = createOpenPaths({ getFe: async () => ({ feUrl: `http://127.0.0.1:${fe.address().port}`, projectsDir, usersDir }), log: quiet, ttlMs: 0 });
  // The "core" in front: asks the hook first, answers 401 when it does not.
  const core = http.createServer(async (req, res) => {
    // as core does: no leading slash, repeated slashes made one, no query
    const given = req.url.split('?')[0].replace(/^\/+/, '').replace(/\/{2,}/g, '/');
    const done = await open.handle({ req, res, method: req.method, path: given });
    if (!done) {
      res.writeHead(401);
      res.end('sign in');
    }
  });
  await new Promise((r) => core.listen(0, '127.0.0.1', r));
  const call = (method, url, body, headers = {}) => new Promise((resolve, reject) => {
    const r = http.request({ port: core.address().port, host: '127.0.0.1', method, path: url, headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString() }));
    });
    r.on('error', reject);
    r.end(body);
  });
  const close = () => { fe.close(); core.close(); };
  return { seen, call, close, dir, usersDir, projectsDir };
}

test('whoareyou passes, also with the doubled slash the launcher sends', async () => {
  const t = await setup();
  for (const url of ['/whoareyou', '//whoareyou']) {
    const r = await t.call('GET', url);
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.body, 'CCP4 Cloud FE 1.7.024');
    assert.strictEqual(r.headers['set-cookie'], undefined, 'no cookie goes back');
  }
  assert.strictEqual(t.seen[0].url, '/whoareyou');
  assert.strictEqual((await t.call('POST', '/whoareyou')).status, 401, 'only GET');
  t.close();
});

test('a finished job comes back with its job token, body streamed, and nothing else of the browser', async () => {
  const t = await setup();
  const body = 'x'.repeat(200000);
  const r = await t.call('POST', `/=job_finished${JOB}?a=1`, body, { 'content-type': 'multipart/form-data; boundary=zz', cookie: 'secret=1', authorization: 'Bearer x', 'content-length': String(body.length) });
  assert.strictEqual(r.status, 200);
  const s = t.seen[0];
  assert.strictEqual(s.url, `/=job_finished${JOB}?a=1`);
  assert.strictEqual(s.body.length, 200000);
  assert.strictEqual(s.headers.cookie, undefined);
  assert.strictEqual(s.headers.authorization, undefined);
  assert.strictEqual(s.headers['content-type'], 'multipart/form-data; boundary=zz');
  t.close();
});

test('a job token the front end does not know is not let through', async () => {
  const t = await setup();
  assert.strictEqual((await t.call('POST', '/=job_finished0000000000000000', 'x')).status, 401);
  assert.strictEqual((await t.call('POST', '/=job_finished', 'x')).status, 401);
  assert.strictEqual((await t.call('POST', '/=job_finished..%2F..%2Fx', 'x')).status, 401);
  assert.strictEqual((await t.call('GET', `/=job_finished${JOB}`)).status, 401, 'only POST');
  assert.strictEqual(t.seen.length, 0);
  t.close();
});

test('the files of a job need a login token the front end knows, and a job path', async () => {
  const t = await setup();
  const ok = await t.call('GET', `/xxJsCoFExx/${LOGIN}/proj/12/jobball.tar.gz?capsize=1`);
  assert.strictEqual(ok.status, 200);
  assert.strictEqual(t.seen[0].url, `/xxJsCoFExx/${LOGIN}/proj/12/jobball.tar.gz?capsize=1`);
  assert.strictEqual((await t.call('GET', '/xxJsCoFExx/00000000000000000/proj/12/a')).status, 401);
  assert.strictEqual((await t.call('GET', `/xxJsCoFExx/${LOGIN}/proj`)).status, 401, 'a project folder alone is not a job file');
  assert.strictEqual((await t.call('GET', `/xxJsCoFExx/${LOGIN}/proj/12/..%2F..%2Fx`)).status, 401);
  assert.strictEqual((await t.call('POST', `/xxJsCoFExx/${LOGIN}/proj/12/a`, 'x')).status, 401);
  assert.strictEqual(t.seen.length, 1);
  t.close();
});

test('any other address is left to the normal sign-in', async () => {
  const t = await setup();
  for (const [m, u] of [['POST', '/=request'], ['POST', '/=login'], ['GET', '/'], ['GET', '/status'], ['POST', '/=register'], ['GET', '/js-client/x.js']]) {
    assert.strictEqual((await t.call(m, u, m === 'POST' ? 'x' : undefined)).status, 401, `${m} ${u}`);
  }
  assert.strictEqual(t.seen.length, 0);
  t.close();
});

test('a token that appears later is known after the short wait', async () => {
  const t = await setup();
  const late = 'late0123456789abcdef';
  assert.strictEqual((await t.call('POST', `/=job_finished${late}`, 'x')).status, 401);
  fs.writeFileSync(path.join(t.projectsDir, 'fe_job_register.meta'), JSON.stringify({ job_map: { [JOB]: {}, [late]: {} } }));
  assert.strictEqual((await t.call('POST', `/=job_finished${late}`, 'x')).status, 200);
  t.close();
});

test('the front end not answering gives a plain 502, not a hang', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-open-'));
  const open = createOpenPaths({ getFe: async () => ({ feUrl: 'http://127.0.0.1:1', projectsDir: dir, usersDir: dir }), log: quiet, ttlMs: 0 });
  const core = http.createServer(async (req, res) => { if (!(await open.handle({ req, res }))) { res.writeHead(401); res.end(); } });
  await new Promise((r) => core.listen(0, '127.0.0.1', r));
  const status = await new Promise((resolve) => {
    http.get({ port: core.address().port, host: '127.0.0.1', path: '/whoareyou' }, (res) => { res.resume(); res.on('end', () => resolve(res.statusCode)); });
  });
  assert.strictEqual(status, 502);
  core.close();
});

test('cleanPath refuses dots, slashes inside a part and bad escapes', () => {
  assert.strictEqual(cleanPath('/a/../b'), null);
  assert.strictEqual(cleanPath('/a/%2e%2e/b'), null);
  assert.strictEqual(cleanPath('/a%2Fb'), null);
  assert.strictEqual(cleanPath('/a%5Cb'), null);
  assert.strictEqual(cleanPath('/a%00b'), null);
  assert.strictEqual(cleanPath('/a/%zz'), null);
  assert.deepStrictEqual(cleanPath('//a///b/?q=1').parts, ['a', 'b']);
});
