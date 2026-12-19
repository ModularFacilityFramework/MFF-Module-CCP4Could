// What the Setup page does, as plain functions (the routes only call these):
// settings and folder list in MFF, the module's copy of the setup scripts,
// Apply, and the update of CCP4 Cloud itself. Nothing here runs by itself:
// every action starts when an administrator presses its button.
const fs = require('fs');
const path = require('path');
const { describe, sortKeys, checkValue, GENERATED, GROUPS, ALWAYS_SHOWN } = require('./settingsDef');
const { writeGenerated } = require('./setupFiles');
const { importFiles } = require('./importer');
const liveFrontEnd = require('./liveFrontEnd');
const { createCloudVersions } = require('./cloudVersions');
const { cleanEnv, runLogged } = require('./runLogged');
const { parseCfg } = require('./setupFiles');

function createSetupService({ store, config, places, repo, jobs, onSettingsChanged = () => {}, detect = liveFrontEnd.detect, getFe = null, versionOptions = {}, log = console }) {
  // PATH as the setup itself sets it (CCP4 and pm2), plus what the backend has.
  function envFor(settings) {
    const extra = [];
    if (settings['ccp4-dir']) extra.push(path.join(settings['ccp4-dir'], 'bin'));
    if (settings['install-dir']) extra.push(path.join(settings['install-dir'], 'node_modules', 'pm2', 'bin'));
    const base = cleanEnv();
    return { ...base, PATH: [...extra, base.PATH || ''].join(path.delimiter) };
  }

  async function overview() {
    const settings = await store.getSettings();
    // What the running CCP4 Cloud says about itself: shown for every value not saved here.
    const live = detect();
    const found = liveFrontEnd.suggestions(live);
    const keys = sortKeys([...new Set([...Object.keys(settings).filter((k) => !k.startsWith('meta.') && !GENERATED.includes(k)), ...ALWAYS_SHOWN, ...Object.keys(found)])]);
    const rows = keys.map((k) => ({ ...describe(k), value: settings[k] || '', found: found[k] || '' }));
    const mounts = await store.listMounts();
    return {
      groups: GROUPS,
      settings: rows,
      mounts,
      empty: Object.keys(settings).filter((k) => !k.startsWith('meta.')).length === 0 && mounts.length === 0,
      frontEnd: { found: live.found, config: live.config || '', why: live.why || '' },
      places: places.list(),
      imported: !!settings['meta.imported'],
      scripts: await repo.status(),
      job: jobs.last()
    };
  }

  // Where CCP4 Cloud is, as saved here or as the running front end says; the
  // CCP4 folder from the setup's own file in the install folder when not saved.
  async function versionContext() {
    const settings = await store.getSettings();
    const found = liveFrontEnd.suggestions(detect());
    const installDir = settings['install-dir'] || found['install-dir'] || '';
    let ccp4Dir = settings['ccp4-dir'] || '';
    if (!ccp4Dir && installDir) {
      try {
        ccp4Dir = parseCfg(fs.readFileSync(path.join(installDir, '.ccp4cloud-setup.cfg'), 'utf8'))['ccp4-dir'] || '';
      } catch {
        ccp4Dir = '';
      }
    }
    let feUrl = '';
    try {
      feUrl = getFe ? (await getFe()).feUrl : '';
    } catch {
      feUrl = '';
    }
    return { installDir, ccp4Dir, feUrl };
  }

  // What a version switch needs from the setup: the saved settings (the CCP4
  // folder, the git branch) and the setup's own `install`.
  const versionHooks = {
    getSettings: () => store.getSettings(),
    setSetting: (k, v) => store.setSetting(k, v),
    clearSetting: (k) => store.deleteSetting(k),
    // Ready for the setup's install: today's settings copied into MFF (the old
    // files are only read) and the setup scripts present. Gives back a plain
    // problem text, or null.
    prepare: async (say) => {
      let settings = await store.getSettings();
      if (!settings['install-dir'] || !settings['ccp4-dir']) {
        say('The setup settings are not saved in MFF yet: copying them from the old files (they are only read).');
        const r = await importFiles({ store, places });
        if (!r.ok) return `The settings could not be copied: ${r.error}`;
        say(`Saved in MFF: ${r.settings} settings and ${r.folders} folders.`);
        settings = await store.getSettings();
        if (!settings['install-dir'] || !settings['ccp4-dir']) return 'The old setup file has no install folder or CCP4 folder.';
        onSettingsChanged();
      }
      if (!repo.cloned()) {
        say('The setup scripts are not in MFF yet: copying them from CCP4\'s GitLab.');
        const r = await repo.update(say);
        if (!r.ok) return r.error;
      }
      return null;
    },
    runInstall: async (say) => {
      const settings = await store.getSettings();
      const mounts = await store.listMounts();
      const { cfgPath } = writeGenerated(places.get().generatedDir, settings, mounts, readExtra(settings));
      return runLogged('bash', [repo.script, '--use-config', cfgPath, '-y', 'install'],
        { cwd: places.get().generatedDir, env: envFor(settings) }, say);
    }
  };
  const versions = createCloudVersions({ jobs, getContext: versionContext, hooks: versionHooks, log, ...versionOptions });

  async function setSetting(key, value) {
    if (!/^[a-z][a-z0-9-]*$/.test(key) || key.length > 100) return { error: 'Not a setting name.' };
    if (GENERATED.includes(key)) return { error: 'MFF writes this one itself.' };
    const c = checkValue(key, value);
    if (c.error) return { error: c.error };
    await store.setSetting(key, c.value);
    if (key === 'fe-host' || key === 'fe-port') onSettingsChanged();
    return { ok: true };
  }

  function mountError({ name, path: p }) {
    if (!name || !String(name).trim()) return 'Give the folder a name.';
    if (String(name).length > 255) return 'The name is too long.';
    if (/[\r\n]/.test(name) || /[\r\n]/.test(p || '')) return 'A value is one line.';
    if (!p || !String(p).trim().startsWith('/')) return 'The path must be a full folder path, such as /home/data/data_0.';
    return null;
  }

  async function addMount(m) {
    const e = mountError(m);
    if (e) return { error: e };
    try {
      return { ok: true, id: await store.addMount({ name: m.name.trim(), path: m.path.trim() }) };
    } catch (err) {
      if (err && err.code === 'ER_DUP_ENTRY') return { error: 'A folder with this name is already in the list.' };
      throw err;
    }
  }

  async function updateMount(id, m) {
    const e = mountError(m);
    if (e) return { error: e };
    try {
      await store.updateMount(id, { name: m.name.trim(), path: m.path.trim() });
      return { ok: true };
    } catch (err) {
      if (err && err.code === 'ER_DUP_ENTRY') return { error: 'A folder with this name is already in the list.' };
      throw err;
    }
  }

  const deleteMount = (id) => store.deleteMount(id).then(() => ({ ok: true }));

  async function checkScripts() {
    return repo.status({ check: true });
  }

  function updateScripts() {
    // The job runs a function step, so it goes through the same log.
    return jobs.startFunction('update-scripts', 'Update the setup scripts', async (say) => {
      const r = await repo.update(say);
      if (!r.ok) throw new Error(r.error);
    });
  }

  // The front end's extra config the import kept (JSON), or null.
  function readExtra(settings) {
    try {
      return settings['meta.fe-extra'] ? JSON.parse(settings['meta.fe-extra']) : null;
    } catch {
      return null;
    }
  }

  // Write the files from the saved settings, then the setup's own `install`
  // (which writes CCP4 Cloud's config and starts what is not running) and
  // `restart` (which makes the running programs read it).
  async function apply() {
    if (!repo.cloned()) return { error: 'The setup scripts are not here yet: update them first.' };
    const settings = await store.getSettings();
    if (!settings['install-dir'] || !settings['ccp4-dir']) return { error: 'Set the install folder and the CCP4 folder first.' };
    const mounts = await store.listMounts();
    const { cfgPath } = writeGenerated(places.get().generatedDir, settings, mounts, readExtra(settings));
    const env = envFor(settings);
    const base = ['--use-config', cfgPath, '-y'];
    return jobs.start('apply', [
      { title: 'Write the configuration (setup: install)', file: 'bash', args: [repo.script, ...base, 'install'], cwd: places.get().generatedDir, env },
      { title: 'Restart CCP4 Cloud (setup: restart)', file: 'bash', args: [repo.script, ...base, 'restart'], cwd: places.get().generatedDir, env }
    ]);
  }

  const setPlace = (key, value) => places.set(key, value);

  async function importOld() {
    const r = await importFiles({ store, places });
    if (r.ok) onSettingsChanged();
    return r;
  }

  function jobLog(offset) {
    const job = jobs.last();
    return { job, ...jobs.read(job, offset) };
  }

  return { overview, setPlace, importOld, setSetting, addMount, updateMount, deleteMount, checkScripts, updateScripts, apply, jobLog,
    prepareForInstall: versionHooks.prepare,
    versions: () => versions.overview(), lookForVersions: () => versions.fetchVersions(), switchVersion: (id) => versions.switchTo(id) };
}

module.exports = { createSetupService };
