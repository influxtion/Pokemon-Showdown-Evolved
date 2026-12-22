'use strict';

// The chat column on the right of every launcher page (app/chat-dock.js). The page makes room for
// it and main lays the Showdown client's chat over it, so the chat never covers the page.
// Loaded in <head>: the column is reserved before the first paint, at the width the last page used,
// and corrected once settings arrive. The width is kept per session: the app always starts with
// the column folded (app/main.js), so a new launch starts from the folded strip.
window.ChatDock = (() => {
  const root = document.documentElement;
  const KEY = 'chatDock.width';
  const DEFAULT_WIDTH = 320;
  const FOLDED_WIDTH = 40; // app/chat-dock.js
  // The widest the column may be here, as in app/chat-dock.js.
  const maxWidth = () => Math.max(280, Math.min(640, Math.floor(innerWidth * 0.4)));
  let latest = null;
  let width = FOLDED_WIDTH;
  try {
    const saved = sessionStorage.getItem(KEY);
    if (saved !== null && /^(0|[1-9]\d{0,3})$/.test(saved)) width = Number(saved);
  } catch {}
  let column = null;
  let frame = 0;

  function setWidth(next) {
    if (next === width && root.style.getPropertyValue('--chat-dock-w')) return;
    width = next;
    root.style.setProperty('--chat-dock-w', `${width}px`);
    root.classList.toggle('chat-docked', width > 0);
    root.classList.toggle('chat-folded', width === FOLDED_WIDTH);
    try { sessionStorage.setItem(KEY, String(width)); } catch {}
    schedule();
    // Views that span the column (play.js, practice-battle.js) measure again.
    document.dispatchEvent(new CustomEvent('chat-dock-change'));
  }

  // Settings as getSettings returns them.
  function apply(settings) {
    if (!settings || typeof settings !== 'object') return;
    latest = settings;
    const open = Math.min(maxWidth(), Number.isInteger(settings.chatDockWidth) ? settings.chatDockWidth : DEFAULT_WIDTH);
    setWidth(settings.chatDock === false ? 0 : settings.chatDockFolded === true ? FOLDED_WIDTH : open);
  }

  const box = (rect) => ({ x: rect.left, y: rect.top, width: rect.width, height: rect.height });

  // A view's area widened to the right edge of the chat column, for views that host the chat
  // themselves (the Showdown page and a practice battle). Unchanged while docking is off. The
  // column is the last track of .main, so it ends where .main does.
  function extend(rect) {
    const main = document.querySelector('.app > .main');
    if (!width || !main) return rect;
    const x = rect.x ?? rect.left;
    const y = rect.y ?? rect.top;
    return { x, y, width: Math.max(rect.width, main.getBoundingClientRect().right - x), height: rect.height };
  }

  function sync() {
    frame = 0;
    if (!window.desktop || typeof window.desktop.dockChat !== 'function') return;
    const content = document.querySelector('.main > .content');
    // A modal dialog is centred on the whole window, under the client view; the chat steps aside.
    const modal = Boolean(document.querySelector('dialog:modal'));
    if (!width || !column || !content || modal) {
      window.desktop.dockChat(null);
      return;
    }
    const dock = column.getBoundingClientRect();
    if (dock.width <= 0 || dock.height <= 0) {
      window.desktop.dockChat(null);
      return;
    }
    window.desktop.dockChat({ dock: box(dock), area: extend(box(content.getBoundingClientRect())) });
  }

  function schedule() {
    if (!frame) frame = requestAnimationFrame(sync);
  }

  setWidth(width);
  document.addEventListener('DOMContentLoaded', () => {
    const main = document.querySelector('.app > .main');
    if (!main) return;
    column = document.createElement('aside');
    column.className = 'chat-dock';
    column.setAttribute('aria-label', 'Chat');
    const note = document.createElement('span');
    note.className = 'chat-dock-note';
    note.textContent = 'Connecting to chat…';
    column.append(note);
    main.append(column);
    new ResizeObserver(schedule).observe(column);
    new MutationObserver(schedule).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['open'] });
    addEventListener('resize', () => { apply(latest); schedule(); });
    schedule();
    window.desktop?.getSettings?.().then((result) => { if (result?.ok) apply(result.settings); }).catch(() => {});
    window.desktop?.onChatDockChange?.(apply);
  });

  return { apply, extend, sync: schedule };
})();
