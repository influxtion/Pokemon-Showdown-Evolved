'use strict';

// One outstanding job per session. Strict FIFO prevents a busy session or small
// jobs from repeatedly overtaking an older, larger job. An active cancelled job
// keeps its reservation until its worker actually exits.
class WorkScheduler {
  constructor(threads, now = Date.now) {
    this.limit = threads;
    this.now = now;
    this.pending = [];
    this.active = new Map();
    this.sequence = 0;
    this.draining = false;
    this.closed = false;
  }

  submit(owner, threads, kind, run) {
    if (this.closed || !Number.isInteger(threads) || threads < 1 || threads > this.limit ||
        this.active.has(owner) || this.pending.some(job => job.owner === owner)) throw new Error('Invalid worker job');
    const job = { owner, threads, kind, run, id: ++this.sequence, queuedAt: this.now() };
    this.pending.push(job);
    this.drain();
  }

  drain() {
    if (this.draining || this.closed) return;
    this.draining = true;
    try {
      while (this.pending.length) {
        const used = [...this.active.values()].reduce((sum, job) => sum + job.threads, 0);
        if (used + this.pending[0].threads > this.limit) break;
        const job = this.pending.shift();
        job.startedAt = this.now();
        this.active.set(job.owner, job);
        job.run(job);
      }
    } finally { this.draining = false; }
  }

  finish(owner, id) {
    if (this.active.get(owner)?.id !== id) return false;
    this.active.delete(owner);
    this.drain();
    return true;
  }

  cancel(owner, exited = false) {
    this.pending = this.pending.filter(job => job.owner !== owner);
    if (exited) this.active.delete(owner);
    this.drain();
  }

  status() {
    return { active: this.active.size, waiting: this.pending.length,
      threads: [...this.active.values()].reduce((sum, job) => sum + job.threads, 0), limit: this.limit };
  }

  close() { this.closed = true; this.pending.length = 0; }
}

module.exports = { WorkScheduler };
