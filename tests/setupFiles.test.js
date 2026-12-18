const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { parseCfg, formatCfg, parseFeCustom, formatFeCustom, writeGenerated } = require('../backend/lib/setupFiles');
const { importFiles } = require('../backend/lib/importer');
const { checkValue, describe } = require('../backend/lib/settingsDef');

const CFG = `ccp4-dir: /home/linuxhomes/software/ccp4/ccp4-9
emailer: nodemailer
email: nusbf@ncl.ac.uk
fe-disk: ***
fe-host: localhost
fe-merge-config: /somewhere/fe-custom.json
fe-port: 19743
fe-url: https://nusbf.ncl.ac.uk/ccp4cloud/
nc1: localhost
nc1-use-slurm: 1
smtp-host: smtp.ncl.ac.uk
url-report: https://nusbf.ncl.ac.uk/ccp4cloud//
`;
const FE = JSON.stringify({ FrontEnd: { cloud_mounts: { data_0: '/home/data/data_0', 'Home folder': '/home/linuxhomes/$LOGIN' } } });

function memoryStore() {
  const settings = {};
  const mounts = [];
  return {
    settings,
    mounts,
    getSettings: async () => ({ ...settings }),
    setSetting: async (k, v) => { settings[k] = v; },
    addMount: async (m) => { mounts.push(m); return mounts.length; },
    listMounts: async () => mounts.map((m, i) => ({ id: i + 1, ...m }))
  };
}

test('cfg is read like the setup reads it and written back the same', () => {
  const v = parseCfg(CFG);
  assert.strictEqual(v['fe-disk'], '***');
  assert.strictEqual(v['url-report'], 'https://nusbf.ncl.ac.uk/ccp4cloud//');
  assert.deepStrictEqual(parseCfg(formatCfg(v)), v);
});

test('a value with a colon keeps it', () => {
  assert.strictEqual(parseCfg('fe-url: https://a:1/b\n')['fe-url'], 'https://a:1/b');
});

test('fe-custom.json round trip keeps the folder order and other keys', () => {
  const { mounts, extra } = parseFeCustom(FE);
  assert.deepStrictEqual(mounts.map((m) => m.name), ['data_0', 'Home folder']);
  assert.strictEqual(extra, null);
  const text = formatFeCustom(mounts, extra);
  assert.deepStrictEqual(JSON.parse(text), JSON.parse(FE));
  const withExtra = parseFeCustom(JSON.stringify({ FrontEnd: { cloud_mounts: {}, x: 1 }, y: 2 }));
  assert.deepStrictEqual(withExtra.extra, { y: 2, FrontEnd: { x: 1 } });
  assert.deepStrictEqual(JSON.parse(formatFeCustom([], withExtra.extra)), { y: 2, FrontEnd: { x: 1, cloud_mounts: {} } });
});

test('Import copies today\'s values, replaces same names, never removes, and never writes the old files', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-'));
  const cfg = path.join(dir, 'old.cfg');
  const fe = path.join(dir, 'fe-custom.json');
  fs.writeFileSync(cfg, CFG);
  fs.writeFileSync(fe, FE);
  const before = [fs.statSync(cfg).mtimeMs, fs.statSync(fe).mtimeMs];
  const store = memoryStore();
  store.updateMount = async (id, m) => { store.mounts[id - 1] = m; };
  store.settings['storage'] = '/kept';
  store.settings['fe-port'] = '1';
  store.mounts.push({ name: 'data_0', path: '/old/path' });
  const places = { get: () => ({ importCfg: cfg, importFeCustom: fe }) };
  const r = await importFiles({ store, places });
  assert.deepStrictEqual([r.ok, r.settings, r.folders], [true, 11, 2]);
  assert.strictEqual(store.settings['fe-port'], '19743', 'a saved value is replaced by the old one');
  assert.strictEqual(store.settings['storage'], '/kept', 'a saved value the old file lacks stays');
  assert.strictEqual(store.settings['fe-merge-config'], undefined);
  assert.deepStrictEqual(store.mounts.map((m) => m.name), ['data_0', 'Home folder']);
  assert.strictEqual(store.mounts[0].path, '/home/data/data_0');
  assert.deepStrictEqual([fs.statSync(cfg).mtimeMs, fs.statSync(fe).mtimeMs], before);
});

test('Import with a missing file says which one and changes nothing', async () => {
  const store = memoryStore();
  const r = await importFiles({ store, places: { get: () => ({ importCfg: '/no/such.cfg', importFeCustom: '/no/such.json' }) } });
  assert.match(r.error, /old setup file is not there/);
  assert.deepStrictEqual(store.settings, {});
});

test('Apply writes the files from the saved values and points the setup at the generated folder list', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-'));
  const { cfgPath, feCustomPath } = writeGenerated(dir, { 'fe-port': '19743', 'meta.imported': 'x', 'fe-merge-config': '/old' },
    [{ name: 'data_0', path: '/home/data/data_0' }], null);
  const v = parseCfg(fs.readFileSync(cfgPath, 'utf8'));
  assert.deepStrictEqual(v, { 'fe-port': '19743', 'fe-merge-config': feCustomPath });
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(feCustomPath, 'utf8')).FrontEnd.cloud_mounts, { data_0: '/home/data/data_0' });
});

test('values are checked', () => {
  assert.ok(checkValue('fe-port', 'abc').error);
  assert.ok(checkValue('fe-port', '70000').error);
  assert.strictEqual(checkValue('fe-port', ' 19743 ').value, '19743');
  assert.ok(checkValue('nc1-use-slurm', '2').error);
  assert.ok(checkValue('storage', 'relative/dir').error);
  assert.ok(checkValue('email', 'a\nb').error);
  assert.strictEqual(describe('nc2-port').label, 'Number cruncher port (nc2)');
  assert.strictEqual(describe('weird-key').group, 'other');
});
