const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { createSetupRepo } = require('../backend/lib/setupRepo');

const git = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' } });

const SCRIPT = (extra) => `#!/usr/bin/env bash
${'# line\n'.repeat(20)}
# runs pm2 status on all hosts
function action_status() {
    check_install
    run_on_all_hosts 0 pm2 status
}

# runs pm2 restart all on all hosts
function action_restart() {
    check_install
    run_on_all_hosts 0 pm2 restart all
}

# runs pm2 logs on all hosts
function action_logs() {
    check_install
}
${extra || ''}`;

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-repo-'));
  const origin = path.join(root, 'origin');
  fs.mkdirSync(origin);
  git(origin, 'init', '-q', '-b', 'master');
  fs.writeFileSync(path.join(origin, 'ccp4cloud-setup'), SCRIPT(), { mode: 0o755 });
  git(origin, 'add', '.');
  git(origin, 'commit', '-qm', 'first');
  const config = {
    scriptsUrl: origin,
    patchesDir: path.resolve(__dirname, '..', 'patches')
  };
  const places = { get: () => ({ scriptsDir: path.join(root, 'data', 'ccp4cloud-setup') }) };
  return { root, origin, config, repo: createSetupRepo(config, places) };
}

test('first update copies the scripts and puts the restart change in place', async () => {
  const f = fixture();
  assert.strictEqual((await f.repo.status()).cloned, false);
  const r = await f.repo.update();
  assert.ok(r.ok, r.error);
  const s = await f.repo.status();
  assert.strictEqual(s.cloned, true);
  assert.strictEqual(s.patch, 'applied');
  assert.match(fs.readFileSync(f.repo.script, 'utf8'), /pm2 stop all/);
  assert.ok(fs.statSync(f.repo.script).mode & 0o100, 'stays executable');
});

test('an update from GitLab takes the new lines and keeps the change', async () => {
  const f = fixture();
  await f.repo.update();
  fs.appendFileSync(path.join(f.origin, 'ccp4cloud-setup'), '# new upstream line\n');
  git(f.origin, 'commit', '-qam', 'second');
  const checked = await f.repo.status({ check: true });
  assert.strictEqual(checked.behind, 1);
  const r = await f.repo.update();
  assert.ok(r.ok, r.error);
  const text = fs.readFileSync(f.repo.script, 'utf8');
  assert.match(text, /new upstream line/);
  assert.match(text, /pm2 stop all/);
  assert.strictEqual((await f.repo.status({ check: true })).behind, 0);
});

test('when GitLab has changed the same lines the module says so and does not guess', async () => {
  const f = fixture();
  await f.repo.update();
  fs.writeFileSync(path.join(f.origin, 'ccp4cloud-setup'), SCRIPT().replace('pm2 restart all', 'pm2 reload all'));
  git(f.origin, 'commit', '-qam', 'upstream changed restart');
  const r = await f.repo.update();
  assert.strictEqual(r.ok, false);
  assert.match(r.error, /no longer fits/);
  assert.match(fs.readFileSync(f.repo.script, 'utf8'), /pm2 reload all/, 'the script is the new one, unpatched');
  assert.strictEqual((await f.repo.status()).patch, 'conflict');
});

test('GitLab not reachable is said, not thrown', async () => {
  const f = fixture();
  await f.repo.update();
  fs.rmSync(f.origin, { recursive: true });
  const s = await f.repo.status({ check: true });
  assert.ok(s.checkError);
  assert.strictEqual(s.cloned, true);
});
