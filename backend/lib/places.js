// The three places this module uses are set on the Setup page and saved in
// MFF, not in core's .env: where the module keeps its own files, and where
// today's setup settings are read from (once, read only). Core reads values
// in a request at once and wants no wait, so they are kept in memory and
// refreshed when saved.
const path = require('path');

const KEYS = {
  dataDir: 'meta.place.data-dir',
  importCfg: 'meta.place.import-cfg',
  importFeCustom: 'meta.place.import-fe-custom'
};

// Today's places at this site: the filled-in defaults.
const DEFAULT_IMPORT_CFG = '/home/local/nusbf/ccp4cloud_server_nusbf/.ccp4cloud-setup.cfg';
const DEFAULT_IMPORT_FE_CUSTOM = '/home/linuxhomes/namlb/Downloads/ccp4cloud-setup/fe-custom.json';

const LABELS = {
  dataDir: { label: 'Module data folder', note: 'Where MFF keeps its copy of the setup scripts, the files it writes for them and the logs.' },
  importCfg: { label: 'Old setup file to import', note: 'The setup\'s .ccp4cloud-setup.cfg file. It is only read.' },
  importFeCustom: { label: 'Old folder list to import', note: 'The fe-custom.json file with the folders people can open. It is only read.' }
};

function createPlaces({ store, moduleDir, log = console }) {
  const defaults = {
    dataDir: path.join(moduleDir, '.data'),
    importCfg: DEFAULT_IMPORT_CFG,
    importFeCustom: DEFAULT_IMPORT_FE_CUSTOM
  };
  let saved = {};

  const refresh = () => store.getSettings().then((s) => {
    saved = {};
    for (const [k, key] of Object.entries(KEYS)) if (s[key]) saved[k] = s[key];
  }, (err) => log.error('[ccp4cloud] places:', err.message));

  function get() {
    const v = { ...defaults, ...saved };
    return {
      ...v,
      scriptsDir: path.join(v.dataDir, 'ccp4cloud-setup'),
      generatedDir: path.join(v.dataDir, 'generated'),
      logsDir: path.join(v.dataDir, 'logs')
    };
  }

  function list() {
    const v = get();
    return Object.keys(KEYS).map((k) => ({
      key: k, ...LABELS[k], value: v[k], isDefault: !saved[k], default: defaults[k]
    }));
  }

  async function set(key, value) {
    if (!KEYS[key]) return { error: 'Not one of the places.' };
    const v = String(value == null ? '' : value).trim();
    if (/[\r\n]/.test(v)) return { error: 'A place is one line.' };
    if (v && !path.isAbsolute(v)) return { error: 'Must be a full path, starting with /.' };
    if (v && v.split('/').includes('..')) return { error: 'No ".." in a path.' };
    if (v) await store.setSetting(KEYS[key], path.resolve(v));
    else await store.deleteSetting(KEYS[key]); // empty = back to the filled-in default
    await refresh();
    return { ok: true };
  }

  return { get, list, set, refresh };
}

module.exports = { createPlaces, KEYS, DEFAULT_IMPORT_CFG, DEFAULT_IMPORT_FE_CUSTOM };
