// Signing the person in: a script that core puts into every page of CCP4 Cloud
// (createEmbeddedApp's injectScript, served only to the signed-in person, never
// cached). It calls CCP4 Cloud's own login(user, password, sceneId, page) from
// js-client/cofe.session.js, as its login page does, whenever CCP4 Cloud shows
// its login page: at the start and again after "Log out". Nobody sees the page.

// Text safe inside a script: JSON, with everything that could end it escaped.
function js(value) {
  return JSON.stringify(value).replace(/</g, '\\u003c').replace(/[\u2028\u2029]/g, (c) => `\\u${c.charCodeAt(0).toString(16)}`);
}

function buildSigninScript({ login, password }) {
  return `(function () {
  var who = ${js({ login, password })};
  var started = Date.now();
  var busySince = 0;
  var tries = 0;
  function onLoginPage() {
    return typeof login === 'function' && typeof __current_page !== 'undefined' &&
      __current_page && __current_page._type === 'LoginPage' && __current_page.sceneId;
  }
  function tick() {
    // A frame inside CCP4 Cloud never has login(): stop looking after a while.
    if (typeof login !== 'function' && Date.now() - started > 20000) return;
    if (onLoginPage()) {
      var now = Date.now();
      if (busySince && now - busySince < 8000) { setTimeout(tick, 400); return; }
      // A wrong password must not loop for ever: three tries, then rest a minute.
      if (tries >= 3 && now - busySince < 60000) { setTimeout(tick, 2000); return; }
      if (now - busySince >= 60000) tries = 0;
      tries += 1;
      busySince = now;
      login(who.login, who.password, __current_page.sceneId, 0);
    } else if (busySince) {
      // Signed in: the login page is gone.
      busySince = 0;
      tries = 0;
    }
    setTimeout(tick, 400);
  }
  tick();
})();
`;
}

module.exports = { buildSigninScript };
