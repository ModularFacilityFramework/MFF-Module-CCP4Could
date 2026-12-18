// Signing the person in: a script put into CCP4 Cloud's page (through the
// proxy) that calls CCP4 Cloud's own login(user, password, sceneId, page) from
// js-client/cofe.session.js, as its login page does.
//
// The password is never written into the page. The page's script asks for it
// once, with a single-use code that lives 60 seconds and belongs to one MFF
// person (see createTickets), then calls login().
const crypto = require('crypto');

const TTL_MS = 60 * 1000;

function createTickets({ now = () => Date.now() } = {}) {
  const items = new Map();
  const sweep = () => {
    for (const [k, v] of items) if (v.expires <= now()) items.delete(k);
  };
  return {
    // credentials: { login, password }
    issue(userId, credentials) {
      sweep();
      const code = crypto.randomBytes(24).toString('base64url');
      items.set(code, { userId: Number(userId), credentials, expires: now() + TTL_MS });
      return code;
    },
    // Only the person it was made for, only once.
    redeem(code, userId) {
      sweep();
      const item = items.get(String(code || ''));
      if (!item) return null;
      items.delete(String(code));
      if (item.userId !== Number(userId)) return null;
      return item.credentials;
    },
    size: () => items.size
  };
}

// The script text. `credentialsUrl` is where the page asks for the password
// (same address as the page, so it carries the page's own sign-in cookie).
// It waits for CCP4 Cloud's login page, signs in once and stops.
function buildSigninScript({ credentialsUrl, code }) {
  const cfg = JSON.stringify({ url: credentialsUrl, code });
  return `(function () {
  var cfg = ${cfg};
  var started = Date.now();
  var asked = false;
  function ready() {
    return typeof login === 'function' && typeof __current_page !== 'undefined' &&
      __current_page && __current_page._type === 'LoginPage' && __current_page.sceneId;
  }
  function tick() {
    if (asked) return;
    if (Date.now() - started > 60000) return;
    if (!ready()) return setTimeout(tick, 150);
    asked = true;
    var xhr = new XMLHttpRequest();
    xhr.open('POST', cfg.url, true);
    xhr.setRequestHeader('Content-Type', 'application/json');
    xhr.onload = function () {
      if (xhr.status !== 200) return;
      var c = null;
      try { c = JSON.parse(xhr.responseText); } catch (e) { return; }
      if (c && c.login && c.password && ready()) login(c.login, c.password, __current_page.sceneId, 0);
    };
    xhr.send(JSON.stringify({ code: cfg.code }));
  }
  tick();
})();
`;
}

module.exports = { createTickets, buildSigninScript, TTL_MS };
