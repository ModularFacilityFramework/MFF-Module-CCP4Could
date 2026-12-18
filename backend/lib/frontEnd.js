// Where CCP4 Cloud's front end is, from the saved settings: the module talks
// to it on this machine (fe-host, fe-port), never through the public address.
const path = require('path');

async function readFrontEnd(store) {
  const s = await store.getSettings();
  const host = (s['fe-host'] || '').trim() || 'localhost';
  const port = Number(s['fe-port']);
  const storage = (s.storage || '').trim() || (s['install-dir'] ? path.join(s['install-dir'], 'storage') : '');
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    const e = new Error('CCP4 Cloud is not set up in MFF yet: the front end port is missing on the Setup page.');
    e.code = 'NOT_SET_UP';
    throw e;
  }
  if (!storage) {
    const e = new Error('CCP4 Cloud is not set up in MFF yet: the storage folder is missing on the Setup page.');
    e.code = 'NOT_SET_UP';
    throw e;
  }
  return { feUrl: `http://${host}:${port}`, storage };
}

module.exports = { readFrontEnd };
