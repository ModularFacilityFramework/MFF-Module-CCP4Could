const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const buildSetupRouter = require('../backend/routes/setupRoutes');
const { createSetupService } = require('../backend/lib/setupService');
const { createPlaces } = require('../backend/lib/places');

function memoryStore() {
  const settings = { 'meta.imported': 'x', 'fe-port': '19743', 'nc1-use-slurm': '1', storage: '/s' };
  let mounts = [{ id: 1, name: 'data_0', path: '/home/data/data_0', sort_order: 1 }];
  return {
    getSettings: async () => ({ ...settings }),
    setSetting: async (k, v) => { settings[k] = v; },
    deleteSetting: async (k) => { delete settings[k]; },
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

async function start() {
  const pages = [];
  const store = memoryStore();
  const coreApi = {
    authenticateToken: (req, res, next) => { req.user = { id: 3, username: 'ntm109', viewAs: req.headers['x-view-as'] ? 9 : undefined }; next(); },
    requirePage: (p) => (req, res, next) => { pages.push(p); next(); },
    listUsers: async () => [{ id: 3, username: 'ntm109', first_name: 'A', last_name: 'B', email: 'a@b' }]
  };
  const places = createPlaces({ store, moduleDir: '/mod' });
  await places.refresh();
  const service = createSetupService({
    store,
    config: {},
    places,
    repo: { status: async () => ({ cloned: false, url: 'u' }), cloned: () => false, update: async () => ({ ok: true }) },
    jobs: { last: () => null, read: () => ({ text: '', offset: 0, cut: false }), start: () => ({ ok: true }), startFunction: () => ({ ok: true }) },
    detect: () => ({ found: false, why: 'not running' })
  });
  const app = express();
  app.use(express.json());
  app.use(buildSetupRouter(coreApi, service));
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
    assert.deepStrictEqual(r.body.settings.map((s) => s.key), ['storage', 'fe-port', 'url-report', 'nc1-use-slurm']);
    assert.strictEqual(r.body.settings[1].label, 'Front end port');
    assert.strictEqual(r.body.settings[2].value, '', 'the e-mail link is shown before it is set');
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

test('the three places have today\'s defaults, can be changed, and go back to the default when emptied', async () => {
  const t = await start();
  try {
    const first = (await t.call('GET', '/setup')).body.places;
    assert.deepStrictEqual(first.map((p) => p.key), ['dataDir', 'importCfg', 'importFeCustom']);
    assert.strictEqual(first[1].value, '/home/local/nusbf/ccp4cloud_server_nusbf/.ccp4cloud-setup.cfg');
    assert.strictEqual(first[2].value, '/home/linuxhomes/namlb/Downloads/ccp4cloud-setup/fe-custom.json');
    assert.strictEqual(first[0].value, '/mod/.data');
    assert.strictEqual((await t.call('PUT', '/setup/places/dataDir', { value: 'relative' })).status, 400);
    assert.strictEqual((await t.call('PUT', '/setup/places/dataDir', { value: '/a/../b' })).status, 400);
    assert.strictEqual((await t.call('PUT', '/setup/places/nope', { value: '/a' })).status, 400);
    assert.strictEqual((await t.call('PUT', '/setup/places/dataDir', { value: '/srv/cc' })).status, 200);
    const next = (await t.call('GET', '/setup')).body.places[0];
    assert.deepStrictEqual([next.value, next.isDefault], ['/srv/cc', false]);
    await t.call('PUT', '/setup/places/dataDir', { value: '' });
    assert.strictEqual((await t.call('GET', '/setup')).body.places[0].value, '/mod/.data');
    await t.call('PUT', '/setup/places/importCfg', { value: '/no/such/file.cfg' });
    assert.strictEqual((await t.call('POST', '/setup/import')).status, 400, 'a file that is not there is said, not thrown');
  } finally { t.close(); }
});
