const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { parseCfg, formatCfg, parseFeCustom, formatFeCustom, writeGenerated } = require('../backend/lib/setupFiles');
const { importOnce } = require('../backend/lib/importer');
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

test('first run copies the old values once and never writes the old files', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-'));
  const cfg = path.join(dir, 'old.cfg');
  const fe = path.join(dir, 'fe-custom.json');
  fs.writeFileSync(cfg, CFG);
  fs.writeFileSync(fe, FE);
  const before = [fs.statSync(cfg).mtimeMs, fs.statSync(fe).mtimeMs];
  const store = memoryStore();
  const config = { importCfg: cfg, importFeCustom: fe };
  const r = await importOnce({ store, config });
  assert.strictEqual(r.imported, true);
  assert.strictEqual(store.settings['fe-port'], '19743');
  assert.strictEqual(store.settings['fe-merge-config'], undefined);
  assert.strictEqual(store.mounts.length, 2);
  fs.writeFileSync(cfg, 'fe-port: 1\n');
  assert.strictEqual((await importOnce({ store, config })).imported, false);
  assert.strictEqual(store.settings['fe-port'], '19743');
  assert.deepStrictEqual([fs.statSync(fe).mtimeMs], [before[1]]);
});

test('no old files: nothing imported and nothing marked', async () => {
  const store = memoryStore();
  const r = await importOnce({ store, config: { importCfg: null, importFeCustom: null } });
  assert.strictEqual(r.imported, false);
  assert.strictEqual(store.settings['meta.imported'], undefined);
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
