// Eigen boodschap die een ingrediënt is (v4.22): telt mee in afdeling, prijs en voorraad.
import { test, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

let repo; let stock; let db; let check; let kaas; let eieren; let olie;
const today = () => repo.localToday();
const list = () => repo.getRunningList();
const item = (ing) => list().items.find((i) => i.ingredient_id === ing.id);

before(async () => {
  process.env.SKIP_SEED = '1';
  process.env.OFF_DISABLED = '1';
  db = await import('../server/db.js');
  repo = await import('../server/repo.js');
  stock = await import('../server/stock.js');
  check = await import('../server/ingredient-check.js');
});
beforeEach(() => {
  db.openDatabase(':memory:');
  kaas = repo.saveIngredient({ name: 'jonge kaas', aliases: 'boterhamkaas', package_grams: 400, price_cents: 500 });
  eieren = repo.saveIngredient({ name: 'eieren', package_grams: 600, unit_weight_g: 60, price_cents: 300 });
  olie = repo.saveIngredient({ name: 'olijfolie', package_grams: 500, price_cents: 600, pantry: 1 });
});

test('gekozen ingrediënt of dezelfde naam telt mee met afdeling en prijs', () => {
  repo.addRunningExtra({ ingredient_id: kaas.id, count: 2 });
  assert.equal(repo.addRunningExtra({ name: 'Eieren' }).ingredient_id, eieren.id);
  const l = list();
  assert.equal(l.extras.length, 0);
  assert.equal(item(kaas).category, kaas.category);
  assert.equal(item(kaas).cost_cents, 1000);
  assert.deepEqual([item(eieren).quantity, item(eieren).unit], [10, 'stuk']);
  assert.equal(l.total_cents, 1300);
  assert.equal(repo.addRunningExtra({ name: 'boterhamkaas' }).ingredient_id, kaas.id, 'alias; aantal omhoog');
  assert.equal(item(kaas).cost_cents, 1500);
  assert.equal(item(kaas).extra_ids.length, 1);
});

test('vrije tekst blijft een losse boodschap; lijkt-erop wordt niet gekoppeld', () => {
  assert.equal(repo.addRunningExtra({ name: 'wc-papier', count: 2 }).ingredient_id, null);
  repo.addRunningExtra({ name: 'kaasschaaf' });
  assert.deepEqual(list().extras.map((x) => x.name), ['2× wc-papier', 'kaasschaaf']);
  assert.throws(() => repo.addRunningExtra({ name: ' ' }), { status: 400 });
  assert.throws(() => repo.addRunningExtra({ ingredient_id: 9999 }), { status: 404 });
});

test('voorraadkast-artikel dat je zelf toevoegt is zichtbaar en telt mee', () => {
  repo.addRunningExtra({ ingredient_id: olie.id });
  assert.equal(item(olie).pantry, false);
  assert.equal(list().total_cents, 600);
});

test('komt bovenop wat een gepland recept nodig heeft; samen afvinken', () => {
  const r = repo.saveRecipe({ title: 'Tosti', servings: 1, ingredients: [{ name: 'jonge kaas', ingredient_id: kaas.id, quantity: 300, unit: 'g' }] });
  repo.addPlanEntry({ date: today(), recipe_id: r, servings: 1 });
  repo.addRunningExtra({ ingredient_id: kaas.id });
  assert.equal(item(kaas).grams, 700);
  assert.equal(item(kaas).cost_cents, 1000);
  stock.checkRunningItem(`i${kaas.id}`, true);
  assert.equal(item(kaas).checked, true);
  assert.equal(stock.stockByIngredient().get(kaas.id), 800);
  stock.checkRunningItem(`i${kaas.id}`, false);
  assert.equal(item(kaas).checked, false);
  assert.equal(item(kaas).grams, 700);
  assert.ok(!stock.stockByIngredient().get(kaas.id));
});

test('klaar, al in huis en de volgende dag', () => {
  repo.addRunningExtra({ ingredient_id: kaas.id });
  repo.addRunningExtra({ ingredient_id: eieren.id });
  repo.setRunningState(`i${eieren.id}`, 'have', true);
  assert.equal(item(eieren).have, true);
  repo.setRunningState(`i${eieren.id}`, 'have', false);
  assert.equal(item(eieren).have, false);
  repo.setRunningState(`i${eieren.id}`, 'have', true);
  stock.checkRunningItem(`i${kaas.id}`, true);
  repo.finishRunningShopping();
  assert.equal(item(kaas), undefined);
  repo.addRunningExtra({ ingredient_id: kaas.id });
  assert.equal(item(kaas).checked, false, 'opnieuw toevoegen kan');
  const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  const next = repo.getRunningList(tomorrow).items.map((i) => i.name);
  assert.deepEqual(next, ['jonge kaas'], 'niet gehaald blijft staan, in huis is weg');
});

test('weghalen, samenvoegen, verwijderen en back-up', () => {
  repo.addRunningExtra({ ingredient_id: eieren.id });
  repo.deleteShoppingExtra(item(eieren).extra_ids[0]);
  assert.equal(item(eieren), undefined);
  const dubbel = repo.saveIngredient({ name: 'jongekaas', package_grams: 400 });
  repo.addRunningExtra({ ingredient_id: dubbel.id });
  check.mergeIngredients(kaas.id, dubbel.id);
  assert.ok(item(kaas));
  repo.importAll(repo.exportAll());
  assert.ok(item(kaas));
  db.getDb().prepare('DELETE FROM ingredients WHERE id = ?').run(kaas.id);
  assert.equal(list().extras.length, 1, 'blijft als losse boodschap staan');
});

test('ingrediënt zonder gewicht: afvinken vraagt om gram', () => {
  const x = repo.saveIngredient({ name: 'raapstelen' });
  repo.addRunningExtra({ ingredient_id: x.id, count: 2 });
  assert.equal(item(x).quantity, 2);
  assert.equal(stock.checkRunningItem(`i${x.id}`, true).needs_grams, true);
});
