// Which CCP4 a version of CCP4 Cloud runs on. CCP4's repository does not say
// it in a form a program can read, so this is a list kept by hand: from which
// version number (three parts) the server must run on which CCP4 major
// version. A version older than every line runs on BASE_MAJOR.
//   1.8.017: its packages need Node 20 (CCP4 10 has Node 22, CCP4 9 has Node 16),
//   and the CCP4 10 desktop programs are 1.8.017 (user, 19/12/2026).
const BASE_MAJOR = 9;
const NEEDS = { '1.8.017': 10 };

function numbers(v) {
  const m = /(\d+)\.(\d+)\.(\d+)/.exec(String(v || ''));
  return m ? m.slice(1).map(Number) : [];
}

function atLeast(a, b) {
  const x = numbers(a);
  const y = numbers(b);
  for (let i = 0; i < 3; i++) {
    if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  }
  return true;
}

// The CCP4 major version the server runs on for this version number ("1.8.017").
function ccp4MajorFor(number, table = NEEDS) {
  let major = BASE_MAJOR;
  for (const [from, m] of Object.entries(table)) {
    if (number && atLeast(number, from) && m > major) major = m;
  }
  return major;
}

// The CCP4 major version of a CCP4 folder or of what whoareyou says ("CCP4-9.0.017").
function majorOf(text) {
  const m = /(?:ccp4-|^)(\d+)/i.exec(String(text || ''));
  return m ? Number(m[1]) : null;
}

module.exports = { NEEDS, BASE_MAJOR, ccp4MajorFor, majorOf };
