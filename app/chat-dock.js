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
// The docked room can also be a tab. Opening it anywhere (Community, Home, a link) shows it on the
// page like any room, and the column says so and offers other rooms meanwhile; it returns to the
// column when another room is shown. Until it has been opened that way it has no tab.
//
// Pages report back on their console, as the battle resize handle does: the reserved space, an
// open popup, the column's width, and a room picked in its header or opened as a tab. Main parses
// those with chatMessage.

const MIN_WIDTH = 280;
const MAX_WIDTH = 640;
// The widest share of the window the column may take. renderer/chat-dock.js has the same rule.
const MAX_SHARE = 0.4;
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

// The widest column a window this wide allows.
function maxWidth(windowWidth) {
  return Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, Math.floor(windowWidth * MAX_SHARE) || MIN_WIDTH));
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
//   sd-chat-open:<room id>                                         the docked room opened as a tab
//   sd-chat-size:<px>                                              the width during a drag
//   sd-chat-width:<px>                                             the width to keep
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
  match = /^sd-chat-open:(.+)$/.exec(text);
  if (match && validRoom(match[1])) return { type: 'open', room: match[1] };
  match = /^sd-chat-(size|width):(\d{3})$/.exec(text);
  if (match && validWidth(Number(match[2]))) return { type: match[1], width: Number(match[2]) };
  return null;
}

// The options installChatDock takes, checked; anything invalid falls back to off or defaults.
// `at` is where the chat stays in a view widened for a popup ('only'); without it the chat fills
// the view. `maxWidth` is the widest the column may be here; `fixed` means it can't be resized here.
function dockOptions({ mode, width, room, at, folded, maxWidth: widest, fixed } = {}) {
  const limit = validWidth(widest) ? widest : MAX_WIDTH;
  const options = {
    mode: MODES.includes(mode) ? mode : 'off',
    width: Math.min(validWidth(width) ? width : DEFAULT_WIDTH, limit),
    minWidth: MIN_WIDTH,
    maxWidth: limit,
    defaultWidth: Math.min(DEFAULT_WIDTH, limit),
    fixed: fixed === true,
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
  let note = null;
  let grip = null;
  let dragging = false;
  let seen = 0;
  // Rooms opened as pages since the client loaded; the docked room has a tab only if it is here.
  const tabs = new Set();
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
    // The room's name is a tab that opens the room list.
    const tab = document.createElement('label');
    tab.className = 'sd-chat-tab';
    const select = document.createElement('select');
    select.className = 'sd-chat-pick';
    select.id = 'sd-chat-pick';
    select.title = 'Choose a room';
    select.setAttribute('aria-label', 'Room shown here');
    tab.append(select);
    select.addEventListener('change', () => pick(select.value));
    // Opens and closes Showdown's own user list, which has no room to stay open here.
    const users = document.createElement('button');
    users.type = 'button';
    users.className = 'sd-chat-users';
    users.addEventListener('click', () => {
      docked?.el.querySelector('.userlist-count')?.click();
      renderUsers();
    });
    const open = document.createElement('button');
    open.type = 'button';
    open.className = 'sd-chat-open';
    open.title = 'Open as a tab';
    open.setAttribute('aria-label', 'Open as a tab');
    open.addEventListener('click', openAsTab);
    const fold = document.createElement('button');
    fold.type = 'button';
    fold.className = 'sd-chat-fold';
    fold.title = 'Hide the chat';
    fold.setAttribute('aria-label', 'Hide the chat');
    fold.textContent = '\u203A';
    fold.addEventListener('click', () => setFolded(true));
    node.append(tab, users, open, fold);
    document.body.append(node);
    return node;
  }

  function renderUsers() {
    const button = head.querySelector('.sd-chat-users');
    const count = docked && docked.userCount ? Math.max(docked.userCount.users || 0, docked.userCount.globalUsers || 0) : 0;
    button.hidden = !count;
    if (!count) return;
    const shown = Boolean(docked.el.querySelector('.userlist-maximized'));
    const key = count + ' ' + shown;
    if (button.dataset.key === key) return;
    button.dataset.key = key;
    button.textContent = count.toLocaleString();
    button.title = (shown ? 'Hide' : 'Show') + ' the ' + count.toLocaleString() + (count === 1 ? ' user' : ' users') + ' here';
    button.setAttribute('aria-label', button.title);
    button.setAttribute('aria-expanded', String(shown));
  }

  // Shows another room in the column, joining it if needed. A joined room had a tab, and keeps it.
  function pick(id) {
    if (!/^[a-z0-9-]{1,80}$/.test(id) || id === opts.room) return;
    if (window.app && app.rooms && app.rooms[id]) tabs.add(id);
    joining.delete(id);
    opts = Object.assign({}, opts, { room: id });
    console.info('sd-chat-room:' + id);
    headKey = '';
    layout();
  }

  const onPage = () => Boolean(opts.mode === 'host' && window.app && app.curRoom && app.curRoom.id === opts.room);

  function openAsTab() {
    if (!window.app || !app.rooms || !app.rooms[opts.room]) return;
    tabs.add(opts.room);
    app.focusRoom(opts.room);
    // On a launcher page, main opens the Showdown page to show it.
    if (opts.mode !== 'host') console.info('sd-chat-open:' + opts.room);
  }

  // The docked room gives up its tab and stays in the column. False for any other room, which
  // closes by leaving it.
  function closeTab(id) {
    if (!live() || id !== opts.room || !window.app || !isChat(app.rooms[id])) return false;
    tabs.delete(id);
    if (app.curRoom && app.curRoom.id === id) {
      app.focusRoom(previous && previous.id !== id && app.rooms[previous.id] === previous ? previous.id : '');
    }
    layout();
    return true;
  }

  // Fills the column when the room can't: it is open on the page, or not joined.
  function renderNote(open, joined) {
    if (!note) {
      note = document.createElement('div');
      note.className = 'sd-chat-note';
      const text = document.createElement('p');
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'sd-chat-note-action';
      button.addEventListener('click', () => {
        if (onPage()) closeTab(opts.room);
        else if (window.app && typeof app.addRoom === 'function') { app.addRoom(opts.room); layout(); }
      });
      note.append(text, button);
      document.body.append(note);
    }
    const room = window.app && app.rooms && app.rooms[opts.room];
    const name = (room && room.title) || roomName(opts.room);
    const text = open ? name + ' is open in its own tab.' : 'You are not in ' + name + '.';
    if (note.querySelector('p').textContent !== text) {
      note.querySelector('p').textContent = text;
      note.querySelector('button').textContent = open ? 'Move it back here' : 'Join ' + name;
    }
    note.hidden = opts.folded || (!open && joined);
  }

  // The widest the column may be now: beside a battle, the field and its log keep their room.
  function widest() {
    const room = opts.mode === 'host' && battleRoom() ? innerWidth - opts.battleMin : opts.maxWidth;
    return Math.max(opts.minWidth, Math.min(opts.maxWidth, room));
  }

  function resizeTo(value) {
    const width = Math.round(Math.min(widest(), Math.max(opts.minWidth, value)));
    if (width === opts.width) return;
    opts = Object.assign({}, opts, { width });
    console.info('sd-chat-size:' + width);
    layout();
  }

  const keepWidth = () => console.info('sd-chat-width:' + opts.width);

  // Dragged by screen position: on launcher pages the view itself moves as the column grows.
  function makeGrip() {
    const node = document.createElement('div');
    node.className = 'sd-chat-grip';
    node.title = 'Drag to resize. Double-click to reset.';
    node.tabIndex = 0;
    node.setAttribute('role', 'separator');
    node.setAttribute('aria-orientation', 'vertical');
    node.setAttribute('aria-label', 'Chat width');
    node.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 || dragging) return;
      event.preventDefault();
      node.setPointerCapture(event.pointerId);
      const from = event.screenX;
      const width = opts.width;
      dragging = true;
      root.classList.add('sd-chat-resizing');
      const move = (e) => resizeTo(width + from - e.screenX);
      const end = () => {
        for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) node.removeEventListener(type, end);
        node.removeEventListener('pointermove', move);
        dragging = false;
        root.classList.remove('sd-chat-resizing');
        if (opts.width !== width) keepWidth();
      };
      node.addEventListener('pointermove', move);
      for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) node.addEventListener(type, end);
    });
    node.addEventListener('dblclick', () => { resizeTo(opts.defaultWidth); keepWidth(); });
    node.addEventListener('keydown', (event) => {
      const to = { ArrowLeft: opts.width + 16, ArrowRight: opts.width - 16, Home: opts.minWidth, End: opts.maxWidth }[event.key];
      if (to === undefined) return;
      event.preventDefault();
      resizeTo(to);
      keepWidth();
    });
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

  function messages() {
    const room = window.app && app.rooms && app.rooms[opts.room];
    return isChat(room) ? room.el.querySelectorAll('.chat-log .chat').length : 0;
  }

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

  const roomId = (title) => String(title || '').toLowerCase().replace(/[^a-z0-9-]+/g, '');
  // The server's public room list, once the client has it: busiest first.
  const directory = () => ((window.app && app.roomsData && app.roomsData.chat) || [])
    .map((room) => ({ id: roomId(room.title), title: String(room.title || ''), users: Number(room.userCount) || 0 }))
    .filter((room) => /^[a-z0-9-]{1,80}$/.test(room.id)).sort((a, b) => b.users - a.users);
  const roomName = (id) => (directory().find((room) => room.id === id) || {}).title || id.charAt(0).toUpperCase() + id.slice(1);

  // The header lists the joined chat rooms, then the others, which join when picked.
  function renderHead(open) {
    if (!head) head = makeHead();
    const rooms = chatRooms().map((room) => ({ id: room.id, title: room.title || room.id }));
    const joined = rooms.some((room) => room.id === opts.room);
    const others = directory().filter((room) => !rooms.some((mine) => mine.id === room.id));
    if (!joined && !others.some((room) => room.id === opts.room)) others.unshift({ id: opts.room, title: roomName(opts.room) });
    head.querySelector('.sd-chat-open').hidden = !joined || open;
    const key = JSON.stringify([opts.room, rooms, others.map((room) => room.id)]);
    if (key === headKey) return joined;
    const select = head.querySelector('select');
    // Rebuilding the list would close it under the player.
    if (headKey && document.activeElement === select && select.value === opts.room && joined) return joined;
    headKey = key;
    const group = (label, list) => {
      const node = document.createElement('optgroup');
      node.label = label;
      node.append(...list.map((room) => {
        const option = document.createElement('option');
        option.value = room.id;
        option.textContent = room.title;
        return option;
      }));
      return node;
    };
    select.replaceChildren(...[['Your rooms', rooms], ['Join a room', others]].filter(([, list]) => list.length).map(([label, list]) => group(label, list)));
    select.value = opts.room;
    return joined;
  }

  function undock() {
    if (!docked) return;
    docked.el.classList.remove('sd-chat-docked');
    // Showdown's single-room mode shows only the current room; put this one back the same way.
    if (window.app && app.curRoom !== docked) docked.el.style.display = 'none';
    fit(docked);
    docked = null;
  }

  // After moving between the column and the page: lay the room out for its new width, at the
  // newest message.
  function fit(room) {
    if (typeof room.updateLayout === 'function') room.updateLayout();
    const log = room.el.querySelector('.chat-log');
    if (log) log.scrollTop = log.scrollHeight;
  }

  // Lay out in the same task as a room change, so no frame shows the old arrangement.
  function followFocus() {
    if (!window.app || typeof app.focusRoom !== 'function' || app.focusRoom.sdChatDock) return;
    const original = app.focusRoom;
    const focusRoom = function (...args) {
      const result = original.apply(this, args);
      layout();
      return result;
    };
    focusRoom.sdChatDock = true;
    app.focusRoom = focusRoom;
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
    if (!practice) followFocus();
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
    const chat = isChat(room) ? room : null;
    // Current on the Showdown page, the room fills the page like any other and leaves the column.
    const open = mode === 'host' && isChat(room) && app.curRoom === room;
    if (open) tabs.add(opts.room);
    const next = hosting && !open && isChat(room) ? room : null;
    if (docked !== next) undock();
    // Room banners are drawn for a full page; shrink them to fit.
    root.style.setProperty('--sd-chat-intro', String(slot ? Math.min(1, Math.max(0.55, (slot.width - 34) / 460)).toFixed(3) : 1));
    if (window.app && app.curRoom && app.curRoom.id !== opts.room) previous = app.curRoom;
    if (!hosting || !slot) {
      if (head) head.hidden = true;
      if (note) note.hidden = true;
      if (grip) grip.hidden = true;
      if (strip) strip.hidden = true;
      if (backdrop) backdrop.hidden = true;
      return;
    }
    const joined = renderHead(open);
    head.hidden = opts.folded;
    renderNote(open, joined);
    if (!grip) grip = makeGrip();
    // Under a battle log the chat takes the log's width instead.
    grip.hidden = opts.folded || opts.fixed || arrangement === 'stack';
    for (const [name, value] of [['now', opts.width], ['min', opts.minWidth], ['max', widest()]]) grip.setAttribute('aria-value' + name, value);
    if (!strip) strip = makeStrip();
    strip.hidden = !opts.folded;
    if (opts.folded) strip.querySelector('.sd-chat-strip-dot').hidden = open || messages() <= seen;
    if (open || !opts.folded) seen = messages();
    root.style.setProperty('--sd-slot-x', slot.x + 'px');
    root.style.setProperty('--sd-slot-y', slot.y + 'px');
    root.style.setProperty('--sd-slot-w', slot.width + 'px');
    root.style.setProperty('--sd-slot-h', slot.height + 'px');
    if (next && docked !== next) {
      docked = next;
      docked.el.classList.add('sd-chat-docked');
      fit(docked);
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
    renderUsers();
    const name = (chat && chat.title) || roomName(opts.room);
    const label = strip.querySelector('.sd-chat-strip-label');
    if (label.textContent !== name) label.textContent = name;
    corner = { x: slot.x, y: slot.y };
  }

  function set(next) {
    // Main's copy of the width trails a drag by a moment.
    opts = dragging ? Object.assign({}, next, { width: opts.width }) : next;
    headKey = '';
    layout();
  }

  // The room docked while docking is on, and whether it has a tab as well.
  function room() {
    return live() && opts.mode !== 'reserve' ? opts.room : '';
  }

  const tab = () => tabs.has(opts.room) || onPage();
  // The launcher opened a room by its tab or a link to it.
  const opened = (id) => { tabs.add(id); };

  window.__sdChatDock = { set, room, tab, opened, closeTab, layout };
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
  MIN_WIDTH, MAX_WIDTH, MAX_SHARE, DEFAULT_WIDTH, DEFAULT_ROOM, BATTLE_MIN, FOLDED_WIDTH,
  validWidth, maxWidth, validRoom, validRect, chatMessage, dockOptions, chatDockScript, installChatDock,
};
