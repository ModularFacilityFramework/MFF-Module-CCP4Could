const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createSetupService } = require('../backend/lib/setupService');
const { createPlaces } = require('../backend/lib/places');

function memoryStore() {
  const settings = {};
  const mounts = [];
  return {
    getSettings: async () => ({ ...settings }),
    setSetting: async (k, v) => { settings[k] = v; },
    deleteSetting: async (k) => { delete settings[k]; },
    listMounts: async () => mounts.slice(),
    addMount: async (m) => { mounts.push({ id: mounts.length + 1, ...m }); },
    updateMount: async () => {}
  };
}

async function build({ cloned = false, cloneOk = true, cfg = 'install-dir: /i\nccp4-dir: /c/ccp4-9\ngit-branch: master\n' } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-prep-'));
  const store = memoryStore();
  const places = createPlaces({ store, moduleDir: dir });
  if (cfg !== null) fs.writeFileSync(path.join(dir, 'old.cfg'), cfg);
  fs.writeFileSync(path.join(dir, 'fe.json'), JSON.stringify({ FrontEnd: { cloud_mounts: { data_0: '/d0' } } }));
  await places.set('importCfg', path.join(dir, 'old.cfg'));
  await places.set('importFeCustom', path.join(dir, 'fe.json'));
  const state = { cloned, updates: 0 };
  const repo = { cloned: () => state.cloned, update: async (say) => { state.updates += 1; say('cloning'); if (cloneOk) state.cloned = true; return cloneOk ? { ok: true } : { ok: false, error: 'The scripts could not be copied from GitLab.' }; } };
  const service = createSetupService({ store, config: {}, places, repo, jobs: {}, detect: () => ({ found: false }), log: { error() {}, log() {} } });
  return { service, store, state, said: [] };
}

test('before a move the settings are copied from the old files and the scripts are cloned, by itself', async () => {
  const t = await build();
  const said = [];
  assert.strictEqual(await t.service.prepareForInstall((x) => said.push(x)), null);
  const s = await t.store.getSettings();
  assert.strictEqual(s['ccp4-dir'], '/c/ccp4-9');
  assert.strictEqual(t.state.updates, 1);
  assert.ok(said.some((x) => /copying them from the old files/.test(x)));
  // a second time nothing more is copied or cloned
  assert.strictEqual(await t.service.prepareForInstall(() => {}), null);
  assert.strictEqual(t.state.updates, 1);
});

test('what cannot be copied is said plainly', async () => {
  let t = await build({ cfg: null });
  assert.match(await t.service.prepareForInstall(() => {}), /The settings could not be copied: The old setup file is not there/);
  t = await build({ cfg: 'git-branch: master\n' });
  assert.match(await t.service.prepareForInstall(() => {}), /no install folder or CCP4 folder/);
  t = await build({ cloneOk: false });
  assert.match(await t.service.prepareForInstall(() => {}), /could not be copied from GitLab/);
});
