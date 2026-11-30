'use strict';

// Chat dock: one chat room the player picks (Lobby to start with) stays on screen on every page,
// in a column on the right that the rest of the page makes room for, so it never covers anything.
//
// There is one Showdown client and it holds the connection, so the docked room is always that
// client's own room. Main moves the client view to wherever the chat belongs and tells the page
// which part it plays, through installChatDock below:
//
// - 'host'    The Showdown page (play.html). The view spans the page and the chat column. The
//             current room fills the left and the docked room the column. In a battle too narrow
//             for that, the chat stacks under the battle log instead.
// - 'only'    Launcher pages. The view is just the chat column and shows only the docked room.
//             While a client popup is open, main widens the view over the page with a dimmed
//             backdrop, so the popup has room, and says where in it the chat stays (`at`); the
//             view shrinks back when the popup closes.
// - 'reserve' The practice battle view. It leaves the same column (or stack) free and reports
//             where, and main lays the client view, in 'only', over that space.
// - 'off'     Docking disabled, or the launcher shell withdrawn: nothing is changed.
//
// Pages report back on their console, as the battle resize handle does: the reserved space, an
// open popup, and a room picked in the dock's header. Main parses those with chatMessage.

const MIN_WIDTH = 280;
const MAX_WIDTH = 480;
const DEFAULT_WIDTH = 320;
const DEFAULT_ROOM = 'lobby';
// Folded, the column is a strip this wide with a button that opens it again.
const FOLDED_WIDTH = 40;
// A battle's field column (640px), its 300px log and their margins (app/battle-resize.js). With
// less than this beside the chat column, the chat stacks under the battle log instead.
const BATTLE_MIN = 24 + 640 + 20 + 300 + 24;
const MODES = ['off', 'host', 'only', 'reserve'];
// Rooms that are not chat rooms, by ID.
const NOT_CHAT = new Set(['rooms', 'teambuilder', 'ladder', 'battles', 'resources', 'evolved-profile']);

function validWidth(value) {
  return Number.isInteger(value) && value >= MIN_WIDTH && value <= MAX_WIDTH;
}

function validRoom(value) {
  return typeof value === 'string' && /^[a-z0-9-]{1,80}$/.test(value) &&
    !/^(battle|view|game)-/.test(value) && !NOT_CHAT.has(value);
}

function validRect(rect) {
  return Boolean(rect) && ['x', 'y', 'width', 'height'].every((key) =>
    Number.isInteger(rect[key]) && rect[key] >= 0 && rect[key] <= 20000) && rect.width > 0 && rect.height > 0;
}

// What a page's console message reports, or null when it is something else.
//   sd-chat-slot:<x>,<y>,<width>,<height> | sd-chat-slot:none   space a battle view left free
//   sd-chat-popup:1 | sd-chat-popup:0                              a client popup opened or closed
//   sd-chat-room:<room id>                                         the room picked in the header
//   sd-chat-fold:1 | sd-chat-fold:0                                the column folded or opened
function chatMessage(text) {
  if (typeof text !== 'string' || text.length > 120) return null;
  if (text === 'sd-chat-slot:none') return { type: 'slot', rect: null };
  let match = /^sd-chat-slot:(\d{1,5}),(\d{1,5}),(\d{1,5}),(\d{1,5})$/.exec(text);
  if (match) {
    const [x, y, width, height] = match.slice(1).map(Number);
    const rect = { x, y, width, height };
    return validRect(rect) ? { type: 'slot', rect } : null;
  }
  match = /^sd-chat-popup:([01])$/.exec(text);
  if (match) return { type: 'popup', open: match[1] === '1' };
  match = /^sd-chat-fold:([01])$/.exec(text);
  if (match) return { type: 'fold', folded: match[1] === '1' };
  match = /^sd-chat-room:(.+)$/.exec(text);
  if (match && validRoom(match[1])) return { type: 'room', room: match[1] };
  return null;
}

// The options installChatDock takes, checked; anything invalid falls back to off or defaults.
// `at` is where the chat stays in a view widened for a popup ('only'); without it the chat fills
// the view.
function dockOptions({ mode, width, room, at, folded } = {}) {
  const options = {
    mode: MODES.includes(mode) ? mode : 'off',
    width: validWidth(width) ? width : DEFAULT_WIDTH,
    room: validRoom(room) ? room : DEFAULT_ROOM,
    battleMin: BATTLE_MIN,
    folded: folded === true,
    foldedWidth: FOLDED_WIDTH,
  };
  if (options.mode === 'only' && validRect(at)) options.at = { x: at.x, y: at.y, width: at.width, height: at.height };
  return options;
}

/* eslint-disable no-undef -- runs in the Showdown client or the practice battle page */
function installChatDock(options) {
  if (window.__sdChatDock) {
    window.__sdChatDock.set(options);
    return true;
  }
  const root = document.documentElement;
  // Matches client-chat-dock.css: the header's height, and the gap above a stacked chat.
  const HEAD = 40;
  const GAP = 12;
  const practice = root.hasAttribute('data-practice-state');
  let opts = options;
  let docked = null;
  let previous = null;
  let head = null;
  let backdrop = null;
  let headKey = '';
  let shapeKey = '';
  let slotKey = '';
  let popupOpen = null;
  let corner = null;
  let strip = null;
  let seen = 0;
  // Rooms joined for the dock once this page load; a room the player leaves is not rejoined.
  const joining = new Set();

  const live = () => opts.mode !== 'off' && (practice || root.classList.contains('sd-launcher-shell'));
  const shown = (node) => Boolean(node && node.offsetHeight && getComputedStyle(node).display !== 'none');
  const isChat = (room) => Boolean(room && room.el && room.id && !room.battle &&
    (typeof ChatRoom === 'function' ? room instanceof ChatRoom : room.type === 'chat') &&
    !/^(battle|view|game)-/.test(room.id) && !['rooms', 'teambuilder', 'ladder', 'battles', 'resources', 'evolved-profile'].includes(room.id));
  const chatRooms = () => (window.app && app.rooms ? Object.values(app.rooms).filter(isChat) : []);

  function battleRoom() {
    const el = window.app && app.curRoom && app.curRoom.el;
    return el && el.querySelector && el.querySelector(':scope > .battle') ? el : null;
  }

  // Under the battle log: the log (and its message box) give up the bottom of their column.
  function stackSlot(room) {
    const height = Math.round(Math.min(420, Math.max(220, room.clientHeight * 0.42)));
    root.style.setProperty('--sd-chat-stack', (height + GAP) + 'px');
    const log = room.querySelector(':scope > .battle-log');
    if (!shown(log)) return null;
    const add = room.querySelector(':scope > .battle-log-add');
    const box = log.getBoundingClientRect();
    const bottom = (shown(add) ? add : log).getBoundingClientRect().bottom;
    return { x: box.left, y: bottom + GAP, width: box.width, height };
  }

  function makeHead() {
    const node = document.createElement('div');
    node.className = 'sd-chat-head';
    const label = document.createElement('label');
    label.className = 'sd-chat-label';
    label.textContent = 'Chat';
    const select = document.createElement('select');
    select.className = 'sd-chat-pick';
    select.id = 'sd-chat-pick';
    select.title = 'Room shown here';
    label.htmlFor = select.id;
    select.addEventListener('change', () => {
      if (!/^[a-z0-9-]{1,80}$/.test(select.value)) return;
      opts = Object.assign({}, opts, { room: select.value });
      console.info('sd-chat-room:' + select.value);
      headKey = '';
      layout();
    });
    const fold = document.createElement('button');
    fold.type = 'button';
    fold.className = 'sd-chat-fold';
    fold.title = 'Hide the chat';
    fold.setAttribute('aria-label', 'Hide the chat');
    fold.textContent = '\u203A';
    fold.addEventListener('click', () => setFolded(true));
    const join = document.createElement('button');
    join.type = 'button';
    join.className = 'sd-chat-join';
    join.textContent = 'Join';
    join.hidden = true;
    join.addEventListener('click', () => {
      if (window.app && typeof app.joinRoom === 'function') app.joinRoom(opts.room);
    });
    node.append(label, select, join, fold);
    document.body.append(node);
    return node;
  }

  // The folded column: a strip with one button, marked when the room has new messages.
  function makeStrip() {
    const node = document.createElement('button');
    node.type = 'button';
    node.className = 'sd-chat-strip';
    node.title = 'Show the chat';
    node.setAttribute('aria-label', 'Show the chat');
    const arrow = document.createElement('span');
    arrow.className = 'sd-chat-strip-arrow';
    arrow.textContent = '\u2039';
    const label = document.createElement('span');
    label.className = 'sd-chat-strip-label';
    label.textContent = 'Chat';
    const dot = document.createElement('span');
    dot.className = 'sd-chat-strip-dot';
    dot.hidden = true;
    node.append(arrow, label, dot);
    node.addEventListener('click', () => setFolded(false));
    document.body.append(node);
    return node;
  }

  const messages = () => (docked ? docked.el.querySelectorAll('.chat-log .chat').length : 0);

  function setFolded(folded) {
    if (opts.folded === folded) return;
    opts = Object.assign({}, opts, { folded });
    seen = messages();
    console.info('sd-chat-fold:' + (folded ? 1 : 0));
    layout();
  }

  function makeBackdrop() {
    const node = document.createElement('div');
    node.className = 'sd-chat-backdrop';
    node.addEventListener('mousedown', (event) => {
      event.preventDefault();
      if (window.app && typeof app.closePopup === 'function') while (app.closePopup()) { /* every popup */ }
    });
    document.body.append(node);
    return node;
  }

  // The header lists the joined chat rooms; a room that is not joined yet offers Join.
  function renderHead() {
    if (!head) head = makeHead();
    const rooms = chatRooms();
    const joined = rooms.some((room) => room.id === opts.room);
    const key = JSON.stringify([opts.room, joined, rooms.map((room) => [room.id, room.title])]);
    if (key === headKey) return;
    headKey = key;
    const select = head.querySelector('select');
    const options = rooms.map((room) => {
      const option = document.createElement('option');
      option.value = room.id;
      option.textContent = room.title || room.id;
      return option;
    });
    if (!joined) {
      const option = document.createElement('option');
      option.value = opts.room;
      option.textContent = opts.room + ' (not joined)';
      options.unshift(option);
    }
    select.replaceChildren(...options);
    select.value = opts.room;
    head.querySelector('.sd-chat-join').hidden = joined;
    head.classList.toggle('sd-chat-head--missing', !joined);
  }

  function undock() {
    if (!docked) return;
    docked.el.classList.remove('sd-chat-docked');
    // Showdown's single-room mode shows only the current room; put this one back the same way.
    if (window.app && app.curRoom !== docked) docked.el.style.display = 'none';
    docked = null;
  }

  // Popups opened before the view widened were placed for the narrow view; keep them by the chat.
  function shiftPopups(dx, dy) {
    if (!dx && !dy) return;
    for (const popup of document.querySelectorAll('body > .ps-popup')) {
      const left = parseFloat(popup.style.left);
      const top = parseFloat(popup.style.top);
      if (dx && Number.isFinite(left)) popup.style.left = Math.max(0, left + dx) + 'px';
      if (dy && Number.isFinite(top)) popup.style.top = Math.max(0, top + dy) + 'px';
    }
  }

  function report(slot) {
    const key = slot ? [slot.x, slot.y, slot.width, slot.height].map(Math.round).join(',') : 'none';
    if (key === slotKey) return;
    slotKey = key;
    console.info('sd-chat-slot:' + key);
  }

  function layout() {
    const mode = live() ? opts.mode : 'off';
    const width = innerWidth;
    const height = innerHeight;
    let arrangement = 'off';
    let battle = null;
    // Folded, the column is a narrow strip beside every room, battles included.
    const column = opts.folded ? opts.foldedWidth : opts.width;
    if (mode === 'only') arrangement = 'only';
    else if (mode === 'host' || mode === 'reserve') {
      battle = battleRoom();
      arrangement = battle && !opts.folded && width - column < opts.battleMin ? 'stack' : 'side';
    }
    // Classes first: the stack is measured with the log already moved up.
    root.style.setProperty('--sd-chat-w', column + 'px');
    root.classList.toggle('sd-chat-folded', mode !== 'off' && opts.folded);
    root.classList.toggle('sd-chat-side', arrangement === 'side');
    root.classList.toggle('sd-chat-stack', arrangement === 'stack');
    root.classList.toggle('sd-chat-only', arrangement === 'only');
    let slot = null;
    if (arrangement === 'stack') slot = stackSlot(battle);
    if (arrangement === 'stack' && !slot) {
      arrangement = 'side';
      root.classList.remove('sd-chat-stack');
      root.classList.add('sd-chat-side');
    }
    if (arrangement === 'side') slot = { x: width - column, y: 0, width: column, height };
    if (arrangement === 'only') {
      const at = opts.at;
      slot = at ? {
        x: Math.min(at.x, width - 1), y: Math.min(at.y, height - 1),
        width: Math.min(at.width, width - Math.min(at.x, width - 1)), height: Math.min(at.height, height - Math.min(at.y, height - 1)),
      } : { x: 0, y: 0, width, height };
    }
    // Widened over a page for a popup: the page shows through, dimmed by the backdrop.
    root.classList.toggle('sd-chat-wide', arrangement === 'only' && Boolean(opts.at));

    // Showdown and the other scripts lay rooms out on resize; tell them the room width changed.
    const shape = JSON.stringify([arrangement, column, width, height]);
    if (shape !== shapeKey) {
      shapeKey = shape;
      queueMicrotask(() => dispatchEvent(new Event('resize')));
    }

    if (mode === 'reserve') {
      report(slot);
      return;
    }
    // Switched back on later, the space is reported again.
    if (mode === 'off') slotKey = '';
    const hosting = mode === 'host' || mode === 'only';
    // Join the docked room in the background, once, as soon as the client has a name to join with.
    if (hosting && window.app && app.rooms && !app.rooms[opts.room] && !joining.has(opts.room) &&
        app.user && app.user.get('userid') && !app.isDisconnected && typeof app.addRoom === 'function') {
      joining.add(opts.room);
      app.addRoom(opts.room);
    }
    const room = hosting && window.app && app.rooms ? app.rooms[opts.room] : null;
    const next = hosting && isChat(room) ? room : null;
    if (docked !== next) undock();
    if (window.app && app.curRoom && app.curRoom !== next) previous = app.curRoom;
    // The docked room never fills the page as well: go back to the room shown before it.
    if (mode === 'host' && next && app.curRoom === next && typeof app.focusRoom === 'function') {
      const back = previous && app.rooms[previous.id] === previous ? previous.id : '';
      app.focusRoom(back);
    }
    if (!hosting || !slot) {
      if (head) head.hidden = true;
      if (strip) strip.hidden = true;
      if (backdrop) backdrop.hidden = true;
      return;
    }
    renderHead();
    head.hidden = opts.folded;
    if (!strip) strip = makeStrip();
    strip.hidden = !opts.folded;
    if (opts.folded) strip.querySelector('.sd-chat-strip-dot').hidden = messages() <= seen;
    else seen = messages();
    root.style.setProperty('--sd-slot-x', slot.x + 'px');
    root.style.setProperty('--sd-slot-y', slot.y + 'px');
    root.style.setProperty('--sd-slot-w', slot.width + 'px');
    root.style.setProperty('--sd-slot-h', slot.height + 'px');
    if (next && docked !== next) {
      docked = next;
      docked.el.classList.add('sd-chat-docked');
      if (typeof docked.updateLayout === 'function') docked.updateLayout();
    }

    if (mode === 'only') {
      const popups = Boolean(window.app && app.popups && app.popups.length);
      if (popups !== popupOpen) {
        popupOpen = popups;
        console.info('sd-chat-popup:' + (popups ? 1 : 0));
      }
      if (corner && popups) shiftPopups(slot.x - corner.x, slot.y - corner.y);
      if (!backdrop) backdrop = makeBackdrop();
      backdrop.hidden = !(popups && opts.at);
    } else {
      if (popupOpen) console.info('sd-chat-popup:0');
      popupOpen = null;
      if (backdrop) backdrop.hidden = true;
    }
    corner = { x: slot.x, y: slot.y };
  }

  function set(next) {
    opts = next;
    headKey = '';
    layout();
  }

  // The room docked while docking is on, so the launcher can leave it out of the tab strip.
  function room() {
    return live() && opts.mode !== 'reserve' ? opts.room : '';
  }

  window.__sdChatDock = { set, room, layout };
  addEventListener('resize', layout);
  setInterval(layout, 250);
  layout();
  return true;
}
/* eslint-enable no-undef */

// JavaScript that installs the dock in a page, or updates it there.
function chatDockScript(options) {
  return `(${installChatDock.toString()})(${JSON.stringify(dockOptions(options))})`;
}

module.exports = {
  MIN_WIDTH, MAX_WIDTH, DEFAULT_WIDTH, DEFAULT_ROOM, BATTLE_MIN, FOLDED_WIDTH,
  validWidth, validRoom, validRect, chatMessage, dockOptions, chatDockScript, installChatDock,
};
