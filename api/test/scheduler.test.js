'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { WorkScheduler } = require('../scheduler');

test('mixed job sizes preserve FIFO without oversubscription or small-job starvation of older work', () => {
  const scheduler = new WorkScheduler(6);
  const ran = [];
  const add = (owner, threads) => scheduler.submit(owner, threads, 'frame', job => ran.push(job));
  add('first', 4);
  add('older-large', 4);
  add('later-small', 1);
  assert.deepEqual(ran.map(j => j.owner), ['first']);
  assert.equal(scheduler.finish('first', -1), false);
  scheduler.finish('first', ran[0].id);
  assert.deepEqual(ran.map(j => j.owner), ['first', 'older-large', 'later-small']);
  assert.equal(scheduler.status().threads, 5);
  assert.throws(() => add('older-large', 1));
  scheduler.cancel('older-large');
  assert.equal(scheduler.status().threads, 5, 'cancel request alone retains running CPU');
  scheduler.cancel('older-large', true);
  assert.equal(scheduler.status().threads, 1);
});

test('synchronous completion and shutdown cannot launch cancelled queued work', () => {
  const scheduler = new WorkScheduler(2);
  scheduler.submit('sync', 2, 'startup', job => scheduler.finish('sync', job.id));
  assert.equal(scheduler.status().threads, 0);
  scheduler.submit('running', 2, 'frame', () => {});
  scheduler.submit('queued', 2, 'frame', () => assert.fail('queued work ran during shutdown'));
  scheduler.close();
  scheduler.cancel('running', true);
  assert.deepEqual(scheduler.status(), { active: 0, waiting: 0, threads: 0, limit: 2 });
  assert.throws(() => scheduler.submit('new', 1, 'frame', () => {}));
});
