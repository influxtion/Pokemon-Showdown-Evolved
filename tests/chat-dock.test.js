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
  // At most 40% of the window, and never below the smallest or above the largest width.
  assert.deepEqual([600, 1024, 1366, 1920, NaN].map(dock.maxWidth), [280, 409, 546, 640, 280]);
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
  assert.deepEqual(dock.chatMessage('sd-chat-open:help'), { type: 'open', room: 'help' });
  assert.deepEqual(dock.chatMessage('sd-chat-size:400'), { type: 'size', width: 400 });
  assert.deepEqual(dock.chatMessage('sd-chat-width:640'), { type: 'width', width: 640 });
  assert.deepEqual(dock.chatMessage('sd-chat-fold:1'), { type: 'fold', folded: true });
  assert.deepEqual(dock.chatMessage('sd-chat-fold:0'), { type: 'fold', folded: false });
  for (const text of ['sd-chat-slot:0,0,0,10', 'sd-chat-slot:-1,0,10,10', 'sd-chat-slot:1,2,3', 'sd-chat-slot:1,2,3,999999',
    'sd-chat-popup:2', 'sd-chat-open:battle-gen9ou-1', 'sd-chat-size:279', 'sd-chat-width:641', 'sd-chat-width:1e3', 'sd-chat-fold:yes', 'sd-chat-room:battle-gen9ou-1', 'sd-chat-room:Lobby', 'sd-chat-room:', 'sd-battle-width:700',
    ` sd-chat-popup:1`, `sd-chat-room:${'a'.repeat(200)}`, null, {}]) assert.equal(dock.chatMessage(text), null, String(text));
});

const DEFAULTS = { mode: 'off', width: 320, minWidth: 280, maxWidth: 640, defaultWidth: 320, fixed: false, room: 'lobby',
  battleMin: 1008, folded: false, foldedWidth: 40 };

test('options fall back to off and defaults', () => {
  assert.deepEqual(dock.dockOptions({ mode: 'host', width: 360, room: 'help' }), { ...DEFAULTS, mode: 'host', width: 360, room: 'help' });
  assert.deepEqual(dock.dockOptions({ mode: 'everywhere', width: 9000, room: 'battle-x' }), DEFAULTS);
  assert.equal(dock.dockOptions({ mode: 'host', folded: 'yes' }).folded, false);
  assert.equal(dock.dockOptions({ mode: 'host', folded: true }).folded, true);
  // A width saved in a larger window is narrowed to fit, not lost.
  assert.deepEqual(dock.dockOptions({ width: 600, maxWidth: 409 }), { ...DEFAULTS, width: 409, maxWidth: 409 });
  // Main checks the options, then the script checks them again.
  const once = dock.dockOptions({ mode: 'host', width: 600, maxWidth: 409, fixed: true });
  assert.deepEqual(dock.dockOptions(once), once);
  assert.deepEqual(dock.dockOptions(), DEFAULTS);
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
  assert.deepEqual(JSON.parse(JSON.stringify(updated)), { ...DEFAULTS, mode: 'only', width: 300 });
});

// Enough of the client page to run the dock's layout, press its controls and see what it does.
function clientPage(rooms, current) {
  const classes = () => {
    const set = new Set();
    return { add: (n) => set.add(n), remove: (n) => set.delete(n), contains: (n) => set.has(n),
      toggle: (n, on) => { if (on) set.add(n); else set.delete(n); } };
  };
  const made = [];
  const element = () => {
    const parts = {};
    const node = { style: { setProperty() {} }, classList: classes(), attrs: {}, listeners: {}, append() {}, replaceChildren() {},
      setAttribute(name, value) { node.attrs[name] = value; }, hasAttribute: () => false, setPointerCapture() {},
      addEventListener(type, fn) { node.listeners[type] = fn; }, removeEventListener(type) { delete node.listeners[type]; },
      querySelectorAll: () => [],
      querySelector: (selector) => (selector.includes('.battle') ? null : (parts[selector] ||= element())) };
    return node;
  };
  const document = { documentElement: element(), body: element(), querySelectorAll: () => [],
    createElement: () => { const node = element(); made.push(node); return node; } };
  document.documentElement.classList.add('sd-launcher-shell');
  const focused = [];
  const added = [];
  const said = [];
  const app = { rooms: {}, user: { get: () => 'guest1' }, popups: [],
    addRoom(id) { added.push(id); app.rooms[id] = { id, type: 'chat', title: id, el: element() }; },
    focusRoom(id) { focused.push(id); app.curRoom = app.rooms[id]; } };
  for (const [id, type] of Object.entries(rooms)) app.rooms[id] = { id, type, title: id, el: element() };
  app.curRoom = app.rooms[current];
  const context = { app, document, innerWidth: 1366, innerHeight: 700, console: { info: (text) => said.push(text) }, setInterval() {},
    addEventListener() {}, dispatchEvent() {}, queueMicrotask() {}, Event: class {}, getComputedStyle: () => ({ display: '' }) };
  context.window = context;
  vm.createContext(context);
  return { app, focused, added, said, dock: () => context.__sdChatDock, find: (name) => made.find((node) => node.className === name),
    beside: (id) => app.rooms[id].el.classList.contains('sd-chat-docked'),
    set: (options) => vm.runInContext(dock.chatDockScript(options), context) };
}

test('the docked room opens as a page, stays there, and returns to the column after', () => {
  const page = clientPage({ '': 'mainmenu', lobby: 'chat', help: 'chat' }, '');
  page.set({ mode: 'host', room: 'lobby' });
  assert.deepEqual([page.beside('lobby'), page.dock().tab()], [true, false], 'beside the page, with no tab yet');

  // Clicking it in Community is the client's own focusRoom.
  page.app.focusRoom('lobby');
  assert.equal(page.beside('lobby'), false, 'moved in the same task, with no frame between');
  for (let i = 0; i < 5; i++) page.dock().layout();
  assert.equal(page.app.curRoom.id, 'lobby');
  assert.deepEqual(page.focused, ['lobby'], 'the dock never takes it back');
  assert.equal(page.dock().tab(), true);

  // Every launcher page change turns docking off for a moment.
  page.set({ mode: 'off', room: 'lobby' });
  page.set({ mode: 'only', room: 'lobby' });
  assert.equal(page.beside('lobby'), true);
  page.set({ mode: 'host', room: 'lobby' });
  assert.deepEqual([page.beside('lobby'), page.focused.length], [false, 1]);

  page.app.focusRoom('help');
  assert.deepEqual([page.beside('lobby'), page.beside('help'), page.dock().tab()], [true, false, true]);
});

test('closing the docked room\'s tab keeps it joined, in the column', () => {
  const page = clientPage({ '': 'mainmenu', lobby: 'chat', help: 'chat' }, 'help');
  page.set({ mode: 'host', room: 'lobby' });
  page.app.focusRoom('lobby');
  assert.equal(page.dock().closeTab('help'), false, 'other rooms close by leaving them');
  assert.equal(page.dock().closeTab('lobby'), true);
  assert.deepEqual([page.app.curRoom.id, page.beside('lobby'), page.dock().tab()], ['help', true, false]);
});

test('picking a room for the column joins it there without opening it as a page', () => {
  const page = clientPage({ '': 'mainmenu', lobby: 'chat', help: 'chat' }, 'help');
  page.set({ mode: 'host', room: 'lobby' });
  const select = page.find('sd-chat-pick');
  select.value = 'tournaments';
  select.listeners.change();
  assert.deepEqual(page.added, ['tournaments']);
  page.dock().layout();
  assert.deepEqual([page.beside('tournaments'), page.dock().tab(), page.app.curRoom.id, page.focused.length], [true, false, 'help', 0]);
  assert.ok(page.said.includes('sd-chat-room:tournaments'));
});

test('dragging the edge resizes within limits and saves once, at the end', () => {
  const page = clientPage({ '': 'mainmenu', lobby: 'chat' }, '');
  page.set({ mode: 'host', room: 'lobby', maxWidth: 546 });
  const grip = page.find('sd-chat-grip');
  grip.listeners.pointerdown({ button: 0, screenX: 1000, pointerId: 1, preventDefault() {} });
  grip.listeners.pointermove({ screenX: 900 });
  // Main echoes the width it last heard while the drag goes on.
  page.set({ mode: 'host', room: 'lobby', maxWidth: 546, width: 330 });
  grip.listeners.pointermove({ screenX: 200 });
  grip.listeners.pointermove({ screenX: 1400 });
  grip.listeners.pointerup();
  assert.deepEqual(page.said.filter((text) => /size|width/.test(text)),
    ['sd-chat-size:420', 'sd-chat-size:546', 'sd-chat-size:280', 'sd-chat-width:280']);
  assert.equal(grip.listeners.pointermove, undefined);
});
