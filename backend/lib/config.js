// What does not change with the Setup page: where the module's own code is and
// the address of the setup scripts. Places that the administrator sets (the
// data folder, the files to import) are in lib/places.js, saved in MFF.
const path = require('path');

const MODULE_DIR = path.resolve(__dirname, '..', '..');
const GITLAB_URL = 'https://ccp4forge.rc-harwell.ac.uk/ccp4/ccp4cloud-setup.git';

function readConfig() {
  return {
    moduleDir: MODULE_DIR,
    scriptsUrl: GITLAB_URL,
    // Local change kept as a patch, re-applied after every update of the scripts.
    patchesDir: path.join(MODULE_DIR, 'patches')
  };
}

module.exports = { readConfig, GITLAB_URL };
