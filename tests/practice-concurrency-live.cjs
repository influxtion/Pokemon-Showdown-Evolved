'use strict';

// Eight real, private simulator battles through the hosted work scheduler.
// No public server or account, simulated worker, or external deployment.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { parseArgs } = require('node:util');
const { WebSocket } = require('ws');
const { PracticeSession } = require('../app/practice-session');
const { CloudEngine } = require('../app/practice-engines');
const { PracticeTeams } = require('../app/practice-teams');
const { inspect } = require('../api/install');
const { createApiServer, spawnWorker } = require('../api/server');

const { values } = parseArgs({ options: {
  runtime: { type: 'string' }, 'metamon-runtime': { type: 'string' }, 'metamon-python': { type: 'string' },
  'reserve-mb': { type: 'string', default: '4096' },
} });
assert.ok(values.runtime, 'Pass --runtime <Foul Play installation>');
const root = path.join(__dirname, '..');
const simulatorRoot = path.join(root, 'vendor/practice/dist');
const reserveMb = Number(values['reserve-mb']);
assert.ok(Number.isInteger(reserveMb) && reserveMb >= 1024);
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const quantiles = samples => {
  const sorted = [...samples].sort((a, b) => a - b);
  return { count: sorted.length, median: sorted[Math.floor(sorted.length / 2)] || 0,
    p95: sorted[Math.floor(sorted.length * .95)] || 0, max: sorted.at(-1) || 0 };
};

async function main() {
  const runtime = inspect(path.resolve(values.runtime));
  assert.equal(runtime.installed, true);
  const mixed = Boolean(values['metamon-runtime']);
  const metamonRuntime = mixed ? { root: path.resolve(values['metamon-runtime']),
    python: path.resolve(values['metamon-python']), worker: path.join(root, 'api/metamon/worker.py'), formats: ['gen9ou'] } : null;
  const team = new PracticeTeams({ root: simulatorRoot }).check('gen9ou', 'export', fs.readFileSync(path.join(__dirname, 'fixtures/ou-team.txt'), 'utf8'));
  assert.equal(team.ok, true, team.error);
  const events = [], children = [], sessions = [], humans = [], decisions = [], responseTimes = [];
  let fail;
  const failure = new Promise((_, reject) => { fail = reject; });
  const interrupted = () => fail(new Error('Test interrupted; cleaning up private workers and simulators.'));
  process.once('SIGINT', interrupted);
  process.once('SIGTERM', interrupted);
  // Register a handler before setup, so an early worker failure is never unhandled.
  failure.catch(() => {});
  const apiKey = crypto.randomBytes(32).toString('hex');
  const service = createApiServer({ runtime, metamonRuntime, apiKey, maxSessions: 8, maxThreads: 2,
    // Eight independent test clients share loopback. Production's per-client limit stays one.
    maxSessionsPerClient: 8, sessionBurst: 30,
    resources: { threads: 6, memoryMb: 12 * 1024, reserveMb, foulplayMb: 512, metamonMb: 2048,
      availableMb: () => process.availableMemory() / 1024 / 1024 },
    log: (event, details) => { events.push({ event, ...details }); },
    launch: options => {
      assert.equal(options.threads, 2);
      assert.equal(options.scheduled, true);
      const child = spawnWorker(options);
      children.push(child);
      if (process.env.BOT_TEST_DIAGNOSTICS === '1') child.stderr.on('data', data => process.stderr.write(data));
      return child;
    },
  });
  let timer;
  try {
    const cloud = new CloudEngine({ url: await service.listen(), key: apiKey });
    timer = setTimeout(() => fail(new Error(`Timed out: ${JSON.stringify(sessions.map(s => s.status()))}`)), 600000);
    console.log(JSON.stringify({ test: mixed ? '7 Foul Play + 1 Metamon' : '8 Foul Play', threadsPerBot: 2,
      computeThreadBudget: 6, reserveMb, availableMb: Math.floor(process.availableMemory() / 1024 / 1024) }));
    const formats = Array.from({ length: 8 }, (_, i) => i < 4 ? 'gen9ou' : 'gen9randombattle');
    // Start sequentially so the live-memory guard can observe each loaded model;
    // all eight sessions remain alive together before any battle starts.
    const connections = [];
    for (let i = 0; i < 8; i++) {
      const session = new PracticeSession({ root: simulatorRoot, scripts: path.join(root, 'scripts/practice'),
        target: () => cloud.target(), verify: () => ({ promise: Promise.resolve({ ok: true }), cancel() {} }), installed: () => true });
      sessions.push(session);
      let thinking = false;
      session.on('change', status => {
        if (status.state === 'failed') fail(new Error(`Player ${i + 1}: ${status.error}`));
        const next = Boolean(status.battle?.thinking);
        if (thinking && !next && status.battle && !status.battle.finished) decisions.push(status.battle.elapsedMs);
        thinking = next;
      });
      const ready = new Promise(resolve => session.once('ready', resolve));
      const started = await Promise.race([session.start({ engine: 'cloud', opponent: mixed && i === 0 ? 'metamon' : 'foulplay',
        preset: 'full', format: formats[i], ...(formats[i] === 'gen9ou' ? { teams: { player: team.packed, bot: team.packed, botExport: team.exported } } : {}) }), failure]);
      assert.equal(started.ok, true, started.error);
      connections.push(await Promise.race([ready, failure]));
      assert.equal(session.status().threads, 2);
      console.log(`Ready ${i + 1}/8 (${formats[i]})`);
    }
    assert.equal(service.sessions.size, 8);
    assert.equal(children.length, 8);
    // First actionable request from every battle waits at this barrier. Players
    // submit together, then continue as fast as their simulator supplies requests.
    const firstMoves = [];
    let synchronized = false;
    const results = connections.map((connection, i) => new Promise((resolve, reject) => {
      const socket = new WebSocket(`ws://127.0.0.1:${connection.port}/showdown/websocket?token=${connection.token}`);
      humans.push(socket);
      let first = true, sentAt = null, complete = false;
      socket.on('error', reject);
      socket.on('close', () => { if (!complete) reject(new Error(`Player ${i + 1} disconnected`)); });
      socket.on('message', data => {
        try {
          const text = data.toString(), lines = text.split('\n');
          if (text.includes('|challstr|')) socket.send(`|/trn ${connection.human},0,`);
          if (lines.some(line => line.startsWith(`|updateuser| ${connection.human}|1|`))) {
            socket.send(`|/utm ${connection.team || 'null'}`);
            socket.send(`|/challenge ${connection.bot}, ${formats[i]}`);
          }
          if (!lines[0].startsWith('>battle-')) return;
          const room = lines[0].slice(1);
          for (const line of lines) {
            if (line.startsWith('|request|') && line.length > 9) {
              const request = JSON.parse(line.slice(9));
              if (request.wait) continue;
              if (sentAt !== null) responseTimes.push(Date.now() - sentAt);
              const send = () => { sentAt = Date.now(); socket.send(`${room}|${request.teamPreview ? '/team 123456' : '/choose default'}|${request.rqid}`); };
              if (first) {
                first = false;
                firstMoves.push(send);
                if (firstMoves.length === 8) {
                  assert.equal(service.sessions.size, 8);
                  synchronized = true;
                  console.log('All eight battles active; releasing synchronized player moves.');
                  firstMoves.forEach(move => move());
                }
              } else send();
            }
            if (line.startsWith('|win|') || line === '|tie') {
              complete = true;
              resolve(line);
              socket.send(`|/leave ${room}`);
            }
          }
        } catch (error) { reject(error); }
      });
    }));
    const winners = await Promise.race([Promise.all(results), failure]);
    for (let tries = 0; tries < 100 && sessions.some(s => !s.status().battle?.finished); tries++) await pause(50);
    assert.equal(synchronized, true);
    const battles = sessions.map((session, i) => {
      const status = session.status();
      assert.equal(status.battle.finished, true);
      assert.ok(status.battle.turn > 1);
      assert.ok(['win', 'loss', 'tie'].includes(status.battle.result));
      return { player: i + 1, opponent: mixed && i === 0 ? 'metamon' : 'foulplay', format: formats[i],
        turns: status.battle.turn, result: winners[i] };
    });
    const starts = events.filter(e => e.event === 'work-start');
    const frameStarts = starts.filter(e => e.kind === 'frame');
    assert.ok(frameStarts.length > 100);
    assert.ok(starts.every(e => e.jobThreads === 2 && e.threads <= 6 && e.active <= 3));
    assert.ok(frameStarts.some(e => e.waitMs > 0), 'real work must encounter scheduler contention');
    assert.equal(events.filter(e => e.event === 'session-end' && e.reason !== 'closed').length, 0);
    let info;
    for (let tries = 0; tries < 100; tries++) {
      info = await (await fetch(`${cloud.url}/v1/info`, { headers: { Authorization: `Bearer ${apiKey}` } })).json();
      if (info.resources.work.threads === 0) break;
      await pause(50);
    }
    assert.equal(info.resources.work.threads, 0, 'finished workers release CPU');
    console.log(JSON.stringify({ battles, peakComputeThreads: Math.max(...starts.map(e => e.threads)),
      peakConcurrentJobs: Math.max(...starts.map(e => e.active)), peakWaitingAtDispatch: Math.max(...starts.map(e => e.waiting)),
      workQueueMs: quantiles(frameStarts.map(e => e.waitMs)), workerDecisionMs: quantiles(decisions),
      playerRequestCycleMs: quantiles(responseTimes) }, null, 2));
    console.log('OK: eight simultaneous real battles completed with two threads per bot.');
  } finally {
    clearTimeout(timer);
    process.removeListener('SIGINT', interrupted);
    process.removeListener('SIGTERM', interrupted);
    sessions.forEach(session => session.stop());
    humans.forEach(socket => socket.close());
    await service.close();
    for (let tries = 0; tries < 120 && children.some(child => child.exitCode === null && child.signalCode === null); tries++) await pause(50);
    assert.ok(children.every(child => child.exitCode !== null || child.signalCode !== null), 'all workers must exit');
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
