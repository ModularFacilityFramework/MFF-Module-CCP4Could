// The Setup page's routes: administrators and developers only (manifest page
// "setup" is "admin": true, which gives nobody else a grant). Access is core's
// Access page; there is no list of people here.
const express = require('express');
const fail = require('../utils/fail');

module.exports = function buildSetupRouter(coreApi, service) {
  const router = express.Router();
  const setup = coreApi.requirePage('setup');
  const guard = [coreApi.authenticateToken, setup];

  // Run a handler; `{ error }` answers become 400, anything thrown 500.
  const handle = (what, fn) => async (req, res) => {
    try {
      const out = await fn(req);
      if (out && out.error) return res.status(400).json({ error: out.error });
      return res.json(out || { ok: true });
    } catch (err) {
      return fail(res, what, err);
    }
  };

  router.get('/setup', ...guard, handle('Failed to read the setup', () => service.overview()));
  router.put('/setup/places/:key', ...guard, handle('Failed to save the place',
    (req) => service.setPlace(req.params.key, (req.body || {}).value)));
  router.post('/setup/import', ...guard, handle('Failed to import', () => service.importOld()));
  router.put('/setup/settings/:key', ...guard, handle('Failed to save the setting',
    (req) => service.setSetting(req.params.key, (req.body || {}).value)));
  router.post('/setup/mounts', ...guard, handle('Failed to add the folder', (req) => service.addMount(req.body || {})));
  router.put('/setup/mounts/:id', ...guard, handle('Failed to save the folder',
    (req) => service.updateMount(Number(req.params.id), req.body || {})));
  router.delete('/setup/mounts/:id', ...guard, handle('Failed to remove the folder',
    (req) => service.deleteMount(Number(req.params.id))));
  router.post('/setup/scripts/check', ...guard, handle('Failed to ask GitLab', () => service.checkScripts()));
  router.post('/setup/scripts/update', ...guard, handle('Failed to update the scripts', () => service.updateScripts()));
  router.post('/setup/apply', ...guard, handle('Failed to apply', () => service.apply()));
  router.get('/setup/versions', ...guard, handle('Failed to read the versions', () => service.versions()));
  router.post('/setup/versions/look', ...guard, handle('Failed to look for versions', () => service.lookForVersions()));
  router.post('/setup/versions/switch', ...guard, handle('Failed to change the version',
    (req) => service.switchVersion(String((req.body || {}).id || ''))));
  router.get('/setup/job', ...guard, handle('Failed to read the log', (req) => service.jobLog(req.query.offset)));

  return router;
};
