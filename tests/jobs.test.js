const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createJobs } = require('../backend/lib/jobs');

const wait = async (f) => { for (let i = 0; i < 200; i++) { if (f()) return; await new Promise((r) => setTimeout(r, 25)); } throw new Error('timeout'); };
const dir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cc-jobs-'));

test('steps run in order with their output in the log, and it ends ok', async () => {
  const jobs = createJobs({ logsDir: dir() });
  const r = jobs.start('t', [
    { title: 'one', file: 'bash', args: ['-c', 'echo first'] },
    { title: 'two', file: 'bash', args: ['-c', 'echo second >&2'] }
  ]);
  assert.ok(r.ok);
  assert.strictEqual(jobs.start('t2', []).ok, false, 'one at a time');
  await wait(() => jobs.last().state !== 'running');
  assert.strictEqual(jobs.last().state, 'ok');
  const { text } = jobs.read(jobs.last(), 0);
  assert.match(text, /=== one ===\nfirst\n[\s\S]*=== two ===\nsecond/);
});

test('a failing step stops the job and says its code', async () => {
  const jobs = createJobs({ logsDir: dir() });
  jobs.start('t', [{ title: 'bad', file: 'bash', args: ['-c', 'exit 3'] }, { title: 'never', file: 'bash', args: ['-c', 'echo no'] }]);
  await wait(() => jobs.last().state !== 'running');
  assert.strictEqual(jobs.last().state, 'failed');
  assert.strictEqual(jobs.last().exitCode, 3);
  assert.doesNotMatch(jobs.read(jobs.last(), 0).text, /never/);
});

test('a program that is not there fails the job instead of crashing', async () => {
  const jobs = createJobs({ logsDir: dir() });
  jobs.start('t', [{ title: 'x', file: '/no/such/program', args: [] }]);
  await wait(() => jobs.last().state !== 'running');
  assert.strictEqual(jobs.last().state, 'failed');
});

test('the log is read from an offset, and a run that was cut off by a restart shows as interrupted', async () => {
  const logsDir = dir();
  const jobs = createJobs({ logsDir });
  jobs.start('t', [{ title: 'x', file: 'bash', args: ['-c', 'echo hello'] }]);
  await wait(() => jobs.last().state !== 'running');
  const a = jobs.read(jobs.last(), 0);
  assert.strictEqual(jobs.read(jobs.last(), a.offset).text, '');
  const state = JSON.parse(fs.readFileSync(path.join(logsDir, 'last.json'), 'utf8'));
  fs.writeFileSync(path.join(logsDir, 'last.json'), JSON.stringify({ ...state, state: 'running' }));
  assert.strictEqual(createJobs({ logsDir }).last().state, 'interrupted');
});

test('a piece of code runs as a job; a throw fails it', async () => {
  const jobs = createJobs({ logsDir: dir() });
  jobs.startFunction('f', 'Do it', async (say) => { say('hi'); throw new Error('nope'); });
  await wait(() => jobs.last().state !== 'running');
  assert.strictEqual(jobs.last().state, 'failed');
  assert.match(jobs.read(jobs.last(), 0).text, /Do it[\s\S]*hi[\s\S]*nope/);
});
