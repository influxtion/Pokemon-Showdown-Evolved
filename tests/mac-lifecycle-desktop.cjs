'use strict';

// Production close/quit events on the macOS branch; native Mac acceptance is separate.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { app, BrowserWindow, dialog, session } = require('electron');
const { LocalEngine } = require('../app/practice-engines');
const { ShowdownBridge } = require('../app/showdown');
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'evolved-mac-lifecycle-'));
app.setPath('userData', profile);
process.env.SHOWDOWN_DESKTOP_BACKGROUND = '1';
fs.writeFileSync(path.join(profile, 'settings.json'), JSON.stringify({ confirmOnClose: false, homeLayout: 'classic', showdexPrompted: true }));
const engines = [];
const originalStatus = LocalEngine.prototype.status;
LocalEngine.prototype.status = function() { if (!engines.includes(this)) engines.push(this); return originalStatus.call(this); };
let activeBattle = false;
ShowdownBridge.prototype.session = async () => ({ ready: true, connected: true, me: 'Tester',
  rooms: activeBattle ? [{ id: 'battle-gen9ou-1', battle: true, ended: false, players: ['Tester', 'Other'] }] : [],
  search: { pending: false, formats: [] }, messages: [] });
const dialogs = [];
let response = async () => 1;
dialog.showMessageBox = async (_win, options) => { dialogs.push(options); return { response: await response(options) }; };
let quits = 0;
app.on('will-quit', event => { event.preventDefault(); quits++; });
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(check) { for (let i = 0; i < 150; i++) { if (await check()) return; await pause(50); } throw new Error('Lifecycle timed out'); }
async function window() {
  await until(() => BrowserWindow.getAllWindows().length === 1);
  const win = BrowserWindow.getAllWindows()[0];
  await until(() => !win.webContents.isLoading());
  return win;
}
async function reopen() { await pause(100); app.emit('activate'); return window(); }
async function markDirty(win) {
  await win.loadFile(path.join(__dirname, '../renderer/replays.html'));
  await pause(100);
  await win.webContents.executeJavaScript('window.desktop.setReplayNoteDirty(true); void 0');
  await pause(100);
}
app.whenReady().then(async () => {
  for (const s of [session.defaultSession, session.fromPartition('persist:showdown')]) {
    s.webRequest.onBeforeRequest((details, reply) => reply({ cancel: /^https?:/.test(details.url) }));
  }
  Object.defineProperty(process, 'platform', { value: 'darwin' });
  require('../app/main');
  let win = await window();
  await markDirty(win);
  let releaseDialog;
  response = () => new Promise(resolve => { releaseDialog = resolve; });
  app.quit();
  await until(() => releaseDialog);
  const count = dialogs.length;
  app.quit();
  await pause(100);
  assert.equal(dialogs.length, count, 'repeated Quit shares the existing confirmation');
  releaseDialog(0);
  await pause(150);
  assert.equal(win.isDestroyed(), false, 'declining Quit keeps the editor');
  assert.equal(quits, 0);

  // Accepting discard must not erase dirty state if a later download guard declines.
  await win.webContents.executeJavaScript('window.desktop.getPractice()');
  const engine = engines.find(value => value.name === 'Foul Play');
  engine.installing = new Promise(() => {});
  engine.cancel = () => { engine.installing = null; };
  response = options => options.title === 'Unsaved replay note' ? 1 : 0;
  win.close();
  await until(() => dialogs.at(-1).message === 'A bot is still downloading.');
  await pause(150);
  assert.equal(win.isDestroyed(), false);
  engine.installing = null;
  response = async () => 1;
  const beforeClose = dialogs.length;
  win.close();
  await until(() => win.isDestroyed());
  assert.equal(dialogs[beforeClose].title, 'Unsaved replay note');
  assert.equal(quits, 0, 'a cancelled Quit must not leak into a later ordinary window close');
  win = await reopen();
  assert.equal(await win.webContents.executeJavaScript("sessionStorage.getItem('replayNote.editorDraft')"), null);
  const cleanCount = dialogs.length;
  win.close();
  await until(() => win.isDestroyed());
  assert.equal(dialogs.length, cleanCount, 'discarded editor state cannot survive recreation');
  assert.equal(quits, 0);

  // Online battle protection still gates Quit; accepted Quit must reach will-quit.
  win = await reopen();
  await win.webContents.executeJavaScript("window.desktop.setSetting('confirmOnClose', true)");
  activeBattle = true;
  response = async () => 0;
  const beforeBattle = dialogs.length;
  app.quit();
  await until(() => dialogs.length > beforeBattle);
  await pause(150);
  assert.equal(win.isDestroyed(), false);
  assert.match(dialogs.at(-1).detail, /battle or search is in progress/);
  response = async () => 1;
  app.quit();
  await until(() => quits === 1);
  assert.equal(win.isDestroyed(), true);

  // With no asynchronous dialog, the initial cancelled close still must unwind.
  win = await reopen();
  activeBattle = false;
  await win.webContents.executeJavaScript("window.desktop.setSetting('confirmOnClose', false)");
  const beforeCleanQuit = dialogs.length;
  app.quit();
  await until(() => quits === 2);
  assert.equal(win.isDestroyed(), true);
  assert.equal(dialogs.length, beforeCleanQuit);
  console.log('PASS macOS lifecycle branch: repeated/cancelled/clean Quit, dirty/download/battle guards, discard/reopen, approved Quit.');
  app.exit(0);
}).catch(error => { console.error(error); app.exit(1); });
