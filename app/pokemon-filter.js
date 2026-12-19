'use strict';

// Filters and sorting for the Teambuilder's Pokémon list. Both functions below run in the
// Showdown page (pokemonFilterScript serializes them), so neither may use anything from this
// module's scope. Everything is read from data the client has already loaded; nothing is sent.

// Rules only, no DOM: what a filter means, what it is called, and how a list is ordered.
function createFilterCore() {
  const TYPES = ['Normal', 'Fire', 'Water', 'Electric', 'Grass', 'Ice', 'Fighting', 'Poison', 'Ground',
    'Flying', 'Psychic', 'Bug', 'Rock', 'Ghost', 'Dragon', 'Dark', 'Steel', 'Fairy'];
  const STATS = ['hp', 'atk', 'def', 'spa', 'spd', 'spe', 'bst'];
  const STAT_NAMES = { hp: 'HP', atk: 'Atk', def: 'Def', spa: 'SpA', spd: 'SpD', spe: 'Spe', bst: 'BST' };
  const TIER_ORDER = ['AG', 'Uber', '(Uber)', 'DUber', '(DUber)', 'OU', '(OU)', 'DOU', '(DOU)', 'UUBL', 'UU', 'DUU',
    '(DUU)', 'DNU', 'RUBL', 'RU', 'NUBL', 'NU', 'PUBL', 'PU', '(PU)', 'ZUBL', 'ZU', 'NFE', 'LC', 'CAP', 'CAP NFE', 'CAP LC'];
  // A role is met by learning any one of its moves.
  const ROLES = [
    ['hazards', 'Entry hazards', ['stealthrock', 'spikes', 'toxicspikes', 'stickyweb', 'ceaselessedge', 'stoneaxe']],
    ['removal', 'Hazard removal', ['rapidspin', 'defog', 'mortalspin', 'tidyup', 'courtchange']],
    ['pivot', 'Pivoting', ['uturn', 'voltswitch', 'flipturn', 'partingshot', 'teleport', 'chillyreception', 'batonpass', 'shedtail']],
    ['recovery', 'Recovery', ['recover', 'roost', 'slackoff', 'softboiled', 'moonlight', 'synthesis', 'morningsun',
      'milkdrink', 'shoreup', 'strengthsap', 'wish', 'healorder', 'junglehealing', 'lunarblessing']],
    ['setup', 'Setup', ['swordsdance', 'nastyplot', 'dragondance', 'calmmind', 'quiverdance', 'shellsmash', 'bulkup',
      'agility', 'rockpolish', 'autotomize', 'bellydrum', 'coil', 'tailglow', 'geomancy', 'shiftgear', 'victorydance',
      'tidyup', 'honeclaws', 'curse', 'clangoroussoul', 'noretreat', 'filletaway', 'takeheart']],
    ['priority', 'Priority', ['extremespeed', 'suckerpunch', 'bulletpunch', 'aquajet', 'machpunch', 'iceshard',
      'shadowsneak', 'quickattack', 'fakeout', 'firstimpression', 'jetpunch', 'vacuumwave', 'watershuriken',
      'accelerock', 'grassyglide', 'thunderclap', 'upperhand']],
    ['status', 'Status', ['willowisp', 'thunderwave', 'toxic', 'spore', 'sleeppowder', 'glare', 'nuzzle', 'yawn',
      'hypnosis', 'lovelykiss', 'stunspore']],
    ['phazing', 'Phazing', ['roar', 'whirlwind', 'dragontail', 'circlethrow']],
    ['disruption', 'Disruption', ['taunt', 'encore', 'disable']],
    ['cure', 'Team cure', ['healbell', 'aromatherapy', 'junglehealing', 'lunarblessing', 'sparklyswirl']],
    ['screens', 'Screens', ['reflect', 'lightscreen', 'auroraveil']],
    ['speed', 'Speed control', ['tailwind', 'trickroom', 'icywind', 'electroweb']],
  ].map(([id, label, moves]) => ({ id, label, moves }));

  // Alternate formes carry no tags of their own, so the base species' tags count too.
  const tagged = (tag) => (species, dex) => (species.tags || []).includes(tag) ||
    (dex.species.get(species.baseSpecies).tags || []).includes(tag);
  const GROUPS = [
    { id: 'evolved', label: 'Fully evolved', negative: 'Not fully evolved', test: (species) => !species.nfe },
    { id: 'mega', label: 'Mega & Primal', test: (species) => /^(Mega|Primal)/.test(species.forme || '') },
    { id: 'regional', label: 'Regional form', test: (species) => /^(Alola|Galar|Hisui|Paldea)/.test(species.forme || '') },
    { id: 'paradox', label: 'Paradox', test: tagged('Paradox') },
    { id: 'ultrabeast', label: 'Ultra Beast', test: tagged('Ultra Beast') },
    { id: 'sublegendary', label: 'Sub-Legendary', test: tagged('Sub-Legendary') },
    { id: 'restricted', label: 'Restricted Legendary', test: tagged('Restricted Legendary') },
    { id: 'mythical', label: 'Mythical', test: tagged('Mythical') },
  ];

  const statOf = (species, stat, gen) => {
    const base = species.baseStats;
    if (stat !== 'bst') return base[stat];
    // Generation 1 has one Special stat, stored in both fields.
    return base.hp + base.atk + base.def + base.spa + base.spe + (gen === 1 ? 0 : base.spd);
  };
  // `column`: the list already has this column. Others show their value in the first column.
  const SORTS = [
    { id: '', label: 'Tier', group: 'List' },
    { id: 'name', label: 'Name', group: 'List', column: true, ascending: true, value: (s) => s.id },
    { id: 'num', label: 'Dex number', group: 'List', short: 'No.', ascending: true, value: (s) => s.num },
    ...[['hp', 'HP'], ['atk', 'Attack'], ['def', 'Defense'], ['spa', 'Sp. Atk'], ['spd', 'Sp. Def'], ['spe', 'Speed'], ['bst', 'Base stat total']]
      .map(([id, label]) => ({ id, label, group: 'Base stats', column: true, value: (s, gen) => statOf(s, id, gen) })),
    { id: 'physbulk', label: 'Physical bulk (HP × Def)', group: 'Combined', short: 'HP×Def', value: (s) => s.baseStats.hp * s.baseStats.def },
    { id: 'specbulk', label: 'Special bulk (HP × SpD)', group: 'Combined', short: 'HP×SpD', value: (s) => s.baseStats.hp * s.baseStats.spd },
    { id: 'fastatk', label: 'Attack + Speed', group: 'Combined', short: 'Atk+Spe', value: (s) => s.baseStats.atk + s.baseStats.spe },
    { id: 'fastspa', label: 'Sp. Atk + Speed', group: 'Combined', short: 'SpA+Spe', value: (s) => s.baseStats.spa + s.baseStats.spe },
    { id: 'weight', label: 'Weight', group: 'Combined', short: 'kg', value: (s) => s.weightkg || 0 },
  ];

  const list = () => ({ include: [], exclude: [], any: false });
  const emptyFilters = () => ({
    // Few Pokémon have two given abilities, so those start as "any".
    types: list(), moves: list(), abilities: { ...list(), any: true }, groups: list(), roles: [],
    matchup: [], matchupMode: 'resist', stats: {}, tiers: [], gens: [],
  });
  const createState = () => ({ filters: emptyFilters(), sort: { key: '', reverse: false } });

  // Off, then included, then excluded, then off again.
  function cycle(group, value) {
    if (group.include.includes(value)) {
      group.include = group.include.filter((v) => v !== value);
      group.exclude = [...group.exclude, value];
    } else if (group.exclude.includes(value)) {
      group.exclude = group.exclude.filter((v) => v !== value);
    } else {
      group.include = [...group.include, value];
    }
  }
  const stateOf = (group, value) => (group.include.includes(value) ? 'include' : group.exclude.includes(value) ? 'exclude' : '');
  const remove = (group, value) => {
    group.include = group.include.filter((v) => v !== value);
    group.exclude = group.exclude.filter((v) => v !== value);
  };
  const toggle = (values, value) => (values.includes(value) ? values.filter((v) => v !== value) : [...values, value]);

  function setStat(filters, stat, edge, text) {
    const number = String(text).trim() === '' ? null : Number(text);
    const range = { min: null, max: null, ...filters.stats[stat] };
    range[edge] = number !== null && Number.isFinite(number) ? Math.max(0, Math.floor(number)) : null;
    if (range.min === null && range.max === null) delete filters.stats[stat];
    else filters.stats[stat] = range;
  }

  const rangeLabel = (name, { min, max }) => {
    if (min !== null && max !== null) return min === max ? `${name} ${min}` : `${name} ${min}–${max}`;
    return min !== null ? `${name} ${min}+` : `${name} up to ${max}`;
  };

  // Every active filter, as a removable label in plain words.
  function describe(filters, names = {}) {
    const chips = [];
    const add = (id, label, clear, negative = false) => chips.push({ id, label, clear, negative });
    for (const kind of ['types', 'moves', 'abilities', 'groups']) {
      const group = filters[kind];
      const name = (value) => (kind === 'moves' && names.move ? names.move(value) : value);
      for (const value of group.include) {
        const entry = kind === 'groups' && GROUPS.find((g) => g.id === value);
        add(`${kind}:${value}`, entry ? entry.label : name(value), () => remove(group, value));
      }
      for (const value of group.exclude) {
        const entry = kind === 'groups' && GROUPS.find((g) => g.id === value);
        add(`${kind}:${value}`, entry ? entry.negative || `Not ${entry.label}` : `${kind === 'moves' ? 'No' : 'Not'} ${name(value)}`,
          () => remove(group, value), true);
      }
    }
    for (const id of filters.roles) {
      add(`roles:${id}`, ROLES.find((role) => role.id === id).label, () => { filters.roles = filters.roles.filter((v) => v !== id); });
    }
    for (const type of filters.matchup) {
      add(`matchup:${type}`, filters.matchupMode === 'resist' ? `Resists ${type}` : `Not weak to ${type}`,
        () => { filters.matchup = filters.matchup.filter((v) => v !== type); });
    }
    for (const stat of STATS) {
      if (filters.stats[stat]) add(`stats:${stat}`, rangeLabel(STAT_NAMES[stat], filters.stats[stat]), () => { delete filters.stats[stat]; });
    }
    for (const tier of filters.tiers) add(`tiers:${tier}`, tier, () => { filters.tiers = filters.tiers.filter((v) => v !== tier); });
    for (const gen of filters.gens) add(`gens:${gen}`, `Gen ${gen}`, () => { filters.gens = filters.gens.filter((v) => v !== gen); });
    return chips;
  }
  const isActive = (filters) => describe(filters).length > 0;

  // Damage multiplier from typing alone: 0, 0.25, 0.5, 1, 2 or 4.
  function effectiveness(dex, types, attack) {
    return types.reduce((total, type) => {
      const taken = ((dex.types.get(type) || {}).damageTaken || {})[attack];
      return total * (taken === 1 ? 2 : taken === 2 ? 0.5 : taken === 3 ? 0 : 1);
    }, 1);
  }

  const wanted = (group, test) => !group.exclude.some(test) &&
    (!group.include.length || (group.any ? group.include.some(test) : group.include.every(test)));

  // `view` answers for the open format: dex, canLearn(species, move), hasAbility(species, name), tier(species).
  // Cheap checks run first; learnsets are walked last.
  function matches(view, species, filters) {
    const { dex } = view;
    if (!wanted(filters.types, (type) => species.types.includes(type))) return false;
    if (filters.tiers.length && !filters.tiers.includes(view.tier(species))) return false;
    if (filters.gens.length && !filters.gens.includes(species.gen)) return false;
    for (const stat of Object.keys(filters.stats)) {
      const { min, max } = filters.stats[stat];
      const value = statOf(species, stat, dex.gen);
      if ((min !== null && value < min) || (max !== null && value > max)) return false;
    }
    if (!wanted(filters.groups, (id) => GROUPS.find((group) => group.id === id).test(species, dex))) return false;
    const limit = filters.matchupMode === 'resist' ? 0.5 : 1;
    if (filters.matchup.some((type) => effectiveness(dex, species.types, type) > limit)) return false;
    if (!wanted(filters.abilities, (name) => view.hasAbility(species, name))) return false;
    if (!wanted(filters.moves, (move) => view.canLearn(species, move))) return false;
    return filters.roles.every((id) => ROLES.find((role) => role.id === id).moves.some((move) => view.canLearn(species, move)));
  }

  function sortRows(rows, species, sort, gen) {
    const rule = SORTS.find((entry) => entry.id === sort.key);
    if (!rule || !rule.value) return rows;
    const direction = (rule.ascending ? 1 : -1) * (sort.reverse ? -1 : 1);
    // The sort is stable, so ties keep tier order.
    return rows.map((row) => [row, rule.value(species(row[1]), gen)])
      .sort((a, b) => (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0) * direction)
      .map(([row]) => row);
  }

  // A header with nothing under it is left out.
  const dropEmptyHeaders = (rows) => rows.filter((row, i) => row[0] !== 'header' || (rows[i + 1] && rows[i + 1][0] !== 'header'));

  // Filters and orders the client's own result rows: [type, id, ...]. `typed`: the search box has
  // text, so the client's relevance order and its filter suggestions stay.
  function refine(rows, { view, species, illegal, state, typed }) {
    const active = isActive(state.filters);
    const sorting = Boolean(state.sort.key);
    const passes = (row) => !active || matches(view, species(row[1]), state.filters);
    const isPokemon = (row) => row[0] === 'pokemon';
    const isIllegal = (row) => isPokemon(row) && Boolean(illegal && illegal[row[1]]);
    if (!active && (!sorting || typed)) {
      return { rows, count: rows.filter((row) => isPokemon(row) && !isIllegal(row)).length };
    }
    const none = ['html', '<em>No Pokémon match. Remove a filter to see more.</em>'];
    if (typed) {
      const kept = dropEmptyHeaders(rows.filter((row) => !isPokemon(row) || passes(row)));
      return { rows: kept.length ? kept : [none], count: kept.filter((row) => isPokemon(row) && !isIllegal(row)).length };
    }
    const lead = rows.filter((row) => row[0] === 'sortpokemon');
    const rest = rows.filter((row) => row[0] !== 'sortpokemon');
    let legal = rest.filter((row) => !isIllegal(row) && (!isPokemon(row) || passes(row)));
    if (sorting) legal = sortRows(legal.filter(isPokemon), species, state.sort, view.dex.gen);
    legal = dropEmptyHeaders(legal);
    const count = legal.filter(isPokemon).length;
    // Filters answer "what can I use here", so Pokémon the format bans are only listed without them.
    const banned = active ? [] : sortRows(rest.filter(isIllegal), species, state.sort, view.dex.gen);
    if (!count) return { rows: [...lead, none], count };
    return { rows: [...lead, ...legal, ...(banned.length ? [['header', 'Illegal results'], ...banned] : [])], count };
  }

  // Best matches for a typed name: whole name, then start of name, start of a word, anywhere.
  function suggest(options, query, limit = 7) {
    const id = (text) => text.toLowerCase().replace(/[^a-z0-9]+/g, '');
    const q = id(query);
    if (!q) return [];
    const rank = (name) => {
      const whole = id(name);
      if (whole === q) return 0;
      if (whole.startsWith(q)) return 1;
      if (name.split(/[\s-]+/).some((word) => id(word).startsWith(q))) return 2;
      return whole.includes(q) ? 3 : -1;
    };
    return options.map((name) => [rank(name), name]).filter(([r]) => r >= 0)
      .sort((a, b) => a[0] - b[0] || a[1].localeCompare(b[1])).slice(0, limit).map(([, name]) => name);
  }

  const sortTiers = (tiers) => {
    const rank = (tier) => { const i = TIER_ORDER.indexOf(tier); return i < 0 ? TIER_ORDER.length : i; };
    return [...tiers].sort((a, b) => rank(a) - rank(b));
  };

  return { TYPES, STATS, STAT_NAMES, ROLES, GROUPS, SORTS, createState, emptyFilters, cycle, stateOf, remove, toggle, setStat,
    describe, isActive, effectiveness, matches, refine, suggest, sortTiers };
}

// Adds the controls to the Pokémon picker that installTeamEditor builds, and routes the client's
// list through the rules above. State is kept per team until the client reloads.
function installPokemonFilter(createCore) {
  if (window.__SD_POKEMON_FILTER || !document.body) return true;
  window.__SD_POKEMON_FILTER = true;
  const core = createCore();
  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const button = (className, text, onClick) => {
    const node = el('button', className, text);
    node.type = 'button';
    node.addEventListener('click', onClick);
    return node;
  };
  const icon = (name) => el('i', `fa ${name}`);
  // Writes only on change, so the observer that called us settles instead of looping.
  const setText = (node, text) => { if (node.textContent !== text) node.textContent = text; };
  const setAttr = (node, name, value) => { if (node.getAttribute(name) !== value) node.setAttribute(name, value); };
  const setHidden = (node, hidden) => { if (node.hidden !== hidden) node.hidden = hidden; };

  const getRoom = () => window.app && app.rooms && app.rooms.teambuilder;
  const states = new WeakMap(); // team -> { filters, sort, typed }
  const counts = new WeakMap(); // search -> Pokémon listed, or null while it lists something else
  const engines = new WeakSet();
  const rooms = new WeakSet();
  const LISTS = ['type', 'ability']; // sorting by these lists types or abilities, not Pokémon
  let open = false;
  let pane = null; // { node, room, team, format, sync }

  function stateFor(team) {
    if (!states.has(team)) states.set(team, { ...core.createState(), typed: [] });
    return states.get(team);
  }

  // What the open format offers. Built once per format from the client's legal list.
  let cached = null;
  function viewOf(room) {
    const typed = room.search.engine.typedSearch;
    const format = room.curTeam.format || 'gen9';
    if (cached && cached.format === format) return cached;
    const dex = typed.dex;
    const learned = new Map();
    const view = {
      format, dex,
      species: (id) => dex.species.get(id),
      tier: (species) => typed.getTier(species),
      hasAbility: (species, name) => Dex.hasAbility(species, name),
      canLearn: (species, move) => {
        const key = `${species.id}|${move}`;
        if (!learned.has(key)) learned.set(key, typed.canLearn(species.id, move));
        return learned.get(key);
      },
    };
    const legal = (typed.baseResults || typed.getBaseResults()).filter((row) => row[0] === 'pokemon').map((row) => dex.species.get(row[1]));
    const anyLearns = new Map();
    view.learnable = (move) => {
      if (!anyLearns.has(move)) anyLearns.set(move, legal.some((species) => view.canLearn(species, move)));
      return anyLearns.get(move);
    };
    view.types = core.TYPES.filter((type) => (dex.types.get(type) || {}).exists);
    view.tiers = core.sortTiers(new Set(legal.map((species) => view.tier(species)).filter((tier) => tier && tier !== 'Illegal')));
    if (view.tiers.length > 30) view.tiers = []; // Metronome Battle shows Dex numbers in place of tiers
    view.gens = [...new Set(legal.map((species) => species.gen))].filter((gen) => gen > 0).sort((a, b) => a - b);
    view.groups = core.GROUPS.filter((group) => {
      const members = legal.filter((species) => group.test(species, dex)).length;
      return members > 0 && members < legal.length;
    });
    view.roles = core.ROLES.map((role) => ({ ...role, moves: role.moves.filter(view.learnable) })).filter((role) => role.moves.length);
    view.abilities = dex.gen < 3 ? [] : [...new Set(legal.flatMap((species) => Object.values(species.abilities)))]
      .filter((name) => name && name !== 'No Ability').sort();
    view.moves = Object.keys(window.BattleMovedex || {}).map((id) => dex.moves.get(id))
      .filter((move) => move.exists !== false && !move.isZ && !move.isMax && !(move.gen > dex.gen));
    cached = view;
    return view;
  }

  function refresh(room) {
    const { search } = room;
    search.engine.results = null;
    room.$chart.scrollTop(0);
    search.find(search.q || '');
    if (search.q) room.$chart.find('a').first().addClass('hover');
    update();
  }

  // Wraps one search instance; the client makes a new one whenever it redraws the editor.
  function attach(room) {
    const { search } = room;
    const { engine } = search;
    if (engines.has(engine)) return;
    engines.add(engine);
    const native = { searchFind: search.find, find: engine.find, toggleSort: engine.toggleSort,
      addFilter: engine.addFilter, removeFilter: engine.removeFilter, getTier: engine.getTier };
    const listing = () => engine.typedSearch && engine.typedSearch.searchType === 'pokemon' && room.curTeam;
    const rule = () => core.SORTS.find((entry) => entry.id === stateFor(room.curTeam).sort.key);

    search.find = function (query, firstElem) {
      if (listing() && !LISTS.includes(engine.sortCol)) {
        const state = stateFor(room.curTeam);
        engine.sortCol = search.sortCol = state.sort.key || null;
        engine.reverseSort = state.sort.reverse;
        engine.firstPokemonColumn = rule().short || 'Tier';
        // The client lists the current Pokémon first; that must not slip past the filters.
        if (firstElem && core.isActive(state.filters)) {
          const view = viewOf(room);
          if (!core.matches(view, view.species(firstElem), state.filters)) firstElem = undefined;
        }
      }
      return native.searchFind.call(this, query, firstElem);
    };
    engine.find = function (query) {
      if (!listing() || LISTS.includes(this.sortCol)) {
        counts.set(search, null);
        return native.find.call(this, query);
      }
      // The client only knows its own sort columns, so it returns tier order and refine() sorts.
      const column = this.sortCol;
      this.sortCol = null;
      try {
        if (!native.find.call(this, query)) return false;
      } finally {
        this.sortCol = column;
      }
      const view = viewOf(room);
      const refined = core.refine(this.results, { view, species: view.species, illegal: this.typedSearch.illegalReasons,
        state: stateFor(room.curTeam), typed: Boolean(this.query) });
      this.results = refined.rows;
      this.selection = this.getFirstResultIndex();
      counts.set(search, refined.count);
      return true;
    };
    engine.toggleSort = function (column) {
      if (!listing()) return native.toggleSort.call(this, column);
      const { sort } = stateFor(room.curTeam);
      if (LISTS.includes(column)) {
        if (!LISTS.includes(this.sortCol)) this.sortCol = null;
        return native.toggleSort.call(this, column);
      }
      // As in the client: first click, reversed, then back to tiers.
      if (!column || (sort.key === column && sort.reverse)) Object.assign(sort, { key: '', reverse: false });
      else if (sort.key === column) sort.reverse = true;
      else Object.assign(sort, { key: column, reverse: false });
      this.sortCol = sort.key || null;
      this.results = null;
    };
    // A type, move, ability or tier picked from the search box joins the same filters.
    engine.addFilter = function (entry) {
      const kind = { type: 'types', move: 'moves', ability: 'abilities', tier: 'tiers' }[entry[0]];
      if (!listing() || !kind) return native.addFilter.call(this, entry);
      const state = stateFor(room.curTeam);
      let value = entry[1];
      if (kind === 'types') value = core.TYPES.find((type) => toID(type) === toID(value));
      if (kind === 'moves') value = toID(value);
      if (kind === 'abilities') value = this.dex.abilities.get(value).name;
      if (kind === 'tiers') value = viewOf(room).tiers.find((tier) => toID(tier) === toID(value));
      if (!value) return native.addFilter.call(this, entry);
      if (kind === 'tiers') {
        if (!state.filters.tiers.includes(value)) state.filters.tiers = [...state.filters.tiers, value];
      } else {
        core.remove(state.filters[kind], value);
        state.filters[kind].include = [...state.filters[kind].include, value];
      }
      state.typed = [...state.typed.filter((id) => id !== `${kind}:${value}`), `${kind}:${value}`];
      if (LISTS.includes(this.sortCol)) this.sortCol = null;
      this.results = null;
      return true;
    };
    // Backspace in an empty search box undoes filters typed there, never ones set in the pane.
    engine.removeFilter = function (entry) {
      if (native.removeFilter.call(this, entry)) return true;
      if (entry || !listing()) return false;
      const state = stateFor(room.curTeam);
      while (state.typed.length) {
        const id = state.typed.pop();
        const chip = core.describe(state.filters).find((c) => c.id === id);
        if (!chip) continue;
        chip.clear();
        this.results = null;
        return true;
      }
      return false;
    };
    engine.getTier = function (species) {
      const sort = listing() && !this.query && rule();
      return sort && sort.short ? String(sort.value(species, this.dex.gen)) : native.getTier.call(this, species);
    };

    // The client filled this list before it was wrapped.
    const state = room.curTeam && stateFor(room.curTeam);
    if (listing() && search.q !== undefined) {
      if (core.isActive(state.filters) || state.sort.key) refresh(room);
      else counts.set(search, engine.results.filter((row) => row[0] === 'pokemon' && !(engine.typedSearch.illegalReasons || {})[row[1]]).length);
    }
  }

  function setOpen(value, focus) {
    if (open === value) return;
    open = value;
    update();
    if (!focus) return;
    const target = open ? pane && pane.node.querySelector('button, input') :
      document.querySelector('#room-teambuilder .sd-pf-open');
    if (target) target.focus({ preventScroll: true });
  }

  /* ----- Controls in the picker header: open the pane, sort, count, active filters ----- */

  function buildBar(picker) {
    const head = picker.querySelector('.sd-te-picker-head');
    const change = (action) => {
      const room = getRoom();
      if (!room || !room.curTeam || !room.search) return;
      action(stateFor(room.curTeam), room);
      refresh(room);
    };
    const toggleButton = button('sd-pf-open', undefined, () => setOpen(!open, true));
    toggleButton.setAttribute('aria-controls', 'sd-pf-pane');
    toggleButton.append(icon('fa-filter'), el('span', '', 'Filters'), el('span', 'sd-pf-badge'));

    const row = el('div', 'sd-pf-sortrow');
    const count = el('span', 'sd-pf-count');
    count.setAttribute('role', 'status');
    const label = el('label', 'sd-pf-sort');
    const select = el('select');
    for (const name of [...new Set(core.SORTS.map((entry) => entry.group))]) {
      const group = el('optgroup');
      group.label = name;
      for (const entry of core.SORTS.filter((e) => e.group === name)) {
        const option = el('option', '', entry.label);
        option.value = entry.id;
        group.append(option);
      }
      select.append(group);
    }
    select.addEventListener('change', (event) => {
      event.stopPropagation();
      change((state, room) => {
        Object.assign(state.sort, { key: select.value, reverse: false });
        if (LISTS.includes(room.search.engine.sortCol)) room.search.engine.sortCol = null;
      });
    });
    label.append(el('span', '', 'Sort by'), select);
    const direction = button('sd-pf-direction', undefined, () => change((state) => { state.sort.reverse = !state.sort.reverse; }));
    direction.append(icon('fa-sort-amount-desc'));
    row.append(count, label, direction);

    const chips = el('div', 'sd-pf-chips');
    chips.setAttribute('role', 'group');
    chips.setAttribute('aria-label', 'Active filters');
    head.append(toggleButton, row, chips);
  }

  function clearFilters() {
    const room = getRoom();
    if (!room || !room.curTeam) return;
    const state = stateFor(room.curTeam);
    state.filters = core.emptyFilters();
    state.typed = [];
    if (pane) pane.reset();
    refresh(room);
  }

  function syncBar(picker, room, listing) {
    const toggleButton = picker.querySelector('.sd-pf-open');
    const row = picker.querySelector('.sd-pf-sortrow');
    const chips = picker.querySelector('.sd-pf-chips');
    setHidden(toggleButton, !listing);
    setHidden(row, !listing);
    if (!listing) return setHidden(chips, true);
    const { filters, sort } = stateFor(room.curTeam);
    const view = viewOf(room);
    const active = core.describe(filters, { move: (id) => view.dex.moves.get(id).name });
    setAttr(toggleButton, 'aria-expanded', String(open));
    const badge = toggleButton.querySelector('.sd-pf-badge');
    setText(badge, active.length ? String(active.length) : '');
    setHidden(badge, !active.length);

    const count = counts.get(room.search);
    setText(row.querySelector('.sd-pf-count'), typeof count === 'number' ? `${count.toLocaleString()} Pokémon` : '');
    const select = row.querySelector('select');
    if (select.value !== sort.key) select.value = sort.key;
    const direction = row.querySelector('.sd-pf-direction');
    const rule = core.SORTS.find((entry) => entry.id === sort.key);
    const rising = Boolean(rule.ascending) !== sort.reverse;
    if (direction.disabled !== !sort.key) direction.disabled = !sort.key;
    const text = !sort.key ? 'Tier order' : sort.key === 'name' ? (rising ? 'A to Z' : 'Z to A') : rising ? 'Lowest first' : 'Highest first';
    setAttr(direction, 'title', text);
    setAttr(direction, 'aria-label', `${text}${sort.key ? '. Reverse the order' : ''}`);
    setAttr(direction.firstChild, 'class', `fa fa-sort-amount-${rising ? 'asc' : 'desc'}`);

    setHidden(chips, !active.length);
    const key = JSON.stringify(active.map((chip) => [chip.id, chip.label]));
    if (chips.dataset.key === key) return;
    chips.dataset.key = key;
    chips.replaceChildren(...active.map((chip) => {
      const node = button(`sd-pf-chip${chip.negative ? ' sd-pf-not' : ''}`, undefined, () => {
        chip.clear();
        if (pane) pane.reset();
        refresh(getRoom());
        const next = document.querySelector('#room-teambuilder .sd-pf-chip') || document.querySelector('#room-teambuilder .sd-pf-open');
        if (next) next.focus({ preventScroll: true });
      });
      node.dataset.filter = chip.id;
      node.setAttribute('aria-label', `Remove filter: ${chip.label}`);
      node.append(el('span', '', chip.label), icon('fa-times'));
      return node;
    }));
    if (active.length) chips.append(button('sd-pf-clear', 'Clear all', clearFilters));
  }

  /* ----- The filter pane ----- */

  function buildPane(room) {
    const view = viewOf(room);
    const team = room.curTeam;
    const state = stateFor(team);
    const filters = () => state.filters;
    const apply = () => refresh(getRoom());
    const syncs = [];
    const resets = [];
    const node = el('section', 'sd-pf-pane');
    node.id = 'sd-pf-pane';
    node.setAttribute('aria-label', 'Filter Pokémon');
    // Showdown has page-wide shortcuts and form handlers; typing here is only for this pane.
    for (const name of ['keydown', 'keyup', 'keypress', 'change', 'input', 'submit']) {
      node.addEventListener(name, (event) => {
        if (name === 'keydown' && event.key === 'Escape' && !event.defaultPrevented) setOpen(false, true);
        if (name === 'input') focused = event.target; // focusin doesn't fire while the window is inactive
        event.stopPropagation();
      });
    }

    const head = el('div', 'sd-pf-head');
    const clear = button('sd-pf-clear', 'Clear all', clearFilters);
    syncs.push(() => setHidden(clear, !core.isActive(filters())));
    const done = button('sd-pf-done', 'Done', () => setOpen(false, true));
    head.append(el('h2', '', 'Filters'), clear, done);
    const body = el('div', 'sd-pf-body');
    node.append(head, body);

    function section(title, note) {
      const box = el('section', 'sd-pf-section');
      box.setAttribute('role', 'group');
      box.setAttribute('aria-label', title);
      const top = el('div', 'sd-pf-section-head');
      top.append(el('h3', '', title));
      box.append(top);
      if (note) box.append(el('p', 'sd-pf-note', note));
      body.append(box);
      return { box, top };
    }
    // Two exclusive choices, e.g. All / Any.
    function choice(top, label, options, get, set) {
      const group = el('div', 'sd-pf-choice');
      group.setAttribute('role', 'group');
      group.setAttribute('aria-label', label);
      for (const [value, text, title] of options) {
        const option = button('', text, () => { set(value); apply(); });
        option.title = title;
        syncs.push(() => setAttr(option, 'aria-pressed', String(get() === value)));
        group.append(option);
      }
      top.append(group);
    }
    const allOrAny = (top, label, kind) => choice(top, label, [[false, 'All', 'Match every one chosen'], [true, 'Any', 'Match at least one chosen']],
      () => filters()[kind].any, (value) => { filters()[kind].any = value; });
    function option(className, text, onClick, getState) {
      const node = button(`sd-pf-option ${className}`, text, () => { onClick(); apply(); });
      syncs.push(() => {
        const value = getState();
        setAttr(node, 'data-state', value);
        setAttr(node, 'aria-pressed', String(value === 'include'));
        setAttr(node, 'aria-label', value === 'exclude' ? `${text}, excluded` : text);
      });
      return node;
    }
    const tri = (className, text, kind, value) => option(className, text, () => core.cycle(filters()[kind], value), () => core.stateOf(filters()[kind], value));

    const types = section('Type', 'Click to include, again to exclude.');
    allOrAny(types.top, 'Types to match', 'types');
    const typeGrid = el('div', 'sd-pf-types');
    typeGrid.append(...view.types.map((type) => tri(`sd-pf-type sd-t-${type}`, type, 'types', type)));
    types.box.append(typeGrid);

    const matchup = section('Defensive matchup', 'From typing only, without abilities.');
    choice(matchup.top, 'Matchup to require', [['resist', 'Resists', 'Resists or is immune to every type chosen'], ['notweak', 'Not weak', 'Takes neutral damage or less from every type chosen']],
      () => filters().matchupMode, (value) => { filters().matchupMode = value; });
    const matchupGrid = el('div', 'sd-pf-types');
    matchupGrid.append(...view.types.map((type) => option(`sd-pf-type sd-t-${type}`, type,
      () => { filters().matchup = core.toggle(filters().matchup, type); }, () => (filters().matchup.includes(type) ? 'include' : ''))));
    matchup.box.append(matchupGrid);

    // A search box that adds names as tokens. Clicking a token flips it between included and excluded.
    function picker({ box, top }, kind, noun, find, nameOf, toValue) {
      allOrAny(top, `${noun}s to match`, kind);
      const wrap = el('div', 'sd-pf-search');
      const input = el('input', 'textbox');
      input.type = 'text';
      input.autocomplete = 'off';
      input.spellcheck = false;
      input.placeholder = `Add ${noun === 'ability' ? 'an ability' : `a ${noun}`}`;
      const listId = `sd-pf-${kind}-list`;
      for (const [name, value] of Object.entries({ role: 'combobox', 'aria-label': input.placeholder, 'aria-autocomplete': 'list', 'aria-controls': listId, 'aria-expanded': 'false' })) input.setAttribute(name, value);
      const menu = el('ul', 'sd-pf-menu');
      menu.id = listId;
      menu.setAttribute('role', 'listbox');
      menu.hidden = true;
      let found = [];
      let current = 0;
      const highlight = () => {
        [...menu.children].forEach((item, i) => setAttr(item, 'aria-selected', String(i === current && found.length > 0)));
        if (found.length && !menu.hidden) input.setAttribute('aria-activedescendant', `${listId}-${current}`);
        else input.removeAttribute('aria-activedescendant');
      };
      const close = () => { menu.hidden = true; input.setAttribute('aria-expanded', 'false'); highlight(); };
      const add = (name) => {
        const value = toValue(name);
        const group = filters()[kind];
        if (!core.stateOf(group, value)) group.include = [...group.include, value];
        input.value = '';
        close();
        apply();
      };
      input.addEventListener('input', () => {
        found = find(input.value);
        current = 0;
        menu.replaceChildren(...found.map((name, i) => {
          const item = el('li', '', name);
          item.id = `${listId}-${i}`;
          item.setAttribute('role', 'option');
          // mousedown, so the input keeps focus for the next one.
          item.addEventListener('mousedown', (event) => { event.preventDefault(); add(name); });
          return item;
        }));
        const empty = input.value.trim() && !found.length;
        if (empty) menu.append(el('li', 'sd-pf-nothing', `No ${noun} by that name in this format.`));
        menu.hidden = !found.length && !empty;
        input.setAttribute('aria-expanded', String(!menu.hidden));
        highlight();
      });
      input.addEventListener('blur', close);
      input.addEventListener('keydown', (event) => {
        if (menu.hidden || !found.length) {
          if (event.key === 'Escape' && input.value) { event.preventDefault(); input.value = ''; close(); }
          return;
        }
        if (event.key === 'ArrowDown') current = (current + 1) % found.length;
        else if (event.key === 'ArrowUp') current = (current + found.length - 1) % found.length;
        else if (event.key === 'Enter') { event.preventDefault(); return add(found[current]); }
        else if (event.key === 'Escape') { event.preventDefault(); return close(); }
        else return;
        event.preventDefault();
        highlight();
      });
      resets.push(() => { input.value = ''; close(); });
      wrap.append(input, menu);
      const tokens = el('div', 'sd-pf-tokens');
      syncs.push(() => {
        const group = filters()[kind];
        const key = JSON.stringify([group.include, group.exclude]);
        if (tokens.dataset.key === key) return;
        tokens.dataset.key = key;
        setHidden(tokens, !group.include.length && !group.exclude.length);
        tokens.replaceChildren(...[...group.include, ...group.exclude].map((value) => {
          const excluded = group.exclude.includes(value);
          const token = el('span', 'sd-pf-token');
          token.dataset.state = excluded ? 'exclude' : 'include';
          const name = nameOf(value);
          const flip = button('', excluded ? `Not ${name}` : name, () => {
            core.remove(group, value);
            const to = excluded ? 'include' : 'exclude';
            group[to] = [...group[to], value];
            apply();
          });
          flip.title = excluded ? 'Click to include' : 'Click to exclude';
          const drop = button('', undefined, () => { core.remove(group, value); apply(); input.focus({ preventScroll: true }); });
          drop.setAttribute('aria-label', `Remove ${name}`);
          drop.append(icon('fa-times'));
          token.append(flip, drop);
          return token;
        }));
      });
      box.append(wrap, tokens);
    }

    const moves = section('Moves');
    const moveName = (id) => view.dex.moves.get(id).name;
    const aliases = window.BattleAliases || {};
    picker(moves, 'moves', 'move', (query) => {
      const names = core.suggest(view.moves.map((move) => move.name), query, 40).filter((name) => view.learnable(toID(name)));
      const alias = toID(aliases[toID(query)] || '');
      const first = alias && alias in (window.BattleMovedex || {}) && view.learnable(alias) ? [moveName(alias)] : [];
      return [...new Set([...first, ...names])].slice(0, 7);
    }, moveName, (name) => toID(name));
    if (view.roles.length) {
      const roles = el('div', 'sd-pf-options');
      for (const role of view.roles) {
        const item = option('', role.label, () => { filters().roles = core.toggle(filters().roles, role.id); }, () => (filters().roles.includes(role.id) ? 'include' : ''));
        item.title = `Learns any of: ${role.moves.map(moveName).join(', ')}`;
        roles.append(item);
      }
      moves.box.append(el('p', 'sd-pf-sub', 'Can do this job'), roles);
    }

    if (view.abilities.length) {
      picker(section('Ability'), 'abilities', 'ability', (query) => core.suggest(view.abilities, query), (name) => name, (name) => name);
    }

    const stats = section('Base stats', 'Lowest and highest allowed.');
    const grid = el('div', 'sd-pf-stats');
    for (const stat of core.STATS) {
      if (view.dex.gen === 1 && stat === 'spd') continue;
      const name = view.dex.gen === 1 && stat === 'spa' ? 'Spc' : core.STAT_NAMES[stat];
      const row = el('div', 'sd-pf-stat');
      row.dataset.stat = stat;
      row.append(el('span', '', name));
      for (const edge of ['min', 'max']) {
        const input = el('input', 'textbox');
        input.type = 'number';
        input.min = '0';
        input.max = stat === 'bst' ? '1200' : '255';
        input.step = '5';
        input.dataset.edge = edge;
        input.placeholder = edge === 'min' ? 'Min' : 'Max';
        input.setAttribute('aria-label', `${name} ${edge === 'min' ? 'minimum' : 'maximum'}`);
        input.addEventListener('input', () => { core.setStat(filters(), stat, edge, input.value); apply(); });
        const write = () => {
          const value = (filters().stats[stat] || {})[edge];
          input.value = value === null || value === undefined ? '' : String(value);
        };
        // Never rewrite a field while it is being typed in.
        syncs.push(() => { if (document.activeElement !== input) write(); });
        resets.push(write);
        row.append(input);
      }
      grid.append(row);
    }
    stats.box.append(grid);

    if (view.tiers.length > 1) {
      const tiers = el('div', 'sd-pf-options');
      tiers.append(...view.tiers.map((tier) => option('', tier, () => { filters().tiers = core.toggle(filters().tiers, tier); },
        () => (filters().tiers.includes(tier) ? 'include' : ''))));
      section('Tier', 'Any of the tiers chosen.').box.append(tiers);
    }
    if (view.groups.length) {
      const groups = section('Category', 'Click to include, again to exclude.');
      allOrAny(groups.top, 'Categories to match', 'groups');
      const options = el('div', 'sd-pf-options');
      options.append(...view.groups.map((group) => tri('', group.label, 'groups', group.id)));
      groups.box.append(options);
    }
    if (view.gens.length > 1) {
      const gens = el('div', 'sd-pf-options');
      gens.append(...view.gens.map((gen) => {
        const item = option('sd-pf-gen', String(gen), () => { filters().gens = core.toggle(filters().gens, gen); }, () => (filters().gens.includes(gen) ? 'include' : ''));
        return item;
      }));
      section('Introduced in generation').box.append(gens);
    }

    let scroll = 0;
    body.addEventListener('scroll', () => { if (body.isConnected) scroll = body.scrollTop; });
    return { node, team, format: view.format,
      sync: () => syncs.forEach((run) => run()),
      reset: () => resets.forEach((run) => run()),
      restore: () => { body.scrollTop = scroll; } };
  }

  let focused = null; // the pane control in use, so a client redraw doesn't drop it
  document.addEventListener('focusin', (event) => {
    focused = pane && pane.node.contains(event.target) ? event.target : null;
  });

  function syncPane(wrapper, room, listing) {
    const shown = open && listing;
    if (shown) {
      const format = room.curTeam.format || 'gen9';
      if (!pane || pane.team !== room.curTeam || pane.format !== format) {
        if (pane) pane.node.remove();
        pane = buildPane(room);
      }
      if (pane.node.parentElement !== wrapper) {
        const back = focused;
        wrapper.append(pane.node);
        pane.restore();
        if (back && pane.node.contains(back)) back.focus({ preventScroll: true });
      }
      pane.sync();
    } else if (pane && pane.node.isConnected) {
      pane.node.remove();
    }
    if (shown) setAttr(wrapper, 'data-sd-filters', 'open');
    else if (wrapper.hasAttribute('data-sd-filters')) wrapper.removeAttribute('data-sd-filters');
  }

  function update() {
    if (!document.documentElement.classList.contains('sd-launcher-shell')) return;
    const room = getRoom();
    const wrapper = document.querySelector('#room-teambuilder > .teamwrapper');
    if (!room || !room.curTeam || !room.curSet || !wrapper || !room.search || !room.search.engine) return;
    const picker = wrapper.querySelector(':scope > .sd-te-picker');
    if (!picker) return;
    try {
      if (!rooms.has(room)) {
        rooms.add(room);
        const { chartSet } = room;
        room.chartSet = function (...args) {
          // Choosing a Pokémon goes on to its item, so give the editor back before focus moves.
          if (this.curChartType === 'pokemon' && open) setOpen(false);
          return chartSet.apply(this, args);
        };
      }
      const listing = room.curChartType === 'pokemon' && Boolean(room.search.engine.typedSearch) &&
        room.search.engine.typedSearch.searchType === 'pokemon';
      // Tiers differ between formats; one the new format lacks would hide everything.
      if (listing) {
        const { filters } = stateFor(room.curTeam);
        const { tiers } = viewOf(room);
        if (filters.tiers.some((tier) => !tiers.includes(tier))) filters.tiers = filters.tiers.filter((tier) => tiers.includes(tier));
      }
      attach(room);
      if (!listing && room.curChartType !== 'pokemon') open = false;
      if (!picker.querySelector('.sd-pf-open')) buildBar(picker);
      syncBar(picker, room, listing);
      syncPane(wrapper, room, listing);
    } catch (e) {
      // The client's own list stays usable; the live test reads this.
      window.__SD_POKEMON_FILTER_ERROR = String((e && e.stack) || e);
    }
  }
  new MutationObserver(update).observe(document.body, { childList: true, subtree: true });
  // The client changes fields without always changing the page.
  for (const name of ['focusin', 'click']) document.addEventListener(name, (event) => {
    if (event.target.closest && event.target.closest('#room-teambuilder')) queueMicrotask(update);
  });
  update();
  return true;
}

const pokemonFilterScript = () => `(${installPokemonFilter})(${createFilterCore})`;

module.exports = { createFilterCore, pokemonFilterScript };
