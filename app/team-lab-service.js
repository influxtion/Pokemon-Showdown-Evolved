'use strict';

// Main-process side of Team lab: one worker started on first use and stopped when idle, plus
// Showdown's public sets file for each format (the common Pokémon list), cached in memory.
// Team text never leaves this computer; the only download is the format's public sets file.

const path = require('node:path');
const { Worker } = require('node:worker_threads');
const { boundedJson } = require('./bounded-json');
const { FORMAT, MAX_TEXT } = require('./team-lab');

const SETS_URL = 'https://play.pokemonshowdown.com/data/sets/';
const SETS_LIMIT = 4 * 1024 * 1024;
const SETS_TTL = 6 * 60 * 60 * 1000;
const SETS_FAILURE_TTL = 10 * 60 * 1000;
const MAX_REQUEST = 48 * 1024;

async function downloadSets(format, fetchImpl) {
  const response = await fetchImpl(`${SETS_URL}${format}.json`, {
    credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    // No file: Showdown has no sets for this format. Anything else is a failed download.
    return response.status === 404 ? {} : null;
  }
  const data = await boundedJson(response, SETS_LIMIT);
  return data && typeof data === 'object' && !Array.isArray(data) ? data : null;
}

class TeamLabService {
  constructor({ root, fetchImpl, idleMs = 5 * 60 * 1000, timeoutMs = 30000, workerFile = path.join(__dirname, 'team-lab-worker.js') }) {
    this.root = root;
    this.fetchImpl = fetchImpl;
    this.idleMs = idleMs;
    this.timeoutMs = timeoutMs;
    this.workerFile = workerFile;
    this.worker = null;
    this.pending = new Map();
    this.nextId = 1;
    this.idle = null;
    this.sets = new Map();
  }

  start() {
    if (this.worker) return this.worker;
    const worker = new Worker(this.workerFile, { workerData: { root: this.root }, resourceLimits: { maxOldGenerationSizeMb: 512 } });
    worker.unref();
    worker.on('message', ({ id, result } = {}) => {
      const job = this.pending.get(id);
      if (!job) return;
      this.pending.delete(id);
      clearTimeout(job.timer);
      job.resolve(result && typeof result === 'object' ? result : { ok: false, error: 'The analysis failed.' });
      this.schedule();
    });
    const fail = () => {
      if (this.worker !== worker) return;
      this.worker = null;
      for (const job of this.pending.values()) {
        clearTimeout(job.timer);
        job.resolve({ ok: false, error: 'The analysis stopped unexpectedly. Try again.' });
      }
      this.pending.clear();
    };
    worker.on('error', fail);
    worker.on('exit', fail);
    this.worker = worker;
    return worker;
  }

  schedule() {
    clearTimeout(this.idle);
    if (this.pending.size || !this.worker) return;
    this.idle = setTimeout(() => this.stop(), this.idleMs);
    this.idle.unref?.();
  }

  stop() {
    clearTimeout(this.idle);
    const worker = this.worker;
    if (!worker) return;
    worker.terminate().catch(() => {});
  }

  request(method, args) {
    let size;
    try { size = JSON.stringify(args).length; } catch { size = Infinity; }
    if (size > MAX_REQUEST + SETS_LIMIT) return Promise.resolve({ ok: false, error: 'This request is too large.' });
    clearTimeout(this.idle);
    let worker;
    try { worker = this.start(); } catch { return Promise.resolve({ ok: false, error: "Team lab couldn't start." }); }
    const id = this.nextId++;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        resolve({ ok: false, error: 'The analysis took too long.' });
        // A stuck calculation can't be interrupted inside the worker.
        if (this.worker === worker) worker.terminate().catch(() => {});
      }, this.timeoutMs);
      this.pending.set(id, { resolve, timer });
      worker.postMessage({ id, method, args });
    });
  }

  // The format's sets file ({} when Showdown has none for it), or null when it can't be reached.
  async setsFor(format) {
    if (!FORMAT.test(format) || !this.fetchImpl) return null;
    const cached = this.sets.get(format);
    if (cached && cached.value instanceof Promise) return cached.value;
    if (cached && Date.now() - cached.at < (cached.value ? SETS_TTL : SETS_FAILURE_TTL)) return cached.value;
    const value = downloadSets(format, this.fetchImpl).catch(() => null);
    this.sets.set(format, { at: Date.now(), value });
    const result = await value;
    // Keep the last good copy over a failed refresh.
    this.sets.set(format, { at: Date.now(), value: result || (cached && cached.value) || null });
    return result || (cached && cached.value) || null;
  }

  async analyze(value) {
    if (!value || typeof value !== 'object' || typeof value.text !== 'string' || value.text.length > MAX_TEXT ||
        typeof value.format !== 'string' || !FORMAT.test(value.format)) return { ok: false, error: 'Choose a team and a format.' };
    const sets = await this.setsFor(value.format);
    const result = await this.request('analyze', { text: value.text, format: value.format, tera: value.tera === true, sets });
    if (result.ok) result.threats.online = Boolean(sets);
    return result;
  }

  async speed(value) {
    if (!value || typeof value !== 'object' || typeof value.format !== 'string' || !FORMAT.test(value.format) ||
        !Array.isArray(value.team) || value.team.length > 6) return { ok: false, error: 'Choose a team.' };
    if (tooLarge(value)) return { ok: false, error: 'This request is too large.' };
    const sets = await this.setsFor(value.format);
    return this.request('speed', { format: value.format, team: value.team, sets, options: value.options });
  }

  damage(value) {
    if (!value || typeof value !== 'object' || typeof value.format !== 'string' || !FORMAT.test(value.format)) {
      return Promise.resolve({ ok: false, error: 'Choose an attacker and a defender.' });
    }
    if (tooLarge(value)) return Promise.resolve({ ok: false, error: 'This request is too large.' });
    return this.request('damage', { format: value.format, attacker: value.attacker, defender: value.defender, field: value.field });
  }

  custom(value) {
    if (!value || typeof value !== 'object' || typeof value.format !== 'string' || !FORMAT.test(value.format) ||
        typeof value.species !== 'string' || value.species.length > 40 || typeof value.spread !== 'string' || value.spread.length > 20) {
      return Promise.resolve({ ok: false, error: 'No Pokémon has that name.' });
    }
    return this.request('custom', { format: value.format, species: value.species, spread: value.spread });
  }

  speciesList(format) {
    if (typeof format !== 'string' || !FORMAT.test(format)) return Promise.resolve({ ok: false, names: [] });
    return this.request('speciesList', { format });
  }

  dispose() {
    this.stop();
    this.sets.clear();
  }
}

function tooLarge(value) {
  try { return JSON.stringify(value).length > MAX_REQUEST; } catch { return true; }
}

module.exports = { TeamLabService, SETS_URL };
