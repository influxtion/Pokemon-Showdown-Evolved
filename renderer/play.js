'use strict';

// Keeps the native client view aligned with .client-view as the window or banner changes. The
// view also spans the chat column; the client puts the docked chat room there (app/chat-dock.js).
const area = document.querySelector('.client-view');

function syncClient() {
  const r = area.getBoundingClientRect();
  const box = { x: r.left, y: r.top, width: r.width, height: r.height };
  window.desktop.showClient(window.ChatDock ? window.ChatDock.extend(box) : box);
}

new ResizeObserver(syncClient).observe(area);
window.addEventListener('resize', syncClient);
document.addEventListener('chat-dock-change', syncClient);

const connectionBanner = document.getElementById('connection-banner');
const connectionMessage = document.getElementById('connection-message');
const connectionRetry = document.getElementById('connection-retry');
const roomTitle = document.getElementById('room-title');
const roomFormat = document.getElementById('room-format');
const roomStatus = document.getElementById('room-status');
const saveNote = document.getElementById('save-note');
const resultBar = document.getElementById('result-bar');
const resultMessage = document.getElementById('result-message');
const resultAgain = document.getElementById('result-again');
let resultRoom = '';
let resultFormat = '';

// Top bar names the room the client is showing.
function renderRoom(session) {
  const rooms = session.rooms || [];
  const current = typeof session.current === 'string' ? session.current : '';
  window.HomeAppearance.setPlainBackground(!session.ready || current === 'teambuilder' || current === 'evolved-profile');
  const room = rooms.find((r) => r.id === current);
  const me = session.me || '';
  let title = 'Showdown';
  let format = '';
  let status = '';
  const pm = session.menuTab === 'pm' && (session.messages || []).find((m) => m.userid === session.pmOpen);
  if (session.ready && current === '' && pm) {
    title = pm.name;
    status = 'Private message';
  } else if (session.ready && current === '') {
    title = session.menuTab === 'community' ? 'Community' : 'Battle';
  } else if (current === 'rooms') {
    title = 'Rooms';
  } else if (room && room.battle) {
    title = window.showdownNav ? window.showdownNav.matchup(room, me) : room.title;
    format = room.formatId || '';
    status = room.ended ? 'Finished' : Number.isInteger(room.turn) ? `Turn ${room.turn}` : '';
  } else if (room && /^view-friends(-|$)/.test(room.id)) {
    // The server titles each page "[Friends] Sent" and so on: one place, its page beside it.
    title = 'Friends';
    status = String(room.title || '').replace(/^\[Friends(?: List)?\]\s*/, '');
    // "Page" is the client's title until the server's page (and its title) arrives.
    if (status === 'Page') status = '';
  } else if (room) {
    title = room.title;
  }
  roomTitle.textContent = title;
  roomFormat.textContent = format;
  roomFormat.hidden = !format;
  roomStatus.textContent = status;
  roomStatus.hidden = !status;
  saveNote.hidden = !(room && room.battle);

  const own = room && room.battle && room.ended && me && (room.players || []).includes(me);
  resultBar.hidden = !own;
  if (own) {
    resultRoom = room.id;
    resultFormat = room.formatId || '';
    resultMessage.textContent = `Battle finished · ${title}`;
    resultAgain.hidden = !resultFormat;
  }
}

document.addEventListener('showdown-session', (event) => {
  const session = event.detail;
  renderRoom(session);
  if (!session.ready) {
    connectionMessage.textContent = 'Connecting to Showdown…';
    connectionRetry.hidden = true;
    connectionBanner.hidden = false;
    return;
  }
  if (!session.connected) {
    connectionMessage.textContent = 'Connection to Showdown lost. Reconnecting…';
    connectionRetry.hidden = false;
    connectionBanner.hidden = false;
    return;
  }
  connectionRetry.hidden = true;
  connectionBanner.hidden = true;
});

connectionRetry.addEventListener('click', () => window.desktop.reloadClient());

document.querySelectorAll('[data-action="sounds"], [data-action="options"]').forEach((button) => {
  button.addEventListener('click', () => window.desktop.showdown(button.dataset.action, {}));
});

document.getElementById('result-close').addEventListener('click', () => {
  if (window.showdownNav) window.showdownNav.closeRoom(resultRoom);
});

// Only ever runs from this explicit click. The team is the one Home remembered for the format.
resultAgain.addEventListener('click', async () => {
  if (!resultFormat) return;
  let team = null;
  try {
    const raw = localStorage.getItem(`hub.team.${resultFormat}`);
    const saved = raw === null || raw === '' ? NaN : Number(raw);
    if (Number.isInteger(saved) && saved >= 0) team = saved;
  } catch {}
  resultAgain.disabled = true;
  let result;
  try {
    result = await window.desktop.showdown('search', { format: resultFormat, team });
  } catch {
    result = false;
  }
  resultAgain.disabled = false;
  if (result === true) location.href = 'index.html';
});
