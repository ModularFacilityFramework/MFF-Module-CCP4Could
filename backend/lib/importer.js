// Copy today's settings into MFF when the administrator presses Import on the
// Setup page. The old files are only read. Every value found is saved (it
// replaces the saved one of the same name); folders are matched by name (the
// path is replaced, new ones are added); nothing is ever removed.
const fs = require('fs');
const { parseCfg, parseFeCustom } = require('./setupFiles');
const { GENERATED } = require('./settingsDef');

async function importFiles({ store, places }) {
  const { importCfg, importFeCustom } = places.get();
  const out = { settings: 0, folders: 0 };
  let cfg;
  let fe;
  try {
    cfg = parseCfg(fs.readFileSync(importCfg, 'utf8'));
  } catch (err) {
    return { error: err.code === 'ENOENT' ? 'The old setup file is not there.' : 'The old setup file could not be read.' };
  }
  try {
    fe = parseFeCustom(fs.readFileSync(importFeCustom, 'utf8'));
  } catch (err) {
    return { error: err.code === 'ENOENT' ? 'The old folder list is not there.' : 'The old folder list could not be read.' };
  }
  for (const [k, v] of Object.entries(cfg)) {
    if (GENERATED.includes(k) || !/^[a-z][a-z0-9-]*$/.test(k)) continue;
    await store.setSetting(k, v);
    out.settings += 1;
  }
  const have = new Map((await store.listMounts()).map((m) => [m.name, m]));
  for (const m of fe.mounts) {
    const old = have.get(m.name);
    if (old) await store.updateMount(old.id, m);
    else await store.addMount(m);
    out.folders += 1;
  }
  if (fe.extra) await store.setSetting('meta.fe-extra', JSON.stringify(fe.extra));
  await store.setSetting('meta.imported', new Date().toISOString());
  return { ok: true, ...out };
}

module.exports = { importFiles };
