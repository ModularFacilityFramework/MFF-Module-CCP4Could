// The module's own copy of the ccp4cloud-setup scripts (GitLab at CCP4
// Harwell), kept in the module's data folder, not in its code. The one local
// change (restart = stop all, then start all, instead of pm2 restart all) is a
// patch file in this repo and is applied again after every update.
const fs = require('fs');
const path = require('path');
const { run } = require('./run');

const SCRIPT = 'ccp4cloud-setup';
const PATCH = 'restart-stop-start.patch';

function createSetupRepo(config, places) {
  // The folder is set on the Setup page, so it is asked each time.
  const dirNow = () => places.get().scriptsDir;
  const git = (args, opts) => run('git', ['-C', dirNow(), ...args], { timeout: 120000, ...opts });
  const patchFile = path.join(config.patchesDir, PATCH);

  const cloned = () => fs.existsSync(path.join(dirNow(), '.git'));

  async function patchState() {
    if (!cloned() || !fs.existsSync(patchFile)) return 'none';
    // Applied: the reverse patch applies cleanly. Not applied: the patch does.
    if ((await git(['apply', '--check', '--reverse', patchFile])).ok) return 'applied';
    if ((await git(['apply', '--check', patchFile])).ok) return 'not-applied';
    return 'conflict';
  }

  async function applyPatch() {
    const state = await patchState();
    if (state === 'applied' || state === 'none') return { ok: true, state };
    if (state === 'conflict') return { ok: false, state, error: 'The local restart change no longer fits the new scripts.' };
    const r = await git(['apply', patchFile]);
    return r.ok ? { ok: true, state: 'applied' } : { ok: false, state: 'conflict', error: r.stderr.trim() || r.error };
  }

  // Everything the page shows. `check` also asks GitLab whether there is more.
  async function status({ check = false } = {}) {
    const out = { url: config.scriptsUrl, cloned: cloned() };
    if (!out.cloned) return out;
    const head = await git(['log', '-1', '--format=%H%n%h%n%cI%n%s']);
    if (head.ok) {
      const [full, short, date, subject] = head.stdout.trim().split('\n');
      Object.assign(out, { commit: full, short, date, subject });
    }
    const branch = await git(['rev-parse', '--abbrev-ref', 'HEAD']);
    out.branch = branch.ok ? branch.stdout.trim() : null;
    out.patch = await patchState();
    if (check) {
      const f = await git(['fetch', '--quiet', 'origin']);
      if (!f.ok) {
        out.checkError = 'GitLab could not be reached.';
      } else {
        const behind = await git(['rev-list', '--count', 'HEAD..@{upstream}']);
        out.behind = behind.ok ? Number(behind.stdout.trim()) : null;
      }
    }
    return out;
  }

  // Clone on first use, else pull; the local change is taken off before and
  // put back after. Returns text for the log.
  async function update(log = () => {}) {
    const dir = dirNow();
    fs.mkdirSync(path.dirname(dir), { recursive: true });
    if (!cloned()) {
      log(`Cloning ${config.scriptsUrl}`);
      const c = await run('git', ['clone', config.scriptsUrl, dir], { timeout: 300000 });
      log(c.stdout + c.stderr);
      if (!c.ok) return { ok: false, error: 'The scripts could not be copied from GitLab.' };
    } else {
      const state = await patchState();
      if (state === 'applied') {
        const r = await git(['apply', '--reverse', patchFile]);
        if (!r.ok) return { ok: false, error: `The local restart change could not be taken off: ${r.stderr.trim()}` };
      } else if (state === 'conflict') {
        // Edited some other way: do not guess, put the file back as GitLab has it.
        log('The script differs from GitLab in another way: putting it back as GitLab has it.');
        await git(['checkout', '--', SCRIPT]);
      }
      log('Pulling the newest scripts from GitLab');
      const p = await git(['pull', '--ff-only']);
      log(p.stdout + p.stderr);
      if (!p.ok) {
        await applyPatch();
        return { ok: false, error: 'The update from GitLab failed.' };
      }
    }
    const a = await applyPatch();
    log(a.ok ? 'The local restart change is in place.' : `The local restart change was not applied: ${a.error}`);
    if (fs.existsSync(path.join(dir, SCRIPT))) fs.chmodSync(path.join(dir, SCRIPT), 0o755);
    return a.ok ? { ok: true } : { ok: false, error: a.error };
  }

  return {
    get dir() { return dirNow(); },
    get script() { return path.join(dirNow(), SCRIPT); },
    cloned, status, update, applyPatch, patchFile
  };
}

module.exports = { createSetupRepo };
