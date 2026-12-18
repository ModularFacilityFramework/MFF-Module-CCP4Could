const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const buildSetupRouter = require('../backend/routes/setupRoutes');
const buildSessionRouter = require('../backend/routes/sessionRoutes');
const { createSetupService } = require('../backend/lib/setupService');

function memoryStore() {
  const settings = { 'meta.imported': 'x', 'fe-port': '19743', 'nc1-use-slurm': '1', storage: '/s' };
  let mounts = [{ id: 1, name: 'data_0', path: '/home/data/data_0', sort_order: 1 }];
  return {
    getSettings: async () => ({ ...settings }),
    setSetting: async (k, v) => { settings[k] = v; },
    listMounts: async () => mounts.map((m) => ({ ...m })),
    addMount: async (m) => {
      if (mounts.some((x) => x.name === m.name)) { const e = new Error('dup'); e.code = 'ER_DUP_ENTRY'; throw e; }
      mounts.push({ id: mounts.length + 5, ...m });
      return mounts.length + 4;
    },
    updateMount: async (id, m) => { mounts = mounts.map((x) => (x.id === id ? { ...x, ...m } : x)); },
    deleteMount: async (id) => { mounts = mounts.filter((x) => x.id !== id); }
  };
}

async function start({ embed = null, ensure } = {}) {
  const pages = [];
  const coreApi = {
    authenticateToken: (req, res, next) => { req.user = { id: 3, username: 'ntm109', viewAs: req.headers['x-view-as'] ? 9 : undefined }; next(); },
    requirePage: (p) => (req, res, next) => { pages.push(p); next(); },
    listUsers: async () => [{ id: 3, username: 'ntm109', first_name: 'A', last_name: 'B', email: 'a@b' }]
  };
  const service = createSetupService({
    store: memoryStore(),
    config: { importCfg: null, importFeCustom: null, generatedDir: '/nonexistent' },
    repo: { status: async () => ({ cloned: false, url: 'u' }), cloned: () => false, update: async () => ({ ok: true }) },
    jobs: { last: () => null, read: () => ({ text: '', offset: 0, cut: false }), start: () => ({ ok: true }), startFunction: () => ({ ok: true }) }
  });
  const app = express();
  app.use(express.json());
  app.use(buildSetupRouter(coreApi, service));
  app.use(buildSessionRouter(coreApi, { accounts: { ensureAccount: ensure || (async () => ({ login: 'ntm109', password: 'p' })) }, embed }));
  const server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  const url = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, body, headers = {}) => {
    const res = await fetch(url + path, { method, headers: { 'content-type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, body: await res.json() };
  };
  return { call, pages, close: () => server.close() };
}

test('the setup answers with labelled settings, in the setup order, and without the bookkeeping ones', async () => {
  const t = await start();
  try {
    const r = await t.call('GET', '/setup');
    assert.strictEqual(r.status, 200);
    assert.deepStrictEqual(r.body.settings.map((s) => s.key), ['storage', 'fe-port', 'nc1-use-slurm']);
    assert.strictEqual(r.body.settings[1].label, 'Front end port');
    assert.strictEqual(r.body.empty, false);
    assert.ok(t.pages.includes('setup'));
  } finally { t.close(); }
});

test('a setting is checked before it is saved', async () => {
  const t = await start();
  try {
    assert.strictEqual((await t.call('PUT', '/setup/settings/fe-port', { value: 'abc' })).status, 400);
    assert.strictEqual((await t.call('PUT', '/setup/settings/fe-port', { value: '19750' })).status, 200);
    assert.strictEqual((await t.call('PUT', '/setup/settings/fe-merge-config', { value: '/x' })).status, 400);
    assert.strictEqual((await t.call('PUT', '/setup/settings/Bad_Key', { value: '1' })).status, 400);
    assert.strictEqual((await t.call('GET', '/setup')).body.settings.find((s) => s.key === 'fe-port').value, '19750');
  } finally { t.close(); }
});

test('folders: add, edit, remove; a name twice and a path that is not a full path are refused', async () => {
  const t = await start();
  try {
    assert.strictEqual((await t.call('POST', '/setup/mounts', { name: 'Home folder', path: '/home/linuxhomes/$LOGIN' })).status, 200);
    assert.strictEqual((await t.call('POST', '/setup/mounts', { name: 'Home folder', path: '/x' })).status, 400);
    assert.strictEqual((await t.call('POST', '/setup/mounts', { name: 'y', path: 'relative' })).status, 400);
    assert.strictEqual((await t.call('POST', '/setup/mounts', { name: '', path: '/x' })).status, 400);
    const list = (await t.call('GET', '/setup')).body.mounts;
    assert.deepStrictEqual(list.map((m) => m.name), ['data_0', 'Home folder']);
    assert.strictEqual((await t.call('PUT', `/setup/mounts/${list[1].id}`, { name: 'Home', path: '/home/linuxhomes/$LOGIN' })).status, 200);
    assert.strictEqual((await t.call('DELETE', `/setup/mounts/${list[0].id}`)).status, 200);
    assert.deepStrictEqual((await t.call('GET', '/setup')).body.mounts.map((m) => m.name), ['Home']);
  } finally { t.close(); }
});

test('Apply without the setup scripts says what to do first', async () => {
  const t = await start();
  try {
    const r = await t.call('POST', '/setup/apply');
    assert.strictEqual(r.status, 400);
    assert.match(r.body.error, /scripts are not here yet/);
  } finally { t.close(); }
});

test('opening CCP4 Cloud: needs the run page; says plainly when core lacks the embedded part', async () => {
  const t = await start();
  try {
    const r = await t.call('POST', '/session');
    assert.strictEqual(r.status, 503);
    assert.ok(t.pages.includes('run'));
  } finally { t.close(); }
});

test('opening CCP4 Cloud: makes the account first, then hands over the page address; view-as is refused', async () => {
  const seen = [];
  const t = await start({
    embed: { open: async (req, c) => { seen.push(c.login); return { src: '/x' }; } },
    ensure: async (u) => { seen.push(u.username); return { login: u.username, password: 'p' }; }
  });
  try {
    const r = await t.call('POST', '/session');
    assert.deepStrictEqual(r.body, { src: '/x' });
    assert.deepStrictEqual(seen, ['ntm109', 'ntm109']);
    assert.strictEqual((await t.call('POST', '/session', null, { 'x-view-as': '1' })).status, 403);
  } finally { t.close(); }
});

test('a login CCP4 Cloud cannot take is a clear 409, an account failure never shows internals', async () => {
  const bad = await start({ embed: { open: async () => ({}) }, ensure: async () => { const e = new Error('The user name "1x" cannot be used'); e.code = 'BAD_LOGIN'; throw e; } });
  const down = await start({ embed: { open: async () => ({}) }, ensure: async () => { throw new Error('connect ECONNREFUSED 127.0.0.1:19743 /home/x'); } });
  try {
    assert.strictEqual((await bad.call('POST', '/session')).status, 409);
    const r = await down.call('POST', '/session');
    assert.strictEqual(r.status, 502);
    assert.ok(!/ECONNREFUSED|127\.0\.0\.1|\/home/.test(JSON.stringify(r.body)));
  } finally { bad.close(); down.close(); }
});
