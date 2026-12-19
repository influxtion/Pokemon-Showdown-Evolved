'use strict';

// Team lab analysis: type charts, roles, speed tiers, damage and 1-on-1 matchup estimates.
// @smogon/calc does stats, speed and damage; the practice simulator, when present, reads export
// text, writes it back, checks legality and names sprites. Everything arriving here is checked:
// sets come from the renderer and the usage-set download, not only from the simulator.
// Runs in team-lab-worker.js so long matchup tables never block the main process.

const STATS = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'];
const BOOST_STATS = ['atk', 'def', 'spa', 'spd', 'spe'];
const MAX_TEXT = 12000;
const MAX_THREATS = 120;
const FORMAT = /^gen[1-9][a-z0-9]{0,60}$/;
const MIN_GEN = 3;
const WEATHERS = { 9: ['Sun', 'Rain', 'Sand', 'Snow'], old: ['Sun', 'Rain', 'Sand', 'Hail'] };
const TERRAINS = ['Electric', 'Grassy', 'Psychic', 'Misty'];
const STATUSES = ['', 'brn', 'par', 'psn', 'tox', 'slp', 'frz'];

const toID = (value) => String(value ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '');
const text = (value, max) => (typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max) : '');
const int = (value, min, max, fallback) => (Number.isInteger(value) && value >= min && value <= max ? value : fallback);
const pct = (n) => Math.round(n * 1000) / 10;
const first = (value) => (Array.isArray(value) ? value[0] : value);

// Types an ability makes a Pokémon immune to, or scales damage from. Absorb abilities that only
// redirect in older generations are corrected in defenseCell.
const ABILITY_IMMUNE = {
  levitate: 'Ground', eartheater: 'Ground', flashfire: 'Fire', wellbakedbody: 'Fire', waterabsorb: 'Water',
  stormdrain: 'Water', dryskin: 'Water', voltabsorb: 'Electric', lightningrod: 'Electric', motordrive: 'Electric',
  sapsipper: 'Grass',
};
const REDIRECT_ONLY_BEFORE_GEN5 = new Set(['lightningrod', 'stormdrain']);
const ABILITY_SCALE = {
  thickfat: { Fire: 0.5, Ice: 0.5 }, heatproof: { Fire: 0.5 }, waterbubble: { Fire: 0.5 },
  purifyingsalt: { Ghost: 0.5 }, dryskin: { Fire: 1.25 }, fluffy: { Fire: 2 },
};
const ATE = { pixilate: 'Fairy', refrigerate: 'Ice', aerilate: 'Flying', galvanize: 'Electric' };
const OGERPON = { 'Ogerpon-Wellspring': 'Water', 'Ogerpon-Hearthflame': 'Fire', 'Ogerpon-Cornerstone': 'Rock' };
const TAUROS = { 'Tauros-Paldea-Blaze': 'Fire', 'Tauros-Paldea-Aqua': 'Water' };

// What a team can do, by move (and a few items and abilities). Doubles adds its own staples.
const ROLES = [
  { id: 'hazards', label: 'Entry hazards', moves: ['stealthrock', 'spikes', 'toxicspikes', 'stickyweb', 'stoneaxe', 'ceaselessedge'] },
  { id: 'removal', label: 'Hazard removal', moves: ['rapidspin', 'defog', 'mortalspin', 'tidyup', 'courtchange'], abilities: ['magicbounce'] },
  { id: 'pivot', label: 'Pivoting', moves: ['uturn', 'voltswitch', 'flipturn', 'partingshot', 'teleport', 'chillyreception', 'shedtail', 'batonpass'] },
  { id: 'priority', label: 'Priority attacks', priority: true },
  { id: 'speed', label: 'Speed control', moves: ['tailwind', 'trickroom', 'icywind', 'electroweb', 'thunderwave', 'glare', 'nuzzle', 'stickyweb', 'rocktomb', 'bulldoze', 'scaryface'], items: ['choicescarf'] },
  { id: 'setup', label: 'Setup', moves: ['swordsdance', 'nastyplot', 'calmmind', 'dragondance', 'quiverdance', 'shellsmash', 'bulkup', 'irondefense', 'curse', 'coil', 'bellydrum', 'agility', 'rockpolish', 'victorydance', 'filletaway', 'clangoroussoul', 'noretreat', 'geomancy', 'tailglow', 'shiftgear', 'tidyup', 'growth', 'workup', 'cosmicpower', 'trailblaze', 'flamecharge'] },
  { id: 'recovery', label: 'Recovery', moves: ['recover', 'roost', 'slackoff', 'softboiled', 'moonlight', 'morningsun', 'synthesis', 'shoreup', 'milkdrink', 'strengthsap', 'wish', 'rest', 'painsplit', 'lifedew', 'junglehealing', 'lunarblessing', 'healorder', 'leechseed', 'drainpunch', 'gigadrain', 'hornleech', 'bitterblade'], items: ['leftovers', 'blacksludge'], abilities: ['regenerator'] },
  { id: 'status', label: 'Status moves', moves: ['willowisp', 'toxic', 'thunderwave', 'spore', 'sleeppowder', 'yawn', 'glare', 'nuzzle', 'hypnosis', 'toxicspikes', 'stunspore', 'darkvoid', 'lovelykiss', 'toxicthread', 'poisonpowder', 'malignantchain'] },
  { id: 'phazing', label: 'Phazing and stat clearing', moves: ['whirlwind', 'roar', 'dragontail', 'circlethrow', 'haze', 'clearsmog', 'encore', 'perishsong'], abilities: ['unaware'] },
];
const DOUBLES_ROLES = [
  { id: 'fakeout', label: 'Fake Out', moves: ['fakeout'] },
  { id: 'redirect', label: 'Redirection', moves: ['followme', 'ragepowder', 'allyswitch'] },
  { id: 'protect', label: 'Protect', moves: ['protect', 'detect', 'spikyshield', 'kingsshield', 'banefulbunker', 'silktrap', 'burningbulwark', 'obstruct'] },
];
const BOOTS = new Set(['heavydutyboots']);
const NO_HAZARD_DAMAGE = new Set(['magicguard']);

function createLab({ calc, sim = null }) {
  if (!calc || typeof calc.calculate !== 'function') throw new Error('The damage calculator is missing.');
  const { getFinalSpeed } = require('@smogon/calc/dist/mechanics/util');
  const gens = new Map();
  const gen = (n) => {
    if (!gens.has(n)) gens.set(n, calc.Generations.get(n));
    return gens.get(n);
  };

  function formatInfo(id) {
    if (typeof id !== 'string' || !FORMAT.test(id)) return null;
    let format = null;
    try { format = sim ? sim.Dex.formats.get(id) : null; } catch {}
    if (format && !format.exists) format = null;
    const number = (format && format.gen) || Number(id[3]);
    let level = { adjust: null, down: null };
    try {
      if (format) {
        const rules = sim.Dex.formats.getRuleTable(format);
        level = { adjust: rules.adjustLevel || null, down: rules.adjustLevelDown || null };
      }
    } catch {}
    return {
      id,
      name: format ? String(format.name).slice(0, 80) : id,
      gen: number,
      supported: number >= MIN_GEN && !(format && format.team),
      known: Boolean(format),
      doubles: format ? format.gameType === 'doubles' : /doubles|vgc/.test(id),
      level,
    };
  }

  const supportProblem = (info) => (!info ? 'Choose a format.'
    : info.gen < MIN_GEN ? `Team lab supports generations ${MIN_GEN} to 9.`
      : !info.supported ? 'This format gives you a team, so there is nothing to analyze.' : null);

  function speciesData(g, name) {
    const id = toID(name);
    if (!id) return null;
    let species = g.species.get(id);
    // Cosmetic formes (Gastrodon-East, Vivillon-Pokeball) share their base species' data.
    if (!species && sim) {
      try {
        const known = sim.Dex.species.get(name);
        if (known.exists) species = g.species.get(toID(known.battleOnly || known.baseSpecies));
      } catch {}
    }
    return species || null;
  }

  function spriteId(name) {
    try {
      const id = sim ? sim.Dex.species.get(name).spriteid : null;
      if (typeof id === 'string' && /^[a-z0-9-]{1,60}$/.test(id)) return id;
    } catch {}
    return toID(name).slice(0, 60) || 'unknown';
  }

  // Normalizes any set-like object (simulator import, renderer, usage file) into plain bounded data.
  function cleanSet(raw, info) {
    if (!raw || typeof raw !== 'object') return null;
    const species = text(first(raw.species), 40) || text(raw.name, 40);
    if (!species) return null;
    const stats = (value, max, fallback) => Object.fromEntries(STATS.map((s) => [s, int(value && value[s], 0, max, fallback)]));
    let level = int(raw.level, 1, 100, 100);
    if (info.level.adjust) level = info.level.adjust;
    else if (info.level.down) level = Math.min(level, info.level.down);
    const moves = (Array.isArray(raw.moves) ? raw.moves : []).map((m) => text(first(m), 40).replace(/^Hidden Power \[(\w+)\]$/i, 'Hidden Power $1'))
      .filter(Boolean).slice(0, 4);
    return {
      name: text(raw.name, 18),
      species,
      item: text(first(raw.item), 40),
      ability: text(first(raw.ability), 40),
      nature: text(first(raw.nature), 20) || 'Serious',
      teraType: info.gen === 9 ? text(first(raw.teraType), 12) : '',
      gender: raw.gender === 'M' || raw.gender === 'F' ? raw.gender : '',
      level,
      evs: stats(raw.evs, 255, 0),
      ivs: stats(raw.ivs, 31, 31),
      moves,
    };
  }

  function exportSet(set) {
    if (sim) {
      try { return String(sim.Teams.export([set])).slice(0, 2000); } catch {}
    }
    const lines = [`${set.name && set.name !== set.species ? `${set.name} (${set.species})` : set.species}${set.item ? ` @ ${set.item}` : ''}`];
    if (set.ability) lines.push(`Ability: ${set.ability}`);
    if (set.level !== 100) lines.push(`Level: ${set.level}`);
    if (set.teraType) lines.push(`Tera Type: ${set.teraType}`);
    const evs = STATS.filter((s) => set.evs[s]).map((s) => `${set.evs[s]} ${STAT_LABEL[s]}`);
    if (evs.length) lines.push(`EVs: ${evs.join(' / ')}`);
    lines.push(`${set.nature} Nature`);
    const ivs = STATS.filter((s) => set.ivs[s] !== 31).map((s) => `${set.ivs[s]} ${STAT_LABEL[s]}`);
    if (ivs.length) lines.push(`IVs: ${ivs.join(' / ')}`);
    for (const move of set.moves) lines.push(`- ${move}`);
    return lines.join('\n') + '\n';
  }

  // A calc Pokémon for a clean set, or null when the calculator doesn't know the species.
  function pokemon(g, set, extra = {}) {
    const species = speciesData(g, set.species);
    if (!species) return null;
    const ability = set.ability || undefined;
    const nature = g.natures.get(toID(set.nature)) ? set.nature : 'Serious';
    const options = {
      level: set.level, item: set.item || undefined, ability, nature,
      evs: set.evs, ivs: set.ivs, moves: set.moves,
      teraType: extra.tera && set.teraType ? set.teraType : undefined,
      boosts: extra.boosts, status: extra.status || '',
    };
    try {
      const mon = new calc.Pokemon(g, species.name, options);
      if (extra.hp !== undefined && extra.hp < 100) mon.originalCurHP = Math.max(1, Math.floor(mon.maxHP() * extra.hp / 100));
      // Protosynthesis and Quark Drive pick their stat when they activate, from unboosted stats,
      // and keep it; the calculator's "auto" would re-pick after boosts.
      const paradox = toID(mon.ability);
      const active = toID(set.item) === 'boosterenergy' ||
        (paradox === 'protosynthesis' && /Sun/.test(extra.weather || '')) || (paradox === 'quarkdrive' && extra.terrain === 'Electric');
      if ((paradox === 'protosynthesis' || paradox === 'quarkdrive') && active) {
        mon.boostedStat = ['def', 'spa', 'spd', 'spe'].reduce((top, s) => (mon.rawStats[s] > mon.rawStats[top] ? s : top), 'atk');
      }
      return mon;
    } catch {
      return null;
    }
  }

  function typeNames(g) {
    return [...g.types].map((t) => t.name).filter((n) => n !== '???' && n !== 'Stellar');
  }

  const effectiveness = (g, attack, types) => types.reduce((m, t) => {
    const chart = g.types.get(toID(attack));
    const value = chart && chart.effectiveness ? chart.effectiveness[t] : 1;
    return m * (typeof value === 'number' ? value : 1);
  }, 1);

  function defenseCell(g, info, member, attack, tera) {
    const types = tera && member.teraType && member.teraType !== 'Stellar' ? [member.teraType] : member.types;
    let m = effectiveness(g, attack, types);
    let note = '';
    const ability = toID(member.ability);
    const immune = ABILITY_IMMUNE[ability];
    if (immune === attack && !(REDIRECT_ONLY_BEFORE_GEN5.has(ability) && info.gen < 5)) {
      m = 0;
      note = member.ability;
    } else if (ability === 'wonderguard' && m <= 1 && m > 0) {
      m = 0;
      note = member.ability;
    } else if (ABILITY_SCALE[ability] && ABILITY_SCALE[ability][attack] && m > 0) {
      m *= ABILITY_SCALE[ability][attack];
      note = member.ability;
    }
    if (attack === 'Ground' && toID(member.item) === 'airballoon' && m > 0) {
      m = 0;
      note = 'Air Balloon';
    }
    return { m, note };
  }

  function moveType(g, member, move, tera) {
    const id = toID(move.name);
    const ability = toID(member.ability);
    if (id === 'terablast' && tera && member.teraType && member.teraType !== 'Stellar') return member.teraType;
    if (id === 'ivycudgel' && OGERPON[member.species]) return OGERPON[member.species];
    if (id === 'ragingbull' && TAUROS[member.species]) return TAUROS[member.species];
    if (id === 'revelationdance') return member.types[0];
    if (move.type === 'Normal' && ATE[ability]) return ATE[ability];
    if (ability === 'normalize') return 'Normal';
    if (ability === 'liquidvoice' && move.flags && move.flags.sound) return 'Water';
    return move.type;
  }

  function attackEffect(g, member, move, type, defType) {
    const id = toID(move.name);
    const ability = toID(member.ability);
    if (id === 'freezedry' && defType === 'Water') return 2;
    if (id === 'thousandarrows' && defType === 'Flying') return 1;
    if (id === 'flyingpress') return effectiveness(g, 'Fighting', [defType]) * effectiveness(g, 'Flying', [defType]);
    if ((ability === 'scrappy' || ability === 'mindseye') && defType === 'Ghost' && (type === 'Normal' || type === 'Fighting')) return 1;
    return effectiveness(g, type, [defType]);
  }

  // Parses export text into clean sets with the simulator, which is what Showdown itself uses.
  function parse(teamText, info) {
    if (typeof teamText !== 'string' || !teamText.trim()) return { ok: false, error: 'Add a team: choose one from the Teambuilder or paste its export text.' };
    if (teamText.length > MAX_TEXT) return { ok: false, error: 'This team text is too long.' };
    if (!sim) return { ok: false, error: "Team text can't be read: the app's Showdown simulator is missing." };
    let sets;
    try { sets = sim.Teams.import(teamText.replace(/\r\n?/g, '\n')); } catch { sets = null; }
    if (!Array.isArray(sets) || !sets.length) return { ok: false, error: "This isn't team text Showdown can read. Paste a team's export." };
    if (sets.length > 6) return { ok: false, error: 'A team has at most six Pokémon.' };
    const clean = sets.map((set) => cleanSet(set, info)).filter(Boolean);
    if (!clean.length) return { ok: false, error: "This isn't team text Showdown can read. Paste a team's export." };
    return { ok: true, sets: clean };
  }

  function legality(sets, info) {
    if (!sim || !info.known) return { checked: false, problems: [] };
    try {
      const copy = JSON.parse(JSON.stringify(sets));
      const problems = sim.TeamValidator.get(info.id).validateTeam(copy) || [];
      return { checked: true, problems: problems.slice(0, 12).map((p) => String(p).slice(0, 200)) };
    } catch {
      return { checked: false, problems: [] };
    }
  }

  const neutralSpeed = (g, mon) => {
    const f = new calc.Field();
    return getFinalSpeed(g, mon, f, f.attackerSide);
  };

  // A clean set as the page shows it: real stats, types and moves with their data.
  function describe(g, set, slot) {
    const mon = pokemon(g, set);
    const species = speciesData(g, set.species);
    const moves = set.moves.map((name) => {
      const move = g.moves.get(toID(name));
      if (!move) return { name, known: false };
      const m = new calc.Move(g, move.name);
      return { name: m.name, known: true, type: m.type, category: m.category, bp: m.bp, priority: m.priority || 0, flags: m.flags || {} };
    });
    return {
      slot,
      set,
      species: species ? species.name : set.species,
      known: Boolean(mon),
      spriteid: spriteId(set.species),
      types: species ? species.types.slice() : [],
      teraType: set.teraType,
      ability: set.ability || (mon ? mon.ability : ''),
      item: set.item,
      level: set.level,
      nature: set.nature,
      moves,
      stats: mon ? { ...mon.rawStats } : null,
      baseStats: species ? { ...species.baseStats } : null,
      bst: species ? STATS.reduce((n, s) => n + (species.baseStats[s] || 0), 0) : 0,
      speed: mon ? neutralSpeed(g, mon) : 0,
      text: exportSet(set),
    };
  }

  function defense(g, info, members, tera) {
    const known = members.filter((m) => m.known);
    return typeNames(g).map((type) => {
      const cells = members.map((m) => (m.known ? defenseCell(g, info, m, type, tera) : null));
      const values = cells.filter(Boolean).map((c) => c.m);
      return {
        type, cells,
        weak: values.filter((m) => m > 1).length,
        resist: values.filter((m) => m > 0 && m < 1).length,
        immune: values.filter((m) => m === 0).length,
        // Weak spots: at least two weak and fewer answers than weaknesses, or half the team weak.
        problem: known.length > 1 && values.filter((m) => m > 1).length >= Math.max(2, Math.ceil(known.length / 2)) &&
          values.filter((m) => m < 1).length < values.filter((m) => m > 1).length,
      };
    });
  }

  function offense(g, members, tera) {
    return typeNames(g).map((type) => {
      let best = null;
      let by = [];
      for (const member of members) {
        if (!member.known) continue;
        for (const move of member.moves) {
          if (!move.known || move.category === 'Status') continue;
          const moveT = moveType(g, member, move, tera);
          const m = attackEffect(g, member, move, moveT, type);
          if (best === null || m > best) {
            best = m;
            by = [];
          }
          if (m === best && by.length < 6) by.push({ slot: member.slot, move: move.name });
        }
      }
      return { type, best: best === null ? null : best, by };
    });
  }

  function roles(info, members) {
    const list = info.doubles ? [...ROLES, ...DOUBLES_ROLES] : ROLES;
    return list.map((role) => {
      const who = [];
      for (const member of members) {
        const found = member.moves.filter((m) => (role.priority ? m.known && m.category !== 'Status' && m.priority > 0
          : role.moves && role.moves.includes(toID(m.name)))).map((m) => m.name);
        if (role.items && role.items.includes(toID(member.item))) found.push(member.item);
        if (role.abilities && role.abilities.includes(toID(member.ability))) found.push(member.ability);
        if (found.length) who.push({ slot: member.slot, via: found.slice(0, 4) });
      }
      return { id: role.id, label: role.label, members: who };
    });
  }

  function notes(g, info, members, defenseRows, offenseRows) {
    const out = [];
    for (const row of defenseRows) {
      if (row.problem) out.push({ level: 'warn', text: `${row.weak} Pokémon are weak to ${row.type}, and ${row.resist + row.immune} resist it.` });
    }
    const unhit = offenseRows.filter((r) => r.best !== null && r.best < 1).map((r) => r.type);
    if (unhit.length) out.push({ level: 'warn', text: `No attack hits ${unhit.join(', ')} for neutral damage or better.` });
    const noSe = offenseRows.filter((r) => r.best !== null && r.best === 1).map((r) => r.type);
    if (noSe.length) out.push({ level: 'info', text: `Nothing hits ${noSe.join(', ')} super effectively.` });
    const rocks = members.filter((m) => m.known && effectiveness(g, 'Rock', m.types) >= 2 &&
      !BOOTS.has(toID(m.item)) && !NO_HAZARD_DAMAGE.has(toID(m.ability)));
    for (const m of rocks) {
      const share = effectiveness(g, 'Rock', m.types) * 12.5;
      out.push({ level: 'info', text: `${m.species} loses ${share}% to Stealth Rock on each switch-in without Heavy-Duty Boots.` });
    }
    const physical = members.filter((m) => m.moves.some((x) => x.category === 'Physical')).length;
    const special = members.filter((m) => m.moves.some((x) => x.category === 'Special')).length;
    if (members.length >= 4 && (physical === 0 || special === 0)) {
      out.push({ level: 'info', text: `Every attacker is ${physical ? 'physical' : 'special'}, so one defensive Pokémon can wall the whole team.` });
    }
    const missing = members.filter((m) => m.known && m.moves.length < 4).map((m) => m.species);
    if (missing.length) out.push({ level: 'info', text: `Fewer than four moves: ${missing.join(', ')}.` });
    const unknown = members.filter((m) => !m.known).map((m) => m.set.species);
    if (unknown.length) out.push({ level: 'warn', text: `Not in the damage calculator's data, so left out of the analysis: ${unknown.join(', ')}.` });
    return out;
  }

  // Common Pokémon in a format from Showdown's own sets file: usage sets when there are any,
  // otherwise its Smogon sample sets. The file isn't ordered by usage, so the list isn't either.
  function threats(raw, info) {
    if (!raw || typeof raw !== 'object') return { available: false, source: null, list: [] };
    const g = gen(info.gen);
    const pick = (group) => (group && typeof group === 'object' && !Array.isArray(group) ? group : null);
    const stats = pick(raw.stats);
    const dex = pick(raw.dex);
    const useStats = stats && Object.keys(stats).length;
    const group = useStats ? stats : dex;
    if (!group) return { available: false, source: null, list: [] };
    const list = [];
    for (const [species, sets] of Object.entries(group)) {
      if (list.length >= MAX_THREATS) break;
      if (!sets || typeof sets !== 'object') continue;
      const [setName, rawSet] = Object.entries(sets)[0] || [];
      if (!rawSet || typeof rawSet !== 'object') continue;
      const set = cleanSet({ ...rawSet, species }, info);
      if (!set || !set.moves.length) continue;
      const data = speciesData(g, set.species);
      if (!data) continue;
      list.push({ species: data.name, setName: text(setName, 60), set, spriteid: spriteId(set.species), types: data.types.slice(), text: exportSet(set) });
    }
    list.sort((a, b) => a.species.localeCompare(b.species));
    return { available: list.length > 0, source: useStats ? 'usage' : 'sample', list };
  }

  function field(info, value = {}) {
    const g9 = info.gen === 9;
    const weather = (g9 ? WEATHERS[9] : WEATHERS.old).includes(value.weather) ? value.weather : undefined;
    const terrain = info.gen >= 6 && TERRAINS.includes(value.terrain) ? value.terrain : undefined;
    const side = (s = {}) => ({
      isReflect: s.reflect === true, isLightScreen: s.lightScreen === true,
      isAuroraVeil: info.gen >= 7 && s.auroraVeil === true, isSR: s.stealthRock === true,
      spikes: int(s.spikes, 0, 3, 0), isTailwind: info.gen >= 4 && s.tailwind === true,
      isHelpingHand: info.doubles && s.helpingHand === true, isFriendGuard: info.doubles && s.friendGuard === true,
    });
    return new calc.Field({
      gameType: info.doubles ? 'Doubles' : 'Singles', weather, terrain, isGravity: value.gravity === true,
      attackerSide: side(value.attackerSide), defenderSide: side(value.defenderSide),
    });
  }

  function boosts(value) {
    return Object.fromEntries(BOOST_STATS.map((s) => [s, int(value && value[s], -6, 6, 0)]));
  }

  // One attack: damage range, share of HP and the calculator's KO chance and description.
  function hit(g, attacker, defender, moveName, f, crit) {
    let move;
    try { move = new calc.Move(g, moveName, { isCrit: crit === true, ability: attacker.ability, item: attacker.item, species: attacker.name }); } catch { return null; }
    if (!g.moves.get(toID(move.name))) return null;
    const base = { name: move.name, type: move.type, category: move.category, priority: move.priority || 0 };
    if (move.category === 'Status') return { ...base, status: true };
    let result;
    try { result = calc.calculate(g, attacker, defender, move, f); } catch { return { ...base, failed: true }; }
    const [min, max] = result.range();
    const hp = defender.maxHP();
    if (!max) return { ...base, min: 0, max: 0, minPct: 0, maxPct: 0, ko: 'No damage', n: 0, chance: 0, desc: `${move.name} doesn't affect ${defender.name}.` };
    let ko = { text: '', n: 0, chance: 0 };
    let desc = '';
    try { ko = result.kochance(); } catch {}
    try { desc = result.desc(); } catch {}
    return {
      ...base, min, max, minPct: pct(min / hp), maxPct: pct(max / hp),
      ko: String(ko.text || '').slice(0, 120), n: ko.n || 0, chance: typeof ko.chance === 'number' ? ko.chance : 0,
      desc: String(desc).slice(0, 400),
    };
  }

  // Hits a move needs to KO, as a planning estimate: the calculator's n when it says that n
  // more likely than not, else one more; beyond its range, from the average roll.
  function hitsToKO(h, hp) {
    if (!h || h.status || !h.max) return Infinity;
    if (h.n) return h.chance >= 0.5 ? h.n : h.n + 1;
    return Math.ceil(hp / ((h.min + h.max) / 2));
  }

  function best(g, attacker, defender, set, f) {
    let top = null;
    for (const name of set.moves) {
      const h = hit(g, attacker, defender, name, f, false);
      if (!h || h.status || h.failed || !h.max) continue;
      const n = hitsToKO(h, defender.maxHP());
      if (!top || n < top.n || (n === top.n && (h.priority > top.priority || (h.priority === top.priority && h.max > top.max)))) {
        top = { move: h.name, minPct: h.minPct, maxPct: h.maxPct, max: h.max, n, priority: h.priority };
      }
    }
    return top;
  }

  // The 1-on-1 race: hits needed each way and who moves first (priority, then speed). Ignores
  // switching, recovery, status, setup and items that trigger later.
  function duel(g, info, mineSet, theirSet, f) {
    const mine = pokemon(g, mineSet);
    const theirs = pokemon(g, theirSet);
    if (!mine || !theirs) return null;
    const a = best(g, mine, theirs, mineSet, f);
    const b = best(g, theirs, mine, theirSet, f);
    const sMine = getFinalSpeed(g, mine, f, f.attackerSide);
    const sTheirs = getFinalSpeed(g, theirs, f, f.attackerSide);
    const myN = a ? a.n : Infinity;
    const theirN = b ? b.n : Infinity;
    const pa = a ? a.priority : 0;
    const pb = b ? b.priority : 0;
    const firstMover = pa !== pb ? (pa > pb ? 'mine' : 'theirs') : sMine === sTheirs ? 'tie' : sMine > sTheirs ? 'mine' : 'theirs';
    let out;
    if (myN === Infinity && theirN === Infinity) out = 'even';
    else if (myN < theirN) out = 'win';
    else if (myN > theirN) out = 'lose';
    else out = firstMover === 'tie' ? 'even' : firstMover === 'mine' ? 'win' : 'lose';
    const pack = (x) => (x ? { move: x.move, minPct: x.minPct, maxPct: x.maxPct, n: x.n === Infinity ? null : x.n } : null);
    return { out, first: firstMover, speed: [sMine, sTheirs], mine: pack(a), theirs: pack(b) };
  }

  function matchups(g, info, members, threatList) {
    const f = field(info);
    const team = members.filter((m) => m.known);
    const rows = threatList.map((threat) => {
      const cells = members.map((m) => (m.known ? duel(g, info, m.set, threat.set, f) : null));
      const wins = cells.filter((c) => c && c.out === 'win').length;
      const losses = cells.filter((c) => c && c.out === 'lose').length;
      return { species: threat.species, cells, wins, losses };
    });
    rows.sort((a, b) => a.wins - b.wins || b.losses - a.losses || a.species.localeCompare(b.species));
    return { available: team.length > 0 && rows.length > 0, rows };
  }

  // Common Pokémon that would patch the team: resisting its shared weaknesses and beating the
  // common Pokémon nothing on the team beats 1-on-1.
  function suggestions(g, info, members, defenseRows, matchupRows, threatList) {
    const weak = defenseRows.filter((r) => r.problem).map((r) => r.type);
    const open = matchupRows.filter((r) => r.wins === 0).slice(0, 12);
    if (!weak.length && !open.length) return [];
    if (members.length >= 6) return [];
    const onTeam = new Set(members.map((m) => toID(m.species)));
    const f = field(info);
    const out = [];
    for (const candidate of threatList) {
      if (onTeam.has(toID(candidate.species))) continue;
      const self = { ...describe(g, candidate.set, -1) };
      if (!self.known) continue;
      const resists = weak.filter((t) => defenseCell(g, info, self, t, false).m < 1);
      const alsoWeak = weak.filter((t) => defenseCell(g, info, self, t, false).m > 1);
      const beats = [];
      for (const row of open) {
        const threat = threatList.find((t) => t.species === row.species);
        if (!threat || threat === candidate) continue;
        const d = duel(g, info, candidate.set, threat.set, f);
        if (d && d.out === 'win') beats.push(threat.species);
      }
      const score = resists.length * 2 - alsoWeak.length * 2 + beats.length * 1.5;
      if (score <= 0) continue;
      out.push({ species: candidate.species, spriteid: candidate.spriteid, types: candidate.types, setName: candidate.setName, text: candidate.text, resists, alsoWeak, beats: beats.slice(0, 6), score });
    }
    out.sort((a, b) => b.score - a.score || a.species.localeCompare(b.species));
    return out.slice(0, 6);
  }

  function analyze({ text: teamText, format, sets: rawSets, tera = false }) {
    const info = formatInfo(format);
    const problem = supportProblem(info);
    if (problem) return { ok: false, error: problem };
    const parsed = parse(teamText, info);
    if (!parsed.ok) return parsed;
    const g = gen(info.gen);
    const members = parsed.sets.map((set, slot) => describe(g, set, slot));
    const defenseRows = defense(g, info, members, tera === true);
    const offenseRows = offense(g, members, tera === true);
    const threatData = threats(rawSets, info);
    const matchupData = threatData.available ? matchups(g, info, members, threatData.list) : { available: false, rows: [] };
    return {
      ok: true,
      format: { id: info.id, name: info.name, gen: info.gen, doubles: info.doubles, known: info.known },
      members,
      legality: legality(parsed.sets, info),
      defense: defenseRows,
      offense: offenseRows,
      roles: roles(info, members),
      notes: notes(g, info, members, defenseRows, offenseRows),
      threats: { available: threatData.available, source: threatData.source, list: threatData.list },
      matchups: matchupData,
      suggestions: suggestions(g, info, members, defenseRows, matchupData.rows, threatData.list),
    };
  }

  function cleanSets(list, info, max) {
    return (Array.isArray(list) ? list : []).slice(0, max).map((s) => cleanSet(s, info)).filter(Boolean);
  }

  function side(value) {
    const v = value && typeof value === 'object' ? value : {};
    return { boost: int(v.boost, -6, 6, 0), tailwind: v.tailwind === true, paralyzed: v.paralyzed === true };
  }

  // Final speeds for the team and the format's common sets under the chosen conditions.
  function speed({ format, team, sets: rawSets, options = {} }) {
    const info = formatInfo(format);
    const problem = supportProblem(info);
    if (problem) return { ok: false, error: problem };
    const g = gen(info.gen);
    const mineSide = side(options.mine);
    const theirSide = side(options.theirs);
    const finalSpeed = (set, s) => {
      const mon = pokemon(g, set, { boosts: { spe: s.boost }, status: s.paralyzed ? 'par' : '', weather: options.weather, terrain: options.terrain });
      if (!mon) return null;
      const f = field(info, { weather: options.weather, terrain: options.terrain, attackerSide: { tailwind: s.tailwind } });
      return getFinalSpeed(g, mon, f, f.attackerSide);
    };
    const rows = [];
    cleanSets(team, info, 6).forEach((set, slot) => {
      const value = finalSpeed(set, mineSide);
      if (value !== null) rows.push({ mine: true, slot, species: speciesData(g, set.species).name, spriteid: spriteId(set.species), speed: value, item: set.item });
    });
    for (const { set } of threats(rawSets, info).list) {
      const value = finalSpeed(set, theirSide);
      if (value !== null) rows.push({ mine: false, species: speciesData(g, set.species).name, spriteid: spriteId(set.species), speed: value, item: set.item });
    }
    const trickRoom = options.trickRoom === true;
    rows.sort((a, b) => (trickRoom ? a.speed - b.speed : b.speed - a.speed) || (a.mine === b.mine ? 0 : a.mine ? -1 : 1));
    const others = rows.filter((r) => !r.mine);
    const summary = rows.filter((r) => r.mine).map((r) => {
      const faster = others.filter((o) => (trickRoom ? r.speed < o.speed : r.speed > o.speed)).length;
      const ties = others.filter((o) => o.speed === r.speed).length;
      return { slot: r.slot, species: r.species, speed: r.speed, faster, ties, slower: others.length - faster - ties };
    });
    return { ok: true, trickRoom, rows, summary };
  }

  function damage({ format, attacker, defender, field: fieldValue = {} }) {
    const info = formatInfo(format);
    const problem = supportProblem(info);
    if (problem) return { ok: false, error: problem };
    const g = gen(info.gen);
    const [aSet] = cleanSets([attacker && attacker.set], info, 1);
    const [dSet] = cleanSets([defender && defender.set], info, 1);
    if (!aSet || !dSet) return { ok: false, error: 'Choose an attacker and a defender.' };
    const extra = (v) => ({
      boosts: boosts(v && v.boosts), tera: Boolean(v && v.tera === true),
      status: STATUSES.includes(v && v.status) ? v.status : '', hp: int(v && v.hp, 1, 100, 100),
      weather: fieldValue.weather, terrain: fieldValue.terrain,
    });
    const a = pokemon(g, aSet, extra(attacker));
    const d = pokemon(g, dSet, extra(defender));
    if (!a || !d) return { ok: false, error: `${!a ? aSet.species : dSet.species} isn't in the damage calculator's data.` };
    const f = field(info, fieldValue);
    const crit = fieldValue.crit === true;
    const moves = aSet.moves.map((name) => hit(g, a, d, name, f, crit) || { name, unknown: true });
    const summary = (mon) => ({ species: mon.name, stats: { ...mon.stats }, hp: mon.maxHP(), types: mon.types.slice(), speed: getFinalSpeed(g, mon, f, f.attackerSide) });
    return { ok: true, attacker: summary(a), defender: summary(d), moves };
  }

  // A species by name with a simple spread, for calcs against Pokémon not in the common list.
  function custom({ format, species, spread }) {
    const info = formatInfo(format);
    const problem = supportProblem(info);
    if (problem) return { ok: false, error: problem };
    const g = gen(info.gen);
    const data = speciesData(g, text(species, 40));
    if (!data) return { ok: false, error: 'No Pokémon has that name.' };
    const spreads = {
      bulky: { nature: 'Bold', evs: { hp: 252, def: 252, spd: 4 } },
      specialbulky: { nature: 'Calm', evs: { hp: 252, spd: 252, def: 4 } },
      physical: { nature: 'Jolly', evs: { atk: 252, spe: 252, hp: 4 } },
      special: { nature: 'Timid', evs: { spa: 252, spe: 252, hp: 4 } },
      none: { nature: 'Serious', evs: {} },
    };
    const chosen = spreads[spread] || spreads.none;
    const set = cleanSet({ species: data.name, nature: chosen.nature, evs: chosen.evs, ability: data.abilities && data.abilities[0], moves: [] }, info);
    return { ok: true, set, spriteid: spriteId(data.name), types: data.types.slice() };
  }

  function speciesList({ format }) {
    const info = formatInfo(format);
    if (!info) return { ok: false, names: [] };
    const g = gen(Math.max(MIN_GEN, info.gen));
    const names = [...g.species].map((s) => s.name).sort();
    const moves = [...g.moves].filter((m) => m.name && m.name !== '(No Move)').map((m) => m.name).sort();
    const items = [...g.items].map((i) => i.name).sort();
    return { ok: true, names, moves, items };
  }

  return { analyze, speed, damage, custom, speciesList, formatInfo, threats, cleanSet, parse };
}

const STAT_LABEL = { hp: 'HP', atk: 'Atk', def: 'Def', spa: 'SpA', spd: 'SpD', spe: 'Spe' };

module.exports = { createLab, MAX_TEXT, MAX_THREATS, FORMAT };
