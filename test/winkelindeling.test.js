// Afdelingen in winkelvolgorde (Jumbo): raden, omzetten van oude afdelingen en sorteren.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { CATEGORIES, LEGACY_CATEGORIES } from '../server/categories.js';

let repo; let check; let db; let categoryFromOff;
const C = Object.fromEntries(['AGF', 'VV', 'KV', 'BR', 'OB', 'KT', 'WK', 'CO', 'SN', 'NZ', 'FR', 'BW', 'ZU', 'DV', 'OV'].map((k, i) => [k, CATEGORIES[i]]));

before(async () => {
  process.env.SKIP_SEED = '1';
  process.env.OFF_DISABLED = '1';
  db = await import('../server/db.js');
  db.openDatabase(':memory:');
  repo = await import('../server/repo.js');
  check = await import('../server/ingredient-check.js');
  ({ categoryFromOff } = await import('../server/openfoodfacts.js'));
});

test('afdeling raden: nieuwe indeling', () => {
  const cases = {
    'geraspte kaas': 'KV', mozzarella: 'KV', 'gekookte ham': 'KV', chorizo: 'KV', hummus: 'KV', smeerkaas: 'KV',
    beenham: null, hamlappen: 'VV', rookworst: 'VV', kipfilet: 'VV', champignons: 'AGF', bloemkool: 'AGF',
    volkorenbrood: 'BR', 'roomboter croissant': 'BR', naanbrood: 'WK', wraps: 'WK',
    beschuit: 'OB', havermout: 'OB', appelstroop: 'OB', bloem: 'OB', poedersuiker: 'OB', bakpoeder: 'OB', cacaopoeder: 'OB', vanillesuiker: 'OB',
    kaneel: 'WK', zout: 'WK', paprikapoeder: 'WK', 'gemalen komijn': 'WK', ketjap: 'WK',
    olijfolie: 'CO', azijn: 'CO', mosterd: 'CO', tomatenblokjes: 'CO',
    'groene thee': 'KT', koffiebonen: 'KT', 'gemalen koffie': 'KT', 'rode wijn': 'BW', bier: 'BW', cognac: 'BW', cola: 'FR', appelsap: 'FR',
    'paprika chips': 'SN', tortillachips: 'SN', koekjes: 'SN', walnoten: 'NZ', 'halfvolle melk': 'ZU', 'vanille yoghurt': 'ZU', eieren: 'ZU', roomboter: 'ZU',
    'diepvries spinazie': 'DV', citroensap: 'AGF', kokosmelk: 'WK', witlof: null,
  };
  for (const [name, k] of Object.entries(cases)) assert.equal(check.guessCategory(name), k && C[k], name);
});

test('standaardingrediënten: de geraden afdeling spreekt de vaste niet onnodig tegen', async () => {
  const { BUILTIN_INGREDIENT_CATEGORY } = await import('../server/seed.js');
  const wrong = [...BUILTIN_INGREDIENT_CATEGORY].filter(([n, c]) => { const g = check.guessCategory(n); return g && g !== c; }).map(([n, c]) => `${n}: ${c} / ${check.guessCategory(n)}`);
  assert.deepEqual(wrong.filter((w) => !/^(doperwten|pancetta|maïs|vegan kip-kerriesnack|maple pecan):/.test(w)), []);
});

test('Open Food Facts naar de nieuwe afdelingen', () => {
  assert.equal(categoryFromOff(['en:dairies', 'en:fermented-foods', 'en:cheeses']), C.KV);
  assert.equal(categoryFromOff(['en:dairies', 'en:milks']), C.ZU);
  assert.equal(categoryFromOff(['en:beverages', 'en:coffees']), C.KT);
  assert.equal(categoryFromOff(['en:beverages', 'en:hot-beverages', 'en:teas']), C.KT);
  assert.equal(categoryFromOff(['en:beverages', 'en:alcoholic-beverages', 'en:beers']), C.BW);
  assert.equal(categoryFromOff(['en:beverages', 'en:sodas']), C.FR);
  assert.equal(categoryFromOff(['en:snacks', 'en:sweet-snacks', 'en:biscuits-and-cakes', 'en:biscuits']), C.SN);
  assert.equal(categoryFromOff(['en:spreads', 'en:peanut-butters']), C.OB);
  assert.equal(categoryFromOff(['en:meats', 'en:prepared-meats', 'en:hams']), C.KV);
});

test('oude afdelingen worden omgezet, daarna blijft je eigen keuze staan', () => {
  const put = (name, category) => {
    const { id } = repo.saveIngredient({ name, kcal: 1 });
    db.getDb().prepare('UPDATE ingredients SET category = ? WHERE id = ?').run(category, id);
    return id;
  };
  const rows = [
    ['oude kaas', 'Zuivel, eieren & kaas', 'KV'], ['karnemelk', 'Zuivel, eieren & kaas', 'ZU'], ['iets zuivels', 'Zuivel, eieren & kaas', 'ZU'],
    ['pindakaas', 'Brood, ontbijt & beleg', 'OB'], ['tortillawraps', 'Brood, ontbijt & beleg', 'WK'], ['kaasbroodje', 'Brood, ontbijt & beleg', 'BR'],
    ['suiker', 'Kruiden, specerijen & bakken', 'OB'], ['kaneel', 'Kruiden, specerijen & bakken', 'WK'],
    ['olijfolie', 'Olie, azijn & smaakmakers', 'CO'], ['water', 'Olie, azijn & smaakmakers', 'FR'], ['pesto', 'Conserven, soepen & sauzen', 'CO'],
    ['witte rijst', 'Pasta, rijst & wereldkeuken', 'WK'], ['witte wijn', 'Dranken & overig', 'BW'], ['paprika chips', 'Dranken & overig', 'SN'], ['xyz', 'Dranken & overig', 'OV'],
    ['salami', C.VV, 'KV'], ['kipfilet', C.VV, 'VV'], ['kip uit de vriezer', C.DV, 'DV'],
  ].map(([n, c, to]) => [n, put(n, c), to]);
  assert.ok(check.moveToJumboCategories() > 0);
  for (const [n, id, to] of rows) assert.equal(repo.getIngredient(id).category, C[to], n);
  assert.ok(db.getDb().prepare('SELECT DISTINCT category FROM ingredients').all().every((r) => CATEGORIES.includes(r.category)));
  const salami = rows.find(([n]) => n === 'salami')[1];
  repo.saveIngredient({ category: C.VV }, salami);
  assert.equal(check.moveToJumboCategories(), 0);
  assert.equal(repo.getIngredient(salami).category, C.VV);
});

test('een oude afdeling via opslaan of een oude back-up komt goed terecht', () => {
  assert.equal(repo.saveIngredient({ name: 'geitenkaas', category: 'Zuivel, eieren & kaas' }).category, C.KV);
  assert.equal(repo.saveIngredient({ name: 'raar ding', category: 'vleeswaren' }).category, C.KV);
  const backup = repo.exportAll();
  backup.tables.ingredients.find((i) => i.name === 'geitenkaas').category = 'Zuivel, eieren & kaas';
  repo.importAll(backup);
  assert.equal(repo.listIngredients('geitenkaas')[0].category, C.KV);
  assert.ok(Object.keys(LEGACY_CATEGORIES).every((c) => !CATEGORIES.includes(c)));
});

test('emoji in de app: dezelfde afdelingen in dezelfde volgorde', async () => {
  const fs = await import('node:fs');
  const src = fs.readFileSync(new URL('../public/js/util.js', import.meta.url), 'utf8').match(/CAT_EMOJI = (\{[\s\S]*?\n\});/)[1];
  assert.deepEqual(Object.keys(new Function(`return ${src}`)()), CATEGORIES);
});

test('boodschappenlijst staat in winkelvolgorde', () => {
  const today = new Date().toLocaleDateString('sv-SE');
  const names = ['doperwten diepvries', 'yoghurt', 'spaghetti', 'volkorenbrood', 'ijsbergsla', 'kipdij'];
  const id = repo.saveRecipe({ title: 'Alles', servings: 1, ingredients: names.map((n) => ({ name: n, ingredient_id: repo.saveIngredient({ name: n, kcal: 1, package_grams: 100 }).id, quantity: 100, unit: 'g' })) });
  db.getDb().prepare('INSERT INTO meal_plan (date, meal, recipe_id, servings) VALUES (?, ?, ?, 1)').run(today, 'diner', id);
  const list = repo.getRunningList().items.map((i) => i.name);
  assert.deepEqual(list, ['ijsbergsla', 'kipdij', 'volkorenbrood', 'spaghetti', 'yoghurt', 'doperwten diepvries']);
});
