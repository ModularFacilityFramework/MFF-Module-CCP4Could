// This module's part of core's daily report (core v0.1.379): see "A module's
// part of the daily report" in docs/MFF-Core_module-core-api.md.
//
// Core calls the function once for one day: `day` is 'YYYY-MM-DD', `from` and
// `to` are Dates (`to` not included). It says
//   - whether CCP4 Cloud answers now, and which version it runs,
//   - the setup runs of that day (Apply, updates, roll backs) and whether one
//     failed and was not followed by a good run of the same kind (a failure
//     that was put right is not reported),
//   - how many CCP4 Cloud accounts were made that day.
// Nothing about people, no names. Dates in the text are day month year.
const fs = require('fs');
const path = require('path');
const { getText, parseWhoareyou } = require('./lib/cloudVersions');

const LINK = { label: 'CCP4 Cloud', path: '/ccp4cloud' };
const KINDS = {
  apply: 'Apply',
  'update-cloud': 'update of CCP4 Cloud',
  'roll-back': 'roll back of CCP4 Cloud',
  'update-scripts': 'update of the setup scripts',
  'look-for-versions': 'look for new versions'
};

const two = (n) => String(n).padStart(2, '0');
const when = (d) => `${two(d.getDate())}/${two(d.getMonth() + 1)}/${d.getFullYear()} ${two(d.getHours())}:${two(d.getMinutes())}`;

// The runs kept in the logs folder: { name, at, state }, oldest first.
function readRuns(logsDir) {
  let files;
  try {
    files = fs.readdirSync(logsDir);
  } catch {
    return [];
  }
  const runs = [];
  for (const f of files) {
    const m = /^(\d{4}-\d\d-\d\d)T(\d\d)-(\d\d)-(\d\d)-(\d+)Z-([a-z-]+)\.log$/.exec(f);
    if (!m) continue;
    const at = new Date(`${m[1]}T${m[2]}:${m[3]}:${m[4]}.${m[5]}Z`);
    let tail = '';
    try {
      tail = fs.readFileSync(path.join(logsDir, f), 'utf8').slice(-300);
    } catch {
      continue;
    }
    const state = /\[finished\]/.test(tail) ? 'ok' : /\[failed\]/.test(tail) ? 'failed' : 'unfinished';
    runs.push({ name: m[6], at, state });
  }
  return runs.sort((a, b) => a.at - b.at);
}

module.exports = function buildDailyReport(moduleApi, { store, logsDir, getFe, whoareyou = getText } = {}) {
  return async function dailyReport({ from, to }) {
    const needs = [];
    let light = 'ok';
    const worse = (l) => { if (l === 'problem' || light === 'ok') light = l; };

    // Does CCP4 Cloud answer now?
    let running = null;
    let known = false;
    try {
      const fe = await getFe();
      known = true;
      running = parseWhoareyou(await whoareyou(`${fe.feUrl}/whoareyou`));
    } catch {
      known = false;
    }
    if (known && !running) {
      worse('problem');
      needs.push({ text: 'CCP4 Cloud does not answer on this server.', link: LINK });
    }

    // The setup runs of the day.
    const all = readRuns(logsDir());
    const day = all.filter((r) => r.at >= from && r.at < to && r.name !== 'look-for-versions');
    for (const r of day) {
      if (r.state !== 'failed') continue;
      const put = all.some((x) => x.name === r.name && x.at > r.at && x.state === 'ok');
      if (put) continue;
      worse('watch');
      needs.push({ text: `The ${KINDS[r.name] || r.name} of ${when(r.at)} did not work; its log is in the Last run box.`, link: LINK });
    }

    // Accounts made that day.
    let counts = { total: 0, made: 0 };
    try {
      counts = await store.accountCounts(from, to);
    } catch {
      counts = { total: 0, made: 0 };
    }

    const parts = [];
    parts.push(running ? `CCP4 Cloud ${running.version} runs on CCP4 ${running.ccp4}.` : known ? 'CCP4 Cloud does not answer.' : 'CCP4 Cloud is not set up in MFF yet.');
    parts.push(day.length ? `${day.length} setup ${day.length === 1 ? 'run' : 'runs'} that day.` : 'No setup runs that day.');
    if (counts.made) parts.push(`${counts.made} new ${counts.made === 1 ? 'account' : 'accounts'}.`);
    const sentence = parts.join(' ').slice(0, 300);

    return {
      light,
      sentence,
      needs: needs.slice(0, 10),
      figures: [
        { label: 'Setup runs', value: day.length },
        { label: 'Failed runs', value: day.filter((r) => r.state === 'failed').length },
        { label: 'New accounts', value: counts.made },
        { label: 'Accounts', value: counts.total }
      ],
      links: [LINK]
    };
  };
};
