// The version of CCP4 Cloud (jsCoFE) the server runs: show it, list the
// versions CCP4 has published (tags on GitLab, read only), and switch the
// server to one of them, forward or back. The code is the git checkout
// <install>/jscofe. A switch only ever
//   - fetches from CCP4's GitLab (never pushes, never touches the `github` remote),
//   - checks out one commit with `git checkout --detach` (no force, no clean:
//     files git does not track, such as .idea, .pm2, and the node_modules, stay),
//   - runs `npm install` only when the package files differ,
//   - restarts the CCP4 Cloud programs with pm2,
//   - and asks the front end (whoareyou) which version it now runs.
const fs = require('fs');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');
const { run } = require('./run');
const { needsText } = require('./ccp4Needs');

const GITLAB_URL = 'https://gitlab.com/CCP4/jsCoFE.git';
const GITLAB_RE = /gitlab\.com[:/]CCP4\/jsCoFE(\.git)?\/?$/i;
const VERSION_FILE = 'js-common/common.commands.js';
const VERSION_RE = /^\s*const\s+jsCoFE_version\s*=\s*["']([^"']+)["']/m;
const WHO_RE = /FE\s+(\d+\.\d+\.\d+)(?:\s*\[([^\]]*)\])?\s+CCP4-(\S+)\s+(\S+)/;
const TAG_RE = /^jscofe_v(\d+(?:\.\d+){2,3})$/;

// "1.8.017 [27.11.2026]" or "jscofe_v1.8.017.4" -> [1, 8, 17(, 4)]
function numbers(text) {
  const m = /(\d+)\.(\d+)\.(\d+)(?:\.(\d+))?/.exec(String(text || ''));
  return m ? m.slice(1).filter((x) => x !== undefined).map(Number) : [];
}

function compareNumbers(a, b) {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] || 0) - (b[i] || 0);
    if (d) return d < 0 ? -1 : 1;
  }
  return 0;
}

// The three-part number of a version label: "1.8.017 [27.11.2026]" -> "1.8.017".
function shortNumber(label) {
  const m = /(\d+\.\d+\.\d+)/.exec(String(label || ''));
  return m ? m[1] : '';
}

function parseWhoareyou(text) {
  const m = WHO_RE.exec(String(text || ''));
  return m ? { version: m[1], date: m[2] || '', ccp4: m[3], state: m[4] } : null;
}

function getText(url, timeout = 4000) {
  return new Promise((resolve) => {
    const req = http.get(url, { timeout }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { body += c; });
      res.on('end', () => resolve(res.statusCode === 200 ? body : null));
    });
    req.on('error', () => resolve(null));
    req.on('timeout', () => { req.destroy(); resolve(null); });
  });
}

// Run a program, copy its output into the log, give back the exit code.
function runLogged(file, args, { cwd, env }, say) {
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(file, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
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

function createCloudVersions({ jobs, getContext, whoareyou = getText, waitMs = 90000, pollMs = 2000, needs, gitlabUrl = GITLAB_URL, gitlabRe = GITLAB_RE, log = console }) {
  const labelCache = new Map();

  const gitEnv = () => ({ ...process.env, GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C' });
  async function repoOf() {
    const ctx = await getContext();
    const dir = ctx.installDir ? path.join(ctx.installDir, 'jscofe') : '';
    return { ctx, dir, ok: !!dir && fs.existsSync(path.join(dir, '.git')) };
  }
  const git = (dir, args, opts = {}) => run('git', ['--no-optional-locks', '-C', dir, '-c', 'advice.detachedHead=false', ...args], { env: gitEnv(), timeout: 120000, ...opts });

  // The version text a commit carries in its own code.
  async function labelOf(dir, commit) {
    if (labelCache.has(commit)) return labelCache.get(commit);
    const r = await git(dir, ['show', `${commit}:${VERSION_FILE}`]);
    const m = r.ok ? VERSION_RE.exec(r.stdout) : null;
    const label = m ? m[1] : '';
    if (label) labelCache.set(commit, label);
    return label;
  }

  async function ccp4Remote(dir) {
    const r = await git(dir, ['remote', '-v']);
    for (const line of r.stdout.split('\n')) {
      const [name, url] = line.split(/\s+/);
      if (name && url && gitlabRe.test(url)) return name;
    }
    return null;
  }

  async function candidates(dir, installed) {
    const remote = await ccp4Remote(dir);
    const out = [];
    const fmt = '%(refname)%09%(objectname)%09%(*objectname)%09%(committerdate:iso-strict)%09%(*committerdate:iso-strict)';
    const r = await git(dir, ['for-each-ref', `--format=${fmt}`, 'refs/tags', 'refs/remotes']);
    for (const line of r.stdout.split('\n').filter(Boolean)) {
      const [ref, obj, peeled, date1, date2] = line.split('\t');
      const commit = peeled || obj;
      const date = date2 || date1;
      let m;
      if (ref.startsWith('refs/tags/') && (m = TAG_RE.exec(ref.slice('refs/tags/'.length)))) {
        out.push({ id: `tag:${ref.slice('refs/tags/'.length)}`, group: 'release', name: `CCP4 release ${m[1]}`, ref, commit, date, tagNumber: numbers(m[1]) });
      } else if (remote && (ref === `refs/remotes/${remote}/master` || ref === `refs/remotes/${remote}/develop`)) {
        const b = ref.split('/').pop();
        out.push({ id: `branch:${remote}/${b}`, group: 'branch', name: b === 'master' ? 'CCP4 master (latest)' : 'CCP4 develop (latest, not a release)', ref, commit, date, moving: true });
      } else if (ref === 'refs/remotes/github/master') {
        out.push({ id: 'branch:github/master', group: 'fork', name: 'Your fork on GitHub, master (as last fetched)', ref, commit, date, moving: true });
      }
    }
    // Where this server has been before (its own record in git).
    const seen = new Set(out.map((c) => c.commit));
    const rl = await git(dir, ['log', '-g', '--format=%H%x09%cI%x09%gs', '-n', '60', 'HEAD']);
    let earlier = 0;
    for (const line of rl.stdout.split('\n').filter(Boolean)) {
      const [commit, date, why] = line.split('\t');
      if (!commit || seen.has(commit) || commit === installed.commit) continue;
      if (++earlier > 15) break;
      seen.add(commit);
      out.push({ id: `commit:${commit}`, group: 'earlier', name: `Earlier on this server (${why.replace(/^[a-z-]+: /i, '').slice(0, 60)})`, ref: '', commit, date });
    }
    await Promise.all(out.map(async (c) => {
      c.short = c.commit.slice(0, 9);
      c.version = await labelOf(dir, c.commit);
      c.number = shortNumber(c.version);
    }));
    return out;
  }

  // Newer or older than what is installed, by the version number, then the date.
  function direction(c, installed) {
    if (c.commit === installed.commit) return 'installed';
    const d = compareNumbers(numbers(c.version), numbers(installed.version));
    if (d) return d > 0 ? 'newer' : 'older';
    return Date.parse(c.date) >= Date.parse(installed.date) ? 'newer' : 'older';
  }

  async function overview() {
    const { ctx, dir, ok } = await repoOf();
    if (!ok) {
      return { found: false, why: ctx.installDir ? `CCP4 Cloud's code is not in ${path.join(ctx.installDir, 'jscofe')}.` : 'The install folder of CCP4 Cloud is not known: set it in the settings.' };
    }
    const head = await git(dir, ['log', '-1', '--format=%H%n%h%n%cI%n%s']);
    if (!head.ok) return { found: false, why: 'CCP4 Cloud\'s code folder cannot be read as a git folder.' };
    const [commit, short, date, subject] = head.stdout.trim().split('\n');
    const installed = { commit, short, date, subject, version: await labelOf(dir, commit) };
    const branch = await git(dir, ['symbolic-ref', '-q', '--short', 'HEAD']);
    installed.branch = branch.ok ? branch.stdout.trim() : '';
    const tag = await git(dir, ['describe', '--tags', '--exact-match', 'HEAD']);
    installed.tag = tag.ok ? tag.stdout.trim() : '';
    const dirty = await git(dir, ['status', '--porcelain', '--untracked-files=no']);
    const running = ctx.feUrl ? parseWhoareyou(await whoareyou(`${ctx.feUrl}/whoareyou`)) : null;
    const list = await candidates(dir, installed);
    const table = needs || undefined;
    for (const c of list) {
      c.direction = direction(c, installed);
      c.needsNote = needsText(c.number, running && running.ccp4, table);
    }
    const order = { release: 0, branch: 1, fork: 2, earlier: 3 };
    list.sort((a, b) => order[a.group] - order[b.group]
      || (a.group === 'release' ? compareNumbers(b.tagNumber, a.tagNumber) : Date.parse(b.date) - Date.parse(a.date)));
    return {
      found: true,
      dir,
      installed,
      changed: dirty.ok ? dirty.stdout.split('\n').filter(Boolean).map((l) => l.slice(3)) : [],
      running,
      // The code is not what the programs run: a restart is missing.
      restartNeeded: !!(running && installed.version && shortNumber(installed.version) !== running.version),
      remote: await ccp4Remote(dir),
      candidates: list
    };
  }

  // PATH as the setup sets it: CCP4 and pm2.
  function toolEnv(ctx) {
    const extra = [];
    if (ctx.ccp4Dir) extra.push(path.join(ctx.ccp4Dir, 'bin'));
    if (ctx.installDir) extra.push(path.join(ctx.installDir, 'node_modules', 'pm2', 'bin'));
    return { ...process.env, PATH: [...extra, process.env.PATH || ''].join(path.delimiter), GIT_TERMINAL_PROMPT: '0' };
  }

  // Ask CCP4's GitLab for new tags and branches. Read only.
  function fetchVersions() {
    return jobs.startFunction('look-for-versions', 'Look for new versions of CCP4 Cloud', async (say) => {
      const { dir, ok } = await repoOf();
      if (!ok) throw new Error('CCP4 Cloud\'s code is not in the install folder.');
      let remote = await ccp4Remote(dir);
      if (!remote) {
        say(`Adding ${gitlabUrl} as a second place to read versions from (nothing is ever sent to it).`);
        const a = await git(dir, ['remote', 'add', 'ccp4', gitlabUrl]);
        if (!a.ok) throw new Error(`Could not add CCP4's GitLab: ${a.stderr.trim()}`);
        remote = 'ccp4';
      }
      say(`Reading from ${remote} (CCP4's GitLab)`);
      const f = await git(dir, ['fetch', '--tags', remote], { timeout: 300000 });
      say((f.stdout + f.stderr).trim() || 'Nothing new.');
      if (!f.ok) throw new Error('CCP4\'s GitLab could not be reached.');
      say('Done. The list of versions is up to date.');
    });
  }

  // Switch the server to one version of the list.
  async function switchTo(id) {
    const { ctx, dir, ok } = await repoOf();
    if (!ok) return { error: 'CCP4 Cloud\'s code is not in the install folder.' };
    const ov = await overview();
    const target = (ov.candidates || []).find((c) => c.id === id);
    if (!target) return { error: 'That version is not in the list. Press "Look for new versions" and try again.' };
    if (target.commit === ov.installed.commit && !ov.restartNeeded) return { error: 'This version is already installed.' };
    const label = target.version || target.short;
    return jobs.startFunction(target.direction === 'older' ? 'roll-back' : 'update-cloud', `${target.direction === 'older' ? 'Go back to' : 'Install'} CCP4 Cloud ${label}`, async (say) => {
      const env = toolEnv(ctx);
      const old = ov.installed;
      say(`Installed now: ${old.version || old.short} (${old.short}). Going to: ${label} (${target.short}), ${target.name}.`);
      if (target.needsNote) say(`Note: ${target.needsNote}`);
      if (ov.changed.length) {
        throw new Error(`CCP4 Cloud's code has changes made by hand in ${ov.changed.slice(0, 5).join(', ')}. Nothing was changed; put those files back first.`);
      }
      const pm2 = fs.existsSync(path.join(ctx.installDir, 'node_modules', 'pm2', 'bin', 'pm2')) ? path.join(ctx.installDir, 'node_modules', 'pm2', 'bin', 'pm2') : 'pm2';
      const list = await runLogged(pm2, ['jlist'], { cwd: ctx.installDir, env }, () => {});
      const procs = (() => {
        // pm2 may print its own lines first; the list is the line that starts with [{
        const line = list.out.split('\n').find((l) => l.startsWith('[{') || l.trim() === '[]');
        try { return line ? JSON.parse(line) : null; } catch { return null; }
      })();
      if (!procs || !procs.length) {
        throw new Error('pm2 shows no CCP4 Cloud programs for the user MFF runs as, so they could not be restarted. Nothing was changed.');
      }
      say('Checking out the new version (files that git does not track are left alone)');
      const co = await git(dir, ['checkout', '--detach', target.commit]);
      say((co.stdout + co.stderr).trim());
      if (!co.ok) {
        throw new Error('The new version could not be checked out, so nothing was changed. ' + (/untracked working tree files/.test(co.stderr) ? 'A file of the new version has the same name as a file kept here.' : (co.stderr.split('\n')[0] || co.error)));
      }
      const back = async () => {
        const r = await git(dir, ['checkout', '--detach', old.commit]);
        say(r.ok ? `Put back ${old.version || old.short} (${old.short}).` : `Could not put back ${old.short}: ${r.stderr.trim()}`);
      };
      const diff = await git(dir, ['diff', '--name-only', old.commit, target.commit, '--', 'package.json', 'package-lock.json']);
      if (diff.stdout.trim()) {
        say('The package files differ: installing the packages (npm install)');
        const n = await runLogged('npm', ['--prefix', dir, 'install', '--silent'], { cwd: dir, env }, say);
        if (n.code !== 0) {
          await back();
          throw new Error('The packages of the new version could not be installed, so the old version was put back and nothing was restarted.');
        }
      } else {
        say('The package files are the same: no npm install needed.');
      }
      say('Restarting the CCP4 Cloud programs (pm2 restart all)');
      const rs = await runLogged(pm2, ['restart', 'all'], { cwd: ctx.installDir, env }, say);
      if (rs.code !== 0) {
        throw new Error(`The new files are in place (${label}) but pm2 could not restart the programs, so they still run the old code. Press this version again, or choose ${old.version || old.short} to go back.`);
      }
      say('Waiting for the front end to answer (whoareyou)');
      const want = shortNumber(target.version);
      const until = Date.now() + waitMs;
      let seen = null;
      for (;;) {
        seen = ctx.feUrl ? parseWhoareyou(await whoareyou(`${ctx.feUrl}/whoareyou`)) : null;
        if (seen && (!want || seen.version === want)) break;
        if (Date.now() > until) break;
        await new Promise((r) => setTimeout(r, pollMs));
      }
      if (!seen) throw new Error('The front end does not answer after the restart. Look at the output above; you can choose another version to go back.');
      if (want && seen.version !== want) throw new Error(`The front end answers with version ${seen.version}, not ${want}. Press this version again, or choose another one.`);
      say(`The front end answers: CCP4 Cloud ${seen.version}, CCP4 ${seen.ccp4}, ${seen.state}.`);
    });
  }

  return { overview, fetchVersions, switchTo };
}

module.exports = { createCloudVersions, parseWhoareyou, compareNumbers, numbers, shortNumber, GITLAB_URL };
