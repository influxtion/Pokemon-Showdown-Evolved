'use strict';

// Teambuilder Pokémon filters on the official client, in a disposable guest profile.
// No account or battle actions.
process.env.SHOWDOWN_DESKTOP_BACKGROUND = '1';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { app, BrowserWindow, session } = require('electron');
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'showdown-pokemon-filter-'));
app.setPath('userData', profile);
// Electron's capture intermittently fails with UnknownVizError; retry only that.
async function captureImage(contents) {
  for (let attempt = 0; ; attempt++) {
    try { return await contents.capturePage(); }
    catch (error) {
      if (!String(error).includes('UnknownVizError') || attempt >= 3) throw error;
      await new Promise(resolve => setTimeout(resolve, 500));
    }
  }
}
fs.writeFileSync(path.join(profile, 'settings.json'), JSON.stringify({
  theme: 'dark', homeLayout: 'classic', startPage: 'showdown', showdexPrompted: true,
}));
// Advertisement frames can take focus from the automated guest window.
app.whenReady().then(() => {
  session.fromPartition('persist:showdown').webRequest.onBeforeRequest({ urls: ['*://*/*'] }, (details, callback) => {
    callback({ cancel: details.resourceType === 'subFrame' });
  });
});
require('../app/main');
// The parts are independent: --part=behaviour, layout or formats runs one, and they can run side by side.
const only = (process.argv.find(arg => arg.startsWith('--part=')) || '').slice(7);
const part = name => !only || only === name;
const output = path.join(__dirname, '../out/pokemon-filter');
fs.mkdirSync(output, { recursive: true });
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(check, label, timeout = 15000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    try { const value = await check(); if (value) return value; } catch {}
    await pause(80);
  }
  throw new Error('Timed out: ' + label);
}
let client;
const clientErrors = [];
app.whenReady().then(async () => {
  const win = await until(() => BrowserWindow.getAllWindows()[0], 'window');
  const page = code => win.webContents.executeJavaScript(code);
  await until(() => !win.webContents.isLoading(), 'launcher');
  client = (await until(() => win.contentView.children[0], 'client')).webContents;
  win.show();
  win.focus();
  client.focus();
  client.on('console-message', details => { if (details.level === 'error' && details.message.startsWith('Uncaught')) clientErrors.push(details.message); });
  const js = async code => {
    try { return await client.executeJavaScript(code); }
    catch (error) { throw new Error(`Client script failed: ${code.slice(0, 300)}`, { cause: error }); }
  };
  await until(() => page('window.desktop.getSession().then(s => s.ready && s.shell && s.connected)'), 'connected shell', 60000);
  assert.equal(await js('app.user.get("named")'), false);
  await page('window.desktop.showdown("join", {room:"teambuilder"})');
  await until(() => js('!!app.rooms.teambuilder'), 'teambuilder');
  await js('window.tb = app.rooms.teambuilder; tb.newTop("team"); 0');
  await until(() => js('!!document.querySelector(".sd-te-picker input")'), 'workspace');
  await js('tb.changeFormat("gen9ou"); 0');
  await until(() => js('!!document.querySelector(".sd-pf-open:not([hidden])")'), 'filter controls');

  const R = '#room-teambuilder';
  const click = selector => js(`(() => { const n = document.querySelector(${JSON.stringify(`${R} ${selector}`)}); if (!n) throw new Error('missing'); n.click(); })(); 0`);
  // Buttons in a pane section, by section title and button text.
  const option = (title, text) => js(`(() => { const s = [...document.querySelectorAll('${R} .sd-pf-section')].find(n => n.querySelector('h3').textContent === ${JSON.stringify(title)}); const b = [...s.querySelectorAll('button')].find(n => n.textContent === ${JSON.stringify(text)}); b.click(); })(); 0`);
  const fill = (selector, value) => js(`(() => { const n = document.querySelector(${JSON.stringify(`${R} ${selector}`)}); n.focus(); n.value = ${JSON.stringify(value)}; n.dispatchEvent(new Event('input', {bubbles:true})); })(); 0`);
  const key = (selector, name, code) => js(`document.querySelector(${JSON.stringify(`${R} ${selector}`)}).dispatchEvent(new KeyboardEvent('keydown', {key:${JSON.stringify(name)}, keyCode:${code}, bubbles:true, cancelable:true})); 0`);
  const sortBy = value => js(`(() => { const n = document.querySelector('${R} .sd-pf-sort select'); n.value = ${JSON.stringify(value)}; n.dispatchEvent(new Event('change', {bubbles:true})); })(); 0`);
  // The client's own answer for each listed Pokémon, to check rows against the data.
  const listed = () => js(`tb.search.resultSet.filter(r => r[0] === 'pokemon').map(r => { const s = tb.search.engine.dex.species.get(r[1]); return { id: s.id, types: s.types, stats: s.baseStats, tier: tb.search.engine.typedSearch.getTier(s), abilities: Object.values(s.abilities), kg: s.weightkg, legal: !(r[1] in tb.search.engine.typedSearch.illegalReasons) }; })`);
  const learns = (id, move) => js(`tb.search.engine.typedSearch.canLearn(${JSON.stringify(id)}, ${JSON.stringify(move)})`);
  const chips = () => js(`[...document.querySelectorAll('${R} .sd-pf-chip')].map(n => n.textContent)`);
  const count = () => js(`document.querySelector('${R} .sd-pf-count').textContent`);
  const errorFree = async label => assert.equal(await js('window.__SD_POKEMON_FILTER_ERROR || ""'), '', label);
  const clearAll = () => click('.sd-pf-chips .sd-pf-clear');

  if (part('behaviour')) {
  const all = await listed();
  assert.ok(all.length > 300, 'full OU list');
  assert.equal(await count(), `${all.length.toLocaleString('en-US')} Pokémon`, 'count matches the list');
  assert.equal(await js(`document.querySelector('${R} .sd-pf-open').getAttribute('aria-expanded')`), 'false');

  // The pane replaces the editor column and the list stays beside it.
  await click('.sd-pf-open');
  await until(() => js(`!!document.querySelector('${R} .sd-pf-pane')`), 'pane');
  assert.equal(await js(`getComputedStyle(document.querySelector('${R} .teamchartbox.individual')).visibility`), 'hidden');
  assert.equal(await js(`document.querySelectorAll('${R} .sd-pf-section:first-child .sd-pf-type').length`), 18);

  // Types: include both, exclude one, any of two.
  await option('Type', 'Ground');
  let rows = await listed();
  assert.ok(rows.length && rows.every(r => r.types.includes('Ground') && r.legal), 'Ground only');
  await option('Type', 'Flying');
  rows = await listed();
  assert.ok(rows.length && rows.every(r => r.types.includes('Ground') && r.types.includes('Flying')), 'Ground and Flying');
  await option('Type', 'Any');
  assert.ok((await listed()).some(r => !r.types.includes('Ground')), 'any widens the list');
  await option('Type', 'Flying');
  rows = await listed();
  assert.ok(rows.length && rows.every(r => r.types.includes('Ground') && !r.types.includes('Flying')), 'Flying excluded');
  assert.deepEqual(await chips(), ['Ground', 'Not Flying']);
  assert.equal(await js(`document.querySelector('${R} .sd-pf-badge').textContent`), '2');
  await click('.sd-pf-chip[data-filter="types:Flying"]');
  assert.deepEqual(await chips(), ['Ground']);
  await option('Type', 'All');

  // Moves by name with the keyboard, then by job; alias "sr" finds Stealth Rock.
  await fill('.sd-pf-search input[aria-label="Add a move"]', 'sr');
  assert.equal(await js(`document.querySelector('${R} #sd-pf-moves-list li').textContent`), 'Stealth Rock');
  await key('.sd-pf-search input[aria-label="Add a move"]', 'Enter', 13);
  await option('Moves', 'Hazard removal');
  rows = await listed();
  assert.ok(rows.some(r => r.id === 'greattusk'), 'Great Tusk sets rocks and spins');
  for (const row of rows) assert.ok(row.types.includes('Ground') && await learns(row.id, 'stealthrock'), `${row.id} learns Stealth Rock`);
  assert.deepEqual(await chips(), ['Ground', 'Stealth Rock', 'Hazard removal']);
  await fill('.sd-pf-search input[aria-label="Add a move"]', 'zzzz');
  assert.match(await js(`document.querySelector('${R} #sd-pf-moves-list').textContent`), /No move by that name/);
  await fill('.sd-pf-search input[aria-label="Add a move"]', '');

  // Stat ranges and sorting agree with the data.
  await clearAll();
  assert.deepEqual(await chips(), []);
  await fill('.sd-pf-stat[data-stat=spe] input[data-edge=min]', '100');
  await fill('.sd-pf-stat[data-stat=atk] input[data-edge=min]', '110');
  await sortBy('spe');
  rows = await listed();
  assert.ok(rows.length > 5 && rows.every(r => r.stats.spe >= 100 && r.stats.atk >= 110), 'fast attackers');
  assert.ok(rows.every((r, i) => !i || rows[i - 1].stats.spe >= r.stats.spe), 'fastest first');
  assert.equal(await js(`document.querySelector('${R} .sortcol[data-sort=spe]').classList.contains('cur')`), true, 'column header follows the menu');
  await click('.sd-pf-direction');
  rows = await listed();
  assert.ok(rows.every((r, i) => !i || rows[i - 1].stats.spe <= r.stats.spe), 'slowest first');
  // The list's own headers drive the same sort.
  await click('.sortcol[data-sort=atk]');
  await until(() => js(`document.querySelector('${R} .sd-pf-sort select').value === 'atk'`), 'menu follows the column header');
  rows = await listed();
  assert.ok(rows.every((r, i) => !i || rows[i - 1].stats.atk >= r.stats.atk), 'header sort');
  await sortBy('weight');
  rows = await listed();
  assert.ok(rows.every((r, i) => !i || rows[i - 1].kg >= r.kg), 'heaviest first');
  assert.equal(await js(`document.querySelector('${R} .result a .numcol').textContent`), String(rows[0].kg), 'first column shows the sort value');
  await sortBy('');

  // Defensive matchup, tier, category and ability.
  await clearAll();
  await option('Defensive matchup', 'Dragon');
  await option('Defensive matchup', 'Ground');
  await option('Tier', 'OU');
  rows = await listed();
  assert.ok(rows.some(r => r.id === 'corviknight') === all.some(r => r.id === 'corviknight' && r.tier === 'OU'), 'Corviknight resists both');
  assert.ok(rows.length && rows.every(r => r.tier === 'OU' && (r.types.includes('Steel') || r.types.includes('Fairy'))), 'tier and matchup');
  await clearAll();
  await fill('.sd-pf-search input[aria-label="Add an ability"]', 'regen');
  await key('.sd-pf-search input[aria-label="Add an ability"]', 'Enter', 13);
  await option('Category', 'Fully evolved');
  rows = await listed();
  assert.ok(rows.some(r => r.id === 'toxapex') && rows.every(r => r.abilities.includes('Regenerator')), 'Regenerator');
  assert.deepEqual(await chips(), ['Regenerator', 'Fully evolved']);
  await errorFree('pane filters');

  // Typing a name searches inside the filters; filters typed there undo with Backspace.
  await fill('.sd-te-picker-search input', 'toxapex');
  assert.deepEqual((await listed()).map(r => r.id), ['toxapex']);
  await fill('.sd-te-picker-search input', 'garchomp');
  assert.equal((await listed()).length, 0, 'a Pokémon outside the filters stays hidden');
  await fill('.sd-te-picker-search input', 'watertype');
  await key('.sd-te-picker-search input', 'Enter', 13);
  await until(async () => (await chips()).includes('Water'), 'typed type joins the filters');
  assert.equal(await js('tb.search.engine.filters'), null, 'one set of filters');
  rows = await listed();
  assert.ok(rows.length && rows.every(r => r.types.includes('Water') && r.abilities.includes('Regenerator')));
  await key('.sd-te-picker-search input', 'Backspace', 8);
  await until(async () => !(await chips()).includes('Water'), 'Backspace undoes the typed filter');
  await key('.sd-te-picker-search input', 'Backspace', 8);
  assert.deepEqual(await chips(), ['Regenerator', 'Fully evolved'], 'Backspace leaves pane filters');

  // A client redraw keeps the pane, its filters and the field in use.
  await fill('.sd-pf-stat[data-stat=hp] input[data-edge=min]', '50');
  await js('tb.update(); tb.updateChart(true); 0');
  await until(() => js(`!!document.querySelector('${R} .sd-pf-pane') && document.activeElement?.dataset.edge === 'min'`), 'pane and focus survive a redraw');
  assert.deepEqual(await chips(), ['Regenerator', 'Fully evolved', 'HP 50+']);
  await errorFree('redraw');

  // Choosing a Pokémon returns to the editor and moves on to its item.
  await sortBy('physbulk');
  const pick = await js(`document.querySelector('${R} .result a[data-entry^="pokemon|"]').dataset.entry.slice(8)`);
  await click('.result a[data-entry^="pokemon|"]');
  await until(() => js(`tb.curSet.species === ${JSON.stringify(pick)} && tb.curChartName === 'item'`), 'chosen, then item');
  await until(() => js(`!document.querySelector('${R} .sd-pf-pane') && getComputedStyle(document.querySelector('${R} .teamchartbox.individual')).visibility === 'visible'`), 'editor is back');
  assert.equal(await js(`document.querySelector('${R} .sd-pf-open').hidden && document.querySelector('${R} .sd-pf-chips').hidden`), true, 'no filter controls for items');
  // The next slot keeps the team's filters, visibly.
  await click('.sd-te-slot:nth-of-type(2)');
  await until(async () => (await chips()).length === 3 && js(`!document.querySelector('${R} .sd-pf-chips').hidden`), 'filters kept for the next slot');
  rows = await listed();
  assert.ok(rows.length && rows.every(r => r.abilities.includes('Regenerator')));
  await clearAll();
  await sortBy('');
  assert.equal((await listed()).length, all.length, 'clearing restores the full list');

  // Sorting by type or ability still lists types and abilities, and picking one filters.
  await click('.sortcol[data-sort=type]');
  await until(() => js(`!!document.querySelector('${R} .result a[data-entry^="type|"]')`), 'type list');
  await click('.result a[data-entry="type|Steel"]');
  await until(async () => (await chips()).includes('Steel'), 'type from the list');
  assert.ok((await listed()).every(r => r.types.includes('Steel')));
  await clearAll();

  }

  if (part('layout')) {
  // Layout: no overlap or sideways overflow, both themes and three sizes.
  await click('.sd-pf-open');
  await until(() => js(`!!document.querySelector('${R} .sd-pf-pane')`), 'pane again');
  await option('Type', 'Water');
  await option('Type', 'Fire');
  await option('Type', 'Fire');
  await option('Moves', 'Pivoting');
  await fill('.sd-pf-stat[data-stat=spe] input[data-edge=min]', '60');
  await sortBy('spe');
  for (const theme of ['light', 'dark']) {
    await page(`window.desktop.setTheme(${JSON.stringify(theme)})`);
    for (const [width, height] of [[1600, 900], [1366, 768], [1024, 640]]) {
      win.setSize(width, height);
      await pause(400);
      await captureImage(client);
      await pause(250);
      const layout = await js(`(() => {
        const rect = s => { const n = document.querySelector('${R} ' + s), r = n.getBoundingClientRect(); return { x: r.x, y: r.y, right: r.right, bottom: r.bottom, scroll: n.scrollWidth, client: n.clientWidth, height: r.height }; };
        const body = document.querySelector('${R} .sd-pf-body').getBoundingClientRect();
        const clipped = [...document.querySelectorAll('${R} .sd-pf-pane button, ${R} .sd-pf-pane input, ${R} .sd-te-picker-head button, ${R} .sd-te-picker-head select')]
          .filter(n => n.offsetParent && (n.scrollWidth > n.clientWidth + 1 && n.tagName === 'BUTTON' || n.getBoundingClientRect().right > (n.closest('.sd-pf-pane') || n.closest('.sd-te-picker-head')).getBoundingClientRect().right + 1)).map(n => n.textContent || n.ariaLabel);
        return { viewport: innerWidth, roster: rect('.sd-te-roster'), pane: rect('.sd-pf-pane'), body: rect('.sd-pf-body'), picker: rect('.sd-te-picker'), head: rect('.sd-te-picker-head'), results: rect('.teambuilder-results'), root: rect(''), clipped };
      })()`.replace("rect('')", `(() => { const n = document.querySelector('${R}'); return { scroll: n.scrollWidth, client: n.clientWidth }; })()`));
      fs.writeFileSync(path.join(output, `layout-${width}-${theme}.json`), JSON.stringify(layout, null, 2));
      fs.writeFileSync(path.join(output, `filters-${width}-${theme}.png`), (await captureImage(client)).toPNG());
      assert.ok(layout.roster.right <= layout.pane.x + 1 && layout.pane.right <= layout.picker.x + 1, 'columns do not overlap');
      assert.ok(layout.picker.right <= layout.viewport + 1 && layout.root.scroll <= layout.root.client + 1, 'fits the window');
      assert.ok(layout.body.scroll <= layout.body.client + 1 && layout.head.scroll <= layout.head.client + 1, 'no sideways scrolling in the controls');
      assert.deepEqual(layout.clipped, [], 'no clipped labels');
      assert.ok(layout.results.height > 150, 'results keep room');
      await js(`document.querySelector('${R} .sd-pf-body').scrollTop = 420; 0`);
      await pause(150);
      fs.writeFileSync(path.join(output, `filters-lower-${width}-${theme}.png`), (await captureImage(client)).toPNG());
      await js(`document.querySelector('${R} .sd-pf-body').scrollTop = 0; 0`);
    }
  }
  // Escape closes the pane and returns focus to its button; filters stay.
  await key('.sd-pf-pane .sd-pf-type', 'Escape', 27);
  await until(() => js(`!document.querySelector('${R} .sd-pf-pane')`), 'Escape closes');
  assert.equal(await js('document.activeElement.className'), 'sd-pf-open');
  for (const [width, theme] of [[1366, 'light'], [1024, 'dark']]) {
    await page(`window.desktop.setTheme(${JSON.stringify(theme)})`);
    win.setSize(width, width === 1024 ? 640 : 768);
    await pause(400);
    await captureImage(client);
    await pause(250);
    fs.writeFileSync(path.join(output, `closed-${width}-${theme}.png`), (await captureImage(client)).toPNG());
  }

  }

  // Other formats offer what they have.
  if (part('formats'))
  for (const [format, expected] of [
    ['gen1ou', { types: 15, ability: false, spd: false }], ['gen5ou', { types: 17, ability: true, spd: true }],
    ['gen9nationaldex', { types: 18, ability: true, spd: true }], ['gen9doublesou', { types: 18, ability: true, spd: true }],
    ['gen7letsgoou', { types: 18, ability: false, spd: true }], ['gen9vgc2026regi', null],
  ]) {
    if (!await js(`!!(window.BattleFormats && BattleFormats[${JSON.stringify(format)}])`)) { console.log(`Skipped ${format}: not a current format`); continue; }
    await js(`if (tb.curTeam) { tb.back(); if (tb.curTeam) tb.back(); } tb.newTop('team'); tb.changeFormat(${JSON.stringify(format)}); 0`);
    await until(() => js(`!!document.querySelector('${R} .sd-pf-open:not([hidden])')`), `${format} controls`);
    await click('.sd-pf-open');
    await until(() => js(`!!document.querySelector('${R} .sd-pf-pane')`), `${format} pane`);
    assert.deepEqual(await chips(), [], 'filters belong to one team');
    const found = await js(`({ types: document.querySelectorAll('${R} .sd-pf-section:first-child .sd-pf-type').length, ability: !!document.querySelector('${R} [aria-label="Add an ability"]'), spd: !!document.querySelector('${R} .sd-pf-stat[data-stat=spd]'), tiers: [...document.querySelectorAll('${R} .sd-pf-section')].filter(n => n.querySelector('h3').textContent === 'Tier').flatMap(n => [...n.querySelectorAll('button')].map(b => b.textContent)) })`);
    console.log(format, JSON.stringify(found), await count());
    if (expected) assert.deepEqual({ types: found.types, ability: found.ability, spd: found.spd }, expected, format);
    await option('Type', 'Water');
    await option('Defensive matchup', 'Ice');
    const rows = await listed();
    assert.ok(rows.length && rows.every(r => r.types.includes('Water')), `${format} filter`);
    await errorFree(format);
    if (format === 'gen9nationaldex') {
      // The slowest case: every job at once, with no learnset looked up yet, over the largest list.
      const ms = await js(`(() => { const jobs = [...document.querySelectorAll('${R} .sd-pf-section [title^="Learns any of"]')]; const start = performance.now(); jobs.forEach(n => n.click()); return (performance.now() - start) / jobs.length; })()`);
      console.log(`National Dex, ${Math.round(ms)} ms per job filter`);
      assert.ok(ms < 250, `filtering stays quick (${Math.round(ms)} ms)`);
      await errorFree('every job');
    }
    await click('.sd-pf-done');
  }
  assert.equal(await js('app.user.get("named")'), false);
  assert.deepEqual(clientErrors, [], 'no uncaught client errors');
  console.log(only ? `PASS Pokémon filters (${only})` : 'PASS Pokémon filters: types, moves, jobs, abilities, stats, tiers, matchups, categories, sorting, typed search, redraw, selection, both themes at three sizes, older and other formats. Screenshots:', output);
  win.destroy(); app.exit(0);
}).catch(async error => {
  console.error(error);
  console.error(clientErrors);
  if (client && !client.isDestroyed()) {
    try {
      console.error(await client.executeJavaScript('({error:window.__SD_POKEMON_FILTER_ERROR,chart:tb.curChartName,type:tb.curChartType,active:document.activeElement?.outerHTML.slice(0,300),chips:[...document.querySelectorAll(".sd-pf-chip")].map(n=>n.textContent)})'));
      fs.writeFileSync(path.join(output, `failure${only}.png`), (await captureImage(client)).toPNG());
    } catch {}
  }
  app.exit(1);
});
