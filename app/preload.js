'use strict';

// Launcher pages only. The Showdown client view never gets a preload.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktop', {
  getUpdates: () => ipcRenderer.invoke('updates:status'),
  checkUpdates: () => ipcRenderer.invoke('updates:check'),
  restartForUpdate: () => ipcRenderer.invoke('updates:restart'),
  openReleases: () => ipcRenderer.invoke('updates:releases'),
  onUpdateChange: handler => { ipcRenderer.on('updates:changed', (_event, state) => handler(state)); },
  showClient: (bounds) => ipcRenderer.send('client:show', bounds),
  hideClient: () => ipcRenderer.send('client:hide'),
  // This page's chat column and the area beside it (renderer/chat-dock.js).
  dockChat: (value) => ipcRenderer.send('chat:dock', value),
  // The chat column was folded, opened or resized; settings as getSettings returns them.
  onChatDockChange: (handler) => { ipcRenderer.on('chat:changed', (_event, settings) => handler(settings)); },
  reloadClient: () => ipcRenderer.invoke('client:reload'),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  getDailyChallenge: () => ipcRenderer.invoke('daily:status'),
  startDailyChallenge: () => ipcRenderer.invoke('daily:start'),
  getPractice: () => ipcRenderer.invoke('practice:status'),
  startPractice: (preset) => ipcRenderer.invoke('practice:start', preset),
  getPracticeTeams: (format) => ipcRenderer.invoke('practice:teams', format),
  checkPracticeTeam: (format, team) => ipcRenderer.invoke('practice:check-team', { format, team }),
  stopPractice: (confirmed) => ipcRenderer.invoke('practice:stop', confirmed === true),
  forfeitPractice: () => ipcRenderer.invoke('practice:forfeit'),
  showPractice: (bounds) => ipcRenderer.invoke('practice:show', bounds),
  nextPracticeBattle: () => ipcRenderer.invoke('practice:next'),
  installMetamon: () => ipcRenderer.invoke('practice:install-metamon'),
  cancelMetamonInstall: () => ipcRenderer.invoke('practice:cancel-metamon-install'),
  removeMetamon: () => ipcRenderer.invoke('practice:remove-metamon'),
  installLocalPractice: () => ipcRenderer.invoke('practice:install-local'),
  usePracticeLocal: () => ipcRenderer.invoke('practice:use-local'),
  cancelLocalPracticeInstall: () => ipcRenderer.invoke('practice:cancel-install'),
  removeLocalPractice: () => ipcRenderer.invoke('practice:remove-local'),
  // Team lab: the page's only channel to Teambuilder teams and the analysis worker.
  teamLab: {
    teams: () => ipcRenderer.invoke('teamlab:teams'),
    team: (team) => ipcRenderer.invoke('teamlab:team', team),
    analyze: (value) => ipcRenderer.invoke('teamlab:analyze', value),
    speed: (value) => ipcRenderer.invoke('teamlab:speed', value),
    damage: (value) => ipcRenderer.invoke('teamlab:damage', value),
    custom: (value) => ipcRenderer.invoke('teamlab:custom', value),
    dex: (format) => ipcRenderer.invoke('teamlab:dex', format),
    save: (value) => ipcRenderer.invoke('teamlab:save', value),
  },
  installShowdex: () => ipcRenderer.invoke('showdex:install'),
  getShowdex: () => ipcRenderer.invoke('showdex:status'),
  setSetting: (key, value) => ipcRenderer.invoke('settings:set', key, value),
  openLogs: () => ipcRenderer.invoke('settings:open-logs'),
  signOutShowdown: () => ipcRenderer.invoke('settings:sign-out'),
  resetLauncher: () => ipcRenderer.invoke('settings:reset'),
  getTheme: () => ipcRenderer.invoke('settings:get-theme'),
  setTheme: (theme) => ipcRenderer.invoke('settings:set-theme', theme),
  getSession: () => ipcRenderer.invoke('showdown:session'),
  getShowdown: () => ipcRenderer.invoke('showdown:snapshot'),
  showdown: (action, args = {}) => ipcRenderer.invoke('showdown:action', action, args),
  getReplayNotes: () => ipcRenderer.invoke('replays:list'),
  showReplayReview: (bounds) => ipcRenderer.invoke('review:show', bounds),
  getReplayReviewStatus: () => ipcRenderer.invoke('review:status'),
  reloadReplayReview: () => ipcRenderer.invoke('review:reload'),
  exportReplayNotes: () => ipcRenderer.invoke('replays:export'),
  chooseReplayImport: () => ipcRenderer.invoke('replays:choose-import'),
  commitReplayImport: (token, choices) => ipcRenderer.invoke('replays:commit-import', token, choices),
  cancelReplayImport: (token) => ipcRenderer.invoke('replays:cancel-import', token),
  getReplayImportStatus: () => ipcRenderer.invoke('replays:import-status'),
  undoReplayImport: () => ipcRenderer.invoke('replays:undo-import'),
  saveReplayNote: (note) => ipcRenderer.invoke('replays:save', note),
  deleteReplayNote: (id) => ipcRenderer.invoke('replays:delete', id),
  openReplayNote: (id) => ipcRenderer.invoke('replays:open', id),
  getReplayDraft: () => ipcRenderer.invoke('replays:draft'),
  confirmDiscardReplayNote: () => ipcRenderer.invoke('replays:confirm-discard'),
  setReplayNoteDirty: (dirty) => ipcRenderer.send('replays:dirty', dirty),
  // Tab strip shortcuts (Ctrl+Tab, Ctrl+W, Ctrl+1–9), caught in the main process wherever
  // the focus is. See app/shortcuts.js for the shapes.
  onTabShortcut: (handler) => {
    ipcRenderer.on('nav:shortcut', (_event, shortcut) => handler(shortcut));
  },
  // The client opened or switched rooms; no data, just a cue to read the session now.
  onClientChange: (handler) => {
    ipcRenderer.on('client:changed', () => handler());
  },
});
