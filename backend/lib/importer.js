// First run: copy today's settings into MFF, once, reading the existing files
// read-only. After that the Setup page's values are the only ones.
const fs = require('fs');
const { parseCfg, parseFeCustom } = require('./setupFiles');
const { GENERATED } = require('./settingsDef');

async function importOnce({ store, config, log = console }) {
  const settings = await store.getSettings();
  if (settings['meta.imported']) return { imported: false, already: true };
  if (Object.keys(settings).some((k) => !k.startsWith('meta.'))) {
    await store.setSetting('meta.imported', 'existing');
    return { imported: false, already: true };
  }
  let found = false;
  if (config.importCfg) {
    try {
      const values = parseCfg(fs.readFileSync(config.importCfg, 'utf8'));
      for (const [k, v] of Object.entries(values)) {
        if (GENERATED.includes(k)) continue;
        await store.setSetting(k, v);
        found = true;
      }
    } catch (err) {
      log.error(`[ccp4cloud] cannot read ${config.importCfg}: ${err.message}`);
    }
  }
  if (config.importFeCustom) {
    try {
      const { mounts, extra } = parseFeCustom(fs.readFileSync(config.importFeCustom, 'utf8'));
      for (const m of mounts) await store.addMount(m);
      if (extra) await store.setSetting('meta.fe-extra', JSON.stringify(extra));
      found = found || mounts.length > 0;
    } catch (err) {
      log.error(`[ccp4cloud] cannot read ${config.importFeCustom}: ${err.message}`);
    }
  }
  // Only mark it done when something was read, so a missing file can be
  // fixed in .env and imported at the next start.
  if (found) await store.setSetting('meta.imported', new Date().toISOString());
  return { imported: found };
}

module.exports = { importOnce };
