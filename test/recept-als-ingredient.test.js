// Recept als ingrediënt (v4.18): bv. pizzadeeg in een pizza. Voeding, prijs, boodschappen en voorraad rekenen door.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';

let repo; let stock; let tracker;
let bloem; let kaas; let deeg; let pizza; let monday;

before(async () => {
  process.env.SKIP_SEED = '1';
  process.env.OFF_DISABLED = '1';
  const db = await import('../server/db.js');
  db.openDatabase(':memory:');
  repo = await import('../server/repo.js');
  stock = await import('../server/stock.js');
  tracker = await import('../server/tracker.js');
  bloem = repo.saveIngredient({ name: 'bloem', category: 'Overig', kcal: 350, package_grams: 1000, price_cents: 100 });
  kaas = repo.saveIngredient({ name: 'geraspte kaas', category: 'Zuivel', kcal: 400, package_grams: 200, price_cents: 200 });
  // Deeg voor 4 porties: 400 g bloem
  deeg = repo.saveRecipe({ title: 'Pizzadeeg', servings: 4, ingredients: [{ name: 'bloem', ingredient_id: bloem.id, quantity: 400, unit: 'g' }] });
  // Pizza voor 2: 2 porties deeg (= 200 g bloem) en 100 g kaas
  pizza = repo.saveRecipe({ title: 'Pizza', servings: 2, ingredients: [
    { name: 'Pizzadeeg', sub_recipe_id: deeg, quantity: 2 },
    { name: 'geraspte kaas', ingredient_id: kaas.id, quantity: 100, unit: 'g' },
  ] });
  const { mondayOf } = await import('../server/seed.js');
  monday = mondayOf(new Date());
});

test('een recept als ingrediënt telt mee in voeding en prijs', () => {
  const r = repo.getRecipe(pizza);
  const line = r.ingredients.find((l) => l.sub_recipe_id === deeg);
  assert.equal(line.unit, 'portie');
  assert.equal(line.ingredient_id, null);
  assert.equal(line.sub_recipe.title, 'Pizzadeeg');
  assert.equal(line.computed_grams, 200);
  assert.equal(line.sub_lines[0].name, 'bloem');
  // 200 g bloem (700 kcal) + 100 g kaas (400 kcal)
  assert.equal(r.nutrition_total.kcal, 1100);
  assert.equal(r.nutrition_per_serving.kcal, 550);
  // 200 g bloem = 20 ct, 100 g kaas = 100 ct
  assert.equal(r.cost_total_cents, 120);
  assert.equal(r.coverage.percent, 100);
});

test('schaalt mee met het aantal personen', () => {
  const r = repo.getRecipe(pizza, 4);
  const line = r.ingredients.find((l) => l.sub_recipe_id === deeg);
  assert.equal(line.scaled_quantity, 4);
  assert.equal(line.computed_grams, 400);
  assert.equal(r.nutrition_total.kcal, 2200);
});

test('de boodschappenlijst bevat de ingrediënten van het onderliggende recept', () => {
  repo.addPlanEntry({ date: monday, meal: 'diner', recipe_id: pizza, servings: 2 });
  const list = repo.getShoppingList(monday);
  const b = list.items.find((i) => i.ingredient_id === bloem.id);
  assert.ok(b, 'bloem staat op de lijst');
  assert.equal(b.grams, 200);
  assert.deepEqual(b.recipes, ['Pizza']);
  assert.ok(!list.items.some((i) => i.name === 'Pizzadeeg'), 'het deeg zelf is geen boodschap');
});

test('koken boekt ook de ingrediënten van het onderliggende recept af', () => {
  stock.addStock({ ingredient_id: bloem.id, grams: 1000 });
  const res = stock.cookRecipe({ recipe_id: pizza });
  assert.ok(res.lines.some((l) => l.ingredient_id === bloem.id && l.used === 200));
});

test('dagboek: ingrediënten van een portie pizza bevatten de bloem', () => {
  const items = tracker.itemsFromRecipe(pizza, 1);
  assert.equal(items.find((i) => i.ingredient_id === bloem.id)?.grams, 100);
});

test('een recept kan zichzelf niet (via via) bevatten', () => {
  assert.throws(() => repo.saveRecipe({ title: 'Pizzadeeg', servings: 4, ingredients: [{ name: 'Pizza', sub_recipe_id: pizza, quantity: 1 }] }, deeg), /gebruikt dit recept zelf/);
  const options = repo.subRecipeOptions(deeg).map((r) => r.id);
  assert.ok(!options.includes(deeg) && !options.includes(pizza));
  assert.ok(repo.subRecipeOptions(pizza).some((r) => r.id === deeg));
});

test('wordt het onderliggende recept verwijderd, dan blijft de regel als gewone tekst staan', () => {
  const extra = repo.saveRecipe({ title: 'Tomatensaus', servings: 4, ingredients: [{ name: 'bloem', ingredient_id: bloem.id, quantity: 10, unit: 'g' }] });
  const p = repo.saveRecipe({ title: 'Pizza met saus', servings: 2, ingredients: [{ name: 'Tomatensaus', sub_recipe_id: extra, quantity: 2 }] });
  repo.deleteRecipe(extra);
  const r = repo.getRecipe(p);
  assert.equal(r.ingredients[0].name, 'Tomatensaus');
  assert.equal(r.ingredients[0].sub_recipe_id, null);
});
