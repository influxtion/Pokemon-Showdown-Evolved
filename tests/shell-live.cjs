'use strict';

// Optional live guest check that the official client still has what the launcher shell
// relies on. Run before a release. It spectates only: it never searches, challenges or logs in.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { app, BrowserWindow, dialog, shell } = require('electron');

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'shell-live-guest-'));
app.setPath('userData', profile);
fs.writeFileSync(path.join(profile, 'settings.json'), JSON.stringify({
  theme: 'dark', startPage: 'showdown', confirmOnClose: false, showdexEnabled: false,
}));
require('../app/main');

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(check, label, timeout = 60000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    try {
      const value = await check();
      if (value) return value;
    } catch {}
    await pause(250);
  }
  throw new Error(`Timed out: ${label}`);
}

app.whenReady().then(async () => {
  shell.openExternal = async () => { throw new Error('Unexpected external browser launch'); };
  dialog.showMessageBox = async () => { throw new Error('Unexpected confirmation in isolated guest session'); };
  const win = await until(() => BrowserWindow.getAllWindows()[0], 'launcher window', 30000);
  const renderer = win.webContents;
  await until(() => !renderer.isLoading() && renderer.getURL().endsWith('/play.html'), 'Showdown start page', 30000);
  const view = await until(() => win.contentView.children[0], 'Showdown view', 30000);
  const client = view.webContents;
  const js = (code) => client.executeJavaScript(code);
  const page = (code) => renderer.executeJavaScript(code);
  const session = () => page('window.desktop.getSession()');
  const rail = () => page(`[...document.querySelectorAll('[data-nav="rooms"] .nav-room')].map((n) => ({
    title: n.querySelector('.nav-room-title').textContent, current: n.getAttribute('aria-current') === 'page',
    live: n.classList.contains('nav-item--live') }))`);
  const clickRow = (title, selector) => page(`(() => {
    const row = [...document.querySelectorAll('[data-nav="rooms"] .nav-room')]
      .find((n) => n.querySelector('.nav-room-title').textContent === ${JSON.stringify(title)});
    if (!row || !row.querySelector(${JSON.stringify(selector)})) return false;
    row.querySelector(${JSON.stringify(selector)}).click();
    return true;
  })()`);
  const headerShown = () => js("getComputedStyle(document.getElementById('header')).display !== 'none'");
  const roomTop = () => js('Math.round(app.curRoom.el.getBoundingClientRect().top)');

  // What the bridge calls must still exist in the official client.
  const state = await until(async () => { const s = await session(); return s.ready && s.shell ? s : null; }, 'launcher shell active', 90000);
  assert.equal(state.named, false, 'isolated guest session');
  const globals = await js(`({
    app: ['updateLayout', 'focusRoom', 'leaveRoom', 'joinRoom', 'addPopup', 'closePopup'].filter((name) => typeof app[name] !== 'function'),
    popups: [typeof SoundsPopup, typeof OptionsPopup, typeof LoginPopup],
    header: Boolean(document.getElementById('header')),
    menu: Boolean(app.rooms[''] && typeof app.rooms[''].search === 'function'),
  })`);
  assert.deepEqual(globals, { app: [], popups: ['function', 'function', 'function'], header: true, menu: true });
  assert.equal(await js('app.singlePanelMode'), true);
  assert.equal(await headerShown(), false, 'client header hidden while the launcher drives rooms');
  assert.equal(await roomTop(), 0, 'room fills the view');
  assert.equal(await js("Dex.prefs('onepanel') ? 1 : 0"), 0, 'saved layout preference untouched');

  // The main menu is split across the Battle and Community tabs by these client selectors.
  const shown = (selector) => js(`(() => { const n = document.querySelector(${JSON.stringify(selector)}); return Boolean(n && n.getClientRects().length); })()`);
  const menuView = async () => ({
    form: await shown('.mainmenu .battleform'), ladder: await shown('.mainmenu button[value="ladder"]'),
    watch: await shown('.mainmenu button[value="battles"]'), teambuilder: await shown('.mainmenu button[value="teambuilder"]'),
    finduser: await shown('.mainmenu button[name="finduser"]'), friends: await shown('.mainmenu button[value="/friends"]'),
    resources: await shown('.mainmenu button[value="resources"]'), chat: await shown('.rightmenu button[value="rooms"]'),
  });
  assert.equal(await page("window.desktop.showdown('show-menu', { tab: 'community' })"), true);
  await page('window.showdownNav.pollNow(); 0');
  await until(() => page("!!document.querySelector('[data-tab-id=community]')"), 'Community tab retained');
  assert.equal((await session()).menuTab, 'community');
  assert.deepEqual(await menuView(), { form: false, ladder: false, watch: false, teambuilder: false, finduser: true, friends: true, resources: true, chat: true });
  assert.equal(await page("window.desktop.showdown('show-menu', { tab: 'battle' })"), true);
  assert.equal((await session()).menuTab, 'battle');
  assert.deepEqual(await menuView(), { form: true, ladder: true, watch: true, teambuilder: false, finduser: false, friends: false, resources: false, chat: false });
  assert.equal(await js("document.querySelector('.mainmenu button[name=format]').offsetParent.className"), 'mainmenuwrapper', 'team picker still finds the main menu');

  // Rooms appear in the rail and can be switched and closed from it. Lobby is the chat dock's
  // room (on by default): it stays beside every page and has no tab, so Help plays the chat room.
  await until(() => js("Boolean(app.rooms.lobby && app.rooms.lobby.el.classList.contains('sd-chat-docked'))"), 'Lobby docked', 30000);
  assert.equal(await page("window.desktop.showdown('join', { room: 'help' })"), true);
  assert.equal(await page("window.desktop.showdown('join', { room: 'battles' })"), true);
  const href = await until(() => js(`(() => { const a = document.querySelector('a.blocklink[href^="/battle-"]'); return a ? a.getAttribute('href') : null; })()`), 'a public battle to spectate', 30000);
  const battleId = href.slice(1);
  assert.equal(await page(`window.desktop.showdown('join', { room: ${JSON.stringify(battleId)} })`), true);
  await until(async () => (await rail()).some((row) => row.live && row.current), 'spectated battle current in the rail', 30000);
  // The tab exists before the server has delivered the battle's initial state.
  const battle = await until(async () => {
    const room = (await session()).rooms.find((entry) => entry.id === battleId);
    return room?.formatId && Number.isInteger(room.turn) ? room : null;
  }, 'battle format and turn arrive', 30000);
  assert.equal(battle.kind, 'battle');
  assert.ok(battle.formatId && Number.isInteger(battle.turn), 'battle format and turn readable');
  // The chat dock's room (on by default) stays beside the current room; it is not a second page.
  assert.equal(await js(`(() => {
    const docked = window.__sdChatDock ? window.__sdChatDock.room() : '';
    return Object.keys(app.rooms).filter((id) => id !== docked && app.rooms[id].el && app.rooms[id].el.getClientRects().length).length;
  })()`), 1, 'one room at a time');
  assert.equal(await roomTop(), 0);

  assert.equal((await rail()).some((row) => row.title === 'Lobby'), false, 'the docked room has no tab');
  await until(async () => (await rail()).some((row) => row.title === 'Help'), 'Help tab', 30000);
  assert.equal(await clickRow('Help', '.nav-room-main'), true);
  await until(async () => (await js('app.curRoom.id')) === 'help', 'rail click focuses Help');
  await until(async () => (await page("document.getElementById('room-title').textContent")) === 'Help', 'top bar names Help');

  // Popups that used to hang off the hidden user bar.
  for (const action of ['sounds', 'options']) {
    assert.equal(await page(`window.desktop.showdown(${JSON.stringify(action)}, {})`), true);
    assert.equal(await js('app.popups.length'), 1, `${action} popup opened`);
    await js('app.closePopup(); 0');
  }

  // Fail safe: if a room control disappears, the client's own header returns, and the
  // launcher takes over again once the control does.
  await js('window.__sdLeave = app.leaveRoom; app.leaveRoom = undefined; 0');
  await until(async () => (await session()).shell === false, 'shell withdrawn');
  assert.equal(await headerShown(), true, 'client header restored when the bridge cannot drive rooms');
  assert.ok(await roomTop() > 0, 'room sits below the restored header');
  await js('app.leaveRoom = window.__sdLeave; delete window.__sdLeave; 0');
  await until(async () => (await session()).shell === true, 'shell restored');
  assert.equal(await headerShown(), false);

  // Active closes choose the right neighbor without painting the client's fallback menu.
  await js(`window.__sdCloseFrames = []; window.__sdWatchClose = true;
    requestAnimationFrame(function watch() {
      window.__sdCloseFrames.push(app.curRoom.id);
      if (window.__sdWatchClose) requestAnimationFrame(watch);
    }); 0`);
  // Transparent background test windows may stop producing frames until capture requests one.
  let capturing = false;
  const frameTimer = setInterval(async () => {
    if (capturing) return;
    capturing = true;
    try { await client.capturePage(); } catch {} finally { capturing = false; }
  }, 100);
  try {
    await until(() => js('window.__sdCloseFrames.length > 1'), 'paint observer running', 10000);
    for (const [title, next] of [['Help', 'battles'], ['Battles', battleId]]) {
      assert.equal(await clickRow(title, '.nav-close'), true);
      await until(async () => !(await rail()).some((row) => row.title === title), `${title} closed`);
      assert.equal(await js('app.curRoom.id'), next, 'right neighbor selected');
    }
    await pause(1200);
  } finally {
    clearInterval(frameTimer);
  }
  const frames = await js('window.__sdWatchClose = false; window.__sdCloseFrames');
  assert.ok(frames.length > 1);
  assert.equal(frames.includes(''), false, 'client never paints the fallback main menu');
  assert.match(renderer.getURL(), /play\.html$/, 'late polls do not navigate Home');
  // A live battle's displayed title can change while the preceding checks run.
  assert.equal(await page(`(() => {
    const buttons = document.querySelectorAll('[data-nav="rooms"] .nav-room .nav-close');
    if (buttons.length !== 1) return false;
    buttons[0].click(); return true;
  })()`), true);
  await until(async () => (await session()).menuTab === 'community' && (await session()).current === '', 'last room selects Community on its left');
  assert.match(renderer.getURL(), /play\.html$/);
  await until(() => page("document.querySelector('[data-tab-id=community]')?.getAttribute('aria-current') === 'page'"), 'Community close transition settled');
  await page("document.querySelector('[data-tab-id=community] .nav-close').click(); 0");
  await until(() => page("location.pathname.endsWith('index.html')"), 'Home after the last closable tab closes');
  assert.deepEqual(await js("Object.keys(app.rooms).filter((id) => id && id !== 'rooms' && id !== 'lobby')"), [], 'only the docked Lobby stays joined');
  assert.equal(await js('app.popups.length'), 0);

  // Team text import/export and local persistence in this disposable guest profile.
  assert.equal(await page("window.desktop.showdown('join', { room: 'teambuilder' })"), true);
  await until(() => js("Boolean(app.rooms.teambuilder && app.curRoom.id === 'teambuilder')"), 'Teambuilder');
  const teamText = 'Pikachu\nAbility: Static\nLevel: 50\n- Thunderbolt\n- Quick Attack\n';
  const imported = await js(`(() => {
    const sets = Storage.importTeam(${JSON.stringify(teamText)});
    const packed = Storage.packTeam(sets);
    const exported = Storage.exportTeam(Storage.unpackTeam(packed));
    Storage.teams.push({ name: 'Security regression fixture', format: 'gen9ou', team: packed, folder: '' });
    Storage.saveTeams();
    return { species: sets[0].species, exported };
  })()`);
  assert.equal(imported.species, 'Pikachu');
  assert.match(imported.exported, /Thunderbolt/);
  await client.reload();
  await until(() => js("Boolean(window.Storage && Storage.teams?.some(t => t.name === 'Security regression fixture'))"), 'team survives reload');
  assert.match(await js("Storage.exportTeam(Storage.unpackTeam(Storage.teams.find(t => t.name === 'Security regression fixture').team))"), /Quick Attack/);

  console.log('PASS launcher shell live guest check: client hooks present, header hidden, one room, rail focus/close, popups, fail-safe header restore, team text import/export and persistence');
  app.exit(0);
}).catch((error) => { console.error(error); app.exit(1); });
