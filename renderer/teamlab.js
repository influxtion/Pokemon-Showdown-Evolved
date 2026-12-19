'use strict';

// Team lab page. Teams come from the Teambuilder (read through main) or pasted export text; the
// analysis worker in main does every calculation. Only the current selection and tab are kept,
// for this app session.

(() => {
  const lab = window.desktop.teamLab;
  const $ = (id) => document.getElementById(id);
  const SPRITES = 'https://play.pokemonshowdown.com/sprites/';
  const SELECTION_KEY = 'teamlab.selection';
  const TAB_KEY = 'teamlab.tab';
  const SUPPORTED = /^gen[3-9]/;
  const TABS = ['overview', 'speed', 'damage', 'matchups'];
  const BOOST_STATS = [['atk', 'Atk'], ['def', 'Def'], ['spa', 'SpA'], ['spd', 'SpD'], ['spe', 'Spe']];
  const STAT_LABELS = [['hp', 'HP'], ['atk', 'Atk'], ['def', 'Def'], ['spa', 'SpA'], ['spd', 'SpD'], ['spe', 'Spe']];
  const SPREADS = [['physical', 'Fast physical (252 Atk / 252 Spe)'], ['special', 'Fast special (252 SpA / 252 Spe)'],
    ['bulky', 'Physically bulky (252 HP / 252 Def)'], ['specialbulky', 'Specially bulky (252 HP / 252 SpD)'], ['none', 'No investment']];
  const STATUSES = [['', 'Healthy'], ['brn', 'Burned'], ['par', 'Paralyzed'], ['psn', 'Poisoned'], ['tox', 'Badly poisoned'], ['slp', 'Asleep'], ['frz', 'Frozen']];

  const els = {
    select: $('lab-team-select'), edit: $('lab-edit'), editor: $('lab-editor'), text: $('lab-text'),
    textFormat: $('lab-text-format'), apply: $('lab-apply'), copy: $('lab-copy'), members: $('lab-members'),
    saveBar: $('lab-save-bar'), save: $('lab-save'), saveNote: $('lab-save-note'), status: $('lab-status'),
    format: $('lab-format'), openTeambuilder: $('lab-open-teambuilder'),
  };

  const blankSide = (key) => ({ key, boosts: {}, tera: false, status: '', hp: 100, custom: { species: '', spread: 'physical', moves: ['', '', '', ''], set: null } });
  const state = {
    teams: [],
    formats: [],
    selection: null,
    loadedText: '',
    text: '',
    format: '',
    result: null,
    tera: false,
    token: 0,
    speedToken: 0,
    damageToken: 0,
    tab: 'overview',
    dexFormat: '',
    speed: { mine: { boost: 0, tailwind: false, paralyzed: false }, theirs: { boost: 0, tailwind: false, paralyzed: false }, weather: '', terrain: '', trickRoom: false },
    damage: { attacker: blankSide('team:0'), defender: blankSide('threat:0'), field: { attackerSide: {}, defenderSide: {} }, selected: -1 },
    matchupFilter: '',
    matchupOpen: false,
  };

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  function img(src, alt, className, size) {
    const node = el('img', className);
    node.src = src;
    node.alt = alt;
    node.loading = 'lazy';
    if (size) {
      node.width = size;
      node.height = size;
    }
    node.addEventListener('error', () => { node.style.visibility = 'hidden'; }, { once: true });
    return node;
  }

  const sprite = (id, name, size = 40) => img(`${SPRITES}gen5/${encodeURIComponent(id)}.png`, name, 'lab-sprite', size);
  // Showdown's type and category badges; their name as text when the image can't load.
  function badge(dir, name) {
    const node = el('img', 'lab-type');
    node.src = `${SPRITES}${dir}/${encodeURIComponent(name)}.png`;
    node.alt = name;
    node.title = name;
    node.width = 32;
    node.height = 14;
    node.addEventListener('error', () => {
      const text = el('span', 'lab-type-text', name);
      text.title = name;
      node.replaceWith(text);
    }, { once: true });
    return node;
  }
  const typeIcon = (type) => badge('types', type);
  const categoryIcon = (category) => badge('categories', category);
  const types = (list) => {
    const wrap = el('span', 'lab-types');
    for (const t of list || []) wrap.append(typeIcon(t));
    return wrap;
  };
  const formatName = (id) => (state.formats.find((f) => f.id === id) || {}).name || id.replace(/^gen([1-9])(.*)$/, (m, g, rest) => `[Gen ${g}] ${rest || 'Custom'}`);
  const multiplier = (m) => (m === 0 ? '0' : m === 0.25 ? '¼' : m === 0.5 ? '½' : m === 1 ? '' : `${m}×`);
  const multClass = (m) => (m === 0 ? 'm0' : m < 1 ? 'mres' : m > 2 ? 'm4' : m > 1 ? 'm2' : 'm1');

  function setStatus(kind, text) {
    els.status.className = `status status--${kind}`;
    els.status.textContent = text;
    els.status.hidden = !text;
  }

  // The selection plus the text and format being analyzed, so edits to a Teambuilder team
  // survive leaving the page.
  function remember() {
    try {
      const base = state.selection && state.selection.source === 'team' ? state.selection : { source: 'text' };
      sessionStorage.setItem(SELECTION_KEY, JSON.stringify({ ...base, text: state.text, textFormat: state.format }));
    } catch {}
  }

  function recalled() {
    try {
      const value = JSON.parse(sessionStorage.getItem(SELECTION_KEY));
      return value && typeof value === 'object' ? value : null;
    } catch { return null; }
  }

  // ---- Team list and selection ----

  async function loadFormats() {
    try {
      const snapshot = await window.desktop.getShowdown();
      if (snapshot && snapshot.ready && Array.isArray(snapshot.formats)) {
        state.formats = snapshot.formats.filter((f) => SUPPORTED.test(f.id) && !f.presetTeam).map((f) => ({ id: f.id, name: f.name }));
      }
    } catch {}
  }

  // Waits for the Showdown client, which loads in the background after launch.
  async function loadTeams() {
    for (;;) {
      const res = await lab.teams();
      if (res && res.ready) {
        if (!state.formats.length) await loadFormats();
        state.teams = res.teams.filter((t) => SUPPORTED.test(t.format));
        renderTeamSelect();
        return;
      }
      els.select.replaceChildren(new Option('Connecting to Showdown…', ''));
      els.select.disabled = true;
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }
  }

  function renderTeamSelect() {
    const groups = new Map();
    for (const team of state.teams) {
      if (!groups.has(team.format)) groups.set(team.format, []);
      groups.get(team.format).push(team);
    }
    const options = [];
    if (!state.teams.length) options.push(new Option('No teams in the Teambuilder yet', ''));
    for (const [format, list] of groups) {
      const group = document.createElement('optgroup');
      group.label = formatName(format);
      for (const team of list) group.append(new Option(team.name, String(team.index)));
      options.push(group);
    }
    if (state.selection && state.selection.source === 'text') options.push(new Option('Team from Edit text', 'text'));
    els.select.replaceChildren(...options);
    els.select.disabled = !state.teams.length && !(state.selection && state.selection.source === 'text');
    els.select.value = state.selection ? (state.selection.source === 'text' ? 'text' : String(state.selection.index)) : '';
  }

  // `edited` restores this session's unsaved text and format for the team.
  async function chooseTeam(team, edited = null) {
    if (!team) return;
    const res = await lab.team({ index: team.index, name: team.name, format: team.format });
    if (!res || !res.ok) {
      setStatus('err', (res && res.error) || 'This team could not be read.');
      await loadTeams();
      return;
    }
    state.selection = { source: 'team', index: team.index, name: team.name, format: team.format };
    state.loadedText = res.text;
    state.text = edited ? edited.text : res.text;
    state.format = edited ? edited.format : team.format;
    remember();
    renderTeamSelect();
    syncEditor();
    analyze();
  }

  function syncEditor() {
    els.text.value = state.text;
    const formats = state.formats.slice();
    if (state.format && !formats.some((f) => f.id === state.format)) formats.unshift({ id: state.format, name: formatName(state.format) });
    if (!formats.length) formats.push({ id: 'gen9ou', name: '[Gen 9] OU' });
    els.textFormat.replaceChildren(...formats.map((f) => new Option(f.name, f.id)));
    els.textFormat.value = state.format || formats[0].id;
    updateSaveBar();
  }

  function updateSaveBar() {
    const fromTeam = state.selection && state.selection.source === 'team';
    const changed = !fromTeam || state.text.trim() !== state.loadedText.trim() || state.format !== state.selection.format;
    els.saveBar.hidden = !state.text.trim() || !changed || !(state.result && state.result.ok);
    els.saveNote.textContent = fromTeam ? 'Edited here, not saved' : 'Not in the Teambuilder';
    els.openTeambuilder.hidden = !fromTeam;
  }

  function setEditing(on) {
    els.editor.hidden = !on;
    els.edit.setAttribute('aria-pressed', String(on));
    els.edit.textContent = on ? 'Done' : 'Edit text';
    if (on) {
      syncEditor();
      els.text.focus();
    }
  }

  // ---- Analysis ----

  async function analyze() {
    const token = ++state.token;
    if (!state.text.trim()) {
      state.result = null;
      renderAll();
      return;
    }
    setStatus('warn', 'Analyzing…');
    els.format.hidden = false;
    els.format.textContent = formatName(state.format);
    const result = await lab.analyze({ text: state.text, format: state.format, tera: state.tera });
    if (token !== state.token) return;
    state.result = result;
    if (!result || !result.ok) {
      setStatus('err', (result && result.error) || 'The analysis failed.');
    } else {
      const t = result.threats;
      setStatus(t.available ? 'ok' : 'off', t.available
        ? `${t.list.length} common Pokémon from Showdown's ${t.source === 'usage' ? 'usage' : 'sample'} sets`
        : t.online ? 'No common sets for this format' : 'Common sets unavailable');
      els.format.textContent = result.format.name;
      resetDamageSides();
      loadDex();
    }
    renderAll();
    updateSaveBar();
  }

  async function loadDex() {
    if (state.dexFormat === state.format) return;
    state.dexFormat = state.format;
    const res = await lab.dex(state.format);
    if (!res || !res.ok) return;
    $('lab-species').replaceChildren(...res.names.map((n) => new Option(n)));
    $('lab-moves').replaceChildren(...res.moves.map((n) => new Option(n)));
  }

  function renderAll() {
    renderMembers();
    renderOverview();
    refreshSpeed();
    renderDamage();
    renderMatchups();
  }

  function emptyPanel(id, text) {
    $(id).replaceChildren(el('div', 'empty', text));
  }

  function renderMembers() {
    const r = state.result;
    if (!r || !r.ok) {
      els.members.replaceChildren(el('div', 'empty', r ? r.error : 'Choose a team, or paste one with Edit text.'));
      return;
    }
    const nodes = [];
    if (r.legality.checked) {
      if (r.legality.problems.length) {
        const box = el('div', 'banner banner--err lab-legality');
        const list = el('ul');
        for (const p of r.legality.problems) list.append(el('li', null, p));
        box.append(el('strong', null, `Not legal in ${r.format.name}`), list);
        nodes.push(box);
      } else nodes.push(el('p', 'status status--ok lab-legal', `Legal in ${r.format.name}`));
    } else nodes.push(el('p', 'status status--off lab-legal', r.format.known ? 'Legality not checked' : 'Unknown format: legality not checked'));
    for (const m of r.members) {
      const row = el('div', 'lab-member');
      row.append(sprite(m.spriteid, m.species, 48));
      const body = el('div', 'lab-member-body');
      const title = el('div', 'lab-member-title');
      title.append(el('strong', null, m.set.name && m.set.name !== m.species ? `${m.set.name} (${m.species})` : m.species), types(m.types));
      body.append(title);
      const details = [m.item, m.ability, m.teraType && `Tera ${m.teraType}`, m.level !== 100 && `Lv ${m.level}`].filter(Boolean).join(' · ');
      if (details) body.append(el('div', 'lab-member-line', details));
      if (m.stats) {
        const stats = el('div', 'lab-stats num');
        for (const [key, label] of STAT_LABELS) {
          const cell = el('span');
          cell.append(el('small', null, label), document.createTextNode(String(m.stats[key])));
          stats.append(cell);
        }
        body.append(stats);
      }
      body.append(el('div', 'lab-member-line lab-member-moves', m.moves.map((x) => x.name).join(' · ') || 'No moves'));
      row.append(body);
      nodes.push(row);
    }
    els.members.replaceChildren(...nodes);
  }

  function section(title, ...children) {
    const node = el('section', 'lab-section');
    node.append(el('h3', null, title), ...children);
    return node;
  }

  function renderOverview() {
    const r = state.result;
    if (!r || !r.ok) return emptyPanel('panel-overview', r ? r.error : 'Choose a team to see its weaknesses, coverage and roles.');
    const parts = [];
    if (r.notes.length) {
      const list = el('div', 'lab-notes');
      for (const note of r.notes) list.append(el('div', `banner${note.level === 'warn' ? ' banner--warn' : ''}`, note.text));
      parts.push(section('Things to check', list));
    }
    parts.push(defenseSection(r), offenseSection(r), rolesSection(r));
    if (r.suggestions.length) parts.push(suggestionSection(r));
    else if (r.threats.available && r.members.length < 6) {
      parts.push(section('Teammate ideas', el('p', 'lab-note', 'No common Pokémon stands out: nothing obvious is missing for the weak spots found.')));
    }
    $('panel-overview').replaceChildren(...parts);
  }

  function defenseSection(r) {
    const table = el('table', 'lab-table lab-chart');
    const head = el('tr');
    head.append(el('th', null, 'Attack'));
    for (const m of r.members) {
      const th = el('th');
      th.append(sprite(m.spriteid, m.species, 32));
      th.title = m.species;
      head.append(th);
    }
    head.append(el('th', 'lab-total', 'Weak'), el('th', 'lab-total', 'Resist'));
    const thead = el('thead');
    thead.append(head);
    const body = el('tbody');
    for (const row of r.defense) {
      const tr = el('tr', row.problem ? 'lab-row--problem' : '');
      const th = el('th');
      th.scope = 'row';
      th.append(typeIcon(row.type));
      tr.append(th);
      row.cells.forEach((cell, i) => {
        const td = el('td', cell ? multClass(cell.m) : 'm1', cell ? multiplier(cell.m) : '');
        if (cell) td.title = `${r.members[i].species} takes ${cell.m}× from ${row.type}${cell.note ? ` (${cell.note})` : ''}`;
        tr.append(td);
      });
      tr.append(el('td', `lab-total num${row.weak ? ' lab-total--weak' : ''}`, String(row.weak)),
        el('td', 'lab-total num', String(row.resist + row.immune)));
      body.append(tr);
    }
    table.append(thead, body);
    const toggle = el('label', 'lab-check');
    const box = el('input');
    box.type = 'checkbox';
    box.checked = state.tera;
    box.addEventListener('change', () => {
      state.tera = box.checked;
      analyze();
    });
    toggle.append(box, document.createTextNode(' After Terastallizing'));
    const wrap = el('div', 'lab-table-wrap');
    wrap.append(table);
    const node = section('Defensive types', wrap);
    if (r.format.gen === 9) node.querySelector('h3').append(toggle);
    return node;
  }

  function offenseSection(r) {
    const grid = el('div', 'lab-coverage');
    for (const row of r.offense) {
      const cell = el('div', `lab-cover ${row.best === null ? 'm1' : row.best >= 2 ? 'cover-se' : row.best < 1 ? 'cover-bad' : 'cover-neutral'}`);
      cell.append(typeIcon(row.type), el('span', 'num', row.best === null ? '–' : `${row.best}×`));
      const who = row.by.map((b) => `${b.move} (${r.members[b.slot].species})`).join(', ');
      cell.title = row.best === null ? 'No attacks' : `Best against ${row.type}: ${row.best}×${who ? ` from ${who}` : ''}`;
      grid.append(cell);
    }
    return section('Attack coverage against each type', grid);
  }

  function rolesSection(r) {
    const list = el('div', 'lab-roles');
    for (const role of r.roles) {
      const row = el('div', 'lab-role');
      row.append(el('span', `status ${role.members.length ? 'status--ok' : 'status--off'}`, role.label));
      const who = el('span', 'lab-role-who');
      if (!role.members.length) who.append(el('span', 'lab-muted', 'None'));
      for (const m of role.members) {
        const member = r.members[m.slot];
        const chip = el('span', 'lab-chip');
        chip.append(sprite(member.spriteid, member.species, 24), el('span', null, m.via.join(', ')));
        chip.title = `${member.species}: ${m.via.join(', ')}`;
        who.append(chip);
      }
      row.append(who);
      list.append(row);
    }
    return section('Roles', list);
  }

  function suggestionSection(r) {
    const grid = el('div', 'lab-suggestions');
    for (const s of r.suggestions) {
      const card = el('div', 'lab-suggestion');
      const head = el('div', 'lab-member-title');
      head.append(sprite(s.spriteid, s.species, 40), el('strong', null, s.species), types(s.types));
      card.append(head);
      if (s.resists.length) card.append(el('div', 'lab-member-line', `Resists ${s.resists.join(', ')}`));
      if (s.alsoWeak.length) card.append(el('div', 'lab-member-line lab-muted', `Also weak to ${s.alsoWeak.join(', ')}`));
      if (s.beats.length) card.append(el('div', 'lab-member-line', `Beats ${s.beats.join(', ')} 1-on-1`));
      if (s.setName) card.append(el('div', 'lab-member-line lab-muted', `Set: ${s.setName}`));
      const add = el('button', 'btn', 'Add to team');
      add.type = 'button';
      add.disabled = r.members.length >= 6;
      add.addEventListener('click', () => addSet(s.text));
      card.append(add);
      grid.append(card);
    }
    const note = el('p', 'lab-note', 'Common Pokémon in this format that resist the shared weaknesses above or beat Pokémon your team has no 1-on-1 answer to. Adding one appends its common set as text; nothing is saved until you choose Save as new team.');
    return section('Teammate ideas', note, grid);
  }

  function addSet(text) {
    state.text = `${state.text.replace(/\s+$/, '')}\n\n${text}`;
    if (state.selection && state.selection.source !== 'team') state.selection = { source: 'text' };
    remember();
    syncEditor();
    analyze();
  }

  // ---- Speed ----

  function fillSelect(select, options, value) {
    select.replaceChildren(...options.map(([v, label]) => new Option(label, v)));
    select.value = value;
  }

  function fieldOptions(gen) {
    const weather = [['', 'None'], ['Sun', 'Sun'], ['Rain', 'Rain'], ['Sand', 'Sand'], gen === 9 ? ['Snow', 'Snow'] : ['Hail', 'Hail']];
    const terrain = gen >= 6 ? [['', 'None'], ['Electric', 'Electric'], ['Grassy', 'Grassy'], ['Psychic', 'Psychic'], ['Misty', 'Misty']] : [['', 'None']];
    return { weather, terrain };
  }

  function setupControls() {
    const boosts = [];
    for (let n = 6; n >= -6; n--) boosts.push([String(n), n > 0 ? `+${n}` : String(n)]);
    for (const select of document.querySelectorAll('[data-speed$=".boost"]')) fillSelect(select, boosts, '0');
    const { weather, terrain } = fieldOptions(9);
    for (const select of document.querySelectorAll('[data-speed="weather"], [data-dmg="weather"]')) fillSelect(select, weather, '');
    for (const select of document.querySelectorAll('[data-speed="terrain"], [data-dmg="terrain"]')) fillSelect(select, terrain, '');
  }

  function syncFieldOptions(gen) {
    const { weather, terrain } = fieldOptions(gen);
    for (const select of document.querySelectorAll('[data-speed="weather"], [data-dmg="weather"]')) fillSelect(select, weather, weather.some(([v]) => v === select.value) ? select.value : '');
    for (const select of document.querySelectorAll('[data-speed="terrain"], [data-dmg="terrain"]')) fillSelect(select, terrain, terrain.some(([v]) => v === select.value) ? select.value : '');
    for (const node of document.querySelectorAll('[data-gen7]')) node.hidden = gen < 7;
  }

  function setPath(target, path, value) {
    const keys = path.split('.');
    let obj = target;
    for (const key of keys.slice(0, -1)) obj = obj[key] ??= {};
    obj[keys.at(-1)] = value;
  }

  const controlValue = (node) => (node.type === 'checkbox' ? node.checked : node.dataset.speed?.endsWith('.boost') || node.dataset.dmg === 'defenderSide.spikes' ? Number(node.value) : node.value);

  async function refreshSpeed() {
    const r = state.result;
    if (!r || !r.ok) {
      $('speed-summary').replaceChildren();
      return emptyPanel('speed-body', r ? r.error : 'Choose a team to compare speeds.');
    }
    syncFieldOptions(r.format.gen);
    const token = ++state.speedToken;
    const res = await lab.speed({ format: r.format.id, team: r.members.map((m) => m.set), options: state.speed });
    if (token !== state.speedToken || state.result !== r) return;
    if (!res || !res.ok) return emptyPanel('speed-body', (res && res.error) || 'Speeds could not be calculated.');
    const chips = res.summary.map((s) => {
      const chip = el('div', 'lab-speed-chip');
      const m = r.members[s.slot];
      chip.append(sprite(m.spriteid, m.species, 32));
      const text = el('div');
      text.append(el('strong', null, `${s.species} `), el('span', 'num', String(s.speed)));
      const others = s.faster + s.ties + s.slower;
      text.append(el('div', 'lab-member-line', others
        ? `${res.trickRoom ? 'Moves before' : 'Outspeeds'} ${s.faster} of ${others}${s.ties ? ` · ties ${s.ties}` : ''}` : 'No common sets to compare'));
      chip.append(text);
      return chip;
    });
    $('speed-summary').replaceChildren(...chips);
    const table = el('table', 'lab-table lab-speed');
    const head = el('tr');
    for (const label of ['Speed', 'Pokémon', 'Item', '']) head.append(el('th', null, label));
    const thead = el('thead');
    thead.append(head);
    const body = el('tbody');
    for (const row of res.rows) {
      const tr = el('tr', row.mine ? 'lab-row--mine' : '');
      const name = el('td', 'lab-name');
      name.append(sprite(row.spriteid, row.species, 32), el('span', null, row.species));
      tr.append(el('td', 'num lab-speed-value', String(row.speed)), name, el('td', 'lab-muted', row.item || ''),
        el('td', 'lab-side-tag', row.mine ? 'Your team' : ''));
      body.append(tr);
    }
    table.append(thead, body);
    const nodes = [];
    if (res.trickRoom) nodes.push(el('p', 'lab-note', 'Trick Room: slower Pokémon move first, so the list runs slowest first.'));
    if (!r.threats.available) nodes.push(el('p', 'lab-note', 'Common sets for this format are unavailable, so only your team is listed.'));
    nodes.push(table);
    $('speed-body').replaceChildren(...nodes);
  }

  // ---- Damage ----

  function sideOptions(r) {
    const groups = [];
    const team = document.createElement('optgroup');
    team.label = 'Your team';
    r.members.forEach((m, i) => { if (m.known) team.append(new Option(m.species, `team:${i}`)); });
    groups.push(team);
    if (r.threats.available) {
      const common = document.createElement('optgroup');
      common.label = 'Common in this format';
      r.threats.list.forEach((t, i) => common.append(new Option(t.species, `threat:${i}`)));
      groups.push(common);
    }
    const other = document.createElement('optgroup');
    other.label = 'Other';
    other.append(new Option('Any Pokémon…', 'custom'));
    groups.push(other);
    return groups;
  }

  function validKey(r, key) {
    const [kind, n] = key.split(':');
    if (kind === 'team') return Boolean(r.members[Number(n)] && r.members[Number(n)].known);
    if (kind === 'threat') return Boolean(r.threats.list[Number(n)]);
    return key === 'custom';
  }

  function resetDamageSides() {
    const r = state.result;
    const d = state.damage;
    if (!validKey(r, d.attacker.key)) d.attacker = blankSide('team:0');
    if (!validKey(r, d.defender.key)) d.defender = blankSide(r.threats.available ? 'threat:0' : r.members.length > 1 ? 'team:1' : 'custom');
  }

  function sideSet(side) {
    const r = state.result;
    const s = state.damage[side];
    const [kind, n] = s.key.split(':');
    if (kind === 'team') return r.members[Number(n)] ? r.members[Number(n)].set : null;
    if (kind === 'threat') return r.threats.list[Number(n)] ? r.threats.list[Number(n)].set : null;
    if (!s.custom.set) return null;
    return side === 'attacker' ? { ...s.custom.set, moves: s.custom.moves.filter(Boolean).slice(0, 4) } : s.custom.set;
  }

  function sideInfo(side) {
    const r = state.result;
    const [kind, n] = state.damage[side].key.split(':');
    if (kind === 'team') return r.members[Number(n)];
    if (kind === 'threat') return r.threats.list[Number(n)];
    return state.damage[side].custom.info || null;
  }

  function control(labelText, node) {
    const label = el('label', 'lab-inline');
    label.append(el('span', null, labelText), node);
    return label;
  }

  function renderSide(side) {
    const r = state.result;
    const s = state.damage[side];
    const root = $(`side-${side}`);
    const nodes = [el('h3', null, side === 'attacker' ? 'Attacker' : 'Defender')];
    const source = el('select', 'select');
    source.setAttribute('aria-label', side === 'attacker' ? 'Attacking Pokémon' : 'Defending Pokémon');
    source.append(...sideOptions(r));
    source.value = s.key;
    source.addEventListener('change', () => {
      state.damage[side] = blankSide(source.value);
      renderSide(side);
      refreshDamage();
    });
    nodes.push(source);
    if (s.key === 'custom') nodes.push(customFields(side));
    const set = sideSet(side);
    const info = sideInfo(side);
    if (set && info) {
      const summary = el('div', 'lab-side-summary');
      summary.append(sprite(info.spriteid, info.species, 48));
      const text = el('div');
      const title = el('div', 'lab-member-title');
      title.append(el('strong', null, info.species), types(info.types));
      text.append(title, el('div', 'lab-member-line', [set.item, set.ability, set.nature, set.level !== 100 && `Lv ${set.level}`].filter(Boolean).join(' · ')));
      summary.append(text);
      nodes.push(summary);
    }
    const boosts = el('div', 'lab-boosts');
    const range = [];
    for (let n = 6; n >= -6; n--) range.push([String(n), n > 0 ? `+${n}` : String(n)]);
    for (const [key, label] of BOOST_STATS) {
      const select = el('select', 'select');
      fillSelect(select, range, String(s.boosts[key] || 0));
      select.addEventListener('change', () => {
        s.boosts[key] = Number(select.value);
        refreshDamage();
      });
      boosts.append(control(label, select));
    }
    nodes.push(boosts);
    const extras = el('div', 'lab-boosts');
    const status = el('select', 'select');
    fillSelect(status, STATUSES, s.status);
    status.addEventListener('change', () => {
      s.status = status.value;
      refreshDamage();
    });
    extras.append(control('Status', status));
    const hp = el('input', 'input lab-hp');
    hp.type = 'number';
    hp.min = '1';
    hp.max = '100';
    hp.value = String(s.hp);
    hp.addEventListener('change', () => {
      s.hp = Math.min(100, Math.max(1, Math.round(Number(hp.value)) || 100));
      hp.value = String(s.hp);
      refreshDamage();
    });
    extras.append(control('HP %', hp));
    if (r.format.gen === 9 && set && set.teraType) {
      const tera = el('label', 'lab-check');
      const box = el('input');
      box.type = 'checkbox';
      box.checked = s.tera;
      box.addEventListener('change', () => {
        s.tera = box.checked;
        refreshDamage();
      });
      tera.append(box, document.createTextNode(` Tera ${set.teraType}`));
      extras.append(tera);
    }
    nodes.push(extras);
    root.replaceChildren(...nodes);
  }

  function customFields(side) {
    const s = state.damage[side];
    const wrap = el('div', 'lab-custom');
    const species = el('input', 'input');
    species.setAttribute('list', 'lab-species');
    species.placeholder = 'Pokémon name';
    species.setAttribute('aria-label', 'Pokémon name');
    species.value = s.custom.species;
    const spread = el('select', 'select');
    spread.setAttribute('aria-label', 'EV spread');
    fillSelect(spread, SPREADS, s.custom.spread);
    const update = async () => {
      s.custom.species = species.value.trim();
      s.custom.spread = spread.value;
      if (!s.custom.species) {
        s.custom.set = null;
        return;
      }
      const res = await lab.custom({ format: state.result.format.id, species: s.custom.species, spread: s.custom.spread });
      if (state.damage[side] !== s) return;
      s.custom.set = res && res.ok ? res.set : null;
      s.custom.info = res && res.ok ? { species: res.set.species, spriteid: res.spriteid, types: res.types } : null;
      if (!res || !res.ok) setStatus('err', (res && res.error) || 'No Pokémon has that name.');
      renderSide(side);
      refreshDamage();
    };
    species.addEventListener('change', update);
    spread.addEventListener('change', update);
    wrap.append(species, spread);
    if (side === 'attacker') {
      const moves = el('div', 'lab-custom-moves');
      s.custom.moves.forEach((value, i) => {
        const move = el('input', 'input');
        move.setAttribute('list', 'lab-moves');
        move.placeholder = `Move ${i + 1}`;
        move.setAttribute('aria-label', `Move ${i + 1}`);
        move.value = value;
        move.addEventListener('change', () => {
          s.custom.moves[i] = move.value.trim().slice(0, 40);
          refreshDamage();
        });
        moves.append(move);
      });
      wrap.append(moves);
    }
    return wrap;
  }

  function renderDamage() {
    const r = state.result;
    if (!r || !r.ok) {
      $('side-attacker').replaceChildren();
      $('side-defender').replaceChildren();
      return emptyPanel('damage-body', r ? r.error : 'Choose a team to calculate damage.');
    }
    for (const node of document.querySelectorAll('[data-doubles]')) node.hidden = !r.format.doubles;
    renderSide('attacker');
    renderSide('defender');
    refreshDamage();
  }

  async function refreshDamage() {
    const r = state.result;
    if (!r || !r.ok) return;
    const attacker = sideSet('attacker');
    const defender = sideSet('defender');
    if (!attacker || !defender) return emptyPanel('damage-body', 'Choose an attacker and a defender.');
    if (!attacker.moves.length) return emptyPanel('damage-body', 'Add moves for the attacker.');
    const pack = (side, set) => ({ set, boosts: state.damage[side].boosts, tera: state.damage[side].tera, status: state.damage[side].status, hp: state.damage[side].hp });
    const token = ++state.damageToken;
    const res = await lab.damage({ format: r.format.id, attacker: pack('attacker', attacker), defender: pack('defender', defender), field: state.damage.field });
    if (token !== state.damageToken || state.result !== r) return;
    if (!res || !res.ok) return emptyPanel('damage-body', (res && res.error) || 'Damage could not be calculated.');
    const head = el('p', 'lab-note num',
      `${res.attacker.species}: ${res.attacker.speed} Speed · ${res.defender.species}: ${res.defender.hp} HP, ${res.defender.stats.def} Def, ${res.defender.stats.spd} SpD, ${res.defender.speed} Speed`);
    const table = el('table', 'lab-table lab-damage');
    const hrow = el('tr');
    for (const label of ['Move', 'Damage', 'Result']) hrow.append(el('th', null, label));
    const thead = el('thead');
    thead.append(hrow);
    const body = el('tbody');
    const desc = el('p', 'lab-desc');
    desc.setAttribute('aria-live', 'polite');
    res.moves.forEach((move, i) => {
      const tr = el('tr', 'lab-damage-row');
      const name = el('td', 'lab-name');
      if (move.type) name.append(typeIcon(move.type));
      if (move.category) name.append(categoryIcon(move.category));
      name.append(el('span', null, move.name));
      tr.append(name);
      if (move.unknown) {
        tr.append(el('td', 'lab-muted', 'Unknown move'), el('td'));
      } else if (move.status) {
        tr.append(el('td', 'lab-muted', 'Status move'), el('td'));
      } else if (move.failed) {
        tr.append(el('td', 'lab-muted', "Couldn't be calculated"), el('td'));
      } else {
        const cell = el('td', 'lab-dmg');
        const bar = el('span', 'lab-bar');
        bar.setAttribute('aria-hidden', 'true');
        const max = el('span', 'lab-bar-max');
        max.style.width = `${Math.min(100, move.maxPct)}%`;
        const min = el('span', 'lab-bar-min');
        min.style.width = `${Math.min(100, move.minPct)}%`;
        bar.append(max, min);
        cell.append(bar, el('span', 'num', `${move.minPct}–${move.maxPct}%`));
        tr.append(cell, el('td', move.n === 1 && move.chance >= 1 ? 'lab-ko' : '', move.ko));
        tr.tabIndex = 0;
        const choose = () => {
          state.damage.selected = i;
          for (const row of body.children) row.classList.toggle('is-selected', row === tr);
          desc.textContent = move.desc;
        };
        tr.addEventListener('click', choose);
        tr.addEventListener('keydown', (event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); choose(); } });
        if (i === state.damage.selected || (state.damage.selected < 0 && !desc.textContent)) {
          tr.classList.add('is-selected');
          desc.textContent = move.desc;
        }
      }
      body.append(tr);
    });
    table.append(thead, body);
    $('damage-body').replaceChildren(head, table, desc, el('p', 'lab-note', 'Calculated with the Smogon damage calculator (@smogon/calc). Select a move to see its full description.'));
  }

  // ---- Matchups ----

  function renderMatchups() {
    const r = state.result;
    if (!r || !r.ok) return emptyPanel('matchup-body', r ? r.error : 'Choose a team to check its matchups.');
    if (!r.matchups.available) {
      return emptyPanel('matchup-body', r.threats.online === false ? "Common sets couldn't be downloaded from Showdown. Check your connection and choose the team again."
        : 'Showdown has no common sets for this format, so there is nothing to match up against.');
    }
    const filter = state.matchupFilter.toLowerCase();
    const rows = r.matchups.rows.filter((row) => (!filter || row.species.toLowerCase().includes(filter)) && (!state.matchupOpen || row.wins === 0));
    const table = el('table', 'lab-table lab-matchups');
    const head = el('tr');
    head.append(el('th', null, 'Common Pokémon'));
    for (const m of r.members) {
      const th = el('th');
      th.append(sprite(m.spriteid, m.species, 32));
      th.title = m.species;
      head.append(th);
    }
    head.append(el('th', 'lab-total', 'Beat it'));
    const thead = el('thead');
    thead.append(head);
    const body = el('tbody');
    const threatIndex = new Map(r.threats.list.map((t, i) => [t.species, i]));
    for (const row of rows) {
      const tr = el('tr', row.wins === 0 ? 'lab-row--problem' : '');
      const th = el('th', 'lab-name');
      th.scope = 'row';
      const threat = r.threats.list[threatIndex.get(row.species)];
      th.append(sprite(threat ? threat.spriteid : '', row.species, 32), el('span', null, row.species));
      tr.append(th);
      row.cells.forEach((cell, i) => {
        const td = el('td');
        if (!cell) {
          td.className = 'lab-muted';
          tr.append(td);
          return;
        }
        const button = el('button', `lab-cell lab-cell--${cell.out}`);
        button.type = 'button';
        button.append(el('strong', null, cell.out === 'win' ? 'Wins' : cell.out === 'lose' ? 'Loses' : 'Even'),
          el('small', 'num', `${hitLabel(cell.mine)} vs ${hitLabel(cell.theirs)}`));
        button.title = duelText(r.members[i].species, row.species, cell);
        button.addEventListener('click', () => openDuel(i, threatIndex.get(row.species)));
        td.append(button);
        tr.append(td);
      });
      tr.append(el('td', `lab-total num${row.wins === 0 ? ' lab-total--weak' : ''}`, String(row.wins)));
      body.append(tr);
    }
    table.append(thead, body);
    const open = r.matchups.rows.filter((row) => row.wins === 0).length;
    const summary = el('p', `status ${open ? 'status--warn' : 'status--ok'} lab-matchup-summary`,
      open ? `${open} of ${r.matchups.rows.length} common Pokémon beat everything on your team 1-on-1.` : `Every one of the ${r.matchups.rows.length} common Pokémon loses to something on your team 1-on-1.`);
    const wrap = el('div', 'lab-table-wrap');
    wrap.append(table);
    $('matchup-body').replaceChildren(summary, rows.length ? wrap : el('div', 'empty', 'No Pokémon match the filter.'));
  }

  const hitLabel = (side) => (!side || !side.n ? '–' : side.n > 8 ? '8+' : String(side.n));

  function duelText(mine, theirs, cell) {
    const hits = (side) => (side && side.n ? `${side.n} hit${side.n === 1 ? '' : 's'}` : 'no KO in range');
    const line = (who, side) => (side ? `${who}: ${side.move} ${side.minPct}–${side.maxPct}% (${hits(side)})` : `${who}: no damaging move`);
    const order = cell.first === 'tie' ? `Speed tie at ${cell.speed[0]}` : `${cell.first === 'mine' ? mine : theirs} moves first (${cell.speed[0]} vs ${cell.speed[1]} Speed)`;
    return `${line(mine, cell.mine)}\n${line(theirs, cell.theirs)}\n${order}`;
  }

  function openDuel(slot, threat) {
    state.damage.attacker = blankSide(`team:${slot}`);
    state.damage.defender = blankSide(`threat:${threat}`);
    state.damage.selected = -1;
    selectTab('damage');
    renderDamage();
  }

  // ---- Tabs and events ----

  function selectTab(name, focus = false) {
    state.tab = TABS.includes(name) ? name : 'overview';
    for (const tab of document.querySelectorAll('.lab-tab')) {
      const on = tab.dataset.tab === state.tab;
      tab.setAttribute('aria-selected', String(on));
      tab.tabIndex = on ? 0 : -1;
      if (on && focus) tab.focus();
    }
    for (const panel of document.querySelectorAll('.lab-panel')) panel.hidden = panel.id !== `panel-${state.tab}`;
    try { sessionStorage.setItem(TAB_KEY, state.tab); } catch {}
  }

  document.querySelector('.lab-tabs').addEventListener('click', (event) => {
    const tab = event.target.closest('.lab-tab');
    if (tab) selectTab(tab.dataset.tab);
  });
  document.querySelector('.lab-tabs').addEventListener('keydown', (event) => {
    if (!event.target.closest('.lab-tab') || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const i = TABS.indexOf(state.tab);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? TABS.length - 1 : (i + (event.key === 'ArrowRight' ? 1 : TABS.length - 1)) % TABS.length;
    selectTab(TABS[next], true);
  });

  els.select.addEventListener('change', () => {
    if (els.select.value === 'text') return;
    const team = state.teams.find((t) => String(t.index) === els.select.value);
    if (team) chooseTeam(team);
  });
  els.edit.addEventListener('click', () => setEditing(els.editor.hidden));
  els.apply.addEventListener('click', () => {
    state.text = els.text.value;
    state.format = els.textFormat.value;
    if (!state.selection || state.selection.source !== 'team') state.selection = { source: 'text' };
    remember();
    renderTeamSelect();
    analyze();
  });
  els.text.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      els.apply.click();
    }
  });
  els.copy.addEventListener('click', () => {
    els.text.focus();
    els.text.select();
    const copied = document.execCommand('copy');
    els.copy.textContent = copied ? 'Copied' : 'Select and copy';
    setTimeout(() => { els.copy.textContent = 'Copy text'; }, 1500);
  });
  els.save.addEventListener('click', async () => {
    const fromTeam = state.selection && state.selection.source === 'team';
    const name = fromTeam ? `${state.selection.name.slice(0, 70)} (edited)` : 'Team lab team';
    els.save.disabled = true;
    const res = await lab.save({ name, format: state.format, text: state.text });
    els.save.disabled = false;
    if (!res || !res.ok) {
      setStatus('err', (res && res.error) || "The team couldn't be saved.");
      return;
    }
    state.selection = { source: 'team', index: res.index, name, format: state.format };
    state.loadedText = state.text;
    remember();
    await loadTeams();
    updateSaveBar();
    setStatus('ok', `Saved to the Teambuilder as "${name}"`);
  });
  els.openTeambuilder.addEventListener('click', async () => {
    const s = state.selection;
    if (!s || s.source !== 'team') return;
    const result = await window.desktop.showdown('edit-team', { team: s.index, name: s.name, format: s.format });
    if (result) location.href = 'play.html';
  });

  for (const node of document.querySelectorAll('[data-speed]')) {
    node.addEventListener('change', () => {
      setPath(state.speed, node.dataset.speed, controlValue(node));
      refreshSpeed();
    });
  }
  for (const node of document.querySelectorAll('[data-dmg]')) {
    node.addEventListener('change', () => {
      setPath(state.damage.field, node.dataset.dmg, controlValue(node));
      refreshDamage();
    });
  }
  $('lab-swap').addEventListener('click', () => {
    const { attacker, defender } = state.damage;
    state.damage.attacker = defender;
    state.damage.defender = attacker;
    state.damage.selected = -1;
    renderDamage();
  });
  $('matchup-filter').addEventListener('input', (event) => {
    state.matchupFilter = event.target.value.trim();
    renderMatchups();
  });
  $('matchup-open').addEventListener('change', (event) => {
    state.matchupOpen = event.target.checked;
    renderMatchups();
  });

  async function start() {
    setupControls();
    try { selectTab(sessionStorage.getItem(TAB_KEY) || 'overview'); } catch { selectTab('overview'); }
    const saved = recalled();
    if (saved && saved.source === 'text' && typeof saved.text === 'string' && saved.text.trim() && typeof saved.textFormat === 'string') {
      state.selection = { source: 'text' };
      state.text = saved.text;
      state.format = saved.textFormat;
      syncEditor();
      analyze();
    }
    await loadTeams();
    pickInitial(saved);
  }

  function pickInitial(saved) {
    syncEditor();
    if (state.selection && state.selection.source === 'text') {
      renderTeamSelect();
      return;
    }
    const known = saved && saved.source === 'team' && state.teams.find((t) => t.index === saved.index && t.name === saved.name && t.format === saved.format);
    const edited = known && typeof saved.text === 'string' && saved.text.trim() && typeof saved.textFormat === 'string'
      ? { text: saved.text, format: saved.textFormat } : null;
    const team = known || state.teams[0];
    if (team) chooseTeam(team, edited);
    else setEditing(true);
  }

  start();
})();
