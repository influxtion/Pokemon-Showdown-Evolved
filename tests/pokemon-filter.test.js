'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { createFilterCore, pokemonFilterScript } = require('../app/pokemon-filter');

const core = createFilterCore();
const species = (id, num, types, stats, extra = {}) => ({
  id, num, types, baseStats: Object.fromEntries(['hp', 'atk', 'def', 'spa', 'spd', 'spe'].map((s, i) => [s, stats[i]])),
  baseSpecies: id, forme: '', tags: [], nfe: false, gen: 9, weightkg: 10, abilities: {}, learns: [], tierName: 'OU', ...extra,
});
const DEX = Object.fromEntries([
  species('garchomp', 445, ['Dragon', 'Ground'], [108, 130, 95, 80, 85, 102], { gen: 4, weightkg: 95, abilities: { 0: 'Sand Veil', H: 'Rough Skin' }, learns: ['stealthrock', 'swordsdance', 'earthquake'] }),
  species('corviknight', 823, ['Flying', 'Steel'], [98, 87, 105, 53, 85, 67], { gen: 8, weightkg: 75, abilities: { 0: 'Pressure' }, learns: ['roost', 'uturn', 'defog'] }),
  species('rotomwash', 479, ['Electric', 'Water'], [50, 65, 107, 105, 107, 86], { gen: 4, baseSpecies: 'rotom', forme: 'Wash', abilities: { 0: 'Levitate' }, learns: ['voltswitch', 'willowisp'], tierName: 'UU' }),
  species('gible', 443, ['Dragon', 'Ground'], [58, 70, 45, 40, 45, 42], { gen: 4, nfe: true, learns: ['stealthrock'], tierName: 'LC' }),
  species('landorustherian', 645, ['Ground', 'Flying'], [89, 145, 90, 105, 80, 91], { gen: 5, baseSpecies: 'landorus', forme: 'Therian', learns: ['uturn', 'stealthrock', 'earthquake'] }),
  species('landorus', 645, ['Ground', 'Flying'], [89, 125, 90, 115, 80, 101], { gen: 5, tags: ['Sub-Legendary'], tierName: 'Uber' }),
  species('rotom', 479, ['Electric', 'Ghost'], [50, 50, 77, 95, 77, 91], { gen: 4 }),
  species('mewtwo', 150, ['Psychic'], [106, 110, 90, 154, 90, 130], { gen: 1, tags: ['Restricted Legendary'], tierName: 'Uber' }),
].map((s) => [s.id, s]));
// damageTaken: 1 weak, 2 resists, 3 immune, as in Showdown's type chart.
const CHART = { Ground: { Electric: 3, Ice: 1, Water: 1 }, Flying: { Ground: 3, Electric: 1, Ice: 1 }, Steel: { Ice: 2, Ground: 1 }, Dragon: { Electric: 2, Ice: 1, Water: 2 }, Electric: { Ground: 1, Electric: 2 }, Water: { Ice: 2, Electric: 1, Water: 2 } };
const dex = { gen: 9, species: { get: (id) => DEX[id] || { tags: [] } }, types: { get: (type) => ({ damageTaken: CHART[type] || {} }) } };
const view = { dex, tier: (s) => s.tierName, hasAbility: (s, name) => Object.values(s.abilities).includes(name), canLearn: (s, move) => s.learns.includes(move) };

const rows = () => [['sortpokemon', ''], ['header', 'OU'], ['pokemon', 'garchomp'], ['pokemon', 'corviknight'], ['pokemon', 'landorustherian'],
  ['header', 'UU'], ['pokemon', 'rotomwash'], ['header', 'LC'], ['pokemon', 'gible']];
function run(change, { input = rows(), typed = false, illegal = {} } = {}) {
  const state = core.createState();
  change(state.filters, state.sort);
  return core.refine(input, { view, species: (id) => DEX[id], illegal, state, typed });
}
const ids = (result) => result.rows.filter((row) => row[0] === 'pokemon').map((row) => row[1]);

test('no filter and no sort returns the client rows untouched', () => {
  const input = rows();
  const result = run(() => {}, { input });
  assert.equal(result.rows, input);
  assert.equal(result.count, 5);
});

test('types combine as all or any, and exclusion always hides', () => {
  assert.deepEqual(ids(run((f) => { f.types.include = ['Ground']; })), ['garchomp', 'landorustherian', 'gible']);
  assert.deepEqual(ids(run((f) => { f.types.include = ['Ground', 'Flying']; })), ['landorustherian']);
  assert.deepEqual(ids(run((f) => { f.types.include = ['Water', 'Steel']; f.types.any = true; })), ['corviknight', 'rotomwash']);
  assert.deepEqual(ids(run((f) => { f.types.include = ['Ground']; f.types.exclude = ['Dragon']; })), ['landorustherian']);
});

test('moves, roles and abilities', () => {
  assert.deepEqual(ids(run((f) => { f.moves.include = ['uturn', 'stealthrock']; })), ['landorustherian']);
  assert.deepEqual(ids(run((f) => { f.moves.include = ['stealthrock']; f.moves.exclude = ['uturn']; })), ['garchomp', 'gible']);
  assert.deepEqual(ids(run((f) => { f.roles = ['pivot']; })), ['corviknight', 'landorustherian', 'rotomwash']);
  assert.deepEqual(ids(run((f) => { f.roles = ['pivot', 'recovery']; })), ['corviknight']);
  assert.deepEqual(ids(run((f) => { f.abilities.include = ['Rough Skin']; })), ['garchomp']);
});

test('defensive matchup uses both types', () => {
  assert.equal(core.effectiveness(dex, ['Dragon', 'Ground'], 'Ice'), 4);
  assert.equal(core.effectiveness(dex, ['Ground', 'Flying'], 'Electric'), 0);
  assert.deepEqual(ids(run((f) => { f.matchup = ['Ground']; })), ['corviknight', 'landorustherian']);
  assert.deepEqual(ids(run((f) => { f.matchup = ['Ice']; f.matchupMode = 'notweak'; })), ['corviknight', 'rotomwash']);
});

test('stat ranges include their ends', () => {
  assert.deepEqual(ids(run((f) => core.setStat(f, 'spe', 'min', '91'))), ['garchomp', 'landorustherian']);
  assert.deepEqual(ids(run((f) => { core.setStat(f, 'spe', 'min', '60'); core.setStat(f, 'spe', 'max', '91'); })), ['corviknight', 'landorustherian', 'rotomwash']);
  assert.deepEqual(ids(run((f) => core.setStat(f, 'bst', 'min', '600'))), ['garchomp', 'landorustherian']);
  const { filters } = core.createState();
  core.setStat(filters, 'hp', 'min', '-5');
  assert.equal(filters.stats.hp.min, 0);
  core.setStat(filters, 'hp', 'min', '');
  assert.deepEqual(filters.stats, {});
  core.setStat(filters, 'hp', 'min', 'abc');
  assert.deepEqual(filters.stats, {});
});

test('tiers, generations and categories', () => {
  assert.deepEqual(ids(run((f) => { f.tiers = ['UU', 'LC']; })), ['rotomwash', 'gible']);
  assert.deepEqual(ids(run((f) => { f.gens = [8, 5]; })), ['corviknight', 'landorustherian']);
  assert.deepEqual(ids(run((f) => { f.groups.include = ['evolved']; f.types.include = ['Dragon']; })), ['garchomp']);
  assert.deepEqual(ids(run((f) => { f.groups.include = ['sublegendary']; })), ['landorustherian'], 'formes inherit the base species tags');
});

test('sorting drops tier headers, keeps ties in tier order and reverses', () => {
  const sorted = run((_f, sort) => { sort.key = 'spe'; });
  assert.deepEqual(ids(sorted), ['garchomp', 'landorustherian', 'rotomwash', 'corviknight', 'gible']);
  assert.equal(sorted.rows[0][0], 'sortpokemon');
  assert.equal(sorted.rows.some((row) => row[0] === 'header'), false);
  assert.deepEqual(ids(run((_f, sort) => { sort.key = 'spe'; sort.reverse = true; })), ['gible', 'corviknight', 'rotomwash', 'landorustherian', 'garchomp']);
  assert.deepEqual(ids(run((_f, sort) => { sort.key = 'name'; }))[0], 'corviknight');
  // Corviknight and Garchomp: 98 × 105 = 10,290 and 108 × 95 = 10,260.
  assert.deepEqual(ids(run((_f, sort) => { sort.key = 'physbulk'; })).slice(0, 2), ['corviknight', 'garchomp']);
  const tied = [['sortpokemon', ''], ['pokemon', 'rotomwash'], ['pokemon', 'rotom']];
  assert.deepEqual(ids(run((_f, sort) => { sort.key = 'hp'; }, { input: tied })), ['rotomwash', 'rotom']);
  assert.deepEqual(ids(run((_f, sort) => { sort.key = 'hp'; sort.reverse = true; }, { input: tied })), ['rotomwash', 'rotom']);
});

test('Generation 1 counts Special once', () => {
  const bst = core.SORTS.find((sort) => sort.id === 'bst');
  assert.equal(bst.value(DEX.mewtwo, 9), 680);
  assert.equal(bst.value(DEX.mewtwo, 1), 590);
});

test('banned Pokémon appear after legal ones when sorting and never while filtering', () => {
  const input = [...rows(), ['header', 'Illegal results'], ['pokemon', 'mewtwo']];
  const illegal = { mewtwo: 'Illegal' };
  const sorted = run((_f, sort) => { sort.key = 'spe'; }, { input, illegal });
  assert.deepEqual(sorted.rows.slice(-2), [['header', 'Illegal results'], ['pokemon', 'mewtwo']]);
  assert.equal(sorted.count, 5);
  const filtered = run((f) => core.setStat(f, 'spe', 'min', '100'), { input, illegal });
  assert.deepEqual(ids(filtered), ['garchomp']);
  assert.equal(filtered.rows.some((row) => row[1] === 'Illegal results'), false);
});

test('a typed search keeps its order and filter suggestions', () => {
  const input = [['header', 'Pokémon'], ['pokemon', 'garchomp', 0, 2], ['pokemon', 'corviknight', 0, 2], ['header', 'Types'], ['type', 'ground', 0, 2]];
  const result = run((f, sort) => { f.types.include = ['Steel']; sort.key = 'spe'; }, { input, typed: true });
  assert.deepEqual(result.rows, [['header', 'Pokémon'], ['pokemon', 'corviknight', 0, 2], ['header', 'Types'], ['type', 'ground', 0, 2]]);
  assert.equal(result.count, 1);
});

test('an empty result says so', () => {
  const result = run((f) => { f.types.include = ['Fairy']; });
  assert.equal(result.count, 0);
  assert.match(result.rows.at(-1)[1], /No Pokémon match/);
  assert.equal(run((f) => { f.types.include = ['Fairy']; }, { input: [['header', 'Pokémon'], ['pokemon', 'gible']], typed: true }).rows.length, 1);
});

test('options cycle and every filter has a chip that removes it', () => {
  const { filters } = core.createState();
  core.cycle(filters.types, 'Fire');
  assert.equal(core.stateOf(filters.types, 'Fire'), 'include');
  core.cycle(filters.types, 'Fire');
  assert.equal(core.stateOf(filters.types, 'Fire'), 'exclude');
  core.cycle(filters.types, 'Fire');
  assert.equal(core.isActive(filters), false);

  filters.types.exclude = ['Fire'];
  filters.moves.include = ['uturn'];
  filters.abilities.include = ['Levitate'];
  filters.groups.exclude = ['evolved'];
  filters.roles = ['hazards'];
  filters.matchup = ['Ice'];
  filters.tiers = ['OU'];
  filters.gens = [9];
  core.setStat(filters, 'spe', 'min', '100');
  core.setStat(filters, 'atk', 'max', '60');
  const chips = core.describe(filters, { move: () => 'U-turn' });
  assert.deepEqual(chips.map((chip) => chip.label), ['Not Fire', 'U-turn', 'Levitate', 'Not fully evolved', 'Entry hazards', 'Resists Ice', 'Atk up to 60', 'Spe 100+', 'OU', 'Gen 9']);
  for (const chip of chips) chip.clear();
  assert.equal(core.isActive(filters), false);
});

test('name suggestions rank exact, prefix, word and partial matches', () => {
  const names = ['Stone Edge', 'Stealth Rock', 'Rock Slide', 'Rock Polish', 'U-turn', 'Accelerock'];
  assert.deepEqual(core.suggest(names, 'rock'), ['Rock Polish', 'Rock Slide', 'Stealth Rock', 'Accelerock']);
  assert.deepEqual(core.suggest(names, 'u turn'), ['U-turn']);
  assert.deepEqual(core.suggest(names, '  '), []);
});

test('tiers list in competitive order', () => {
  assert.deepEqual(core.sortTiers(['LC', 'UU', 'Odd', 'OU', 'AG']), ['AG', 'OU', 'UU', 'LC', 'Odd']);
});

test('the page script is self-contained and does nothing without a page', () => {
  const window = {};
  assert.equal(vm.runInNewContext(pokemonFilterScript(), { window, document: { body: null } }), true);
  assert.equal(window.__SD_POKEMON_FILTER, undefined);
});
