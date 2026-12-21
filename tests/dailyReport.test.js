const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const buildDailyReport = require('../backend/dailyReport');

const day = { from: new Date('2026-12-19T00:00:00Z'), to: new Date('2026-12-20T00:00:00Z') };
const ANSWER = 'CCP4 Cloud FE 1.8.015 [04.08.2026] CCP4-9.0.017 active';

function setup({ runs = [], answer = ANSWER, notSetUp = false, counts = { total: 35, made: 0 } } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-daily-'));
  for (const [stamp, name, end] of runs) {
    fs.writeFileSync(path.join(dir, `${stamp}-${name}.log`), `=== x ===\n${end ? `\n[${end}] 2026-12-19T10:00:00Z\n` : ''}`);
  }
  return buildDailyReport({}, {
    store: { accountCounts: async () => counts },
    logsDir: () => dir,
    getFe: async () => { if (notSetUp) throw new Error('x'); return { feUrl: 'http://fe' }; },
    whoareyou: async () => answer
  });
}

test('a quiet day: ok, says the version, no needs', async () => {
  const r = await setup()(day);
  assert.strictEqual(r.light, 'ok');
  assert.match(r.sentence, /CCP4 Cloud 1\.8\.015 runs on CCP4 9\.0\.017\. No setup runs that day\./);
  assert.deepStrictEqual(r.needs, []);
  assert.deepStrictEqual(r.links, [{ label: 'CCP4 Cloud', path: '/ccp4cloud' }]);
  assert.ok(r.sentence.length <= 300 && r.figures.length <= 4);
});

test('a failed run that nobody put right is a watch, with the date as day month year', async () => {
  const r = await setup({ runs: [['2026-12-19T10-52-48-106Z', 'update-cloud', 'failed']], counts: { total: 36, made: 1 } })(day);
  assert.strictEqual(r.light, 'watch');
  assert.match(r.needs[0].text, /update of CCP4 Cloud of 19\/12\/2026 \d\d:\d\d did not work/);
  assert.strictEqual(r.needs[0].link.path, '/ccp4cloud');
  assert.match(r.sentence, /1 setup run that day\. 1 new account\./);
  assert.deepStrictEqual(r.figures.find((f) => f.label === 'Failed runs'), { label: 'Failed runs', value: 1 });
});

test('a failure that a later good run of the same kind put right is not reported', async () => {
  const r = await setup({ runs: [['2026-12-19T10-52-48-106Z', 'update-cloud', 'failed'], ['2026-12-20T09-00-00-000Z', 'update-cloud', 'finished']] })(day);
  assert.strictEqual(r.light, 'ok');
  assert.deepStrictEqual(r.needs, []);
});

test('looking for versions does not count as a run, and an unfinished log is not a failure', async () => {
  const r = await setup({ runs: [['2026-12-19T10-52-24-541Z', 'look-for-versions', 'failed'], ['2026-12-19T11-00-00-000Z', 'apply', null]] })(day);
  assert.strictEqual(r.light, 'ok');
  assert.match(r.sentence, /1 setup run that day/);
});

test('CCP4 Cloud not answering is a problem; not set up is only said', async () => {
  let r = await setup({ answer: null })(day);
  assert.strictEqual(r.light, 'problem');
  assert.match(r.needs[0].text, /does not answer/);
  r = await setup({ notSetUp: true })(day);
  assert.strictEqual(r.light, 'ok');
  assert.match(r.sentence, /not set up in MFF yet/);
});
