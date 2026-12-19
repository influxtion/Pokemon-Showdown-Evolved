'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const calc = require('@smogon/calc');
const { createLab, MAX_TEXT } = require('../app/team-lab');
const { TeamLabService, SETS_URL } = require('../app/team-lab-service');

// The practice simulator reads export text and checks legality; it is a generated runtime
// (npm run build:practice), so suites that need it say so when it is missing.
const ROOT = process.env.PRACTICE_TEST_SERVER_ROOT ? path.dirname(process.env.PRACTICE_TEST_SERVER_ROOT)
  : path.join(__dirname, '..', 'vendor', 'practice', 'dist');
let sim = null;
try { sim = require(path.join(ROOT, 'server', 'dist', 'sim')); } catch {}
const needsSim = { skip: sim ? false : 'practice simulator not built (npm run build:practice)' };

const OU = fs.readFileSync(path.join(__dirname, 'fixtures', 'ou-team.txt'), 'utf8');
const SETS = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'team-lab-gen9ou-sets.json'), 'utf8'));
const set = (species, extra = {}) => ({ species, nature: 'Serious', evs: {}, ivs: {}, moves: [], ...extra });

test('analysis reads a team, checks legality and finds shared weaknesses', needsSim, () => {
  const lab = createLab({ calc, sim });
  const r = lab.analyze({ text: OU, format: 'gen9ou', sets: SETS });
  assert.equal(r.ok, true);
  assert.deepEqual(r.members.map((m) => m.species), ['Great Tusk', 'Kingambit', 'Gholdengo', 'Dragapult', 'Toxapex', 'Corviknight']);
  assert.deepEqual(r.legality, { checked: true, problems: [] });
  assert.equal(r.members[2].stats.spe, 293);
  assert.equal(r.members[2].speed, 439, 'Choice Scarf');
  const ground = r.defense.find((row) => row.type === 'Ground');
  assert.equal(ground.cells[5].m, 0, 'Corviknight is immune');
  assert.equal(ground.cells[4].m, 2, 'Toxapex is weak');
  assert.equal(ground.problem, true);
  assert.ok(r.notes.some((n) => /weak to Ground/.test(n.text)));
  assert.equal(r.roles.find((x) => x.id === 'removal').members.length, 2, 'Rapid Spin and Defog');
  assert.deepEqual(r.roles.find((x) => x.id === 'priority').members.map((m) => m.slot), [1], 'Sucker Punch');
  assert.equal(r.threats.source, 'usage');
  assert.equal(r.threats.list.length, 12);
  assert.equal(r.matchups.rows.length, 12);
  assert.deepEqual(r.suggestions, [], 'a full team gets no additions');
  assert.match(r.members[0].text, /^Great Tusk @ Booster Energy/);
});

test('bad input is refused with plain messages', needsSim, () => {
  const lab = createLab({ calc, sim });
  assert.match(lab.analyze({ text: '', format: 'gen9ou' }).error, /Add a team/);
  assert.match(lab.analyze({ text: 'x'.repeat(MAX_TEXT + 1), format: 'gen9ou' }).error, /too long/);
  assert.match(lab.analyze({ text: OU, format: 'gen2ou' }).error, /generations 3 to 9/);
  assert.match(lab.analyze({ text: OU, format: 'gen9randombattle' }).error, /gives you a team/);
  assert.match(lab.analyze({ text: OU, format: '../etc' }).error, /Choose a format/);
  const seven = `${OU}\n\nPikachu\n- Thunderbolt\n`;
  assert.match(lab.analyze({ text: seven, format: 'gen9ou' }).error, /at most six/);
  const illegal = lab.analyze({ text: 'Pikachu @ Light Ball\nAbility: Static\n- Thunderbolt\n- Volt Tackle\n', format: 'gen9uu' });
  assert.equal(illegal.ok, true);
  assert.equal(illegal.legality.checked, true);
  assert.ok(illegal.legality.problems.length > 0);
});

test('abilities and items change defensive types', () => {
  const lab = createLab({ calc, sim: null });
  const g = calc.Generations.get(9);
  const d = (attacker, defender, move) => lab.damage({ format: 'gen9ou', attacker: { set: attacker }, defender: { set: defender } }).moves.find((m) => m.name === move);
  assert.equal(d(set('Garchomp', { moves: ['Earthquake'] }), set('Rotom-Wash', { ability: 'Levitate' }), 'Earthquake').max, 0, 'Levitate');
  assert.equal(d(set('Garchomp', { moves: ['Earthquake'] }), set('Heatran', { item: 'Air Balloon', ability: 'Flash Fire' }), 'Earthquake').max, 0, 'Air Balloon');
  assert.ok(d(set('Garchomp', { moves: ['Earthquake'] }), set('Heatran', { ability: 'Flash Fire' }), 'Earthquake').max > 0);
  assert.ok(g.species.get('heatran'));
});

test('defense chart applies immunity abilities only where they exist', needsSim, () => {
  const lab = createLab({ calc, sim });
  const text = 'Rotom-Wash @ Leftovers\nAbility: Levitate\n- Hydro Pump\n\nGastrodon @ Leftovers\nAbility: Storm Drain\n- Earth Power\n\nHeatran @ Air Balloon\nAbility: Flash Fire\n- Magma Storm\n\nLapras @ Leftovers\nAbility: Water Absorb\n- Freeze-Dry\n';
  const r = lab.analyze({ text, format: 'gen9ou' });
  const row = (type) => r.defense.find((x) => x.type === type).cells.map((c) => c.m);
  assert.deepEqual(row('Ground'), [0, 1, 0, 1], 'Levitate and Air Balloon');
  assert.equal(row('Water')[1], 0, 'Storm Drain');
  assert.equal(row('Fire')[2], 0, 'Flash Fire');
  assert.equal(r.offense.find((x) => x.type === 'Water').best, 2, 'Freeze-Dry hits Water');
  const old = lab.analyze({ text: 'Gastrodon\nAbility: Storm Drain\n- Earth Power\n', format: 'gen4ou' });
  assert.equal(old.defense.find((x) => x.type === 'Water').cells[0].m, 1, 'Storm Drain only redirects in Gen 4');
});

test('Booster Energy keeps the stat it chose before boosts', () => {
  const lab = createLab({ calc, sim: null });
  const tusk = set('Great Tusk', { item: 'Booster Energy', ability: 'Protosynthesis', nature: 'Jolly', evs: { atk: 252, spe: 252 } });
  const speedAt = (boost) => lab.speed({ format: 'gen9ou', team: [tusk], options: { mine: { boost } } }).rows[0].speed;
  assert.equal(speedAt(0), 300, 'Attack is boosted, not Speed');
  assert.equal(speedAt(1), 450, '+1 is 1.5x with no Protosynthesis speed boost');
  const bundle = set('Iron Bundle', { item: 'Booster Energy', ability: 'Quark Drive', nature: 'Timid', evs: { spa: 252, spe: 252 } });
  assert.equal(lab.speed({ format: 'gen9ou', team: [bundle] }).rows[0].speed, 612, 'Speed is its best stat');
  const sun = set('Great Tusk', { ability: 'Protosynthesis', nature: 'Jolly', evs: { atk: 252, spe: 252 } });
  assert.equal(lab.speed({ format: 'gen9ou', team: [sun], options: { weather: 'Sun' } }).rows[0].speed, 300);
});

test('speed tiers, Trick Room, Tailwind and paralysis', () => {
  const lab = createLab({ calc, sim: null });
  const team = [set('Dragapult', { nature: 'Timid', evs: { spe: 252 } }), set('Kingambit', { nature: 'Adamant' })];
  const plain = lab.speed({ format: 'gen9ou', team, sets: SETS });
  assert.equal(plain.ok, true);
  assert.equal(plain.rows.filter((r) => !r.mine).length, 12);
  const pult = plain.summary.find((s) => s.species === 'Dragapult');
  assert.equal(pult.speed, 421);
  assert.equal(pult.faster + pult.ties + pult.slower, 12);
  const room = lab.speed({ format: 'gen9ou', team, sets: SETS, options: { trickRoom: true } });
  assert.ok(room.rows[0].speed <= room.rows.at(-1).speed, 'slowest first');
  assert.equal(lab.speed({ format: 'gen9ou', team, options: { mine: { tailwind: true } } }).rows[0].speed, 842);
  assert.equal(lab.speed({ format: 'gen9ou', team, options: { mine: { paralyzed: true } } }).rows[0].speed, 210);
});

test('damage matches the calculator and covers crits, screens and immunities', () => {
  const lab = createLab({ calc, sim: null });
  const g = calc.Generations.get(9);
  const tusk = set('Great Tusk', { nature: 'Jolly', evs: { atk: 252, spe: 252 }, ability: 'Protosynthesis', moves: ['Headlong Rush', 'Knock Off', 'Rapid Spin', 'Splash'] });
  const ghold = set('Gholdengo', { nature: 'Bold', evs: { hp: 252, def: 252 }, ability: 'Good as Gold' });
  const r = lab.damage({ format: 'gen9ou', attacker: { set: tusk }, defender: { set: ghold } });
  const direct = calc.calculate(g, new calc.Pokemon(g, 'Great Tusk', { nature: 'Jolly', evs: { atk: 252, spe: 252 }, ability: 'Protosynthesis' }),
    new calc.Pokemon(g, 'Gholdengo', { nature: 'Bold', evs: { hp: 252, def: 252 }, ability: 'Good as Gold' }), new calc.Move(g, 'Headlong Rush'));
  assert.deepEqual([r.moves[0].min, r.moves[0].max], direct.range());
  assert.match(r.moves[0].desc, /Headlong Rush vs\. 252 HP \/ 252\+ Def Gholdengo/);
  assert.equal(r.moves[2].max, 0, 'Rapid Spin does not affect a Ghost');
  assert.equal(r.moves[3].status, true);
  const crit = lab.damage({ format: 'gen9ou', attacker: { set: tusk }, defender: { set: ghold }, field: { crit: true } });
  assert.ok(crit.moves[0].min > r.moves[0].min);
  const screen = lab.damage({ format: 'gen9ou', attacker: { set: tusk }, defender: { set: ghold }, field: { defenderSide: { reflect: true } } });
  assert.ok(screen.moves[0].max < r.moves[0].max);
  const boosted = lab.damage({ format: 'gen9ou', attacker: { set: tusk, boosts: { atk: 2 } }, defender: { set: ghold } });
  assert.ok(boosted.moves[0].min > r.moves[0].max);
  const low = lab.damage({ format: 'gen9ou', attacker: { set: tusk }, defender: { set: ghold, hp: 30 } });
  assert.match(low.moves[0].ko, /OHKO/);
  assert.match(lab.damage({ format: 'gen9ou', attacker: { set: tusk } }).error, /Choose an attacker and a defender/);
  assert.match(lab.damage({ format: 'gen9ou', attacker: { set: set('Notamon', { moves: ['Tackle'] }) }, defender: { set: ghold } }).error, /isn't in/);
});

test('VGC uses level 50 and doubles spread damage', needsSim, () => {
  const lab = createLab({ calc, sim });
  const info = lab.formatInfo('gen9vgc2025regi');
  assert.equal(info.doubles, true);
  const quake = set('Garchomp', { level: 100, nature: 'Jolly', evs: { atk: 252 }, moves: ['Earthquake'] });
  const target = set('Incineroar', { nature: 'Careful', evs: { hp: 252 } });
  const vgc = lab.damage({ format: 'gen9vgc2025regi', attacker: { set: quake }, defender: { set: target } });
  const singles = lab.damage({ format: 'gen9ou', attacker: { set: { ...quake, level: 50 } }, defender: { set: { ...target, level: 50 } } });
  assert.ok(vgc.moves[0].max < singles.moves[0].max, 'spread reduction');
  assert.equal(vgc.attacker.hp, 183, 'level 50 stats');
  const r = lab.analyze({ text: 'Incineroar @ Sitrus Berry\nAbility: Intimidate\n- Fake Out\n- Parting Shot\n- Flare Blitz\n- Protect\n', format: 'gen9vgc2025regi' });
  assert.equal(r.members[0].level, 50);
  assert.deepEqual(['fakeout', 'protect', 'pivot'].map((id) => r.roles.find((x) => x.id === id).members.length), [1, 1, 1]);
});

test('matchups follow hits to KO, then priority and speed', needsSim, () => {
  const lab = createLab({ calc, sim });
  const sets = { stats: {
    'Iron Valiant': { Usage: { moves: ['Close Combat', 'Moonblast'], ability: 'Quark Drive', item: 'Booster Energy', nature: 'Naive', evs: { atk: 252, spe: 252 } } },
    Kingambit: { Usage: { moves: ['Kowtow Cleave', 'Sucker Punch'], ability: 'Supreme Overlord', nature: 'Adamant', evs: { hp: 252, atk: 252 } } },
  } };
  const text = [
    'Blissey @ Heavy-Duty Boots', 'Ability: Natural Cure', 'EVs: 252 HP / 252 Def', 'Bold Nature', '- Seismic Toss', '- Soft-Boiled', '',
    'Great Tusk @ Booster Energy', 'Ability: Protosynthesis', 'EVs: 252 Atk / 252 Spe', 'Jolly Nature', '- Headlong Rush', '- Close Combat', '',
  ].join('\n');
  const r = lab.analyze({ text, format: 'gen9ou', sets });
  const cell = (threat, slot) => r.matchups.rows.find((row) => row.species === threat).cells[slot];
  // Seismic Toss does 100 a hit; Iron Valiant's Close Combat needs fewer hits on Blissey and moves first.
  assert.equal(cell('Iron Valiant', 0).out, 'lose');
  assert.equal(cell('Iron Valiant', 0).first, 'theirs');
  assert.equal(cell('Kingambit', 1).out, 'win', 'Close Combat OHKOs Kingambit before it moves twice');
  assert.equal(cell('Kingambit', 1).mine.move, 'Close Combat');
  for (const row of r.matchups.rows) {
    assert.equal(row.wins, row.cells.filter((c) => c.out === 'win').length);
    for (const c of row.cells) {
      const mine = c.mine ? c.mine.n : Infinity;
      const theirs = c.theirs ? c.theirs.n : Infinity;
      if (mine !== theirs) assert.equal(c.out, mine < theirs ? 'win' : 'lose');
      else if (c.first !== 'tie' && mine !== Infinity) assert.equal(c.out, c.first === 'mine' ? 'win' : 'lose');
    }
  }
  assert.deepEqual(r.matchups.rows.map((row) => row.wins), [...r.matchups.rows.map((row) => row.wins)].sort((a, b) => a - b), 'fewest answers first');
});

test('usage files are cleaned: malformed sets, unknown species and option lists', () => {
  const lab = createLab({ calc, sim: null });
  const info = lab.formatInfo('gen9ou');
  const out = lab.threats({ stats: {
    Garchomp: { A: { moves: [['Earthquake', 'Stomping Tantrum'], 'Scale Shot'], item: ['Loaded Dice', 'Life Orb'], nature: 'Jolly', evs: { atk: 999, spe: 252 } } },
    Notamon: { A: { moves: ['Tackle'] } },
    Empty: null,
    NoMoves: { A: { moves: [] } },
  } }, info);
  assert.equal(out.list.length, 1);
  const g = out.list[0].set;
  assert.deepEqual(g.moves, ['Earthquake', 'Scale Shot']);
  assert.equal(g.item, 'Loaded Dice');
  assert.equal(g.evs.atk, 0, 'out-of-range EVs are dropped');
  assert.deepEqual(lab.threats(null, info), { available: false, source: null, list: [] });
  assert.equal(lab.threats({ dex: { Garchomp: { Sample: { moves: ['Earthquake'] } } } }, info).source, 'sample');
});

test('custom Pokémon get named spreads', () => {
  const lab = createLab({ calc, sim: null });
  const r = lab.custom({ format: 'gen9ou', species: 'blissey', spread: 'specialbulky' });
  assert.equal(r.set.species, 'Blissey');
  assert.equal(r.set.nature, 'Calm');
  assert.equal(r.set.evs.spd, 252);
  assert.match(lab.custom({ format: 'gen9ou', species: 'nothing here', spread: 'none' }).error, /No Pokémon/);
});

function response(status, body) {
  return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });
}

test('service caches sets, treats a missing file as none and a failure as unavailable', async () => {
  const urls = [];
  let mode = 'ok';
  const fetchImpl = async (url, options) => {
    urls.push(url);
    assert.equal(options.credentials, 'omit');
    if (mode === 'down') throw new Error('offline');
    return mode === 'missing' ? response(404, 'no') : response(200, SETS);
  };
  const service = new TeamLabService({ root: ROOT, fetchImpl });
  try {
    assert.equal((await service.setsFor('gen9ou')).stats.Garchomp !== undefined, true);
    await service.setsFor('gen9ou');
    assert.deepEqual(urls, [`${SETS_URL}gen9ou.json`], 'cached');
    mode = 'missing';
    assert.deepEqual(await service.setsFor('gen9uu'), {}, 'no file means no sets');
    mode = 'down';
    assert.equal(await service.setsFor('gen9ubers'), null);
    assert.equal(await service.setsFor('../x'), null, 'format checked before fetching');
    assert.equal(urls.length, 3);
    // A failed refresh keeps the last good copy.
    service.sets.get('gen9ou').at = 0;
    assert.ok((await service.setsFor('gen9ou')).stats);
  } finally {
    service.dispose();
  }
});

test('service refuses oversized or malformed requests before the worker', async () => {
  const service = new TeamLabService({ root: ROOT, fetchImpl: null, workerFile: path.join(__dirname, 'missing-worker.js') });
  assert.match((await service.analyze({ text: 'x'.repeat(MAX_TEXT + 1), format: 'gen9ou' })).error, /Choose a team/);
  assert.match((await service.analyze({ text: 'Pikachu', format: 'not a format' })).error, /Choose a team/);
  assert.match((await service.speed({ format: 'gen9ou', team: new Array(7).fill({}) })).error, /Choose a team/);
  assert.match((await service.damage({ format: 'gen9ou', attacker: { set: { species: 'x'.repeat(60000) } } })).error, /too large/);
  assert.match((await service.custom({ format: 'gen9ou', species: 'x'.repeat(41), spread: 'none' })).error, /No Pokémon/);
  assert.equal(service.worker, null, 'no worker was started');
});

test('service answers through its worker, recovers from a stuck one and stops when idle', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'teamlab-worker-'));
  const stuck = path.join(dir, 'stuck.js');
  fs.writeFileSync(stuck, "require('node:worker_threads').parentPort.on('message', () => { for (;;) {} });");
  const slow = new TeamLabService({ root: ROOT, fetchImpl: null, timeoutMs: 300, workerFile: stuck });
  assert.match((await slow.custom({ format: 'gen9ou', species: 'Blissey', spread: 'none' })).error, /took too long/);
  await new Promise((resolve) => setTimeout(resolve, 200));
  assert.equal(slow.worker, null, 'a stuck worker is ended');
  slow.dispose();

  const service = new TeamLabService({ root: ROOT, fetchImpl: null, idleMs: 200 });
  const r = await service.custom({ format: 'gen9ou', species: 'Blissey', spread: 'bulky' });
  assert.equal(r.ok, true);
  assert.equal(r.set.evs.def, 252);
  assert.ok(service.worker);
  await new Promise((resolve) => setTimeout(resolve, 600));
  assert.equal(service.worker, null, 'idle worker stopped');
  assert.equal((await service.custom({ format: 'gen9ou', species: 'Chansey', spread: 'none' })).ok, true, 'restarts on demand');
  service.dispose();
  fs.rmSync(dir, { recursive: true, force: true });
});
