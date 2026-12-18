// Module entry point. mff-core's auto-loader requires this file and calls
// register(coreApi) once at startup - see docs/MFF-Core_module-core-api.md.
// This file is the ONLY place this module talks to core.
const express = require('express');
const manifest = require('../module.manifest.json');
const { createPool } = require('./config/database');
const { readConfig } = require('./lib/config');
const { createStore } = require('./lib/store');
const { createSetupRepo } = require('./lib/setupRepo');
const { createJobs } = require('./lib/jobs');
const { createSetupService } = require('./lib/setupService');
const { createAccounts } = require('./lib/ccp4Accounts');
const { readFrontEnd } = require('./lib/frontEnd');
const buildSetupRouter = require('./routes/setupRoutes');
const buildSessionRouter = require('./routes/sessionRoutes');
const buildDailyReport = require('./dailyReport');

module.exports = function register(coreApi) {
  // This module's own pool replaces core's, built from the credentials core
  // holds for this module (see ./config/database.js).
  const pool = createPool(coreApi.getModuleConfig());
  const moduleApi = { ...coreApi, pool };
  const config = readConfig(coreApi);
  const store = createStore(pool);
  const repo = createSetupRepo(config);
  const jobs = createJobs({ logsDir: config.logsDir });
  const service = createSetupService({ store, config, repo, jobs });

  const accounts = createAccounts({
    secrets: coreApi.secrets,
    store,
    getFe: () => readFrontEnd(store)
  });
  // The shared embedded-app part of core is not in this MFF-core yet.
  const embed = null;

  const router = express.Router();
  router.use(buildSetupRouter(moduleApi, service));
  router.use(buildSessionRouter(moduleApi, { accounts, embed }));

  coreApi.registerDailyReport(buildDailyReport(moduleApi), { area: 'other' });
  return {
    router,
    moduleId: manifest.id,
    label: manifest.label,
    version: manifest.version
  };
};
