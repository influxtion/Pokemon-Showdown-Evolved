'use strict';
// Team lab desktop suite: real analysis worker, simulated Teambuilder teams and a local copy of
// Showdown's gen9ou sets file. No network; nothing is saved to a real Teambuilder.
process.env.SHOWDOWN_DESKTOP_BACKGROUND = '1';
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const assert = require('node:assert/strict');
const { app, BrowserWindow, ipcMain, session } = require('electron');
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'showdown-teamlab-'));
app.setPath('userData', profile);
fs.writeFileSync(path.join(profile, 'settings.json'), JSON.stringify({ homeLayout: 'classic', theme: 'light', showdexPrompted: true }));
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(check, label, tries = 150) {
  for (let i = 0; i < tries; i++) { try { if (await check()) return; } catch {} await pause(80); }
  throw new Error('Timed out: ' + label);
}
const OU = fs.readFileSync(path.join(__dirname, 'fixtures/ou-team.txt'), 'utf8');
const SETS = fs.readFileSync(path.join(__dirname, 'fixtures/team-lab-gen9ou-sets.json'));
const THREE = OU.split(/\r?\n\r?\n/).slice(0, 3).join('\n\n') + '\n';

app.whenReady().then(async () => {
  session.fromPartition('persist:showdown').protocol.handle('https', () => new Response('<!doctype html><body>Isolated Team lab test</body>', { headers: { 'content-type': 'text/html' } }));
  const downloads = [];
  // The service downloads sets with net.fetch on the default session; serve the fixture.
  session.defaultSession.protocol.handle('https', request => {
    downloads.push(request.url);
    if (request.url === 'https://play.pokemonshowdown.com/data/sets/gen9ou.json') return new Response(SETS, { headers: { 'content-type': 'application/json' } });
    if (request.url.startsWith('https://play.pokemonshowdown.com/sprites/')) return new Response('', { status: 404 });
    return new Response('', { status: 404 });
  });
  require('../app/main');
  await until(() => BrowserWindow.getAllWindows().length, 'window');
  const win = BrowserWindow.getAllWindows()[0], renderer = win.webContents;
  const errors = [];
  const run = code => renderer.executeJavaScript(code).catch(error => { throw new Error(`${error.message}
  in: ${code.slice(0, 160)}
  console: ${errors.join(' | ')}`); });
  await until(() => !renderer.isLoading(), 'renderer');
  renderer.on('console-message', event => { if (event.level === 'error' && !/ERR_|Failed to load resource/.test(event.message)) errors.push(event.message); });

  const teams = [
    { index: 0, name: 'Balance', format: 'gen9ou', folder: '' },
    { index: 1, name: 'Trio', format: 'gen9ou', folder: '' },
    { index: 2, name: 'Old', format: 'gen2ou', folder: '' },
  ];
  const texts = { 0: OU, 1: THREE };
  const saved = [];
  ipcMain.removeHandler('showdown:session');
  ipcMain.handle('showdown:session', () => ({ ready: true, connected: true, me: 'Lab Tester', named: true, rooms: [], search: { pending: false, formats: [] }, popups: 0 }));
  ipcMain.removeHandler('showdown:snapshot');
  ipcMain.handle('showdown:snapshot', () => ({ ready: true, connected: true, user: { name: 'Lab Tester', userid: 'labtester', registered: true },
    formats: [{ id: 'gen9ou', name: '[Gen 9] OU' }, { id: 'gen9uu', name: '[Gen 9] UU' }, { id: 'gen9randombattle', name: '[Gen 9] Random Battle', presetTeam: true }],
    counts: {}, teams: [], news: [], rooms: [], ratings: {}, friends: { available: false, items: [] } }));
  ipcMain.removeHandler('teamlab:teams');
  ipcMain.handle('teamlab:teams', () => ({ ready: true, teams }));
  ipcMain.removeHandler('teamlab:team');
  ipcMain.handle('teamlab:team', (_event, t) => (texts[t.index] !== undefined && teams[t.index].name === t.name ? { ok: true, text: texts[t.index] } : { ok: false, error: 'gone' }));
  ipcMain.removeHandler('teamlab:save');
  ipcMain.handle('teamlab:save', (_event, value) => {
    saved.push(value);
    teams.push({ index: teams.length, name: value.name, format: value.format, folder: '' });
    texts[teams.length - 1] = value.text;
    return { ok: true, index: teams.length - 1 };
  });

  const load = async () => {
    await win.loadFile(path.join(__dirname, '../renderer/teamlab.html'));
    await run('window.HomeAppearance.ready.then(()=>true)');
  };
  const count = selector => run(`document.querySelectorAll(${JSON.stringify(selector)}).length`);
  const textOf = id => run(`document.getElementById(${JSON.stringify(id)}).textContent`);
  const tab = name => run(`document.getElementById('tab-${name}').click()`);

  await load();
  assert.equal(await run('document.querySelector(".rail a[aria-current=page]").getAttribute("href")'), 'teamlab.html', 'rail marks Team lab');
  await until(async () => await count('.lab-member') === 6, 'six members');
  assert.equal(await run('[...document.querySelectorAll("#lab-team-select option")].map(o=>o.textContent).join("|")'), 'Balance|Trio', 'unsupported generations are left out');
  assert.match(await textOf('lab-status'), /12 common Pokémon from Showdown's usage sets/);
  assert.match(await textOf('lab-members'), /Legal in \[Gen 9\] OU/);
  assert.match(await textOf('lab-members'), /Great Tusk/);
  assert.match(await textOf('lab-format'), /\[Gen 9\] OU/);
  assert.equal(await count('.lab-chart tbody tr'), 18, 'eighteen attacking types');
  assert.equal(await count('.lab-cover'), 18, 'coverage for every type');
  assert.equal(await count('.lab-role'), 9, 'singles roles');
  assert.match(await textOf('panel-overview'), /Hazard removal/);
  // Toxapex gets Ground 2x, Corviknight is immune to Ground.
  // Type badges fall back to text offline (sprites 404 here).
  await until(() => run(`document.querySelectorAll('.lab-chart tbody .lab-type-text').length===18`), 'type names');
  const ground = await run(`[...document.querySelectorAll('.lab-chart tbody tr')].find(r=>r.querySelector('th').textContent==='Ground').textContent`);
  assert.match(ground, /Ground.*2×/);
  assert.match(ground, /0/);
  assert.equal(downloads.filter(u => u.endsWith('/data/sets/gen9ou.json')).length, 1, 'sets downloaded once');

  // Speed: six members plus twelve common Pokémon; Trick Room reverses the order.
  await tab('speed');
  await until(async () => await count('.lab-speed tbody tr') === 18, 'speed rows');
  const speeds = async () => run('[...document.querySelectorAll(".lab-speed .lab-speed-value")].map(n=>Number(n.textContent))');
  const fast = await speeds();
  assert.deepEqual(fast, [...fast].sort((a, b) => b - a), 'fastest first');
  assert.equal(await count('.lab-speed-chip'), 6);
  await run('(()=>{const b=document.querySelector("[data-speed=trickRoom]");b.checked=true;b.dispatchEvent(new Event("change"));})()');
  await until(async () => { const s = await speeds(); return s[0] < s[s.length - 1]; }, 'trick room order');
  await run('(()=>{const s=document.querySelector("[data-speed=\\"mine.boost\\"]");s.value="1";s.dispatchEvent(new Event("change"));})()');
  await until(async () => /Moves before/.test(await textOf('speed-summary')), 'trick room summary');

  // Damage: Great Tusk against the first common Pokémon, four moves with ranges.
  await tab('damage');
  await until(async () => await count('.lab-damage tbody tr') === 4, 'damage rows');
  assert.match(await textOf('damage-body'), /\d+(\.\d)?–\d+(\.\d)?%/);
  assert.match(await run('document.querySelector(".lab-desc").textContent'), /Great Tusk/);
  await run('document.querySelectorAll(".lab-damage tbody tr")[3].click()');
  assert.match(await run('document.querySelector(".lab-desc").textContent'), /Knock Off/);
  const before = await textOf('damage-body');
  await run('(()=>{const b=document.querySelector("[data-dmg=crit]");b.checked=true;b.dispatchEvent(new Event("change"));})()');
  await until(async () => (await textOf('damage-body')) !== before, 'critical hit changes damage');
  await run('document.getElementById("lab-swap").click()');
  await until(async () => /Great Tusk: \d+ HP/.test(await textOf('damage-body')), 'swap makes Great Tusk the defender');
  // Any Pokémon with typed moves.
  await run(`(()=>{const s=document.querySelector('#side-attacker select');s.value='custom';s.dispatchEvent(new Event('change'));})()`);
  await run(`(()=>{const i=document.querySelector('#side-attacker .lab-custom input');i.value='Blissey';i.dispatchEvent(new Event('change'));})()`);
  await until(() => run('document.querySelector("#side-attacker .lab-side-summary")?.textContent.includes("Blissey")'), 'custom attacker');
  await run(`(()=>{const i=document.querySelector('#side-attacker .lab-custom-moves input');i.value='Seismic Toss';i.dispatchEvent(new Event('change'));})()`);
  await until(async () => /Seismic Toss/.test(await textOf('damage-body')), 'custom move');

  // Matchups: one row per common Pokémon; a cell opens that pairing in Damage.
  await tab('matchups');
  await until(async () => await count('.lab-matchups tbody tr') === 12, 'matchup rows');
  assert.equal(await count('.lab-matchups tbody tr:first-child .lab-cell'), 6);
  assert.match(await run('document.querySelector(".lab-cell").title'), /moves first|Speed tie/);
  await run(`(()=>{const f=document.getElementById('matchup-filter');f.value='garch';f.dispatchEvent(new Event('input'));})()`);
  assert.equal(await count('.lab-matchups tbody tr'), 1);
  await run('document.querySelector(".lab-matchups tbody tr .lab-cell").click()');
  await until(() => run('document.getElementById("panel-damage").hidden===false'), 'cell opens damage');
  assert.equal(await run('document.querySelector("#side-defender select").selectedOptions[0].textContent'), 'Garchomp');
  assert.equal(await run('document.querySelector("#side-attacker select").selectedOptions[0].textContent'), 'Great Tusk');

  // A three-Pokémon team gets teammate ideas; adding one edits the text but saves nothing.
  await run(`(()=>{const s=document.getElementById('lab-team-select');s.value='1';s.dispatchEvent(new Event('change'));})()`);
  await until(async () => await count('.lab-member') === 3, 'three members');
  await tab('overview');
  const ideas = await count('.lab-suggestion');
  assert.ok(ideas > 0, 'teammate ideas for a short team');
  assert.equal(await run('document.getElementById("lab-save-bar").hidden'), true, 'unchanged team has no save bar');
  await run('document.querySelector(".lab-suggestion .btn").click()');
  await until(async () => await count('.lab-member') === 4, 'idea added');
  assert.equal(await run('document.getElementById("lab-save-bar").hidden'), false, 'edited team offers saving');
  assert.equal(saved.length, 0, 'adding an idea saves nothing');
  await run('document.getElementById("lab-save").click()');
  await until(() => saved.length === 1, 'save');
  assert.equal(saved[0].name, 'Trio (edited)');
  assert.equal(saved[0].format, 'gen9ou');
  assert.equal(saved[0].text.split(/\n\s*\n/).filter(s => s.trim()).length, 4);
  await until(() => run('document.getElementById("lab-save-bar").hidden'), 'saved team has no save bar');
  assert.equal(await run('document.getElementById("lab-team-select").selectedOptions[0].textContent'), 'Trio (edited)');

  // Edit text: a bad paste reports Showdown's problem, then a fixed one analyzes.
  await run('document.getElementById("lab-edit").click()');
  assert.equal(await run('document.getElementById("lab-editor").hidden'), false);
  await run(`(()=>{document.getElementById('lab-text').value='Notamon @ Leftovers\\n- Tackle\\n';document.getElementById('lab-apply').click();})()`);
  await until(async () => /does not exist/i.test(await textOf('lab-members')), 'illegal paste explained');
  await run(`(()=>{document.getElementById('lab-text').value=${JSON.stringify(THREE)};document.getElementById('lab-text-format').value='gen9uu';document.getElementById('lab-apply').click();})()`);
  await until(async () => /\[Gen 9\] UU/.test(await textOf('lab-format')) && await count('.lab-member') === 3, 'pasted team in UU');
  assert.match(await textOf('lab-members'), /Not legal in \[Gen 9\] UU/, 'OU Pokémon flagged in UU');
  assert.match(await textOf('lab-status'), /No common sets|unavailable/, 'UU fixture has no sets');
  await tab('matchups');
  assert.match(await textOf('matchup-body'), /no common sets/i);

  // The selection survives a reload in the same session.
  await load();
  await until(async () => /\[Gen 9\] UU/.test(await textOf('lab-format')), 'pasted team restored');
  assert.equal(await run('document.getElementById("panel-matchups").hidden'), false, 'tab restored');

  // Screens: both themes at three sizes, no horizontal overflow.
  await run(`(()=>{const s=document.getElementById('lab-team-select');s.value='0';s.dispatchEvent(new Event('change'));})()`);
  await until(async () => await count('.lab-member') === 6, 'balance again');
  const output = path.join(__dirname, '../out/team-lab'); fs.mkdirSync(output, { recursive: true });
  win.showInactive();
  for (const theme of ['light', 'dark']) {
    await run(`window.desktop.setTheme(${JSON.stringify(theme)})`);
    await load();
    await until(async () => await count('.lab-member') === 6, 'themed load');
    for (const [width, height] of [[1600, 900], [1366, 768], [1024, 640]]) {
      win.setSize(width, height);
      for (const name of ['overview', 'speed', 'damage', 'matchups']) {
        await tab(name);
        await until(async () => name !== 'damage' || await count('.lab-damage tbody tr') > 0, 'panel ready');
        await until(async () => name !== 'speed' || await count('.lab-speed tbody tr') > 0, 'speed ready');
        await pause(200);
        const overflow = await run(`[document.documentElement,document.querySelector('.lab'),document.querySelector('.lab-team'),document.querySelector('.lab-panel:not([hidden])')]
          .filter(n=>n.scrollWidth>n.clientWidth+1).map(n=>n.id||n.className)`);
        assert.deepEqual(overflow, [], `${theme} ${width} ${name} overflow`);
        fs.writeFileSync(path.join(output, `teamlab-${name}-${width}-${theme}.png`), (await renderer.capturePage()).toPNG());
      }
    }
  }
  assert.deepEqual(errors, []);
  console.log('PASS Team lab: team list, legality, type chart, coverage, roles, speed tiers and Trick Room, damage with crits, swap and custom Pokémon, matchups to damage, teammate ideas, save as new team, pasted text and formats, session restore, light/dark at three sizes.');
  win.destroy(); app.exit(0);
}).catch(error => { console.error(error); app.exit(1); });
