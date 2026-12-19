// Where CCP4 Cloud's front end is: the module talks to it on this machine
// (host, port), never through the public address. A value saved on the Setup
// page wins; what is not saved is read from the running front end's own config
// (see liveFrontEnd.js), so nobody types what the server already knows.
const path = require('path');
const live = require('./liveFrontEnd');

function notSetUp(what, d) {
  const why = d && !d.found && d.why ? ` ${d.why}` : '';
  const e = new Error(`CCP4 Cloud is not set up in MFF yet: the ${what} is missing on the Setup page and could not be read from CCP4 Cloud.${why}`);
  e.code = 'NOT_SET_UP';
  return e;
}

async function readFrontEnd(store, detect = live.detect) {
  const s = await store.getSettings();
  const needLive = !(Number(s['fe-port']) > 0) || !((s.storage || '').trim() || s['install-dir']);
  const d = needLive ? detect() : { found: false };
  const host = (s['fe-host'] || '').trim() || (d.found && d.host) || 'localhost';
  const saved = Number(s['fe-port']);
  const port = Number.isInteger(saved) && saved > 0 ? saved : (d.found ? d.port : NaN);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw notSetUp('front end port', d);
  const savedStorage = (s.storage || '').trim() || (s['install-dir'] ? path.join(s['install-dir'], 'storage') : '');
  const usersDir = savedStorage ? path.join(savedStorage, 'cofe-users') : (d.found ? d.usersDir : '');
  if (!usersDir) throw notSetUp('users folder', d);
  const projectsDir = savedStorage ? path.join(savedStorage, 'cofe-projects') : (d.found ? d.projectsDir : '');
  return { feUrl: `http://${host}:${port}`, usersDir, projectsDir };
}

// The address core's proxy sends the frame to. Core asks for it on every
// request and wants an answer at once, so it is kept in memory and refreshed
// when the Setup page saves the front end host or port, and every 30 seconds
// while it is only read from the running front end.
function createTarget(store, log = console, detect = live.detect) {
  let target = 'http://127.0.0.1:19743';
  const refresh = () => readFrontEnd(store, detect).then((fe) => { target = fe.feUrl; }, (err) => {
    if (err.code !== 'NOT_SET_UP') log.error('[ccp4cloud] front end address:', err.message);
  });
  const timer = setInterval(refresh, 30000);
  if (timer.unref) timer.unref();
  return { get: () => target, refresh, stop: () => clearInterval(timer) };
}

module.exports = { readFrontEnd, createTarget };
