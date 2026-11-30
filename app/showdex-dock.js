'use strict';

// Runs in the client, alongside the pinned Showdex build. Keep its React roots and battle
// subscriptions intact; only arrange the existing calculator and battle chrome.
//
// The battle's right-hand column shows either the battle log (with chat) or the calculator, never
// both, so the field and the controls keep their full size. Two tabs above that column switch
// between them. The last choice applies to every battle in this view.
function installShowdexDock() {
  if (window.__sdShowdexDock) return true;
  const root = document.documentElement;
  root.classList.add('sd-showdex-dock');
  const entries = new Map();
  const practice = root.hasAttribute('data-practice-state');
  const seeded = new WeakSet();
  // Matches showdex-theme.css: the tabs are TAB_HEIGHT tall with TAB_GAP under them, and the log
  // is pushed down by their sum.
  const TAB_HEIGHT = 32;
  const TAB_GAP = 8;
  let preferred = 'calc';
  const enabled = () => practice || root.classList.contains('sd-launcher-shell');
  const panelId = (id) => 'view-calcdex-' + id.replace(/[^a-z0-9]/g, '');
  const shown = (node) => Boolean(node && node.offsetHeight && getComputedStyle(node).display !== 'none');

  function clear(entry) {
    entry.room.el.classList.remove('sd-calcdex-tabbed', 'sd-calcdex-shown');
    entry.calc.classList.remove('sd-calcdex-docked', 'sd-calcdex-parked');
    entry.tabs.remove();
  }

  // The view a battle shows. The native overlay keeps its own open state, so it decides there.
  function viewOf(entry) {
    if (entry.overlay) return entry.overlay.style.display !== 'none' ? 'calc' : 'log';
    return preferred;
  }

  function choose(entry, view) {
    preferred = view;
    if (entry.overlay && viewOf(entry) !== view && typeof entry.room.toggleCalcdexOverlay === 'function') {
      entry.room.toggleCalcdexOverlay();
    }
    scan();
  }

  function makeTabs(entry) {
    const tabs = document.createElement('div');
    tabs.className = 'sd-battle-tabs';
    tabs.setAttribute('role', 'tablist');
    tabs.setAttribute('aria-label', 'Right column');
    for (const [view, label, title] of [
      ['log', 'Battle log', 'Show the battle log and chat'],
      ['calc', 'Showdex', 'Show the Showdex damage calculator'],
    ]) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'sd-battle-tab';
      button.setAttribute('role', 'tab');
      button.dataset.view = view;
      button.textContent = label;
      button.title = title;
      button.addEventListener('click', (event) => {
        event.stopPropagation();
        choose(entry, view);
      });
      tabs.append(button);
    }
    return tabs;
  }

  function openPanel(id) {
    if (!enabled() || !window.app) return false;
    const room = Object.values(app.rooms).find((r) => r.battle && panelId(r.id) === id);
    if (!room || !app.rooms[id]) return false;
    preferred = 'calc';
    app.focusRoom(room.id);
    scan();
    return true;
  }

  // Lays the tabs over the top of the log's column and, when the calculator shows, puts it over
  // the rest of that column. Measured from the log, so every client layout is covered.
  function place(entry, view) {
    const { room, calc, tabs } = entry;
    const log = room.el.querySelector(':scope > .battle-log');
    if (!shown(log)) {
      tabs.hidden = true;
      return;
    }
    tabs.style.setProperty('--sd-tabs-top', (log.offsetTop - TAB_HEIGHT - TAB_GAP) + 'px');
    tabs.style.setProperty('--sd-tabs-left', log.offsetLeft + 'px');
    tabs.style.setProperty('--sd-tabs-width', log.offsetWidth + 'px');
    if (view !== 'calc') return;
    const add = room.el.querySelector(':scope > .battle-log-add');
    const top = log.getBoundingClientRect();
    const bottom = (shown(add) ? add : log).getBoundingClientRect().bottom;
    calc.style.setProperty('--sd-dock-top', top.top + 'px');
    calc.style.setProperty('--sd-dock-left', top.left + 'px');
    calc.style.setProperty('--sd-dock-width', top.width + 'px');
    calc.style.setProperty('--sd-dock-height', Math.max(0, bottom - top.top) + 'px');
  }

  function scan() {
    if (!window.app?.rooms) return;
    if (practice) {
      if (!app.singlePanelMode) { app.singlePanelMode = true; app.updateLayout(); }
      if (!app.focusRoomRight.sdPracticeDock) {
        const original = app.focusRoomRight;
        const focusRight = function (id, ...args) {
          if (openPanel(id)) return true;
          // Hellodex/Honkdex must not replace the only visible practice battle.
          if (app.curRoom?.battle) return false;
          return original.call(this, id, ...args);
        };
        focusRight.sdPracticeDock = true;
        app.focusRoomRight = focusRight;
      }
      // The battle may arrive before optional Showdex finishes booting. An empty receive
      // lets its normal hook initialize from the existing battle, without replaying turns.
      if (window.__SHOWDOWN_DESKTOP_SHOWDEX?.state === 'loaded') {
        for (const room of Object.values(app.rooms)) {
          if (!room.battle || seeded.has(room)) continue;
          seeded.add(room);
          if (!room.battle.calcdexInit) app.receive('>' + room.id + '\n');
        }
      }
    }
    for (const [id, entry] of entries) {
      if (!app.rooms[id] || !entry.room.el.isConnected || !entry.calc.isConnected) {
        clear(entry);
        entries.delete(id);
      }
    }
    for (const room of Object.values(app.rooms)) {
      if (!room.battle || !room.el) continue;
      const panel = app.rooms[panelId(room.id)];
      const overlay = room.el.querySelector('[class*="Calcdex-module-overlayContainer--"]');
      const calc = panel?.el || overlay;
      if (!calc) continue;
      let entry = entries.get(room.id);
      if (!entry) {
        entry = { room, calc, overlay };
        entry.tabs = makeTabs(entry);
        entries.set(room.id, entry);
        room.el.append(entry.tabs);
      }
      const active = enabled() && app.curRoom === room;
      const view = viewOf(entry);
      const docked = active && view === 'calc';
      entry.tabs.hidden = !active;
      for (const tab of entry.tabs.children) {
        const selected = tab.dataset.view === view;
        tab.setAttribute('aria-selected', String(selected));
        tab.tabIndex = selected ? 0 : -1;
      }
      room.el.classList.toggle('sd-calcdex-tabbed', active);
      room.el.classList.toggle('sd-calcdex-shown', docked);
      calc.classList.toggle('sd-calcdex-docked', docked);
      // Panel rooms are otherwise hidden by Showdown's single-room mode. Do not leave an
      // invisible side room focused when switching back to the battle.
      if (panel) calc.classList.toggle('sd-calcdex-parked', enabled() && !docked && app.curRoom !== panel);
      // The native overlay disables chat because it covers it. Here chat shows only while the
      // calculator is hidden, so keep the input and the spectator Join chat button usable.
      if (overlay) {
        for (const node of room.el.querySelectorAll('.battle-log, .battle-log-add')) node.style.opacity = '';
        for (const node of room.el.querySelectorAll('.battle-log-add textarea, .battle-log-add button')) node.disabled = false;
      }
      if (active) place(entry, view);
    }
  }
  window.__sdShowdexDock = { openPanel, scan };
  addEventListener('resize', scan);
  setInterval(scan, 200);
  scan();
  return true;
}

module.exports = { installShowdexDock };
