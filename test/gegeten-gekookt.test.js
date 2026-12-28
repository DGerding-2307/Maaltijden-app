// Gegeten is ook gekookt (v4.20): één keer afboeken, terugdraaien, restjes en de kookmodus.
import { test, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

let repo; let stock; let tracker; let db;
let rijst; let recipeId; let ik; let ander; let date;

before(async () => {
  process.env.SKIP_SEED = '1';
  process.env.OFF_DISABLED = '1';
  const dbm = await import('../server/db.js');
  dbm.openDatabase(':memory:');
  db = dbm.getDb();
  repo = await import('../server/repo.js');
  stock = await import('../server/stock.js');
  tracker = await import('../server/tracker.js');
  date = repo.localToday();
  rijst = repo.saveIngredient({ name: 'witte rijst', category: 'Overig', kcal: 350, package_grams: 1000 });
  recipeId = repo.saveRecipe({ title: 'Rijst', servings: 2, ingredients: [{ name: 'witte rijst', ingredient_id: rijst.id, quantity: 200, unit: 'g' }] });
  ik = tracker.savePerson({ name: 'Een' }).id;
  ander = tracker.savePerson({ name: 'Twee' }).id;
});
beforeEach(() => {
  for (const t of ['food_log', 'stock_cooks', 'stock_meals', 'stock_items', 'meal_plan']) db.prepare(`DELETE FROM ${t}`).run();
  stock.addStock({ ingredient_id: rijst.id, grams: 1000 });
});
const left = () => stock.stockByIngredient().get(rijst.id) || 0;
const plan = (extra = {}) => repo.addPlanEntry({ date, meal: 'diner', recipe_id: recipeId, servings: 2, ...extra });
const logs = (person) => tracker.getDay(person, date).meals.flatMap((m) => m.entries);

test('gegeten boekt één keer af, ook met twee eters; pas als niemand hem gegeten heeft komt alles terug', () => {
  const id = plan();
  tracker.logPlannedDay(ik, date, id);
  assert.equal(left(), 800);
  tracker.logPlannedDay(ander, date, id);
  assert.equal(left(), 800);
  tracker.deleteLogEntry(logs(ik)[0].id);
  assert.equal(left(), 800);
  tracker.deleteLogEntry(logs(ander)[0].id);
  assert.equal(left(), 1000);
});

test('gegeten via het logscherm (los toegevoegd met de geplande maaltijd) boekt ook af', () => {
  tracker.addLogEntry({ person_id: ik, date, meal: 'diner', type: 'recipe', recipe_id: recipeId, servings: 1, plan_entry_id: plan() });
  assert.equal(left(), 800);
});

test('kookmodus en daarna gegeten: niet dubbel, en gekookt blijft staan als je gegeten weghaalt', () => {
  const id = plan();
  stock.cookRecipe({ recipe_id: recipeId, servings: 2 });
  assert.ok(stock.cookedPlanEntries([id]).get(id));
  tracker.logPlannedDay(ik, date, id);
  assert.equal(left(), 800);
  tracker.deleteLogEntry(logs(ik)[0].id);
  assert.equal(left(), 800);
});

test('eerst gegeten, dan nog op gekookt in de kookmodus: niet dubbel', () => {
  tracker.logPlannedDay(ik, date, plan());
  assert.throws(() => stock.cookRecipe({ recipe_id: recipeId, servings: 2 }), /al van de voorraad/);
  assert.equal(left(), 800);
});

test('restjes: eten haalt de porties eraf; niet in de voorraad is geen fout', () => {
  const id = plan({ servings: 3 });
  const rest = plan({ meal: 'lunch', servings: 1, leftover_of: id });
  assert.equal(tracker.logPlannedDay(ik, date, rest), 1);
  tracker.deleteLogEntry(logs(ik)[0].id);
  tracker.logPlannedDay(ik, date, id);
  assert.equal(stock.listMeals()[0].portions_left, 1);
  tracker.logPlannedDay(ik, date, rest);
  assert.equal(stock.listMeals().length, 0);
});
