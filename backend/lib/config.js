// Where the module keeps its own files. Only two optional site values come
// from core's .env (coreApi.getModuleConfig(), prefix MODULE_CCP4CLOUD_
// already stripped); every setup value lives in the database (lib/store.js).
const path = require('path');

const MODULE_DIR = path.resolve(__dirname, '..', '..');
const GITLAB_URL = 'https://ccp4forge.rc-harwell.ac.uk/ccp4/ccp4cloud-setup.git';

function abs(value) {
  return typeof value === 'string' && path.isAbsolute(value.trim()) ? path.resolve(value.trim()) : null;
}

function readConfig(coreApi) {
  const cfg = (coreApi.getModuleConfig && coreApi.getModuleConfig()) || {};
  const dataDir = abs(cfg.DATA_DIR) || path.join(MODULE_DIR, '.data');
  return {
    moduleDir: MODULE_DIR,
    dataDir,
    // The module's clone of the setup scripts (GitLab at CCP4 Harwell).
    scriptsDir: path.join(dataDir, 'ccp4cloud-setup'),
    scriptsUrl: GITLAB_URL,
    // Files written from the saved settings, then handed to the setup.
    generatedDir: path.join(dataDir, 'generated'),
    logsDir: path.join(dataDir, 'logs'),
    // Local change kept as a patch, re-applied after every update of the scripts.
    patchesDir: path.join(MODULE_DIR, 'patches'),
    importCfg: abs(cfg.IMPORT_CFG),
    importFeCustom: abs(cfg.IMPORT_FE_CUSTOM)
  };
}

module.exports = { readConfig, GITLAB_URL };
