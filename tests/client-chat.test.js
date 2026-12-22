'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { chatRoomsScript } = require('../app/client-chat');

function page(timestamps, shell = true, extra = {}) {
  function ChatRoom() {}
  ChatRoom.getTimestamp = (section) => ((section === 'pms' ? timestamps?.pms : timestamps?.lobby) === 'minutes' ? '<small>[own] </small>' : '');
  ChatRoom.prototype = { focusText() { this.$chatbox.attr('placeholder', 'arrows'); }, blurText() { this.$chatbox.attr('placeholder', ''); }, updateUser() {} };
  const context = { ...extra, ChatRoom, Dex: { prefs: () => timestamps }, document: { documentElement: { classList: { contains: () => shell } } } };
  context.window = context;
  vm.createContext(context);
  assert.equal(vm.runInContext(chatRoomsScript(), context), true);
  return context;
}

test('times show by default, and the player\'s own choice wins', () => {
  const time = new Date(2026, 0, 2, 9, 5).getTime() / 1000;
  assert.equal(page(undefined).ChatRoom.getTimestamp('chat', time), '<small class="sd-time">09:05</small> ');
  assert.equal(page({}).ChatRoom.getTimestamp('pms', time), '', 'messages between players are left alone');
  assert.equal(page({ lobby: 'minutes' }).ChatRoom.getTimestamp('chat', time), '<small>[own] </small>');
  assert.equal(page({ lobby: 'off' }).ChatRoom.getTimestamp('chat', time), '');
  assert.equal(page('off').ChatRoom.getTimestamp('chat', time), '');
});

test('the message box names its room, only inside the launcher, and installs once', () => {
  const prompt = (context) => {
    let text = null;
    const room = Object.assign(Object.create(context.ChatRoom.prototype), { title: 'Help', $chatbox: { attr(_name, value) { text = value; } } });
    room.focusText();
    return text;
  };
  const context = page(undefined);
  const installed = context.ChatRoom.getTimestamp;
  assert.equal(vm.runInContext(chatRoomsScript(), context), true);
  assert.equal(context.ChatRoom.getTimestamp, installed);
  assert.equal(prompt(context), 'Message Help');
  assert.equal(prompt(page(undefined, false)), 'arrows');
});

test('the options menu shows the times\' real default and drops what the launcher owns', () => {
  const { OptionsPopup } = (() => {
    const times = { value: 'off' };
    const line = (extra = {}) => ({ tagName: 'P', removed: false, remove() { this.removed = true; }, querySelector: () => null, ...extra });
    const invitation = line();
    const link = line({ previousElementSibling: invitation });
    const theme = line({ previousElementSibling: line() });
    const node = (owner, anchor) => ({ closest: () => owner, matches: (tag) => tag === 'a' && anchor });
    function Popup() { this.el = { querySelector: () => times, querySelectorAll: (q) => (q.startsWith('hr') ? [] : [node(link, true), node(theme, false)]) }; }
    Popup.prototype.update = () => 'done';
    return { OptionsPopup: Object.assign(Popup, { times, invitation, link, theme }) };
  })();
  page(undefined, true, { OptionsPopup });
  assert.equal(new OptionsPopup().update(), 'done');
  assert.equal(OptionsPopup.times.value, 'minutes');
  assert.deepEqual([OptionsPopup.invitation.removed, OptionsPopup.link.removed, OptionsPopup.theme.removed, OptionsPopup.theme.previousElementSibling.removed], [true, true, true, false]);
});
