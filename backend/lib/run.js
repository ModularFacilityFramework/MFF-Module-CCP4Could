// Small helpers to run a program without a shell (arguments are never parsed
// by one), with a time limit.
const { execFile } = require('child_process');

function run(file, args, { cwd, env, timeout = 60000, input } = {}) {
  return new Promise((resolve) => {
    const child = execFile(file, args, { cwd, env, timeout, maxBuffer: 8 * 1024 * 1024, encoding: 'utf8' },
      (error, stdout, stderr) => {
        resolve({
          ok: !error,
          code: error ? (typeof error.code === 'number' ? error.code : -1) : 0,
          stdout: stdout || '',
          stderr: stderr || '',
          error: error ? error.message : null
        });
      });
    if (input != null) child.stdin.end(input);
  });
}

module.exports = { run };
