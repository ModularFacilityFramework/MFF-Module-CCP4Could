// Finds CCP4 Cloud's running front end and reads its own config, so nobody has
// to type what the server already knows. Read only: the process list
// (/proc/<pid>/cmdline) and the config file the process was started with.
//
// The front end runs as `node js-server/fe_server.js <config.json>` (pm2).
const fs = require('fs');
const path = require('path');

function findProcess(procRoot = '/proc') {
  let pids;
  try {
    pids = fs.readdirSync(procRoot).filter((n) => /^\d+$/.test(n));
  } catch {
    return null;
  }
  for (const pid of pids) {
    let args;
    try {
      args = fs.readFileSync(path.join(procRoot, pid, 'cmdline'), 'utf8').split('\0').filter(Boolean);
    } catch {
      continue; // the process ended, or is not ours to see
    }
    const i = args.findIndex((a) => /(^|\/)fe_server\.js$/.test(a));
    if (i < 0 || !args[i + 1]) continue;
    let config = args[i + 1];
    if (!path.isAbsolute(config)) {
      let cwd = '';
      try {
        cwd = fs.readlinkSync(path.join(procRoot, pid, 'cwd'));
      } catch {
        continue;
      }
      config = path.resolve(cwd, config);
    }
    return { pid: Number(pid), config };
  }
  return null;
}

// -> { found: true, config, host, port, externalURL, usersDir, storageDir, nc }
//    or { found: false, why } with a plain sentence.
function detect({ procRoot = '/proc' } = {}) {
  const p = findProcess(procRoot);
  if (!p) return { found: false, why: 'CCP4 Cloud\'s front end is not running on this machine, so its settings cannot be read.' };
  let c;
  try {
    c = JSON.parse(fs.readFileSync(p.config, 'utf8'));
  } catch (err) {
    return { found: false, why: `CCP4 Cloud's front end is running, but its config file ${p.config} cannot be read (${err.code || err.message}).` };
  }
  const fe = c && c.FrontEnd;
  if (!fe || typeof fe !== 'object') return { found: false, why: `CCP4 Cloud's config file ${p.config} has no FrontEnd section.` };
  const port = Number(fe.port);
  const usersDir = typeof fe.userDataPath === 'string' && path.isAbsolute(fe.userDataPath) ? fe.userDataPath : '';
  const ncs = Array.isArray(c.NumberCrunchers) ? c.NumberCrunchers : [];
  return {
    found: true,
    pid: p.pid,
    config: p.config,
    host: typeof fe.host === 'string' ? fe.host : '',
    port: Number.isInteger(port) && port > 0 && port < 65536 ? port : null,
    externalURL: typeof fe.externalURL === 'string' ? fe.externalURL : '',
    usersDir,
    // where the front end keeps projects and its job register
    projectsDir: typeof fe.storage === 'string' && path.isAbsolute(fe.storage) ? fe.storage : '',
    // <install>/fe/config.json: the install folder is two levels up
    installDir: path.basename(path.dirname(p.config)) === 'fe' ? path.dirname(path.dirname(p.config)) : '',
    // the setup's "storage" folder holds cofe-users, cofe-projects, ...
    storageDir: usersDir && path.basename(usersDir) === 'cofe-users' ? path.dirname(usersDir) : '',
    nc: ncs.length ? { host: ncs[0].host, port: ncs[0].port, name: ncs[0].name } : null
  };
}

// The values by Setup-page key, for what is found.
function suggestions(d) {
  if (!d || !d.found) return {};
  const s = {};
  if (d.host) s['fe-host'] = d.host;
  if (d.port) s['fe-port'] = String(d.port);
  if (d.externalURL) s['fe-url'] = d.externalURL;
  if (d.installDir) s['install-dir'] = d.installDir;
  if (d.storageDir) s.storage = d.storageDir;
  if (d.nc && d.nc.host) s['nc1-host'] = String(d.nc.host);
  if (d.nc && d.nc.port) s['nc1-port'] = String(d.nc.port);
  return s;
}

module.exports = { detect, findProcess, suggestions };
