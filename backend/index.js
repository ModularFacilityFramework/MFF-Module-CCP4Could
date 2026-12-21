// Module entry point. mff-core's auto-loader requires this file and calls
// register(coreApi) once at startup - see docs/MFF-Core_module-core-api.md.
// This file is the ONLY place this module talks to core.
const express = require('express');
const manifest = require('../module.manifest.json');
const { createPool } = require('./config/database');
const { readConfig } = require('./lib/config');
const { createPlaces } = require('./lib/places');
const { createStore } = require('./lib/store');
const { createSetupRepo } = require('./lib/setupRepo');
const { createJobs } = require('./lib/jobs');
const { createSetupService } = require('./lib/setupService');
const { createAccounts } = require('./lib/ccp4Accounts');
const { readFrontEnd, createTarget } = require('./lib/frontEnd');
const buildSetupRouter = require('./routes/setupRoutes');
const { createEmbedHooks } = require('./lib/embed');
const { createOpenPaths } = require('./lib/openPaths');
const buildDailyReport = require('./dailyReport');

module.exports = function register(coreApi) {
  // This module's own pool replaces core's, built from the credentials core
  // holds for this module (see ./config/database.js).
  const pool = createPool(coreApi.getModuleConfig());
  const moduleApi = { ...coreApi, pool };
  const config = readConfig();
  const store = createStore(pool);
  const places = createPlaces({ store, moduleDir: config.moduleDir });
  places.refresh();
  const repo = createSetupRepo(config, places);
  const jobs = createJobs({ logsDir: () => places.get().logsDir });
  const frontEnd = createTarget(store);
  frontEnd.refresh();
  const service = createSetupService({ store, config, places, repo, jobs, onSettingsChanged: frontEnd.refresh, getFe: () => readFrontEnd(store) });

  const accounts = createAccounts({
    secrets: coreApi.secrets,
    store,
    getFe: () => readFrontEnd(store)
  });
  const router = express.Router();
  router.use(buildSetupRouter(moduleApi, service));

  // CCP4 Cloud itself, in a frame, through core's shared embedded-app part
  // (core 0.1.416). On an older core the Cloud tab says what is missing.
  if (typeof coreApi.createEmbeddedApp === 'function') {
    const hooks = createEmbedHooks({ coreApi, accounts });
    // The few addresses CCP4 10's desktop programs use with no MFF sign-in
    // (core's `open` hook, asked before any sign-in; older cores ignore it).
    const openPaths = createOpenPaths({ getFe: () => readFrontEnd(store) });
    const app = coreApi.createEmbeddedApp({
      router,
      // The front end on this machine, as the Setup page has it (asked on every request).
      target: () => frontEnd.get(),
      websocket: false,
      label: 'CCP4 Cloud',
      // Opening needs the "run" page with write access, not just the module.
      ticketGuards: [coreApi.requirePage('run')],
      prepare: hooks.prepare,
      injectScript: hooks.injectScript,
      open: (a) => openPaths.handle(a),
      // CCP4 10's desktop programs (core 0.1.426): the sign-in for a browser on the person's own computer.
      launcher: true
    });
    // CCP4 Cloud's login is the MFF user name: a renamed person starts a new
    // frame session, which makes (or finds) the account with the new name.
    coreApi.onUsernameChange(async ({ userId, dryRun }) => {
      if (!dryRun) app.end(Number(userId));
      return undefined;
    });
  }

  if (typeof coreApi.registerDailyReport === 'function') {
    coreApi.registerDailyReport(buildDailyReport(moduleApi, {
      store,
      logsDir: () => places.get().logsDir,
      getFe: () => readFrontEnd(store)
    }), { area: 'computing' });
  }
  return {
    router,
    moduleId: manifest.id,
    label: manifest.label,
    version: manifest.version
  };
};
