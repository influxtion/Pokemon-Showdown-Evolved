'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const dock = require('../app/chat-dock');

test('chat rooms only: battles, pages and other client rooms cannot be docked', () => {
  for (const room of ['lobby', 'help', 'tournaments', 'tours-and-more']) assert.equal(dock.validRoom(room), true, room);
  for (const room of ['', 'Lobby', 'battle-gen9ou-1', 'view-friends-all', 'game-x', 'rooms', 'teambuilder', 'ladder',
    'battles', 'resources', 'evolved-profile', 'a b', 'a'.repeat(81), null, 1]) assert.equal(dock.validRoom(room), false, String(room));
});

test('widths stay within the dock limits', () => {
  assert.equal(dock.validWidth(dock.DEFAULT_WIDTH), true);
  for (const value of [dock.MIN_WIDTH, dock.MAX_WIDTH, 400]) assert.equal(dock.validWidth(value), true);
  for (const value of [dock.MIN_WIDTH - 1, dock.MAX_WIDTH + 1, 320.5, '320', NaN]) assert.equal(dock.validWidth(value), false, String(value));
  assert.equal(dock.BATTLE_MIN, 1008, 'field column, log and margins from battle-resize');
});

test('console messages are parsed strictly', () => {
  assert.deepEqual(dock.chatMessage('sd-chat-slot:10,20,300,400'), { type: 'slot', rect: { x: 10, y: 20, width: 300, height: 400 } });
  assert.deepEqual(dock.chatMessage('sd-chat-slot:none'), { type: 'slot', rect: null });
  assert.deepEqual(dock.chatMessage('sd-chat-popup:1'), { type: 'popup', open: true });
  assert.deepEqual(dock.chatMessage('sd-chat-popup:0'), { type: 'popup', open: false });
  assert.deepEqual(dock.chatMessage('sd-chat-room:help'), { type: 'room', room: 'help' });
  assert.deepEqual(dock.chatMessage('sd-chat-fold:1'), { type: 'fold', folded: true });
  assert.deepEqual(dock.chatMessage('sd-chat-fold:0'), { type: 'fold', folded: false });
  for (const text of ['sd-chat-slot:0,0,0,10', 'sd-chat-slot:-1,0,10,10', 'sd-chat-slot:1,2,3', 'sd-chat-slot:1,2,3,999999',
    'sd-chat-popup:2', 'sd-chat-fold:yes', 'sd-chat-room:battle-gen9ou-1', 'sd-chat-room:Lobby', 'sd-chat-room:', 'sd-battle-width:700',
    ` sd-chat-popup:1`, `sd-chat-room:${'a'.repeat(200)}`, null, {}]) assert.equal(dock.chatMessage(text), null, String(text));
});

test('options fall back to off and defaults', () => {
  assert.deepEqual(dock.dockOptions({ mode: 'host', width: 360, room: 'help' }), { mode: 'host', width: 360, room: 'help', battleMin: 1008, folded: false, foldedWidth: 40 });
  assert.deepEqual(dock.dockOptions({ mode: 'everywhere', width: 9000, room: 'battle-x' }), { mode: 'off', width: 320, room: 'lobby', battleMin: 1008, folded: false, foldedWidth: 40 });
  assert.equal(dock.dockOptions({ mode: 'host', folded: 'yes' }).folded, false);
  assert.equal(dock.dockOptions({ mode: 'host', folded: true }).folded, true);
  assert.deepEqual(dock.dockOptions(), { mode: 'off', width: 320, room: 'lobby', battleMin: 1008, folded: false, foldedWidth: 40 });
});

test('the page script is self-contained and carries only checked options', () => {
  const code = dock.chatDockScript({ mode: 'only', width: 300, room: 'help"); alert(1); ("' });
  assert.match(code, /"room":"lobby"/);
  assert.doesNotMatch(code, /alert/);
  // Compiles as a standalone expression, as executeJavaScript runs it.
  assert.doesNotThrow(() => new vm.Script(code));
  // A second install only updates the options.
  let updated = null;
  const context = { window: { __sdChatDock: { set(value) { updated = value; } } } };
  assert.equal(vm.runInNewContext(code, context), true);
  assert.deepEqual(JSON.parse(JSON.stringify(updated)), { mode: 'only', width: 300, room: 'lobby', battleMin: 1008, folded: false, foldedWidth: 40 });
});
