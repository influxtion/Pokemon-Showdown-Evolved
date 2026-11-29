'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { LOCK_VERSION, pythonExecutable } = require('../install');
const { IDENTITY } = require('../metamon/install');

test('standalone startup rejects each obsolete runtime and accepts current manifests', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'api-startup-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const foul = path.join(dir, 'foul'), meta = path.join(dir, 'meta');
  for (const file of [pythonExecutable(path.join(foul, 'current/python')), path.join(foul, 'current/foul-play/fp/run_battle.py'),
    pythonExecutable(path.join(meta, 'current/python')), path.join(meta, 'current/model.pt'), path.join(meta, 'current/metamon/metamon/rl/pretrained.py')]) {
    fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, 'inert fixture; never executed');
  }
  for (const [lock, identity, expected] of [['old', IDENTITY, 'Foul Play'], [LOCK_VERSION, 'old', 'Metamon'], [LOCK_VERSION, IDENTITY, null]]) {
    fs.writeFileSync(path.join(foul, 'current/install.json'), JSON.stringify({ version: 1, lock }));
    fs.writeFileSync(path.join(meta, 'current/install.json'), JSON.stringify({ version: 1, identity }));
    const env = {};
    for (const key of ['SystemRoot', 'WINDIR', 'TEMP', 'TMP', 'PATH', 'HOME']) if (process.env[key]) env[key] = process.env[key];
    Object.assign(env, { RUNTIME_DIR: foul, METAMON_RUNTIME_DIR: meta, HOST: '127.0.0.1', PORT: '0' });
    const child = spawn(process.execPath, [path.join(__dirname, '../server.js')], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    const exited = once(child, 'exit');
    let stdout = '', stderr = '';
    child.stdout.on('data', data => { stdout += data; });
    child.stderr.on('data', data => { stderr += data; });
    const timer = setTimeout(() => child.kill(), 10000);
    try {
      if (expected) {
        const [code] = await exited;
        assert.equal(code, 1);
        assert.ok(stderr.includes(`installed ${expected} runtime is outdated`));
        assert.doesNotMatch(stdout, /listening/);
      } else {
        for (let i = 0; i < 100 && !stdout.includes('listening at'); i++) await new Promise(resolve => setTimeout(resolve, 50));
        const url = /listening at (http:\/\/\S+)/.exec(stdout)?.[1];
        assert.ok(url, stderr || stdout);
        const response = await fetch(`${url}/v1/info`, { signal: AbortSignal.timeout(2000) });
        assert.equal(response.status, 200);
        assert.ok((await response.json()).bots.every(bot => bot.available));
      }
    } finally {
      clearTimeout(timer);
      if (child.exitCode === null && child.signalCode === null) child.kill();
      await exited;
    }
  }
});
