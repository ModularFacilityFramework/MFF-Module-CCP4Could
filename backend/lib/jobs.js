// Runs the setup's own actions one at a time and keeps their output in a log
// file the page can follow. A job is a list of steps; it stops at the first
// step that fails. State is also written to a file, so a backend restart does
// not lose what the last run said.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const MAX_READ = 400 * 1024;

function createJobs({ logsDir: logsDirOf, log = console }) {
  let current = null;
  // The folder is set on the Setup page, so it is asked each time.
  const dirNow = () => (typeof logsDirOf === 'function' ? logsDirOf() : logsDirOf);
  const stateFile = () => path.join(dirNow(), 'last.json');

  function save(job) {
    try {
      fs.mkdirSync(dirNow(), { recursive: true });
      fs.writeFileSync(stateFile(), JSON.stringify(job));
    } catch (err) {
      log.error(`[ccp4cloud] cannot write ${stateFile()}: ${err.message}`);
    }
  }

  function last() {
    if (current) return { ...current };
    try {
      const job = JSON.parse(fs.readFileSync(stateFile(), 'utf8'));
      // The backend stopped while it ran: nobody knows how it ended.
      if (job.state === 'running') return { ...job, state: 'interrupted' };
      return job;
    } catch {
      return null;
    }
  }

  // steps: [{ title, file, args, cwd, env }]
  function start(name, steps) {
    if (current && current.state === 'running') return { ok: false, error: 'Another action is running.' };
    fs.mkdirSync(dirNow(), { recursive: true });
    const id = new Date().toISOString().replace(/[:.]/g, '-');
    const logFile = path.join(dirNow(), `${id}-${name}.log`);
    const job = { id, name, state: 'running', startedAt: new Date().toISOString(), finishedAt: null, logFile, exitCode: null };
    current = job;
    save(job);
    const out = fs.openSync(logFile, 'a');
    let finished = false;
    const write = (text) => { if (!finished) fs.writeSync(out, text); };

    const finish = (state, code) => {
      // A program that cannot start gives both "error" and "close".
      if (finished) return;
      job.state = state;
      job.exitCode = code;
      job.finishedAt = new Date().toISOString();
      write(`\n[${state === 'ok' ? 'finished' : state}] ${job.finishedAt}\n`);
      finished = true;
      fs.closeSync(out);
      save(job);
    };

    (function next(i) {
      if (i >= steps.length) return finish('ok', 0);
      const s = steps[i];
      write(`\n=== ${s.title} ===\n`);
      let child;
      try {
        child = spawn(s.file, s.args || [], { cwd: s.cwd, env: s.env || process.env, stdio: ['ignore', out, out] });
      } catch (err) {
        write(`Could not start: ${err.message}\n`);
        return finish('failed', -1);
      }
      child.on('error', (err) => {
        write(`Could not start: ${err.message}\n`);
        finish('failed', -1);
      });
      child.on('close', (code) => {
        if (code === 0) return next(i + 1);
        write(`\nThis step ended with code ${code}.\n`);
        return finish('failed', code);
      });
    }(0));
    return { ok: true, job: { ...job } };
  }

  // A job that is a piece of code of this module, not a program: it gets a
  // function to write lines to the log, and fails when it throws.
  function startFunction(name, title, fn) {
    if (current && current.state === 'running') return { ok: false, error: 'Another action is running.' };
    fs.mkdirSync(dirNow(), { recursive: true });
    const id = new Date().toISOString().replace(/[:.]/g, '-');
    const logFile = path.join(dirNow(), `${id}-${name}.log`);
    const job = { id, name, state: 'running', startedAt: new Date().toISOString(), finishedAt: null, logFile, exitCode: null };
    current = job;
    save(job);
    const say = (text) => { if (text) fs.appendFileSync(logFile, `${String(text).replace(/\n?$/, '\n')}`); };
    fs.writeFileSync(logFile, `=== ${title} ===\n`);
    Promise.resolve().then(() => fn(say)).then(() => {
      job.state = 'ok';
      job.exitCode = 0;
    }, (err) => {
      say(err.message);
      job.state = 'failed';
      job.exitCode = 1;
    }).then(() => {
      job.finishedAt = new Date().toISOString();
      fs.appendFileSync(logFile, `\n[${job.state === 'ok' ? 'finished' : job.state}] ${job.finishedAt}\n`);
      save(job);
    });
    return { ok: true, job: { ...job } };
  }

  // The log from byte `from` (or its end, when it is long), and the new offset.
  function read(job, from) {
    if (!job || !job.logFile) return { text: '', offset: 0, cut: false };
    let size;
    try {
      size = fs.statSync(job.logFile).size;
    } catch {
      return { text: '', offset: 0, cut: false };
    }
    let start = Math.max(0, Number(from) || 0);
    let cut = false;
    if (size - start > MAX_READ) {
      start = size - MAX_READ;
      cut = true;
    }
    if (start > size) start = 0;
    const fd = fs.openSync(job.logFile, 'r');
    try {
      const buf = Buffer.alloc(size - start);
      fs.readSync(fd, buf, 0, buf.length, start);
      return { text: buf.toString('utf8'), offset: size, cut };
    } finally {
      fs.closeSync(fd);
    }
  }

  return { start, startFunction, last, read, running: () => !!current && current.state === 'running' };
}

module.exports = { createJobs };
