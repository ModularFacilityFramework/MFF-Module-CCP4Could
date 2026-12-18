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

// The address core's proxy sends the frame to. Core asks for it on every
// request and wants an answer at once, so it is kept in memory and refreshed
// whenever the Setup page saves the front end host or port.
function createTarget(store, log = console) {
  let target = 'http://127.0.0.1:19743';
  const refresh = () => readFrontEnd(store).then((fe) => { target = fe.feUrl; }, (err) => {
    if (err.code !== 'NOT_SET_UP') log.error('[ccp4cloud] front end address:', err.message);
  });
  return { get: () => target, refresh };
}

module.exports = { readFrontEnd, createTarget };
