// Versions of CCP4 Cloud that need a newer CCP4 than the one the server
// runs. CCP4's repository does not say it anywhere in a form a program can
// read, so this is a list kept by hand: version number (three parts) -> the
// CCP4 major version it needs. An empty list says nothing; add a line when the
// facility learns that a version needs more.
//   '1.8.017': 10
const NEEDS = {};

// The CCP4 major version of the server, from what whoareyou says ("CCP4-9.0.017").
function serverMajor(ccp4) {
  const m = /^(\d+)/.exec(String(ccp4 || ''));
  return m ? Number(m[1]) : null;
}

// A plain sentence when `number` ("1.8.017") needs a newer CCP4 than the server's, else ''.
function needsText(number, serverCcp4, table = NEEDS) {
  const need = table[number];
  const have = serverMajor(serverCcp4);
  if (!need || have === null || have >= need) return '';
  return `This version needs CCP4 ${need}; the server runs CCP4 ${have}.`;
}

module.exports = { NEEDS, needsText, serverMajor };
