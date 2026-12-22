'use strict';

// Chat rooms, with client-chat.css: message times on by default and the message box's prompt.
// Changes no saved Showdown preference; a player's own Timestamps choice, off included, wins.
// Also keeps Showdown's options menu to what applies in this app.

/* eslint-disable no-undef -- runs in the Showdown client */
function installChatRooms() {
  if (window.__sdChatRooms || typeof ChatRoom !== 'function') return Boolean(window.__sdChatRooms);
  window.__sdChatRooms = true;
  const chosen = () => {
    const saved = Dex.prefs('timestamps');
    return typeof saved === 'string' ? saved : saved && saved.lobby;
  };
  const launcher = () => document.documentElement.classList.contains('sd-launcher-shell');

  // Only messages rendered from here on; the server's history arrives after the client loads.
  const stamp = ChatRoom.getTimestamp;
  if (typeof stamp === 'function') {
    ChatRoom.getTimestamp = function (section, time) {
      const own = stamp.apply(this, arguments);
      if (own || section === 'pms') return own;
      if (chosen() === 'off') return '';
      const date = time && !isNaN(time) ? new Date(time * 1000) : new Date();
      const two = (n) => String(n).padStart(2, '0');
      return '<small class="sd-time">' + two(date.getHours()) + ':' + two(date.getMinutes()) + '</small> ';
    };
  }

  // The client's prompt lists the rooms the arrow keys open; the launcher has tabs for that.
  for (const name of ['focusText', 'blurText']) {
    const original = ChatRoom.prototype[name];
    if (typeof original !== 'function') continue;
    ChatRoom.prototype[name] = function () {
      if (!launcher()) return original.apply(this, arguments);
      if (this.$chatbox) this.$chatbox.attr('placeholder', 'Message ' + (this.title || this.id));
    };
  }
  const update = ChatRoom.prototype.updateUser;
  if (typeof update === 'function') {
    ChatRoom.prototype.updateUser = function () {
      const result = update.apply(this, arguments);
      if (launcher() && !this.battle) this.blurText();
      return result;
    };
  }

  // The options menu (the Profile page builds on it too): show the times' real default, and leave out
  // the other client, which the launcher can't drive, and the look and layout that Settings owns.
  const options = window.OptionsPopup && OptionsPopup.prototype;
  if (options && typeof options.update === 'function') {
    const render = options.update;
    options.update = function () {
      const result = render.apply(this, arguments);
      if (!launcher() || !this.el) return result;
      const times = this.el.querySelector('select[name="timestamps-lobby"]');
      if (times && !chosen()) times.value = 'minutes';
      for (const node of this.el.querySelectorAll('a[href$="/newclient"], [name="defaultclient"], [name="theme"], [name="onepanel"], [name="background"]')) {
        const line = node.closest('p, label') && (node.closest('p') || node.closest('label'));
        if (!line) continue;
        // The invitation is a line of its own above the other client's link.
        const above = line.previousElementSibling;
        if (node.matches('a') && above && above.tagName === 'P' && !above.querySelector('button, input, select')) above.remove();
        line.remove();
      }
      for (const rule of this.el.querySelectorAll('hr + hr')) rule.remove();
      return result;
    };
  }
  return true;
}
/* eslint-enable no-undef */

const chatRoomsScript = () => `(${installChatRooms.toString()})()`;

module.exports = { chatRoomsScript, installChatRooms };
