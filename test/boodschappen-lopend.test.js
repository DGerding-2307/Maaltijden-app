// Doorlopende boodschappenlijst (v4.19): niet per week, maar vanaf vandaag; zelf kiezen tot wanneer.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';

let repo; let stock;
let kip; let rijst; let kipRijst; let today;

before(async () => {
  process.env.SKIP_SEED = '1';
  process.env.OFF_DISABLED = '1';
  const db = await import('../server/db.js');
  db.openDatabase(':memory:');
  repo = await import('../server/repo.js');
  stock = await import('../server/stock.js');
  kip = repo.saveIngredient({ name: 'kipfilet', category: 'Vlees, vis & vega', kcal: 110, package_grams: 300, price_cents: 400 });
  rijst = repo.saveIngredient({ name: 'witte rijst', category: 'Overig', kcal: 350 });
  kipRijst = repo.saveRecipe({ title: 'Kip met rijst', servings: 2, ingredients: [
    { name: 'kipfilet', ingredient_id: kip.id, quantity: 300, unit: 'g' },
    { name: 'witte rijst', ingredient_id: rijst.id, quantity: 150, unit: 'g' },
  ] });
  today = repo.localToday();
});

const item = (list, id) => list.items.find((i) => i.ingredient_id === id);

test('periode: alles wat gepland staat, of tot de volgende boodschappendag', () => {
  repo.setShoppingWeekday(null);
  const all = repo.runningWindow('2026-12-09'); // woensdag
  assert.equal(all.start, '2026-12-09');
  assert.ok(all.end > '2027-12-01');
  repo.setShoppingWeekday(5); // zaterdag
  assert.deepEqual(repo.runningWindow('2026-12-09'), { start: '2026-12-09', end: '2026-12-11', weekday: 5, next_trip: '2026-12-12' });
  // Op de boodschappendag zelf: tot de keer daarna
  assert.equal(repo.runningWindow('2026-12-12').end, '2026-12-18');
  repo.setShoppingWeekday(null);
});

test('de lijst loopt over de week heen en begint vandaag', () => {
  repo.addPlanEntry({ date: repo.runningWindow(today).start, meal: 'diner', recipe_id: kipRijst, servings: 2 });
  const later = new Date(`${today}T12:00:00Z`);
  later.setUTCDate(later.getUTCDate() + 10);
  repo.addPlanEntry({ date: later.toISOString().slice(0, 10), meal: 'diner', recipe_id: kipRijst, servings: 2 });
  const yesterday = new Date(`${today}T12:00:00Z`);
  yesterday.setUTCDate(yesterday.getUTCDate() - 1);
  repo.addPlanEntry({ date: yesterday.toISOString().slice(0, 10), meal: 'diner', recipe_id: kipRijst, servings: 2 });
  const list = repo.getRunningList(today);
  assert.equal(list.meals, 2, 'gisteren telt niet mee, over 10 dagen wel');
  assert.equal(item(list, kip.id).grams, 600);
});

test('afvinken onthoudt het per maaltijd; een nieuwe maaltijd zet alleen zijn eigen deel erbij', () => {
  const res = stock.checkRunningItem(`i${kip.id}`, true);
  assert.equal(res.checked, true);
  let list = repo.getRunningList(today);
  assert.equal(item(list, kip.id).checked, true, 'vandaag nog zichtbaar als afgevinkt');
  assert.equal(item(list, rijst.id).checked, false);
  // Morgen is het afgevinkte artikel weg
  const tomorrow = new Date(`${today}T12:00:00Z`);
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  const tmw = tomorrow.toISOString().slice(0, 10);
  assert.equal(item(repo.getRunningList(tmw), kip.id), undefined);
  // Nieuwe maaltijd: alleen die kip komt erbij
  repo.addPlanEntry({ date: tmw, meal: 'lunch', recipe_id: kipRijst, servings: 1 });
  list = repo.getRunningList(today);
  const open = list.items.find((i) => i.ingredient_id === kip.id && !i.checked);
  assert.equal(open.grams, 150);
});

test('vinkje weg: alleen wat vandaag is afgevinkt komt terug, ook uit de voorraad', () => {
  const before = stock.stockByIngredient().get(kip.id) || 0;
  assert.ok(before > 0);
  stock.checkRunningItem(`i${kip.id}`, false);
  const list = repo.getRunningList(today);
  assert.equal(item(list, kip.id).grams, 750);
  assert.equal(stock.stockByIngredient().get(kip.id) || 0, 0);
});

test('al in huis en klaar met boodschappen', () => {
  repo.setRunningState(`i${rijst.id}`, 'have', true, today);
  let list = repo.getRunningList(today);
  assert.equal(item(list, rijst.id).have, true);
  repo.setRunningState(`i${rijst.id}`, 'have', false, today);
  assert.equal(item(repo.getRunningList(today), rijst.id).have, false);
  repo.setRunningState(`i${rijst.id}`, 'checked', true, today);
  repo.addShoppingExtra(repo.RUNNING, 'wc-papier');
  const extra = repo.getRunningList(today).extras[0];
  repo.updateShoppingExtra(extra.id, true);
  const r = repo.finishRunningShopping(today);
  assert.equal(r.extras_removed, 1);
  list = repo.getRunningList(today);
  assert.equal(item(list, rijst.id), undefined);
  assert.equal(list.extras.length, 0);
});
