const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { createJobs } = require('../backend/lib/jobs');
const { createCloudVersions, parseWhoareyou, compareNumbers, numbers } = require('../backend/lib/cloudVersions');

const ENV = { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };
const git = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8', env: ENV }).trim();
const quiet = { error() {}, log() {} };

const commands = (v, date) => `// const jsCoFE_version = '1.7.024 [18.07.2024]';\nconst jsCoFE_version = "${v} [${date}]"; // for update\n`;

// "CCP4's GitLab": 1.8.015 (tag), then 1.8.017 (tag .1) with other package files.
function fixture(opts = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-ver-'));
  const gl = path.join(root, 'gitlab');
  fs.mkdirSync(path.join(gl, 'js-common'), { recursive: true });
  git(gl, 'init', '-q', '-b', 'master');
  const commit = (v, date, pkg, msg) => {
    fs.writeFileSync(path.join(gl, 'js-common', 'common.commands.js'), commands(v, date));
    fs.writeFileSync(path.join(gl, 'package.json'), pkg);
    git(gl, 'add', '.');
    git(gl, 'commit', '-qm', msg);
  };
  commit('1.8.015', '04.08.2026', '{"v":1}', 'one');
  git(gl, 'tag', '-a', 'jscofe_v1.8.015', '-m', 'v1.8.015');
  git(gl, 'tag', 'v1.7.019'); // not one of CCP4 Cloud's release tags
  commit('1.8.017', '27.11.2026', '{"v":2}', 'two');
  git(gl, 'tag', '-a', 'jscofe_v1.8.017.1', '-m', 'v1.8.017');
  git(gl, 'reset', '-q', '--hard', 'HEAD~1'); // master stays at 1.8.015
  git(gl, 'branch', 'develop', 'jscofe_v1.8.017.1');

  // The server: install folder with jscofe cloned from there, a fake pm2, a fake npm.
  const install = path.join(root, 'server');
  fs.mkdirSync(install);
  const code = path.join(install, 'jscofe');
  git(root, 'clone', '-q', gl, code);
  git(code, 'remote', 'rename', 'origin', 'gitlab-test');
  fs.mkdirSync(path.join(code, '.idea'));
  fs.writeFileSync(path.join(code, '.idea', 'keep'), 'x');
  fs.writeFileSync(path.join(code, '.pm2'), 'link');
  fs.mkdirSync(path.join(code, 'node_modules'));
  fs.writeFileSync(path.join(install, 'server.nc.job_manager.js.arnaud'), 'mine');

  const marks = path.join(root, 'marks');
  fs.mkdirSync(marks);
  const pm2 = path.join(install, 'node_modules', 'pm2', 'bin', 'pm2');
  fs.mkdirSync(path.dirname(pm2), { recursive: true });
  fs.writeFileSync(pm2, `#!/bin/sh
if [ "$1" = jlist ]; then echo "[PM2] banner"; ${opts.noProcs ? 'echo "[]"' : 'echo \'[{"name":"ccp4cloud-fe"}]\''}; exit 0; fi
if [ "$1" = restart ]; then
  ${opts.pm2Fails ? 'exit 3' : ''}
  grep -o '"1\\.[0-9.]*' "${code}/js-common/common.commands.js" | head -1 | tr -d '"' > "${marks}/running"
  echo restarted >> "${marks}/pm2"
  exit 0
fi
`, { mode: 0o755 });
  fs.writeFileSync(path.join(marks, 'running'), '1.8.015');
  if (!opts.noUpdateScript) {
    fs.writeFileSync(path.join(install, 'update.sh'), `#!/usr/bin/env bash

PATH="${path.join(root, 'ccp4', 'bin')}:${path.join(install, 'node_modules', 'pm2', 'bin')}:$PATH"
GIT_DIR="${code}"

git -C "$GIT_DIR" pull
pm2 restart all
`, { mode: 0o755 });
  }
  const ccp4 = path.join(root, 'ccp4');
  fs.mkdirSync(path.join(ccp4, 'bin'), { recursive: true });
  fs.writeFileSync(path.join(ccp4, 'bin', 'node'), '#!/bin/sh\necho v16.20.2\n', { mode: 0o755 });
  fs.writeFileSync(path.join(ccp4, 'bin', 'npm'), `#!/bin/sh\n${opts.npmFails ? 'echo "npm ERR!"; exit 1' : `echo npm >> "${marks}/npm"`}\n`, { mode: 0o755 });

  const jobs = createJobs({ logsDir: path.join(root, 'logs'), log: quiet });
  const versions = createCloudVersions({
    jobs,
    getContext: async () => ({ installDir: install, ccp4Dir: ccp4, feUrl: 'http://fe.test' }),
    whoareyou: async () => {
      const v = fs.readFileSync(path.join(marks, 'running'), 'utf8').trim();
      return `CCP4 Cloud FE ${v} [01.01.2026] CCP4-9.0.017 active`;
    },
    gitlabRe: /gitlab$/,
    waitMs: 3000,
    pollMs: 50,
    log: quiet,
    ...(opts.versionOptions || {})
  });
  const finish = async () => {
    for (let i = 0; i < 400; i++) {
      const j = jobs.last();
      if (j && j.state !== 'running') return { job: j, log: fs.readFileSync(j.logFile, 'utf8') };
      await new Promise((r) => setTimeout(r, 25));
    }
    throw new Error('the job did not end');
  };
  return { root, gl, code, install, marks, versions, jobs, finish, ccp4, headVersion: () => git(code, 'show', 'HEAD:js-common/common.commands.js') };
}

const head = (f) => git(f.code, 'rev-parse', 'HEAD');
const ids = (ov) => ov.candidates.map((c) => c.id);

test('the page shows what is installed, what runs, and the versions CCP4 published', async () => {
  const f = fixture();
  const ov = await f.versions.overview();
  assert.strictEqual(ov.found, true);
  assert.strictEqual(ov.installed.version, '1.8.015 [04.08.2026]');
  assert.strictEqual(ov.installed.tag, 'jscofe_v1.8.015');
  assert.strictEqual(ov.running.version, '1.8.015');
  assert.strictEqual(ov.running.ccp4, '9.0.017');
  assert.strictEqual(ov.restartNeeded, false);
  assert.ok(ids(ov).includes('tag:jscofe_v1.8.017.1'));
  assert.ok(ids(ov).includes('tag:jscofe_v1.8.015'));
  assert.ok(!ids(ov).includes('tag:v1.7.019'), 'only CCP4 Cloud release tags');
  const t17 = ov.candidates.find((c) => c.id === 'tag:jscofe_v1.8.017.1');
  assert.strictEqual(t17.direction, 'newer');
  assert.strictEqual(t17.number, '1.8.017');
  assert.strictEqual(ov.candidates.find((c) => c.id === 'tag:jscofe_v1.8.015').direction, 'installed');
  assert.strictEqual(ov.remote, 'gitlab-test');
});

test('update, then roll back: packages and restart only as needed, nothing that is not tracked is lost', async () => {
  const f = fixture();
  const first = head(f);
  const r = await f.versions.switchTo('tag:jscofe_v1.8.017.1');
  assert.ok(r.ok, JSON.stringify(r));
  let done = await f.finish();
  assert.strictEqual(done.job.state, 'ok', done.log);
  assert.match(done.log, /The package files differ/);
  assert.match(done.log, /The front end answers: CCP4 Cloud 1\.8\.017/);
  assert.match(done.log, /Already up to date/, 'update.sh ran and its pull found nothing to bring back');
  assert.notStrictEqual(head(f), first);
  assert.strictEqual(git(f.code, 'branch', '--show-current'), 'mff-installed');
  assert.strictEqual(git(f.code, 'rev-parse', 'master'), first, 'the old branch is not moved');
  assert.strictEqual(fs.readFileSync(path.join(f.marks, 'npm'), 'utf8').trim(), 'npm');
  assert.strictEqual(fs.readFileSync(path.join(f.marks, 'pm2'), 'utf8').trim(), 'restarted');
  for (const keep of [path.join(f.code, '.idea', 'keep'), path.join(f.code, '.pm2'), path.join(f.code, 'node_modules'), path.join(f.install, 'server.nc.job_manager.js.arnaud')]) {
    assert.ok(fs.existsSync(keep), `${keep} must stay`);
  }
  let ov = await f.versions.overview();
  assert.strictEqual(ov.installed.version, '1.8.017 [27.11.2026]');
  assert.strictEqual(ov.installed.branch, 'mff-installed');
  assert.strictEqual(ov.candidates.find((c) => c.id === 'tag:jscofe_v1.8.015').direction, 'older');
  // back to the one before
  const b = await f.versions.switchTo('tag:jscofe_v1.8.015');
  assert.ok(b.ok);
  done = await f.finish();
  assert.strictEqual(done.job.state, 'ok', done.log);
  assert.strictEqual(head(f), first);
  assert.match(done.log, /Already up to date/);
  ov = await f.versions.overview();
  assert.strictEqual(ov.installed.version, '1.8.015 [04.08.2026]');
  assert.ok(fs.existsSync(path.join(f.code, '.idea', 'keep')));
});

test('npm is not run when the package files are the same', async () => {
  const f = fixture();
  // a second 1.8.015-code commit with the same package.json
  fs.writeFileSync(path.join(f.gl, 'README'), 'x');
  git(f.gl, 'add', '.');
  git(f.gl, 'commit', '-qm', 'readme');
  git(f.gl, 'tag', '-a', 'jscofe_v1.8.015.1', '-m', 'x');
  git(f.code, 'fetch', '-q', '--tags', 'gitlab-test');
  const r = await f.versions.switchTo('tag:jscofe_v1.8.015.1');
  assert.ok(r.ok, JSON.stringify(r));
  const done = await f.finish();
  assert.strictEqual(done.job.state, 'ok', done.log);
  assert.match(done.log, /no npm install needed/);
  assert.ok(!fs.existsSync(path.join(f.marks, 'npm')));
});

test('a failed npm install puts the old version back and restarts nothing', async () => {
  const f = fixture({ npmFails: true });
  const first = head(f);
  assert.ok((await f.versions.switchTo('tag:jscofe_v1.8.017.1')).ok);
  const done = await f.finish();
  assert.strictEqual(done.job.state, 'failed');
  assert.match(done.log, /old version was put back/);
  assert.match(done.log, /npm ERR!/, 'npm\'s own words are in the log');
  assert.strictEqual(head(f), first);
  assert.strictEqual(git(f.code, 'branch', '--show-current'), 'master');
  assert.ok(!fs.existsSync(path.join(f.marks, 'pm2')));
});

test('changes made by hand stop the switch before anything is touched', async () => {
  const f = fixture();
  const first = head(f);
  fs.appendFileSync(path.join(f.code, 'package.json'), ' ');
  assert.ok((await f.versions.switchTo('tag:jscofe_v1.8.017.1')).ok);
  const done = await f.finish();
  assert.strictEqual(done.job.state, 'failed');
  assert.match(done.log, /changes made by hand in package\.json/);
  assert.strictEqual(head(f), first);
});

test('no pm2 programs for this user: said plainly, nothing changed', async () => {
  const f = fixture({ noProcs: true });
  const first = head(f);
  assert.ok((await f.versions.switchTo('tag:jscofe_v1.8.017.1')).ok);
  const done = await f.finish();
  assert.strictEqual(done.job.state, 'failed');
  assert.match(done.log, /pm2 shows no CCP4 Cloud programs/);
  assert.strictEqual(head(f), first);
});

test('update.sh failing: the log says which version the files are at', async () => {
  const f = fixture({ pm2Fails: true });
  assert.ok((await f.versions.switchTo('tag:jscofe_v1.8.017.1')).ok);
  const done = await f.finish();
  assert.strictEqual(done.job.state, 'failed');
  assert.match(done.log, /update\.sh ended with code/);
});

test('a front end that keeps the old version is reported, not called a success', async () => {
  const f = fixture({ versionOptions: { whoareyou: async () => 'CCP4 Cloud FE 1.8.015 [x] CCP4-9.0.017 active' } });
  assert.ok((await f.versions.switchTo('tag:jscofe_v1.8.017.1')).ok);
  const done = await f.finish();
  assert.strictEqual(done.job.state, 'failed');
  assert.match(done.log, /answers with version 1\.8\.015, not 1\.8\.017/);
});

test('only a version of the list can be asked for', async () => {
  const f = fixture();
  assert.match((await f.versions.switchTo('tag:nonsense')).error, /not in the list/);
  assert.match((await f.versions.switchTo('commit:' + 'a'.repeat(40))).error, /not in the list/);
  assert.match((await f.versions.switchTo('tag:jscofe_v1.8.015')).error, /already installed/);
});

test('Look for new versions reads from CCP4 only and brings in a new tag', async () => {
  const f = fixture();
  fs.writeFileSync(path.join(f.gl, 'README'), 'x');
  git(f.gl, 'add', '.');
  git(f.gl, 'commit', '-qm', 'three');
  git(f.gl, 'tag', '-a', 'jscofe_v1.8.018', '-m', 'x');
  assert.ok(!ids(await f.versions.overview()).includes('tag:jscofe_v1.8.018'));
  assert.ok(f.versions.fetchVersions().ok);
  const done = await f.finish();
  assert.strictEqual(done.job.state, 'ok', done.log);
  assert.ok(ids(await f.versions.overview()).includes('tag:jscofe_v1.8.018'));
});

test('a version that needs a newer CCP4 than the server runs says so before it is installed', async () => {
  const f = fixture({ versionOptions: { needs: { '1.8.017': 10 } } });
  const ov = await f.versions.overview();
  assert.match(ov.candidates.find((c) => c.id === 'tag:jscofe_v1.8.017.1').needsNote, /needs CCP4 10; the server runs CCP4 9/);
  assert.strictEqual(ov.candidates.find((c) => c.id === 'tag:jscofe_v1.8.015').needsNote, '');
  assert.ok((await f.versions.switchTo('tag:jscofe_v1.8.017.1')).ok);
  assert.match((await f.finish()).log, /Note: This version needs CCP4 10/);
});

test('the code folder not being there is said plainly', async () => {
  const f = fixture();
  const v = createCloudVersions({ jobs: f.jobs, getContext: async () => ({ installDir: path.join(f.root, 'nothing') }), log: quiet });
  assert.match((await v.overview()).why, /not in /);
  const w = createCloudVersions({ jobs: f.jobs, getContext: async () => ({ installDir: '' }), log: quiet });
  assert.match((await w.overview()).why, /install folder .* not known/);
});

test('whoareyou and version numbers are read as the front end writes them', () => {
  assert.deepStrictEqual(parseWhoareyou('CCP4 Cloud FE 1.8.015 [04.08.2026] CCP4-9.0.017 active'),
    { version: '1.8.015', date: '04.08.2026', ccp4: '9.0.017', state: 'active' });
  assert.strictEqual(parseWhoareyou('nonsense'), null);
  assert.strictEqual(compareNumbers(numbers('1.8.017 [27.11.2026]'), numbers('1.8.015 [04.08.2026]')), 1);
  assert.strictEqual(compareNumbers(numbers('jscofe_v1.8.017.4'), numbers('1.8.017')), 1);
});

test('the fork on GitHub is never offered', async () => {
  const f = fixture();
  const fork = path.join(f.root, 'fork');
  git(f.root, 'clone', '-q', f.gl, fork);
  git(f.code, 'remote', 'add', 'github', fork);
  git(f.code, 'fetch', '-q', 'github');
  assert.ok(git(f.code, 'branch', '-r').includes('github/master'));
  const ov = await f.versions.overview();
  assert.ok(ov.candidates.every((c) => !/github|fork/i.test(c.id + c.name + c.group)), JSON.stringify(ids(ov)));
});

test('without update.sh in the install folder nothing is changed', async () => {
  const f = fixture({ noUpdateScript: true });
  const first = head(f);
  assert.ok((await f.versions.switchTo('tag:jscofe_v1.8.017.1')).ok);
  const done = await f.finish();
  assert.strictEqual(done.job.state, 'failed');
  assert.match(done.log, /update\.sh is not in the install folder/);
  assert.strictEqual(head(f), first);
});

test('a master that moves on at CCP4 does not come back over the chosen version', async () => {
  const f = fixture();
  assert.ok((await f.versions.switchTo('tag:jscofe_v1.8.017.1')).ok);
  assert.strictEqual((await f.finish()).job.state, 'ok');
  // CCP4's master gets a new commit, and the server fetches it
  git(f.gl, 'checkout', '-q', 'master');
  fs.writeFileSync(path.join(f.gl, 'README'), 'new');
  git(f.gl, 'add', '.');
  git(f.gl, 'commit', '-qm', 'later');
  git(f.code, 'fetch', '-q', 'gitlab-test');
  const chosen = head(f);
  // the install's own script, run again by someone
  execFileSync('bash', [path.join(f.install, 'update.sh')], { env: { ...ENV }, encoding: 'utf8' });
  assert.strictEqual(head(f), chosen);
});

test('a tag that differs from CCP4\'s is kept and is not reported as GitLab being unreachable', async () => {
  const f = fixture();
  // CCP4 moves a tag this server already has, and publishes a new one
  git(f.gl, 'tag', '-f', '-a', 'jscofe_v1.8.015', '-m', 'moved', 'jscofe_v1.8.017.1');
  git(f.gl, 'tag', '-a', 'jscofe_v1.8.018', '-m', 'new', 'jscofe_v1.8.017.1');
  assert.ok(f.versions.fetchVersions().ok);
  const done = await f.finish();
  assert.strictEqual(done.job.state, 'ok', done.log);
  assert.match(done.log, /1 tag differs from CCP4's/);
  assert.ok(ids(await f.versions.overview()).includes('tag:jscofe_v1.8.018'));
});

test('packages that need a newer Node than the server runs are said so before installing', async () => {
  const f = fixture();
  fs.writeFileSync(path.join(f.gl, 'package-lock.json'), JSON.stringify({ packages: {
    '': {},
    'node_modules/nodemailer': { engines: { node: '>=20.0.0' } },
    'node_modules/old': { engines: { node: '^14.0.0 || >=16' } },
    'node_modules/devonly': { dev: true, engines: { node: '>=22' } }
  } }));
  git(f.gl, 'add', '.');
  git(f.gl, 'commit', '-qm', 'needs node 20');
  git(f.gl, 'tag', '-a', 'jscofe_v1.8.019', '-m', 'x');
  git(f.code, 'fetch', '-q', '--tags', 'gitlab-test');
  const ov = await f.versions.overview();
  assert.strictEqual(ov.node, '16.20.2');
  const c = ov.candidates.find((x) => x.id === 'tag:jscofe_v1.8.019');
  assert.match(c.needsNote, /need Node 20 or newer \(nodemailer\); the server runs Node 16\.20\.2/);
  assert.strictEqual(ov.candidates.find((x) => x.id === 'tag:jscofe_v1.8.017.1').needsNote, '', 'no lock file: nothing to say');
});
