// The few addresses CCP4 Cloud's own desktop programs use WITHOUT an MFF
// sign-in (CCP4 10: ccp4cloud-config and ccp4cloud-remote). They carry no
// cookie, so core asks this module first (the `open` hook of createEmbeddedApp)
// and only these three kinds of request are let through, each only when
// CCP4 Cloud itself knows the token in it:
//
//   GET  whoareyou                    the check "is this a CCP4 Cloud server?"
//   POST =job_finished<job token>     the local program sends a finished job back
//   GET  xxJsCoFExx/<login token>/..  the local program fetches a job's files
//
// Everything else goes the normal way (MFF sign-in). The module reads, never
// writes, the front end's own registers: the job register (fe_job_register.meta
// in the projects folder) and the login register (login.hash in the users
// folder).
const fs = require('fs');
const http = require('http');
const https = require('https');
const path = require('path');

const TOKEN_RE = /^[A-Za-z0-9._-]{8,200}$/;
const JOB_FINISHED = '=job_finished';
const FILE_TAG = 'xxJsCoFExx';

// Headers of the request that are passed on (never the cookie, the sign-in or the origin).
const PASS_REQUEST = ['content-type', 'content-length', 'transfer-encoding', 'range', 'accept', 'user-agent'];
const DROP_RESPONSE = ['set-cookie', 'set-cookie2'];

// The address as a clean list of parts, or null when it is not a safe address.
// `raw` is what is sent on to the front end (the same parts, repeated slashes
// collapsed), `parts` are decoded.
function cleanPath(url) {
  const pathname = String(url || '').split('?')[0].split('#')[0];
  const rawParts = pathname.split('/').filter((p) => p !== '');
  const parts = [];
  for (const r of rawParts) {
    let d;
    try {
      d = decodeURIComponent(r);
    } catch {
      return null;
    }
    if (d === '.' || d === '..' || d.includes('\0') || d.includes('/') || d.includes('\\')) return null;
    parts.push(d);
  }
  return { parts, raw: rawParts.join('/') };
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function createOpenPaths({ getFe, log = console, ttlMs = 2000, now = Date.now }) {
  let cache = { at: 0, jobs: null, logins: null, key: '' };

  // The tokens CCP4 Cloud knows now (read again after a short time).
  async function tokens() {
    const fe = await getFe();
    const key = `${fe.projectsDir}|${fe.usersDir}`;
    if (cache.key === key && now() - cache.at < ttlMs) return { fe, ...cache };
    const jobs = fe.projectsDir ? readJson(path.join(fe.projectsDir, 'fe_job_register.meta')) : null;
    const logins = fe.usersDir ? readJson(path.join(fe.usersDir, 'login.hash')) : null;
    cache = {
      at: now(),
      key,
      jobs: new Set(jobs && jobs.job_map ? Object.keys(jobs.job_map) : []),
      logins: new Set(logins && logins.loggedUsers ? Object.keys(logins.loggedUsers) : [])
    };
    return { fe, ...cache };
  }

  // What to do with this request: { forward: '<path and query for the front end>' }, or null.
  async function decide(method, url) {
    const c = cleanPath(url);
    if (!c || !c.parts.length) return null;
    const m = String(method || '').toUpperCase();
    const query = url.includes('?') ? `?${url.split('?').slice(1).join('?').split('#')[0]}` : '';
    const first = c.parts[0];
    if ((m === 'GET' || m === 'HEAD') && c.parts.length === 1 && first === 'whoareyou') {
      return { forward: `/whoareyou` };
    }
    if (m === 'POST' && c.parts.length === 1 && first.startsWith(JOB_FINISHED)) {
      const token = first.slice(JOB_FINISHED.length);
      if (!TOKEN_RE.test(token)) return null;
      const t = await tokens();
      if (!t.jobs.has(token)) return null;
      return { forward: `/${c.raw}${query}` };
    }
    if ((m === 'GET' || m === 'HEAD') && first === FILE_TAG && c.parts.length >= 4) {
      if (!TOKEN_RE.test(c.parts[1])) return null;
      const t = await tokens();
      if (!t.logins.has(c.parts[1])) return null;
      return { forward: `/${c.raw}${query}` };
    }
    return null;
  }

  // The `open` hook: true when the request was answered here.
  // Core gives `path` (no query, one slash, no leading slash). Express may
  // have cut the mount off req.url, so the address is built from `path`.
  async function handle({ req, res, method, path: given }) {
    let d;
    try {
      const full = req.originalUrl || req.url || '';
      const query = full.includes('?') ? `?${full.split('?').slice(1).join('?')}` : '';
      const url = typeof given === 'string' ? `/${given}${query}` : req.url;
      d = await decide(method || req.method, url);
    } catch (err) {
      log.error('[ccp4cloud] open path check:', err.message);
      return false;
    }
    if (!d) return false;
    const fe = await getFe();
    const target = new URL(fe.feUrl);
    const lib = target.protocol === 'https:' ? https : http;
    const headers = {};
    for (const h of PASS_REQUEST) if (req.headers[h] !== undefined) headers[h] = req.headers[h];
    await new Promise((resolve) => {
      const up = lib.request({
        hostname: target.hostname,
        port: target.port,
        method: req.method,
        path: d.forward,
        headers
      }, (ur) => {
        const out = {};
        for (const [k, v] of Object.entries(ur.headers)) if (!DROP_RESPONSE.includes(k)) out[k] = v;
        res.writeHead(ur.statusCode, out);
        ur.pipe(res);
        ur.on('end', resolve);
        ur.on('error', resolve);
      });
      up.on('error', (err) => {
        log.error('[ccp4cloud] open path to the front end:', err.message);
        if (!res.headersSent) {
          res.writeHead(502, { 'content-type': 'text/plain' });
          res.end('CCP4 Cloud does not answer.');
        } else {
          res.destroy();
        }
        resolve();
      });
      res.on('close', () => { up.destroy(); resolve(); });
      req.pipe(up);
    });
    return true;
  }

  return { handle, decide };
}

module.exports = { createOpenPaths, cleanPath, TOKEN_RE };
