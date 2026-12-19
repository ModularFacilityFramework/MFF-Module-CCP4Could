// Running programs for the setup: the environment they get, and a runner that
// copies their output into the job's log.
const path = require('path');
const { spawn } = require('child_process');

// The environment of MFF's own backend, made fit for CCP4 Cloud's programs.
// MFF is started with `npm start`, so its environment carries npm's own
// settings (npm_config_engine_strict=true, npm_package_*, ...) and NODE_ENV=
// production. Inherited by `npm install` under CCP4 9's Node 16, engine_strict
// turned a harmless warning into a failed install. None of it belongs to
// CCP4 Cloud, so all of it is left out, and so are the node_modules/.bin
// folders `npm start` puts on PATH.
function cleanEnv(base = process.env) {
  const env = {};
  for (const [k, v] of Object.entries(base)) {
    if (/^npm_/i.test(k) || k === 'NODE' || k === 'NODE_ENV' || k === 'INIT_CWD') continue;
    env[k] = v;
  }
  if (env.PATH) {
    env.PATH = env.PATH.split(path.delimiter)
      .filter((p) => p && !/(^|\/)node_modules\/\.bin\/?$/.test(p))
      .join(path.delimiter);
  }
  return env;
}

// Run a program, copy its output into the log, give back the exit code.
function runLogged(file, args, { cwd, env }, say) {
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(file, args, { cwd, env: env || cleanEnv(), stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (err) {
      say(`Could not start ${file}: ${err.message}`);
      return resolve({ code: -1, out: '' });
    }
    let out = '';
    const take = (d) => { out += d; say(String(d).replace(/\n$/, '')); };
    child.stdout.on('data', take);
    child.stderr.on('data', take);
    child.on('error', (err) => { say(`Could not start ${file}: ${err.message}`); resolve({ code: -1, out }); });
    child.on('close', (code) => resolve({ code, out }));
  });
}

module.exports = { cleanEnv, runLogged };
