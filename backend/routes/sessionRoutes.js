// Opening CCP4 Cloud: make sure the person's CCP4 Cloud account and password
// are right, then hand the page its signed address (core's shared embedded
// app part). Access is the "run" page of core's Access page.
const express = require('express');
const fail = require('../utils/fail');

module.exports = function buildSessionRouter(coreApi, { accounts, embed }) {
  const router = express.Router();
  const run = coreApi.requirePage('run');

  router.post('/session', coreApi.authenticateToken, run, async (req, res) => {
    try {
      if (!embed) {
        return res.status(503).json({ error: 'CCP4 Cloud cannot be shown yet: this MFF-core does not have the shared embedded-app part.' });
      }
      // A developer looking "as" someone must not sign in as them.
      if (req.user.viewAs) return res.status(403).json({ error: 'CCP4 Cloud cannot be opened while looking as another person.' });
      const people = await coreApi.listUsers();
      const me = people.find((u) => Number(u.id) === Number(req.user.id)) || req.user;
      let credentials;
      try {
        credentials = await accounts.ensureAccount({ ...me, id: req.user.id, username: req.user.username });
      } catch (err) {
        if (err.code === 'BAD_LOGIN' || err.code === 'NOT_SET_UP') return res.status(409).json({ error: err.message });
        console.error('[ccp4cloud] account:', err);
        return res.status(502).json({ error: 'Your CCP4 Cloud account could not be made ready. Is CCP4 Cloud running?' });
      }
      return res.json(await embed.open(req, credentials));
    } catch (err) {
      return fail(res, 'Failed to open CCP4 Cloud', err);
    }
  });

  return router;
};
