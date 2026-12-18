// CCP4 Cloud inside MFF through core's shared embedded-app part
// (coreApi.createEmbeddedApp, core >= 0.1.416): core does the one-use ticket,
// the cookie, the proxy and the frame; this module only
//   - makes the person's CCP4 Cloud account right, once per ticket (prepare);
//   - gives the page the script that signs it in (injectScript).
const { buildSigninScript } = require('./signin');

function refusal(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}

function createEmbedHooks({ coreApi, accounts, log = console }) {
  return {
    // Once per ticket. Core keeps what is returned as `data` in memory for the
    // session only.
    async prepare({ user }) {
      let me = user;
      try {
        const people = await coreApi.listUsers();
        me = { ...(people.find((u) => Number(u.id) === Number(user.id)) || {}), ...user };
      } catch {
        // Names are only for a new account: go on with what core gave.
      }
      try {
        const credentials = await accounts.ensureAccount(me);
        return { data: credentials };
      } catch (err) {
        if (err.code === 'BAD_LOGIN' || err.code === 'NOT_SET_UP') throw refusal(409, err.message);
        log.error('[ccp4cloud] account:', err);
        throw refusal(502, 'Your CCP4 Cloud account could not be made ready. Is CCP4 Cloud running?');
      }
    },
    injectScript({ session }) {
      const c = session && session.data;
      if (!c || !c.login || !c.password) return '';
      return buildSigninScript(c);
    }
  };
}

module.exports = { createEmbedHooks };
