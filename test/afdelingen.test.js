// Eigen afdelingen (Instellingen → Afdelingen): volgorde, hernoemen, toevoegen en verwijderen.
import { test, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { CATEGORIES, DEFAULT_CATEGORIES, AGF, VV, KV, DV, ZU, OV, useCategories } from '../server/categories.js';

let repo; let check; let db; let tracker;
const rows = () => repo.listCategories().map((c) => ({ was: c.name, name: c.name, emoji: c.emoji }));
const rename = (was, name) => repo.saveCategories(rows().map((r) => (r.was === was ? { ...r, name } : r)));

before(async () => {
  process.env.SKIP_SEED = '1';
  process.env.OFF_DISABLED = '1';
  db = await import('../server/db.js');
  repo = await import('../server/repo.js');
  check = await import('../server/ingredient-check.js');
  tracker = await import('../server/tracker.js');
});
beforeEach(() => db.openDatabase(':memory:'));

test('zonder aanpassing gelden de standaardafdelingen', () => {
  assert.deepEqual(CATEGORIES, DEFAULT_CATEGORIES.map((c) => c.name));
});

test('volgorde wijzigen blijft bewaard en bepaalt de sortering', () => {
  const list = rows();
  list.unshift(list.splice(list.findIndex((c) => c.name === DV), 1)[0]);
  repo.saveCategories(list);
  assert.equal(CATEGORIES[0], DV);
  const expected = [...CATEGORIES];
  useCategories();
  useCategories(db.getSetting('categories')); // zoals na een herstart
  assert.deepEqual(CATEGORIES, expected);
});

test('hernoemen verhuist de ingrediënten; raden en groente meetellen blijven werken', () => {
  const tomaat = repo.saveIngredient({ name: 'tomaat', kcal: 20 });
  rename(AGF, 'Groentehoek');
  assert.equal(repo.getIngredient(tomaat.id).category, 'Groentehoek');
  assert.equal(check.guessCategory('komkommer'), 'Groentehoek');
  assert.equal(repo.saveIngredient({ name: 'prei', category: AGF }).category, 'Groentehoek', 'oude naam verwijst door');
  assert.equal(repo.categoryMeta().category_roles.veg, 'Groentehoek');
  rename('Groentehoek', 'Verswand');
  assert.equal(check.guessCategory('komkommer'), 'Verswand', 'twee keer hernoemd');
  rename('Verswand', AGF);
  assert.equal(check.guessCategory('komkommer'), AGF);
  assert.ok(tracker);
});

test('namen omwisselen husselt ingrediënten niet door elkaar', () => {
  const kaas = repo.saveIngredient({ name: 'jonge kaas' });
  const melk = repo.saveIngredient({ name: 'halfvolle melk' });
  repo.saveCategories(rows().map((r) => ({ ...r, name: r.was === KV ? ZU : r.was === ZU ? KV : r.name })));
  assert.equal(repo.getIngredient(kaas.id).category, ZU);
  assert.equal(repo.getIngredient(melk.id).category, KV);
});

test('eigen afdeling: ingrediënten blijven erin, ook bij Controleren en na een back-up', () => {
  repo.saveCategories([{ name: '  Koffiehoek  thuis ', emoji: '🏡' }, ...rows()]);
  assert.equal(CATEGORIES[0], 'Koffiehoek thuis');
  const ing = repo.saveIngredient({ name: 'tomaat', category: 'Koffiehoek thuis' });
  assert.ok(!check.checkIngredients().categorie.some((c) => c.id === ing.id));
  const backup = repo.exportAll();
  db.openDatabase(':memory:');
  assert.ok(!CATEGORIES.includes('Koffiehoek thuis'));
  repo.importAll(backup);
  assert.equal(CATEGORIES[0], 'Koffiehoek thuis');
  assert.equal(repo.listIngredients('tomaat')[0].category, 'Koffiehoek thuis');
});

test('verwijderen: ingrediënten gaan naar de gekozen afdeling, nieuwe ook', () => {
  const kaas = repo.saveIngredient({ name: 'jonge kaas' });
  const doperwt = repo.saveIngredient({ name: 'diepvries spinazie' });
  repo.saveCategories(rows().filter((r) => ![KV, DV].includes(r.name)), { [KV]: ZU });
  assert.equal(repo.getIngredient(kaas.id).category, ZU);
  assert.equal(repo.getIngredient(doperwt.id).category, OV, 'zonder keuze naar Overig');
  assert.equal(repo.saveIngredient({ name: 'geitenkaas' }).category, ZU);
});

test('een oude afdelingsnaam als eigen afdeling wordt bij de start niet leeggehaald', () => {
  repo.saveCategories([...rows(), { name: 'Zuivel, eieren & kaas', emoji: '🧀' }]);
  const ing = repo.saveIngredient({ name: 'jonge kaas', category: 'Zuivel, eieren & kaas' });
  assert.equal(check.moveToJumboCategories(), 0);
  assert.equal(repo.getIngredient(ing.id).category, 'Zuivel, eieren & kaas');
});

test('foute lijsten worden geweigerd en veranderen niets', () => {
  const before = [...CATEGORIES];
  const bad = [
    [], null,
    rows().filter((r) => r.name !== AGF), rows().filter((r) => r.name !== VV), rows().filter((r) => r.name !== OV),
    rows().map((r) => (r.was === OV ? { ...r, name: 'Rest' } : r)),
    [...rows(), { name: DV.toUpperCase() }], [...rows(), { name: ' ' }], [...rows(), { name: 'x'.repeat(51) }],
    [...rows(), { was: 'bestaat niet', name: 'Iets' }], [...rows(), { was: DV, name: 'Dubbel' }],
  ];
  for (const list of bad) assert.throws(() => repo.saveCategories(list), { status: 400 });
  assert.deepEqual(CATEGORIES, before);
});
