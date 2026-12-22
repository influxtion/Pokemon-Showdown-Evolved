'use strict';

// Optional live guest check of the chat column: its room opens as a tab from Community, returns to
// the column, and the column resizes by dragging. Joins public rooms only; it never sends chat.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { app, BrowserWindow, dialog, shell } = require('electron');

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'chat-dock-live-'));
const shots = path.join(__dirname, '..', 'out', 'chat-dock');
const theme = process.argv.includes('--light') ? 'light' : 'dark';
app.setPath('userData', profile);
fs.mkdirSync(shots, { recursive: true });
fs.writeFileSync(path.join(profile, 'settings.json'), JSON.stringify({
  theme, startPage: 'home', confirmOnClose: false, showdexPrompted: true, homeLayout: 'classic',
}));
require('../app/main');

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(check, label, timeout = 20000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    try { const value = await check(); if (value) return value; } catch {}
    await pause(80);
  }
  throw new Error(`Timed out: ${label}`);
}

app.whenReady().then(async () => {
  shell.openExternal = async () => { throw new Error('Unexpected external browser launch'); };
  dialog.showMessageBox = async () => { throw new Error('Unexpected dialog'); };
  const win = await until(() => BrowserWindow.getAllWindows()[0], 'window');
  win.setContentSize(1366, 768);
  const renderer = win.webContents;
  const view = await until(() => win.contentView.children[0], 'client view');
  const client = view.webContents;
  client.debugger.attach('1.3');
  const js = (code) => client.executeJavaScript(code);
  const page = (code) => renderer.executeJavaScript(code);
  const visits = [];
  renderer.on('did-navigate', (_event, url) => visits.push(url.split('/').pop()));
  const tabs = () => page(`[...document.querySelectorAll('[data-nav="rooms"] [data-tab-id]')].map((n) => n.getAttribute('data-tab-id') + (n.getAttribute('aria-current') ? '*' : ''))`);
  const beside = (id) => js(`Boolean(app.rooms[${JSON.stringify(id)}]?.el.classList.contains('sd-chat-docked'))`);
  const shot = async (name) => {
    await pause(500);
    fs.writeFileSync(path.join(shots, `${name}-${theme}-page.png`), (await renderer.capturePage()).toPNG());
    fs.writeFileSync(path.join(shots, `${name}-${theme}-client.png`), (await client.capturePage()).toPNG());
    fs.writeFileSync(path.join(shots, `${name}-${theme}.json`), JSON.stringify(view.getBounds()));
  };
  const drag = async (by) => {
    const at = await js("(() => { const r = document.querySelector('.sd-chat-grip').getBoundingClientRect(); return { x: Math.round(r.left + 2), y: Math.round(r.top + r.height / 2) }; })()");
    // The view moves under the pointer on launcher pages, as it does for a real mouse. The protocol
    // delivers input to a background window, which sendInputEvent does not.
    const from = view.getBounds().x + at.x;
    const send = (type, moved) => client.debugger.sendCommand('Input.dispatchMouseEvent', { type, clickCount: 1,
      button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, x: from + moved - view.getBounds().x, y: at.y });
    await send('mousePressed', 0);
    for (let step = 1; step <= 8; step++) { await send('mouseMoved', Math.round(by * step / 8)); await pause(40); }
    await send('mouseReleased', by);
    await pause(400);
  };
  // Background test windows stop producing frames, and so handling input, unless captures ask for them.
  let capturing = false;
  setInterval(async () => {
    if (capturing) return;
    capturing = true;
    // The launcher page places the client from a ResizeObserver, which also waits for a frame.
    try { await Promise.all([client.capturePage(), renderer.capturePage()]); } catch {} finally { capturing = false; }
  }, 60);
  const width = () => js("Math.round(document.querySelector('.sd-chat-head').getBoundingClientRect().width)");
  const saved = () => page('window.desktop.getSettings().then((r) => r.settings.chatDockWidth)');

  await until(() => beside('lobby'), 'Lobby in the column', 40000);
  assert.deepEqual((await tabs()).filter((id) => id.startsWith('lobby')), [], 'no tab until it is opened as one');
  await js("document.querySelector('.sd-chat-strip').click(); 0");
  await until(async () => view.getBounds().width === 320, 'column opened');

  // Resizing on a launcher page: the page, the view and the saved width all follow.
  await drag(-120);
  assert.equal(view.getBounds().width, 440);
  assert.equal(await saved(), 440);
  await drag(-600);
  assert.equal(await width(), Math.floor(win.getContentSize()[0] * 0.4), 'stops at 40% of the window');
  await drag(900);
  assert.equal(await width(), 280, 'stops at the narrowest');
  await drag(-80);
  assert.equal(await page("document.querySelector('.chat-dock').getBoundingClientRect().width"), 360);
  await until(() => js("app.rooms.lobby.el.querySelectorAll('.chat-log .chat').length > 0"), 'chat arrives');
  await shot('home');

  await js("document.querySelector('.sd-chat-fold').click(); 0");
  await until(async () => view.getBounds().width === 40, 'column folded');
  await shot('folded');
  await js("document.querySelector('.sd-chat-strip').click(); 0");
  await until(async () => view.getBounds().width === 360, 'column opened again');

  // Community's room list opens the docked room as a page that stays put.
  await page("document.querySelector('[data-nav=community]').click(); 0");
  await until(() => page("location.pathname.endsWith('play.html')"), 'Showdown page');
  await until(() => js("document.documentElement.classList.contains('sd-menu-community') && document.documentElement.classList.contains('sd-chat-side')"), 'Community');
  await shot('community');
  await js("document.querySelector('.rightmenu button[value=rooms]').click(); 0");
  await until(() => js("Boolean([...document.querySelectorAll('.ps-room a[href=\"/lobby\"]')].find((a) => a.offsetHeight))"), 'room list');
  visits.length = 0;
  await js(`window.__focus = []; { const f = app.focusRoom; app.focusRoom = function (id) { __focus.push(id); return f.apply(this, arguments); }; app.focusRoom.sdChatDock = true; }
    [...document.querySelectorAll('.ps-room a[href="/lobby"]')].find((a) => a.offsetHeight).click(); 0`);
  await until(async () => (await tabs()).includes('lobby*'), 'Lobby is the open tab', 5000);
  await pause(4000);
  assert.deepEqual([await tabs().then((all) => all.includes('lobby*')), await js('app.curRoom.id'), await beside('lobby')], [true, 'lobby', false]);
  assert.deepEqual([await js('__focus'), visits], [['lobby'], []], 'opened once, with no bouncing');
  assert.equal(await page("document.getElementById('room-title').textContent"), 'Lobby');
  await shot('lobby-tab');

  // Another room beside it, joined from the column.
  await js("(() => { const s = document.querySelector('.sd-chat-pick'); s.value = 'help'; s.dispatchEvent(new Event('change')); })()");
  await until(() => beside('help'), 'Help beside Lobby', 10000);
  assert.equal(await js('app.curRoom.id'), 'lobby');
  await page('window.showdownNav.pollNow().then(() => 0)');
  assert.deepEqual((await tabs()).filter((id) => /^(lobby|help)/.test(id)), ['lobby*'], 'Help is only in the column');
  await until(() => js("app.rooms.help.el.querySelectorAll('.message-log > *').length > 0"), 'Help arrives');
  await drag(-100);
  assert.equal(await width(), 460, 'resizes beside a room too');
  assert.equal(await saved(), 460);
  await shot('two-rooms');

  // Messages and the message box, with a stand-in name and lines received only by this page.
  await js(`app.user.set({ named: true, name: 'Tester', userid: 'tester' });
    for (const id of ['lobby', 'help']) {
      const lines = ['+Rosa|anyone testing rain in OU this week?', ' Hilbert|yeah, Pelipper + Barraskewda still feels great', ' Hilbert|just watch out for Rillaboom',
        '@Cynthia|Tournament signups open in 10 minutes. Post your teams in the thread if you want a quick review first.', ' Barry|can I get a check on my lead matchup?',
        ' Tester|sure, send the paste', ' Barry|/me sends the paste', ' Dawn|**gg** that was the closest endgame I have had all month', ' Tester|replay?', ' Dawn|saving it now'];
      app.rooms[id].receive(lines.map((line, i) => '|c:|' + (1800000000 + i * 60) + '|' + line).join('\\n'));
    } 0`);
  const line = await js(`(() => {
    const log = app.rooms.help.el.querySelector('.message-log');
    const all = [...log.querySelectorAll('.chat')];
    const last = all[all.length - 1];
    const box = app.rooms.help.el.querySelector('.chat-log-add textarea:not([aria-hidden])');
    return { time: last.querySelector('.sd-time')?.textContent, right: Math.round(last.getBoundingClientRect().right - last.querySelector('.sd-time').getBoundingClientRect().right),
      bar: getComputedStyle(last.querySelector('strong'), '::before').width, prompt: box.placeholder,
      box: Math.round(box.getBoundingClientRect().bottom - app.rooms.help.el.getBoundingClientRect().bottom),
      wide: [...log.children].filter((n) => n.scrollWidth > n.clientWidth + 1).map((n) => n.className),
      saved: JSON.stringify(Dex.prefs('timestamps') || null) };
  })()`);
  assert.match(line.time, /^\d\d:\d\d$/);
  assert.deepEqual({ ...line, time: '' }, { time: '', right: 12, bar: '3px', prompt: 'Message Help', box: 0, wide: [], saved: 'null' });
  await shot('messages');

  // The header's count opens and closes the user list over the chat.
  const list = () => js("(() => { const n = app.rooms.help.el.querySelector('.userlist'); return n.getClientRects().length ? n.className : ''; })()");
  assert.equal(await list(), '');
  assert.match(await js("document.querySelector('.sd-chat-users').textContent"), /^[\d,.]+$/);
  await js("document.querySelector('.sd-chat-users').click(); 0");
  assert.match(await list(), /userlist-maximized/);
  await shot('users');
  await js("document.querySelector('.sd-chat-users').click(); 0");
  assert.equal(await list(), '');

  // Its tab opens from the column, and closing the tab leaves it in the column.
  await js("document.querySelector('.sd-chat-open').click(); 0");
  await until(async () => (await tabs()).includes('help*'), 'Help opened as a tab');
  await page("document.querySelector('[data-tab-id=help] .nav-close').click(); 0");
  await until(() => beside('help'), 'Help back in the column');
  await until(async () => !(await tabs()).some((id) => id.startsWith('help')), 'Help tab closed');
  assert.equal(await js('app.curRoom.id'), 'lobby');
  await page("location.href = 'index.html'; 0");
  await until(() => page("location.pathname.endsWith('index.html')"), 'Home');
  await until(async () => (await beside('help')) && view.getBounds().width === 460, 'width kept across pages');
  await js("document.querySelector('.sd-chat-open').click(); 0");
  await until(async () => (await page("location.pathname.endsWith('play.html')")) && (await tabs()).includes('help*'), 'a launcher page opens it too');

  // At the smallest window the column gives way and the page keeps its room.
  win.setContentSize(1024, 640);
  await until(async () => (await width()) === 409, 'narrowed with the window');
  await shot('small');
  console.log('Chat dock live check passed.');
  app.exit(0);
}).catch((error) => { console.error(error); app.exit(1); });
