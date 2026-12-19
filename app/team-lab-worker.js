'use strict';

// Worker for Team lab (team-lab-service.js). Holds the damage calculator and the practice
// simulator so analysis never blocks the main process.

const path = require('node:path');
const { parentPort, workerData } = require('node:worker_threads');
const { createLab } = require('./team-lab');

let sim = null;
try {
  if (workerData && typeof workerData.root === 'string') sim = require(path.resolve(workerData.root, 'server', 'dist', 'sim'));
} catch {}
const lab = createLab({ calc: require('@smogon/calc'), sim });
const METHODS = new Set(['analyze', 'speed', 'damage', 'custom', 'speciesList']);

parentPort.on('message', (message) => {
  const { id, method, args } = message || {};
  let result;
  try {
    result = METHODS.has(method) ? lab[method](args && typeof args === 'object' ? args : {}) : { ok: false, error: 'Unknown request.' };
  } catch {
    result = { ok: false, error: 'The analysis failed.' };
  }
  parentPort.postMessage({ id, result });
});
