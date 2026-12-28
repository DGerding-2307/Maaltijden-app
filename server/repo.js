// Data-toegang: recepten, ingrediënten, planning en boodschappen.
import { getDb, tx, getSetting, setSetting } from './db.js';
import { computeRecipe, buildShoppingList, NUTRIENTS, effectiveAmount, gramsFor, pricePerGram, packageOptions, plannedPortion } from './calc.js';
import { addDays } from './seed.js';
import { AGF, VV, OV, CATEGORIES, DEFAULT_CATEGORIES, byStoreOrder, useCategories, categoryEmojis, categoryRenames, currentCategory } from './categories.js';
import { guessCategory, canonicalCategory, fromLegacyCategory, moveToJumboCategories } from './ingredient-check.js';

const ING_FIELDS = [
  'name', 'aliases', 'category', ...NUTRIENTS, 'unit_weight_g', 'density', 'pantry',
  'price_cents', 'package_grams', 'package_label', 'jumbo_id', 'jumbo_name', 'jumbo_url', 'jumbo_query', 'jumbo_image',
  'price_source', 'price_updated_at', 'nutrition_source', 'off_code', 'nutriscore', 'nutrition_updated_at', 'off_category', 'price_count', 'price_note',
  'image_url', 'shop_url', 'amount_rule', 'image_credit', 'allergens',
];

// ---------- Ingrediënten ----------

export function listIngredients(q = '') {
  const db = getDb();
  if (q) {
    const like = `%${q}%`;
    return db.prepare('SELECT * FROM ingredients WHERE name LIKE ? OR aliases LIKE ? ORDER BY name').all(like, like);
  }
  return db.prepare('SELECT * FROM ingredients ORDER BY category, name').all();
}

export function getIngredient(id) {
  return getDb().prepare('SELECT * FROM ingredients WHERE id = ?').get(id) || null;
}

export function normalizeName(s) {
  return String(s || '')
    .toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/\(.*?\)/g, '')
    .replace(/[^a-z0-9' -]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function singular(s) {
  return s.replace(/(en|s)$/, '');
}

/**
 * Hoe goed past een ingrediëntnaam (of alias) bij een gezochte naam? 0 = niet.
 * Een samenstelling telt alleen als het ingrediënt het laatste deel is (het ‘hoofd’ in het Nederlands):
 * ‘kippenbouillon’ → bouillon, maar ‘citroengras’ is géén citroen en ‘appelciderazijn’ géén appel.
 */
function nameScore(n, target) {
  if (n === target) return 100;
  if (singular(n) === singular(target)) return 95;
  const words = target.split(' ');
  if (words.includes(n) || words.map(singular).includes(singular(n))) return 60 + n.length;
  const last = words[words.length - 1];
  if (n.length >= 4 && (last.endsWith(n) || singular(last).endsWith(singular(n)))) return 40 + n.length;
  // Snijvorm achter de naam: ‘kipfiletblokjes’, ‘uiringen’, ‘paprikareepjes’ blijven kipfilet, ui, paprika
  if (n.length >= 2 && last.startsWith(n) && CUT_SUFFIXES.includes(last.slice(n.length))) return 50 + n.length;
  return 0;
}

const CUT_SUFFIXES = ['blokjes', 'blokje', 'reepjes', 'reepje', 'stukjes', 'stukken', 'plakjes', 'plakken', 'schijfjes', 'ringen', 'partjes', 'snippers', 'kubusjes'];

// Eenheden waarbij ‘bouillon’ een blokje of zakje poeder is in plaats van vloeibare bouillon
const CUBE_UNITS = new Set(['blokje', 'blokjes', 'tablet', 'tabletten', 'stuk', 'stuks', 'st', 'zakje', 'zakjes', 'kuipje', 'cup']);

export function matchIngredient(name, unit = '') {
  const target = normalizeName(name);
  if (!target) return null;
  const all = getDb().prepare('SELECT * FROM ingredients').all();
  let best = null;
  let bestScore = 0;
  for (const ing of all) {
    const names = [ing.name, ...String(ing.aliases || '').split(',')].map(normalizeName).filter(Boolean);
    for (const n of names) {
      const score = nameScore(n, target);
      if (score > bestScore) { bestScore = score; best = ing; }
    }
  }
  if (bestScore < 45) return null;
  // ‘2 blokjes runderbouillon’ is bouillonpoeder, ‘250 ml runderbouillon’ vloeibare bouillon
  if (best?.name === 'bouillon' && CUBE_UNITS.has(String(unit || '').trim().toLowerCase())) {
    return all.find((i) => i.name === 'bouillonblokje') || best;
  }
  return best;
}

/** Ingrediënten die ongeveer zo heten (voor ‘niet gevonden, bedoel je …?’). */
export function suggestIngredients(name, limit = 3) {
  const target = normalizeName(name);
  if (!target) return [];
  const words = target.split(' ').filter((w) => w.length >= 3);
  const scored = [];
  for (const ing of getDb().prepare('SELECT * FROM ingredients').all()) {
    let best = 0;
    for (const n of [ing.name, ...String(ing.aliases || '').split(',')].map(normalizeName).filter(Boolean)) {
      let s = nameScore(n, target);
      // Gedeeltelijke overeenkomst: gedeeld begin (‘varkens…’) of een woord dat in de ander voorkomt
      const common = commonPrefix(n, target);
      if (common >= 4) s = Math.max(s, 20 + common);
      if (words.some((w) => n.includes(w) || (n.length >= 4 && w.includes(n)))) s = Math.max(s, 25);
      best = Math.max(best, s);
    }
    if (best > 0) scored.push([best, ing]);
  }
  return scored.sort((a, b) => b[0] - a[0]).slice(0, limit).map(([, ing]) => ing);
}

function commonPrefix(a, b) {
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  return i;
}

/**
 * Eenmalig (v4.9): verkeerde koppelingen herstellen. ‘kippenbouillon’ (ml) hing aan bouillonblokjes (45 g zout per 100 g),
 * ‘sjalot’ aan ui (100 g per stuk), ‘citroengras’ aan citroen (120 g per stuk), ‘appelciderazijn’ aan appel enz.
 * Regels die aan zo'n ingrediënt hangen maar nu beter bij een ander passen, gaan over; losse regels worden opnieuw gekoppeld.
 */
export function fixIngredientLinksV49() {
  const db = getDb();
  if (getSetting('fix_links_v49', false)) return { relinked: 0, linked: 0 };
  const dropAliases = { ui: ['sjalot', 'sjalotten'], bouillonblokje: ['bouillon', 'runderbouillon', 'kippenbouillon', 'groentebouillon'] };
  for (const [name, drop] of Object.entries(dropAliases)) {
    const ing = db.prepare('SELECT id, aliases FROM ingredients WHERE name = ?').get(name);
    if (!ing) continue;
    const list = String(ing.aliases || '').split(',').map((a) => a.trim()).filter((a) => a && !drop.includes(a.toLowerCase()));
    db.prepare('UPDATE ingredients SET aliases = ? WHERE id = ?').run(list.join(','), ing.id);
  }
  // Nieuwe aliassen bij bestaande standaardingrediënten
  const addAliases = {
    komijn: ['komijnzaad'],
    tomatenblokjes: ['tomaten uit blik', 'gepelde tomaten uit blik', 'pelati', 'tomatenblik'],
    bouillonblokje: ['bouillontablet', 'bouillonpoeder', 'bouillonkorrels'],
  };
  for (const [name, extra] of Object.entries(addAliases)) {
    const ing = db.prepare('SELECT id FROM ingredients WHERE name = ?').get(name);
    if (ing) for (const a of extra) addIngredientAlias(ing.id, a);
  }
  const suspects = ['bouillonblokje', 'ui', 'citroen', 'appel', 'koriander', 'italiaanse kruiden', 'tomaat'];
  const rows = db.prepare(`SELECT ri.id, ri.name, ri.unit, ri.ingredient_id, i.name AS ing_name FROM recipe_ingredients ri
    JOIN ingredients i ON i.id = ri.ingredient_id WHERE i.name IN (${suspects.map(() => '?').join(',')})`).all(...suspects);
  const upd = db.prepare('UPDATE recipe_ingredients SET ingredient_id = ? WHERE id = ?');
  let relinked = 0;
  for (const r of rows) {
    if (normalizeName(r.name) === normalizeName(r.ing_name)) continue;
    const m = matchIngredient(r.name, r.unit);
    if (m && m.id !== r.ingredient_id) { upd.run(m.id, r.id); relinked++; }
  }
  const linked = relinkUnlinked();
  setSetting('fix_links_v49', true);
  return { relinked, linked };
}

/** Receptregels zonder koppeling opnieuw proberen te koppelen (bv. na een nieuw ingrediënt). Geeft het aantal. */
export function relinkUnlinked() {
  const db = getDb();
  const rows = db.prepare('SELECT id, name, unit FROM recipe_ingredients WHERE ingredient_id IS NULL').all();
  const upd = db.prepare('UPDATE recipe_ingredients SET ingredient_id = ? WHERE id = ?');
  let n = 0;
  for (const r of rows) {
    const m = matchIngredient(r.name, r.unit);
    if (m) { upd.run(m.id, r.id); n++; }
  }
  return n;
}

export function saveIngredient(data, id = null) {
  const db = getDb();
  // Productfoto (bv. uit Open Food Facts) alleen gebruiken als het ingrediënt nog geen foto heeft
  if (data.fallback_image_url && data.image_url === undefined && !(id && getIngredient(id)?.image_url)) {
    data = { ...data, image_url: data.fallback_image_url };
  }
  // Afdeling: alleen de vaste afdelingen; een nieuw ingrediënt zonder afdeling krijgt er één op basis van de naam
  if (data.category !== undefined && data.category !== '' && !CATEGORIES.includes(data.category)) {
    data = { ...data, category: fromLegacyCategory(data.category, data.name) || canonicalCategory(data.category) || guessCategory(data.name) || 'Overig' };
  }
  if (!id && (!data.category || data.category === 'Overig')) {
    const guess = guessCategory(data.name);
    if (guess) data = { ...data, category: guess };
  }
  const values = ING_FIELDS.map((f) => {
    const v = data[f];
    // ‘Andere namen’ leeg laten mag: dat is een lege tekst, geen ontbrekende waarde (kolom is NOT NULL)
    if (f === 'aliases' && v !== undefined) return String(v ?? '').trim();
    if (v === undefined || v === '') return null;
    if (f === 'pantry') return v ? 1 : 0;
    return v;
  });
  if (id) {
    const existing = getIngredient(id);
    if (!existing) return null;
    // Een leeg verplicht veld (afdeling) houdt de oude waarde
    const merged = ING_FIELDS.map((f, i) => (data[f] === undefined || (values[i] == null && f === 'category') ? existing[f] : values[i]));
    // Bronvermelding van een standaardfoto vervalt als de foto wordt vervangen
    const urlIdx = ING_FIELDS.indexOf('image_url');
    if (merged[urlIdx] !== existing.image_url && data.image_credit === undefined) merged[ING_FIELDS.indexOf('image_credit')] = null;
    db.prepare(`UPDATE ingredients SET ${ING_FIELDS.map((f) => `${f} = ?`).join(', ')} WHERE id = ?`).run(...merged, id);
    return getIngredient(id);
  }
  const defaults = { category: 'Overig', aliases: '', density: 1, pantry: 0, price_source: 'schatting', nutrition_source: 'handmatig' };
  const finalValues = ING_FIELDS.map((f, i) => values[i] ?? defaults[f] ?? null);
  const { lastInsertRowid } = db
    .prepare(`INSERT INTO ingredients (${ING_FIELDS.join(', ')}) VALUES (${ING_FIELDS.map(() => '?').join(', ')})`)
    .run(...finalValues);
  return getIngredient(Number(lastInsertRowid));
}

/** Extra naam onthouden, zodat die voortaan automatisch aan dit ingrediënt wordt gekoppeld. */
export function addIngredientAlias(id, alias) {
  const ing = getIngredient(id);
  const name = String(alias || '').trim().toLowerCase();
  if (!ing || !name || name === ing.name.toLowerCase()) return ing;
  const list = String(ing.aliases || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (!list.map((s) => s.toLowerCase()).includes(name)) list.push(name);
  getDb().prepare('UPDATE ingredients SET aliases = ? WHERE id = ?').run(list.join(','), id);
  return getIngredient(id);
}

/**
 * Een andere naam weghalen (bv. een verkeerde alias zoals ‘whiskey’ bij cognac). Receptregels met precies die naam
 * die via de alias aan dit ingrediënt hingen, worden opnieuw gekoppeld (bv. aan ‘whiskey’ zelf).
 * Geeft null als de alias er niet bij stond.
 */
export function removeIngredientAlias(id, alias) {
  const ing = getIngredient(id);
  const name = normalizeName(alias);
  if (!ing || !name) return null;
  const list = String(ing.aliases || '').split(',').map((s) => s.trim()).filter(Boolean);
  const keep = list.filter((s) => normalizeName(s) !== name);
  if (keep.length === list.length) return null;
  const db = getDb();
  db.prepare('UPDATE ingredients SET aliases = ? WHERE id = ?').run(keep.join(','), id);
  let relinked = 0;
  const upd = db.prepare('UPDATE recipe_ingredients SET ingredient_id = ? WHERE id = ?');
  for (const row of db.prepare('SELECT id, name, unit FROM recipe_ingredients WHERE ingredient_id = ?').all(id)) {
    if (singular(normalizeName(row.name)) !== singular(name)) continue;
    const match = matchIngredient(row.name, row.unit);
    upd.run(match && match.id !== id ? match.id : null, row.id);
    relinked++;
  }
  return { ...getIngredient(id), relinked };
}

/** Eén ingrediëntregel van een recept (opnieuw) koppelen. */
export function linkRecipeIngredient(recipeId, rowId, ingredientId) {
  const res = getDb().prepare('UPDATE recipe_ingredients SET ingredient_id = ? WHERE id = ? AND recipe_id = ?')
    .run(ingredientId ? Number(ingredientId) : null, rowId, recipeId);
  return res.changes > 0;
}

// ---------- Verpakkingen ----------

export function listExtraPackages(ingredientId) {
  return getDb().prepare('SELECT * FROM ingredient_packages WHERE ingredient_id = ? ORDER BY grams').all(ingredientId);
}

/** Hoofdverpakking en extra verpakkingen van een ingrediënt, of null als het ingrediënt niet bestaat. */
export function getPackages(ingredientId) {
  const ing = getIngredient(ingredientId);
  return ing ? packageOptions(ing, listExtraPackages(ingredientId)) : null;
}

/**
 * Verpakking opslaan. Bestaat dit gewicht al bij het ingrediënt, dan wordt die verpakking bijgewerkt.
 * Zonder prijs blijft een bestaande prijs staan. Heeft het ingrediënt nog geen verpakking, dan wordt dit de hoofdverpakking.
 */
export function savePackage(ingredientId, { grams, label = null, price_cents = null, price_source = 'handmatig', price_note = 'Zelf ingevuld' }) {
  const g = Number(grams);
  if (!(g > 0)) throw Object.assign(new Error('Geef het gewicht van de verpakking op'), { status: 400 });
  const price = price_cents === '' || price_cents == null ? null : Math.round(Number(price_cents));
  if (price != null && !(price >= 0)) throw Object.assign(new Error('De prijs klopt niet'), { status: 400 });
  return tx((db) => {
    const ing = getIngredient(ingredientId);
    if (!ing) throw Object.assign(new Error('Ingrediënt niet gevonden'), { status: 404 });
    const main = Number(ing.package_grams);
    if (!(main > 0) || main === g) {
      const update = { package_grams: g };
      if (label) update.package_label = label;
      if (price != null) Object.assign(update, { price_cents: price, price_source, price_note, price_count: null, price_updated_at: new Date().toISOString().slice(0, 10) });
      saveIngredient(update, ingredientId);
    } else {
      db.prepare(`INSERT INTO ingredient_packages (ingredient_id, grams, label, price_cents, price_source) VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(ingredient_id, grams) DO UPDATE SET label = COALESCE(excluded.label, label), price_cents = COALESCE(excluded.price_cents, price_cents),
        price_source = CASE WHEN excluded.price_cents IS NULL THEN price_source ELSE excluded.price_source END, updated_at = datetime('now')`)
        .run(ingredientId, g, label || null, price, price_source);
    }
    return getPackages(ingredientId);
  });
}

/** Extra verpakking wijzigen; ook het gewicht mag veranderen. */
export function updatePackage(ingredientId, packageId, { grams, label, price_cents }) {
  const g = Number(grams);
  if (!(g > 0)) throw Object.assign(new Error('Geef het gewicht van de verpakking op'), { status: 400 });
  const price = price_cents === '' || price_cents == null ? null : Math.round(Number(price_cents));
  try {
    const res = getDb().prepare(`UPDATE ingredient_packages SET grams = ?, label = ?, price_cents = ?, price_source = 'handmatig', updated_at = datetime('now')
      WHERE id = ? AND ingredient_id = ?`).run(g, label || null, price, packageId, ingredientId);
    if (!res.changes) throw Object.assign(new Error('Verpakking niet gevonden'), { status: 404 });
  } catch (err) {
    if (/UNIQUE/.test(err.message)) throw Object.assign(new Error('Deze verpakkingsgrootte bestaat al'), { status: 400 });
    throw err;
  }
  return getPackages(ingredientId);
}

/** Verpakking weghalen. Gaat de hoofdverpakking weg, dan schuift de volgende door. */
export function deletePackage(ingredientId, key) {
  return tx((db) => {
    const ing = getIngredient(ingredientId);
    if (!ing) throw Object.assign(new Error('Ingrediënt niet gevonden'), { status: 404 });
    if (key === 'main') {
      const next = listExtraPackages(ingredientId)[0];
      if (next) {
        db.prepare('DELETE FROM ingredient_packages WHERE id = ?').run(next.id);
        db.prepare('UPDATE ingredients SET package_grams = ?, package_label = ?, price_cents = ?, price_source = ? WHERE id = ?')
          .run(next.grams, next.label, next.price_cents, next.price_source, ingredientId);
      } else {
        db.prepare('UPDATE ingredients SET package_grams = NULL, package_label = NULL, price_cents = NULL WHERE id = ?').run(ingredientId);
      }
    } else {
      const res = db.prepare('DELETE FROM ingredient_packages WHERE id = ? AND ingredient_id = ?').run(Number(String(key).replace(/^p/, '')), ingredientId);
      if (!res.changes) throw Object.assign(new Error('Verpakking niet gevonden'), { status: 404 });
    }
    return getPackages(ingredientId);
  });
}

/** Wat Claude van een bonnetje las, klaarzetten voor het controlescherm. Slaat nog niets op. */
export function prepareReceipt(read) {
  const lines = (read.items || []).map((item) => {
    // Alleen een exacte naam: losse woorden zijn te riskant (‘Kaneel Deense Knoop’ is geen kaneel)
    const ing = item.is_food ? matchExact(item.ingredient) : null;
    const options = ing ? getPackages(ing.id) : [];
    const onReceipt = Number(item.grams_per_package) > 0;
    const grams = onReceipt ? Number(item.grams_per_package) : (options[0]?.grams ?? (Number(item.estimated_grams) > 0 ? Number(item.estimated_grams) : null));
    const price = Number(item.unit_price_cents) > 0 ? Math.round(Number(item.unit_price_cents)) : null;
    return {
      receipt_text: item.receipt_text, count: Number(item.count) || 1, discount: !!item.discount, is_food: !!item.is_food,
      ingredient_id: ing?.id ?? null, ingredient_name: ing?.name ?? (item.is_food ? String(item.new_name || '').trim().toLowerCase() : ''),
      // Staat nog niet in de app: kan een nieuw ingrediënt worden, als je de regel aanvinkt
      new_ingredient: !ing && item.is_food ? { category: item.category || 'Overig', per100: item.per100 || {} } : null,
      grams, grams_on_receipt: onReceipt, price_cents: price,
      old_price_cents: options.find((o) => o.grams === grams)?.price_cents ?? null,
      selected: !!(ing && grams && price),
    };
  });
  return { readable: !!read.readable, store: read.store || '', date: read.date || '', lines };
}

function matchExact(name) {
  const n = String(name || '').trim();
  return n ? getDb().prepare('SELECT * FROM ingredients WHERE name = ? COLLATE NOCASE').get(n) || null : null;
}

/** De gecontroleerde regels van een bonnetje opslaan als verpakking en prijs. */
export function applyReceipt({ store, date, lines }) {
  if (!Array.isArray(lines) || !lines.length) throw Object.assign(new Error('Er is niets aangevinkt'), { status: 400 });
  for (const l of lines) {
    if (l.new_ingredient) {
      if (!String(l.new_ingredient.name || '').trim()) throw Object.assign(new Error('Geef het nieuwe ingrediënt een naam'), { status: 400 });
    } else if (!getIngredient(Number(l.ingredient_id))) throw Object.assign(new Error('Ingrediënt niet gevonden'), { status: 404 });
    if (!(Number(l.grams) > 0) || !(Number(l.price_cents) > 0)) throw Object.assign(new Error('Elke regel heeft een gewicht en prijs nodig'), { status: 400 });
  }
  const note = ['Bonnetje', store, date].filter(Boolean).join(' ');
  const ids = new Set();
  let created = 0;
  for (const l of lines) {
    let id = Number(l.ingredient_id);
    if (l.new_ingredient) {
      const name = String(l.new_ingredient.name).trim().toLowerCase();
      id = matchExact(name)?.id;
      if (!id) {
        const per100 = Object.fromEntries(NUTRIENTS.map((n) => [n, Number.isFinite(Number(l.new_ingredient.per100?.[n])) ? Number(l.new_ingredient.per100[n]) : null]));
        id = saveIngredient({ ...per100, name, category: l.new_ingredient.category || 'Overig', unit_weight_g: Number(l.grams), nutrition_source: 'Claude (schatting, van bonnetje)' }).id;
        created++;
      }
    }
    savePackage(id, { grams: l.grams, price_cents: l.price_cents, price_note: note });
    ids.add(id);
  }
  return { updated: ids.size, created };
}

export function deleteIngredient(id) {
  getDb().prepare('DELETE FROM ingredients WHERE id = ?').run(id);
}

// ---------- Recepten ----------

function parseRecipe(r) {
  return { ...r, tags: JSON.parse(r.tags || '[]'), steps: JSON.parse(r.steps || '[]'), favorite: !!r.favorite };
}

/**
 * Receptregels met hun ingrediënt. Een regel die naar een ander recept verwijst krijgt `sub_recipe`
 * met de regels van dat recept (een recept dat zichzelf, ook via via, bevat wordt overgeslagen).
 */
function rowsFor(recipeId, seen = new Set([Number(recipeId)])) {
  const db = getDb();
  const rows = db.prepare('SELECT * FROM recipe_ingredients WHERE recipe_id = ? ORDER BY position, id').all(recipeId);
  const ingStmt = db.prepare('SELECT * FROM ingredients WHERE id = ?');
  const recStmt = db.prepare('SELECT * FROM recipes WHERE id = ?');
  return rows.map((row) => {
    let sub = null;
    if (row.sub_recipe_id && !seen.has(row.sub_recipe_id)) {
      const r = recStmt.get(row.sub_recipe_id);
      if (r) sub = { ...parseRecipe(r), rows: rowsFor(r.id, new Set([...seen, r.id])) };
    }
    return {
      ...row,
      optional: !!row.optional,
      ingredient: row.ingredient_id ? ingStmt.get(row.ingredient_id) || null : null,
      sub_recipe: sub,
    };
  });
}

/** Recepten die (ook via via) dit recept als ingrediënt gebruiken, plus het recept zelf. */
function recipesUsing(recipeId) {
  const stmt = getDb().prepare('SELECT DISTINCT recipe_id FROM recipe_ingredients WHERE sub_recipe_id = ?');
  const found = new Set([Number(recipeId)]);
  const todo = [Number(recipeId)];
  while (todo.length) {
    for (const { recipe_id: id } of stmt.all(todo.pop())) if (!found.has(id)) { found.add(id); todo.push(id); }
  }
  return found;
}

/** Recepten die je als ingrediënt in dit recept kunt gebruiken (niet zichzelf en niets dat dit recept al gebruikt). */
export function subRecipeOptions(recipeId = null) {
  const blocked = recipeId ? recipesUsing(recipeId) : new Set();
  return getDb().prepare('SELECT id, title, servings, category, image_thumb, image_url FROM recipes ORDER BY title COLLATE NOCASE').all()
    .filter((r) => !blocked.has(r.id));
}

/** @param persons optioneel: hoeveelheden, voeding en kosten voor dit aantal personen */
export function getRecipe(id, persons = null) {
  const r = getDb().prepare('SELECT * FROM recipes WHERE id = ?').get(id);
  if (!r) return null;
  const recipe = parseRecipe(r);
  const rows = rowsFor(id);
  const factor = persons > 0 ? persons / (recipe.servings || 1) : 1;
  const computed = computeRecipe(recipe, rows, factor);
  return { ...recipe, ...computed, servings: recipe.servings, persons: computed.servings, ingredients: computed.lines, lines: undefined };
}

export function listRecipes({ q = '', tag = '', category = '', favorite = false, taste = '', maxMinutes = 0, maxPrice = 0, have = [], sort = 'title' } = {}) {
  const db = getDb();
  const all = db.prepare('SELECT * FROM recipes').all().map(parseRecipe);
  const term = normalizeName(q);
  let list = all.filter((r) => {
    if (favorite && !r.favorite) return false;
    if (taste === 'lekker' && r.taste !== 1) return false;
    if (taste === 'niet_lekker' && r.taste !== -1) return false;
    if (taste === 'onbeoordeeld' && r.taste != null) return false;
    if (category && r.category !== category) return false;
    if (tag && !r.tags.includes(tag)) return false;
    const total = (r.prep_minutes || 0) + (r.cook_minutes || 0);
    if (maxMinutes && total > maxMinutes) return false;
    return true;
  });
  if (term) {
    const ingNames = db.prepare('SELECT recipe_id, name FROM recipe_ingredients').all();
    const byRecipe = new Map();
    for (const row of ingNames) byRecipe.set(row.recipe_id, (byRecipe.get(row.recipe_id) || '') + ' ' + normalizeName(row.name));
    list = list.filter((r) => normalizeName(`${r.title} ${r.description} ${r.tags.join(' ')}`).includes(term) || (byRecipe.get(r.id) || '').includes(term));
  }
  // "Wat kan ik maken?": ingrediënten die je in huis hebt (voorraadkast-artikelen tellen niet mee)
  // Een term telt als hij het gekoppelde ingrediënt is, of als los woord/deel van de ingrediëntnaam
  // voorkomt ("rijst" → witte rijst én zilvervliesrijst).
  const haveIds = new Set();
  const haveNames = [];
  for (const h of have) {
    const m = matchIngredient(h);
    if (m) haveIds.add(m.id);
    const n = normalizeName(h);
    if (n.length >= 3) haveNames.push(n, singular(n));
  }
  const summaries = list.map((r) => {
    const rows = rowsFor(r.id);
    const c = computeRecipe(r, rows);
    let pantryMatch = null;
    if (have.length) {
      const needed = rows.filter((row) => !row.optional && !row.ingredient?.pantry);
      const hits = needed.filter((row) => (row.ingredient_id && haveIds.has(row.ingredient_id))
        || haveNames.some((n) => normalizeName(`${row.name} ${row.ingredient?.name || ''}`).includes(n)));
      pantryMatch = {
        matched: hits.length,
        total: needed.length,
        missing: needed.filter((row) => !hits.includes(row)).map((row) => row.ingredient?.name || row.name),
      };
    }
    return {
      pantry_match: pantryMatch,
      ...r,
      steps: undefined,
      total_minutes: (r.prep_minutes || 0) + (r.cook_minutes || 0),
      kcal_per_serving: c.nutrition_per_serving.kcal,
      protein_per_serving: c.nutrition_per_serving.protein,
      cost_per_serving_cents: c.cost_per_serving_cents,
      missing_price: c.missing_price,
    };
  }).filter((r) => (!maxPrice || r.cost_per_serving_cents <= maxPrice) && (!have.length || r.pantry_match.matched > 0));
  const sorters = {
    title: (a, b) => a.title.localeCompare(b.title, 'nl'),
    newest: (a, b) => b.id - a.id,
    price: (a, b) => a.cost_per_serving_cents - b.cost_per_serving_cents,
    kcal: (a, b) => a.kcal_per_serving - b.kcal_per_serving,
    time: (a, b) => a.total_minutes - b.total_minutes,
    rating: (a, b) => (b.rating || 0) - (a.rating || 0),
  };
  if (have.length) {
    summaries.sort((a, b) => (b.pantry_match.matched / b.pantry_match.total) - (a.pantry_match.matched / a.pantry_match.total)
      || a.pantry_match.missing.length - b.pantry_match.missing.length);
  } else summaries.sort(sorters[sort] || sorters.title);
  return summaries;
}

/** Foto van een recept zetten (of met null weghalen). Geeft de vorige foto terug, of undefined als het recept niet bestaat. */
export function setRecipePhoto(id, { image_url = null, image_thumb = null } = {}) {
  const db = getDb();
  const old = db.prepare('SELECT image_url FROM recipes WHERE id = ?').get(id);
  if (!old) return undefined;
  db.prepare("UPDATE recipes SET image_url = ?, image_thumb = ?, image_credit = NULL, updated_at = datetime('now') WHERE id = ?")
    .run(image_url, image_thumb, id);
  return old.image_url || null;
}

/** Gebruikt een recept deze foto nog? */
export function recipePhotoInUse(url) {
  return !!getDb().prepare('SELECT 1 FROM recipes WHERE image_url = ? LIMIT 1').get(url);
}

export function listTags() {
  const tags = new Map();
  for (const r of getDb().prepare('SELECT tags FROM recipes').all()) {
    for (const t of JSON.parse(r.tags || '[]')) tags.set(t, (tags.get(t) || 0) + 1);
  }
  return [...tags.entries()].sort((a, b) => b[1] - a[1]).map(([tag, count]) => ({ tag, count }));
}

/**
 * Sla een recept op (nieuw of bestaand). Ingrediëntregels zonder ingredient_id worden automatisch
 * gekoppeld aan de ingrediëntendatabase op basis van de naam.
 */
export function saveRecipe(data, id = null) {
  return tx((db) => {
    const fields = {
      title: String(data.title || 'Naamloos recept').trim(),
      description: data.description || '',
      servings: Math.max(1, Number(data.servings) || 4),
      prep_minutes: data.prep_minutes === '' || data.prep_minutes == null ? null : Number(data.prep_minutes),
      cook_minutes: data.cook_minutes === '' || data.cook_minutes == null ? null : Number(data.cook_minutes),
      category: data.category || 'Hoofdgerecht',
      cuisine: data.cuisine || 'Nederlands',
      tags: JSON.stringify((data.tags || []).map((t) => String(t).trim().toLowerCase()).filter(Boolean)),
      steps: JSON.stringify((data.steps || []).map((s) => String(s).trim()).filter(Boolean)),
      image_url: data.image_url || null,
      source_url: data.source_url || null,
      favorite: data.favorite ? 1 : 0,
      // Kan als vlees (of bijgerecht) bij een ander gerecht gekozen worden
      is_side: data.is_side ? 1 : 0,
      rating: data.rating ? Number(data.rating) : null,
      notes: data.notes || '',
      taste: normTaste(data.taste),
    };
    // Een oudere app (zonder ‘lekker’) laat de beoordeling staan
    if (id && !('taste' in data)) delete fields.taste;
    if (id) {
      // Bronvermelding van een meegeleverde foto blijft alleen staan zolang die foto niet is vervangen
      const old = db.prepare('SELECT image_url, image_credit, image_thumb FROM recipes WHERE id = ?').get(id);
      fields.image_credit = old && old.image_url === fields.image_url ? old.image_credit : null;
      // Net zo voor de kleine variant van de foto
      fields.image_thumb = old && old.image_url === fields.image_url ? old.image_thumb : null;
    }
    const keys = Object.keys(fields);
    let recipeId = id;
    if (id) {
      const res = db.prepare(`UPDATE recipes SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = datetime('now') WHERE id = ?`)
        .run(...Object.values(fields), id);
      if (res.changes === 0) return null;
      db.prepare('DELETE FROM recipe_ingredients WHERE recipe_id = ?').run(id);
    } else {
      const { lastInsertRowid } = db.prepare(`INSERT INTO recipes (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`)
        .run(...Object.values(fields));
      recipeId = Number(lastInsertRowid);
    }
    const ins = db.prepare(`INSERT INTO recipe_ingredients (recipe_id, ingredient_id, name, quantity, unit, grams, note, optional, section, position, amount_rule, min_quantity, sub_recipe_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    // Een recept mag geen recept bevatten dat (via via) dit recept zelf gebruikt
    const blocked = recipesUsing(recipeId);
    const recStmt = db.prepare('SELECT id, title FROM recipes WHERE id = ?');
    (data.ingredients || []).forEach((row, i) => {
      let sub = row.sub_recipe_id ? recStmt.get(Number(row.sub_recipe_id)) : null;
      if (row.sub_recipe_id && !sub) throw Object.assign(new Error(`Recept ${row.sub_recipe_id} (als ingrediënt) bestaat niet`), { status: 400 });
      if (sub && blocked.has(sub.id)) {
        throw Object.assign(new Error(`‘${sub.title}’ kan geen ingrediënt zijn: dat recept gebruikt dit recept zelf al`), { status: 400 });
      }
      const name = sub ? String(row.name || '').trim() || sub.title : String(row.name || '').trim();
      if (!name) return;
      let ingredientId = sub ? null : row.ingredient_id ? Number(row.ingredient_id) : null;
      if (ingredientId && !getIngredient(ingredientId)) ingredientId = null;
      if (!sub && !ingredientId && row.auto_match !== false) ingredientId = matchIngredient(name, row.unit)?.id ?? null;
      ins.run(
        recipeId, ingredientId, name,
        row.quantity === '' || row.quantity == null ? null : Number(row.quantity),
        sub ? 'portie' : row.unit || '', sub || row.grams === '' || row.grams == null ? null : Number(row.grams),
        row.note || '', row.optional ? 1 : 0, row.section || '', i,
        ['none', 'round'].includes(row.amount_rule) || (!sub && row.amount_rule === 'package') ? row.amount_rule : null,
        Number(row.min_quantity) > 0 ? Number(row.min_quantity) : null,
        sub ? sub.id : null,
      );
    });
    return recipeId;
  });
}

export function setFavorite(id, favorite) {
  getDb().prepare('UPDATE recipes SET favorite = ? WHERE id = ?').run(favorite ? 1 : 0, id);
}

export function setRating(id, rating) {
  getDb().prepare('UPDATE recipes SET rating = ? WHERE id = ?').run(rating || null, id);
}

/** Lekker = 1, niet lekker = -1, al het andere = nog niet beoordeeld (null). */
export function normTaste(v) {
  if (v === 1 || v === '1' || v === 'lekker' || v === true) return 1;
  if (v === -1 || v === '-1' || v === 'niet_lekker' || v === 'niet lekker') return -1;
  return null;
}

export function setTaste(id, taste) {
  getDb().prepare('UPDATE recipes SET taste = ? WHERE id = ?').run(normTaste(taste), id);
}

export function setNotes(id, notes) {
  getDb().prepare("UPDATE recipes SET notes = ?, updated_at = datetime('now') WHERE id = ?").run(String(notes ?? '').slice(0, 5000), id);
}

/** Datums vanaf `from` waarop een recept gepland staat. */
export function plannedDates(recipeId, from) {
  return getDb().prepare('SELECT DISTINCT date FROM meal_plan WHERE recipe_id = ? AND date >= ? ORDER BY date').all(recipeId, from).map((r) => r.date);
}

export function deleteRecipe(id) {
  getDb().prepare('DELETE FROM recipes WHERE id = ?').run(id);
}

/** Meerdere recepten tegelijk verwijderen (ook uit de planning). */
export function deleteRecipes(ids) {
  const list = [...new Set((ids || []).map(Number).filter(Boolean))];
  tx((db) => {
    const del = db.prepare('DELETE FROM recipes WHERE id = ?');
    for (const id of list) del.run(id);
  });
  return list.length;
}

// ---------- Planning ----------

export function getPlan(start, days = 7) {
  const end = addDays(start, days - 1);
  const rows = getDb().prepare(`SELECT p.*, r.title AS recipe_title, r.servings AS recipe_servings, r.image_url, r.image_thumb, r.prep_minutes, r.cook_minutes
    FROM meal_plan p LEFT JOIN recipes r ON r.id = p.recipe_id
    WHERE p.date BETWEEN ? AND ? ORDER BY p.date, p.position, p.id`).all(start, end);
  const cache = new Map();
  const entries = rows.map((row) => {
    let info = null;
    if (row.recipe_id) {
      // Per aantal personen berekenen: hele verpakkingen en afgeronde stuks schalen niet lineair
      const factor = row.servings / (row.recipe_servings || 1);
      const key = `${row.recipe_id}:${factor}`;
      if (!cache.has(key)) {
        const r = parseRecipe(getDb().prepare('SELECT * FROM recipes WHERE id = ?').get(row.recipe_id));
        cache.set(key, computeRecipe(r, rowsFor(row.recipe_id), factor));
      }
      const c = cache.get(key);
      info = {
        kcal_per_serving: c.nutrition_per_serving.kcal,
        nutrition_per_serving: c.nutrition_per_serving,
        // Restjes zijn al betaald bij de oorspronkelijke maaltijd
        cost_cents: row.leftover_of || row.no_shopping ? 0 : c.cost_total_cents,
        cost_per_serving_cents: c.cost_per_serving_cents,
        // Zit er al vlees, vis of een vleesvervanger in? Anders biedt de planner '+ vlees' aan.
        has_meat: c.lines.some((l) => l.ingredient?.category === currentCategory(VV)),
      };
    }
    const extras = extrasFor(row.id);
    if (extras.length) {
      // Vlees/vis erbij: per persoon optellen bij de voedingswaarden, kosten voor alle personen
      const n = { ...(info?.nutrition_per_serving || Object.fromEntries(NUTRIENTS.map((k) => [k, 0]))) };
      for (const x of extras) for (const k of NUTRIENTS) n[k] = Math.round(((n[k] || 0) + x.nutrition[k]) * 10) / 10;
      const extraCost = row.leftover_of || row.no_shopping ? 0 : Math.round(extras.reduce((s, x) => s + (x.cost_cents || 0), 0) * row.servings);
      info = {
        ...info,
        kcal_per_serving: n.kcal,
        nutrition_per_serving: n,
        cost_cents: (info?.cost_cents || 0) + extraCost,
        cost_per_serving_cents: (info?.cost_per_serving_cents || 0) + Math.round(extraCost / (row.servings || 1)),
      };
    }
    return { ...row, ...info, extras };
  });
  // Dagtotalen per persoon (som van per-portie waarden) en kosten
  const daysOut = [];
  for (let i = 0; i < days; i++) {
    const date = addDays(start, i);
    const dayEntries = entries.filter((e) => e.date === date);
    const nutrition = Object.fromEntries(NUTRIENTS.map((n) => [n, 0]));
    let cost = 0;
    for (const e of dayEntries) {
      if (e.nutrition_per_serving) for (const n of NUTRIENTS) nutrition[n] += (e.nutrition_per_serving[n] || 0) * plannedPortion(e.servings);
      cost += e.cost_cents || 0;
    }
    for (const n of NUTRIENTS) nutrition[n] = Math.round(nutrition[n] * 10) / 10;
    daysOut.push({ date, entries: dayEntries, nutrition_per_person: nutrition, cost_cents: cost });
  }
  const total = daysOut.reduce((s, d) => s + d.cost_cents, 0);
  return { start, end, days: daysOut, total_cost_cents: total };
}

// ---------- Extra's bij een maaltijd (vlees, vis …) ----------

/** Extra's van een planningsregel, met voedingswaarden en kosten per persoon. */
export function extrasFor(entryId) {
  const db = getDb();
  const ingStmt = db.prepare('SELECT * FROM ingredients WHERE id = ?');
  const servings = Number(db.prepare('SELECT servings FROM meal_plan WHERE id = ?').get(entryId)?.servings) || 1;
  return db.prepare('SELECT * FROM plan_extras WHERE plan_entry_id = ? ORDER BY position, id').all(entryId).map((x) => {
    if (x.recipe_id) {
      // Een gerecht als vlees: hoeveelheid in porties per persoon
      const r = getDb().prepare('SELECT * FROM recipes WHERE id = ?').get(x.recipe_id);
      if (!r) return null;
      const c = computeRecipe(parseRecipe(r), rowsFor(x.recipe_id));
      const portions = Number(x.quantity) || 1;
      return {
        ...x,
        name: r.title,
        image_url: r.image_url || null,
        image_thumb: r.image_thumb || null,
        grams_per_person: null,
        nutrition: Object.fromEntries(NUTRIENTS.map((k) => [k, (c.nutrition_per_serving[k] || 0) * portions])),
        cost_cents: c.cost_per_serving_cents * portions,
      };
    }
    const ing = x.ingredient_id ? ingStmt.get(x.ingredient_id) : null;
    // Wat je eet: de hoeveelheid per persoon. Wat je koopt: de regels (hele verpakking, hele stuks, minimum)
    // gelden voor de hele maaltijd, net als op de boodschappenlijst — niet per persoon.
    const grams = gramsFor(x, ing);
    const bought = effectiveAmount(x, ing, servings).grams;
    const ppg = pricePerGram(ing);
    return {
      ...x,
      image_url: ing?.image_url || null,
      grams_per_person: Math.round(grams),
      nutrition: Object.fromEntries(NUTRIENTS.map((k) => [k, ((Number(ing?.[k]) || 0) * grams) / 100])),
      cost_cents: ppg != null ? (ppg * bought) / servings : null,
    };
  }).filter(Boolean);
}

/** Standaardportie per persoon: 1 stuk als het ingrediënt een stuksgewicht heeft, anders 125 g. */
export function addPlanExtra(entryId, { ingredient_id, recipe_id, quantity, unit }) {
  const db = getDb();
  if (!getPlanEntry(entryId)) throw Object.assign(new Error('Maaltijd niet gevonden'), { status: 404 });
  const pos = db.prepare('SELECT COUNT(*) c FROM plan_extras WHERE plan_entry_id = ?').get(entryId).c;
  if (recipe_id) {
    const r = db.prepare('SELECT id, title FROM recipes WHERE id = ?').get(Number(recipe_id));
    if (!r) throw Object.assign(new Error('Recept niet gevonden'), { status: 404 });
    db.prepare("INSERT INTO plan_extras (plan_entry_id, recipe_id, name, quantity, unit, position) VALUES (?, ?, ?, ?, 'portie', ?)")
      .run(entryId, r.id, r.title, Number(quantity) > 0 ? Number(quantity) : 1, pos);
    return extrasFor(entryId);
  }
  const ing = getIngredient(Number(ingredient_id));
  if (!ing) throw Object.assign(new Error('Ingrediënt niet gevonden'), { status: 404 });
  const u = unit || (ing.unit_weight_g >= 30 ? 'stuk' : 'g');
  const q = Number(quantity) > 0 ? Number(quantity) : u === 'stuk' ? 1 : 125;
  db.prepare('INSERT INTO plan_extras (plan_entry_id, ingredient_id, name, quantity, unit, position) VALUES (?, ?, ?, ?, ?, ?)')
    .run(entryId, ing.id, ing.name, q, u, pos);
  return extrasFor(entryId);
}

export function updatePlanExtra(id, { quantity, unit }) {
  const x = getDb().prepare('SELECT * FROM plan_extras WHERE id = ?').get(id);
  if (!x) return null;
  getDb().prepare('UPDATE plan_extras SET quantity = ?, unit = ? WHERE id = ?').run(Number(quantity) > 0 ? Number(quantity) : x.quantity, unit || x.unit, id);
  return extrasFor(x.plan_entry_id);
}

export function deletePlanExtra(id) {
  getDb().prepare('DELETE FROM plan_extras WHERE id = ?').run(id);
}

function copyExtras(db, fromEntryId, toEntryId) {
  db.prepare(`INSERT INTO plan_extras (plan_entry_id, ingredient_id, recipe_id, name, quantity, unit, position)
    SELECT ?, ingredient_id, recipe_id, name, quantity, unit, position FROM plan_extras WHERE plan_entry_id = ?`).run(toEntryId, fromEntryId);
}

export function addPlanEntry({ date, meal = 'diner', recipe_id = null, title = null, servings = 2, note = '', leftover_of = null, extras = [] }) {
  const db = getDb();
  const { lastInsertRowid } = db
    .prepare('INSERT INTO meal_plan (date, meal, recipe_id, title, servings, note, leftover_of) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(date, meal, recipe_id || null, title || null, Number(servings) || 2, note || '', leftover_of || null);
  const id = Number(lastInsertRowid);
  // Restjes krijgen hetzelfde vlees als de oorspronkelijke maaltijd
  if (leftover_of) copyExtras(db, leftover_of, id);
  for (const x of extras || []) if (x?.ingredient_id || x?.recipe_id) addPlanExtra(id, x);
  return id;
}

export function updatePlanEntry(id, data) {
  const db = getDb();
  const existing = db.prepare('SELECT * FROM meal_plan WHERE id = ?').get(id);
  if (!existing) return false;
  const merged = { ...existing, ...data };
  db.prepare('UPDATE meal_plan SET date = ?, meal = ?, recipe_id = ?, title = ?, servings = ?, note = ?, no_shopping = ? WHERE id = ?')
    .run(merged.date, merged.meal, merged.recipe_id || null, merged.title || null, Number(merged.servings) || 1, merged.note || '', merged.no_shopping ? 1 : 0, id);
  return true;
}

export function getPlanEntry(id) {
  return getDb().prepare('SELECT * FROM meal_plan WHERE id = ?').get(id) || null;
}

export function deletePlanEntry(id) {
  getDb().prepare('DELETE FROM meal_plan WHERE id = ?').run(id);
}

export function copyWeek(fromStart, toStart) {
  return tx((db) => {
    const rows = db.prepare('SELECT * FROM meal_plan WHERE date BETWEEN ? AND ?').all(fromStart, addDays(fromStart, 6));
    const ins = db.prepare('INSERT INTO meal_plan (date, meal, recipe_id, title, servings, note, position, leftover_of, no_shopping) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
    const offset = Math.round((new Date(toStart) - new Date(fromStart)) / 86400000);
    for (const r of rows) {
      const { lastInsertRowid } = ins.run(addDays(r.date, offset), r.meal, r.recipe_id, r.title, r.servings, r.note, r.position, r.leftover_of ? 1 : null, r.no_shopping ? 1 : 0);
      copyExtras(db, r.id, Number(lastInsertRowid));
    }
    return rows.length;
  });
}

export function clearWeek(start) {
  getDb().prepare('DELETE FROM meal_plan WHERE date BETWEEN ? AND ?').run(start, addDays(start, 6));
}

// ---------- Boodschappen ----------

/** De dagen waarvoor je boodschappen doet in deze week, of null als dat de hele week is. */
export function getShoppingDays(week) {
  return getSetting('shopping_days', {})[week] || null;
}

/** Dagen kiezen voor de boodschappen van deze week. Alle dagen (of null) = geen keuze opslaan. */
export function setShoppingDays(week, dates) {
  const all = Array.from({ length: 7 }, (_, i) => addDays(week, i));
  const chosen = Array.isArray(dates) ? all.filter((d) => dates.includes(d)) : null;
  const saved = getSetting('shopping_days', {});
  // Oude weken opruimen, zodat deze instelling niet blijft groeien. Gerekend vanaf vandaag,
  // zodat een keuze voor een week ver vooruit de keuze van deze week niet wist.
  const keep = addDays(new Date().toISOString().slice(0, 10), -56);
  const next = Object.fromEntries(Object.entries(saved).filter(([w]) => w >= keep && w !== week));
  if (chosen && chosen.length < 7) next[week] = chosen;
  setSetting('shopping_days', next);
  return chosen && chosen.length < 7 ? chosen : null;
}

/**
 * Geplande maaltijden tussen start en end als invoer voor de boodschappenlijst (met het id van de maaltijd).
 * Restjes en maaltijden uit de voorraad tellen niet mee.
 */
function shoppingEntries(start, end, isChosen = () => true) {
  const db = getDb();
  const planned = db.prepare('SELECT * FROM meal_plan WHERE date BETWEEN ? AND ? AND recipe_id IS NOT NULL AND leftover_of IS NULL AND no_shopping = 0').all(start, end);
  const plan = planned.filter((p) => isChosen(p.date));
  const entries = plan.map((p) => {
    const recipe = parseRecipe(db.prepare('SELECT * FROM recipes WHERE id = ?').get(p.recipe_id));
    return { id: p.id, servings: p.servings, recipe, rows: rowsFor(p.recipe_id) };
  });
  // Vlees/vis bij een maaltijd: hoeveelheid per persoon × aantal personen
  const ingStmt = db.prepare('SELECT * FROM ingredients WHERE id = ?');
  const withExtras = db.prepare(`SELECT p.id, p.date, p.servings, COALESCE(r.title, p.title) AS title FROM meal_plan p LEFT JOIN recipes r ON r.id = p.recipe_id
    WHERE p.date BETWEEN ? AND ? AND p.leftover_of IS NULL AND p.no_shopping = 0 AND EXISTS (SELECT 1 FROM plan_extras x WHERE x.plan_entry_id = p.id)`).all(start, end).filter((p) => isChosen(p.date));
  for (const p of withExtras) {
    const extras = db.prepare('SELECT * FROM plan_extras WHERE plan_entry_id = ?').all(p.id);
    const rows = extras.filter((x) => !x.recipe_id).map((x) => ({ ...x, ingredient: x.ingredient_id ? ingStmt.get(x.ingredient_id) || null : null }));
    if (rows.length) entries.push({ id: p.id, servings: p.servings, recipe: { servings: 1, title: p.title || 'maaltijd' }, rows });
    // Gerecht als vlees: de ingrediënten van dat recept voor (personen × porties p.p.)
    for (const x of extras.filter((e) => e.recipe_id)) {
      const r = db.prepare('SELECT * FROM recipes WHERE id = ?').get(x.recipe_id);
      if (r) entries.push({ id: p.id, servings: p.servings * (Number(x.quantity) || 1), recipe: parseRecipe(r), rows: rowsFor(x.recipe_id) });
    }
  }
  return { planned, plan, entries };
}

function packagesLookup() {
  const extraPackages = new Map();
  return (id) => {
    if (!extraPackages.has(id)) extraPackages.set(id, listExtraPackages(id));
    return extraPackages.get(id);
  };
}

/** Lijst per week (maandag t/m zondag). De app gebruikt sinds v4.19 de doorlopende lijst (getRunningList). */
export function getShoppingList(start, days = 7) {
  const db = getDb();
  const end = addDays(start, days - 1);
  const saved = days === 7 ? getShoppingDays(start) : null;
  const isChosen = (date) => !saved || saved.includes(date);
  const { planned, plan, entries } = shoppingEntries(start, end, isChosen);
  const states = new Map(db.prepare('SELECT item_key, checked, have, package_choice FROM shopping_state WHERE week = ?').all(start).map((r) => [r.item_key, r]));
  const choices = new Map([...states].filter(([, s]) => s.package_choice).map(([key, s]) => [key, s.package_choice]));
  const list = buildShoppingList(entries, { packagesFor: packagesLookup(), choices });
  for (const item of list.items) {
    item.checked = !!states.get(item.key)?.checked;
    item.have = !!states.get(item.key)?.have;
    if (item.have && item.cost_cents != null && !item.pantry) list.total_cents -= item.cost_cents;
  }
  const extras = db.prepare('SELECT * FROM shopping_extras WHERE week = ? ORDER BY id').all(start).map((e) => ({ ...e, checked: !!e.checked }));
  const dayList = Array.from({ length: days }, (_, i) => addDays(start, i)).map((date) => ({
    date, selected: isChosen(date), meals: planned.filter((p) => p.date === date).length,
  }));
  return { start, end, ...list, extras, meals: plan.length, days: dayList };
}

// ---------- Doorlopende boodschappenlijst (v4.19) ----------

/** Sleutel in shopping_state en shopping_extras voor de doorlopende lijst (in plaats van een week). */
export const RUNNING = 'lopend';
export const WEEKDAYS = ['maandag', 'dinsdag', 'woensdag', 'donderdag', 'vrijdag', 'zaterdag', 'zondag'];

/** Datum van vandaag in de tijdzone van het huishouden (een container draait vaak in UTC). */
export function localToday(now = new Date()) {
  const tz = process.env.APP_TZ || process.env.TZ || 'Europe/Amsterdam';
  return new Intl.DateTimeFormat('sv-SE', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

/** Vaste boodschappendag: 0 = maandag … 6 = zondag, of null (geen vaste dag). */
export function getShoppingWeekday() {
  const v = getSetting('shopping_weekday', null);
  return Number.isInteger(v) && v >= 0 && v <= 6 ? v : null;
}

export function setShoppingWeekday(v) {
  const n = v === null || v === '' || v === undefined ? null : Number(v);
  setSetting('shopping_weekday', Number.isInteger(n) && n >= 0 && n <= 6 ? n : null);
  return getShoppingWeekday();
}

/** Zo ver vooruit kijkt de lijst als je ‘alles wat gepland staat’ kiest. */
const RUNNING_DAYS = 366;

/**
 * Welke dagen de lijst beslaat; dat kies je zelf:
 * - geen boodschappendag: alles wat vanaf vandaag gepland staat (één doorlopende lijst);
 * - wel een boodschappendag: vanaf vandaag tot je volgende boodschappendag. Op die dag zelf: tot de keer daarna.
 *   Doe je op zaterdag boodschappen, dan staat er op zaterdag alles tot en met vrijdag op, en op woensdag tot en met vrijdag.
 */
export function runningWindow(today = localToday()) {
  const weekday = getShoppingWeekday();
  if (weekday == null) return { start: today, end: addDays(today, RUNNING_DAYS), weekday: null, next_trip: null };
  const dow = (new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7;
  const nextTrip = addDays(today, (weekday - dow + 7) % 7 || 7);
  return { start: today, end: addDays(nextTrip, -1), weekday, next_trip: nextTrip };
}

const extraRows = () => getDb().prepare('SELECT * FROM shopping_extras WHERE week = ? ORDER BY id').all(RUNNING);

/** Eigen boodschappen die een ingrediënt zijn, als ‘maaltijd’ voor buildShoppingList (id: x<nummer>). */
function extraEntries() {
  const ingStmt = getDb().prepare('SELECT * FROM ingredients WHERE id = ?');
  return extraRows().filter((x) => x.ingredient_id).map((x) => {
    const ingredient = ingStmt.get(x.ingredient_id);
    const piece = Number(ingredient.unit_weight_g) || 0;
    const grams = (Number(ingredient.package_grams) || piece) * x.count;
    // In stuks als dat mooi uitkomt (10 eieren), anders in gram; zonder gewicht alleen het aantal
    const whole = piece > 0 && Math.abs(grams / piece - Math.round(grams / piece)) < 0.01;
    const row = !grams ? { quantity: x.count, unit: 'stuk' } : whole ? { quantity: Math.round(grams / piece), unit: 'stuk' } : { quantity: grams, unit: 'g', grams };
    return { id: `x${x.id}`, extra: x, servings: 1, recipe: { servings: 1, title: 'eigen boodschap' }, rows: [{ name: ingredient.name, ingredient, amount_rule: 'none', ...row }] };
  });
}

const extraState = (x) => (x.checked ? { kind: 'checked', at: x.checked_at, hidden: 0 } : x.have ? { kind: 'have' } : undefined);

const doneKey = (entryId, key) => `${entryId}|${key}`;

/**
 * Eén doorlopende lijst in plaats van een lijst per week. Wat je afvinkt of al in huis hebt, wordt per maaltijd
 * onthouden: het komt niet terug, en een later ingeplande maaltijd zet alleen zijn eigen deel erbij.
 * Afgevinkte artikelen blijven zichtbaar op de dag dat je ze afvinkt (zodat je het kunt terugdraaien).
 */
export function getRunningList(today = localToday()) {
  const db = getDb();
  const win = runningWindow(today);
  // Eigen boodschappen: afgevinkt of ‘al in huis’ op een eerdere dag = klaar
  db.prepare('DELETE FROM shopping_extras WHERE week = ? AND (checked = 1 OR have = 1) AND (checked_at IS NULL OR checked_at < ?)').run(RUNNING, today);
  const { plan, entries } = shoppingEntries(win.start, win.end);
  entries.push(...extraEntries());
  const done = new Map(db.prepare('SELECT * FROM shopping_done').all().map((r) => [doneKey(r.plan_entry_id, r.item_key), r]));
  const choices = new Map(db.prepare('SELECT item_key, package_choice FROM shopping_state WHERE week = ? AND package_choice IS NOT NULL').all(RUNNING)
    .map((r) => [r.item_key, r.package_choice]));
  const packagesFor = packagesLookup();
  const stateOf = (entry, key) => (entry.extra ? extraState(entry.extra) : done.get(doneKey(entry.id, key)));
  const open = buildShoppingList(entries, { packagesFor, choices, include: (e, k) => !stateOf(e, k) });
  const bought = buildShoppingList(entries, {
    packagesFor, choices, include: (e, k) => { const d = stateOf(e, k); return d?.kind === 'checked' && d.at === today && !d.hidden; },
  });
  const have = buildShoppingList(entries, { packagesFor, choices, include: (e, k) => stateOf(e, k)?.kind === 'have' });
  const openKeys = new Set(open.items.map((i) => i.key));
  const items = [
    ...open.items.map((i) => ({ ...i, checked: false, have: false })),
    ...bought.items.filter((i) => !openKeys.has(i.key)).map((i) => ({ ...i, checked: true, have: false })),
    ...have.items.filter((i) => !openKeys.has(i.key)).map((i) => ({ ...i, checked: false, have: true })),
  ];
  // Zelfde artikel zowel gekocht als in huis: één keer tonen
  const seen = new Set();
  const unique = items.filter((i) => (seen.has(i.key) ? false : seen.add(i.key)));
  unique.sort(byStoreOrder);
  // Wanneer gebruik je het? De datums van de maaltijden waarvoor het op de lijst staat
  const dateOf = new Map(db.prepare('SELECT id, date FROM meal_plan WHERE date BETWEEN ? AND ?').all(win.start, win.end).map((r) => [r.id, r.date]));
  for (const i of unique) {
    i.dates = [...new Set(i.entry_ids.map((id) => dateOf.get(id)).filter(Boolean))].sort();
    i.extra_ids = i.entry_ids.filter(isExtraId).map(extraId);
  }
  const extras = extraRows().filter((x) => !x.ingredient_id).map((e) => ({ ...e, checked: !!e.checked }));
  return { running: true, today, ...win, items: unique, total_cents: open.total_cents, extras, meals: plan.length };
}

const isExtraId = (id) => String(id).startsWith('x');
const extraId = (id) => Number(String(id).slice(1));

/** Afvinken (gekocht) of weer open zetten, voor alle maaltijden op de lijst die dit artikel nodig hebben. */
export function setRunningState(key, kind, on, today = localToday()) {
  const db = getDb();
  if (!on) {
    // Vinkje weg: alleen wat vandaag is afgevinkt (eerdere boodschappen blijven gekocht); ‘toch kopen’ haalt alles weg
    if (kind === 'checked') db.prepare("DELETE FROM shopping_done WHERE item_key = ? AND kind = 'checked' AND at = ? AND hidden = 0").run(key, today);
    else db.prepare('DELETE FROM shopping_done WHERE item_key = ? AND kind = ?').run(key, kind);
    if (/^i\d+$/.test(key)) {
      db.prepare(`UPDATE shopping_extras SET ${kind === 'have' ? 'have' : 'checked'} = 0, checked_at = NULL
        WHERE week = ? AND ingredient_id = ? AND ${kind === 'have' ? 'have' : 'checked'} = 1`).run(RUNNING, Number(key.slice(1)));
    }
    return;
  }
  const item = getRunningList(today).items.find((i) => i.key === key && !i.checked && !i.have);
  if (!item) return;
  const ins = db.prepare(`INSERT INTO shopping_done (plan_entry_id, item_key, kind, at, hidden) VALUES (?, ?, ?, ?, 0)
    ON CONFLICT(plan_entry_id, item_key) DO UPDATE SET kind = excluded.kind, at = excluded.at, hidden = 0`);
  const insExtra = db.prepare(`UPDATE shopping_extras SET ${kind === 'have' ? 'have' : 'checked'} = 1, checked_at = ? WHERE id = ?`);
  tx(() => {
    for (const id of item.entry_ids) {
      if (isExtraId(id)) insExtra.run(today, extraId(id));
      else ins.run(id, key, kind, today);
    }
  });
}

export function setRunningPackage(key, choice) {
  setShoppingPackage(RUNNING, key, choice);
}

/** Klaar met boodschappen: afgevinkte artikelen en eigen boodschappen van de lijst halen. */
export function finishRunningShopping(today = localToday()) {
  return tx((db) => {
    const hidden = db.prepare("UPDATE shopping_done SET hidden = 1 WHERE kind = 'checked' AND hidden = 0").run().changes;
    const extras = db.prepare('DELETE FROM shopping_extras WHERE week = ? AND checked = 1').run(RUNNING).changes;
    return { moved: Number(hidden), extras_removed: Number(extras), today };
  });
}

/** Eenmalig bij v4.19: wat deze week al was afgevinkt of in huis was, en de eigen boodschappen, overnemen. */
export function migrateToRunningList() {
  if (getSetting('shopping_running_v1')) return;
  const db = getDb();
  const today = localToday();
  const dow = (new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7;
  const monday = addDays(today, -dow);
  try {
    for (const week of [addDays(monday, -7), monday]) {
      const list = getShoppingList(week);
      const ins = db.prepare('INSERT OR IGNORE INTO shopping_done (plan_entry_id, item_key, kind, at, hidden) VALUES (?, ?, ?, ?, 1)');
      for (const item of list.items) {
        if (!item.checked && !item.have) continue;
        for (const id of item.entry_ids) ins.run(id, item.key, item.have ? 'have' : 'checked', today);
      }
    }
    db.prepare(`INSERT OR IGNORE INTO shopping_state (week, item_key, package_choice)
      SELECT ?, item_key, package_choice FROM shopping_state WHERE week = ? AND package_choice IS NOT NULL`).run(RUNNING, monday);
    db.prepare('UPDATE shopping_extras SET week = ? WHERE checked = 0 AND week >= ?').run(RUNNING, addDays(monday, -7));
  } catch (err) {
    console.warn(`Boodschappenlijst omzetten mislukt: ${err.message}`);
  }
  setSetting('shopping_running_v1', true);
}

export function setShoppingCheck(week, key, checked) {
  getDb().prepare(`INSERT INTO shopping_state (week, item_key, checked) VALUES (?, ?, ?)
    ON CONFLICT(week, item_key) DO UPDATE SET checked = excluded.checked`).run(week, key, checked ? 1 : 0);
}

/** "Heb ik al in huis": artikel hoeft deze week niet gekocht te worden. */
export function setShoppingHave(week, key, have) {
  getDb().prepare(`INSERT INTO shopping_state (week, item_key, have) VALUES (?, ?, ?)
    ON CONFLICT(week, item_key) DO UPDATE SET have = excluded.have`).run(week, key, have ? 1 : 0);
}

/** Zelf een verpakking kiezen voor deze week; leeg = de app kiest de goedkoopste. */
export function setShoppingPackage(week, key, choice) {
  getDb().prepare(`INSERT INTO shopping_state (week, item_key, package_choice) VALUES (?, ?, ?)
    ON CONFLICT(week, item_key) DO UPDATE SET package_choice = excluded.package_choice`).run(week, key, choice || null);
}

/** Alles wat is afgevinkt (gekocht) naar ‘Al in huis’; afgevinkte extra boodschappen zijn klaar en gaan van de lijst. */
export function shoppingCheckedToHave(week) {
  return tx((db) => {
    const moved = db.prepare('UPDATE shopping_state SET have = 1, checked = 0 WHERE week = ? AND checked = 1').run(week).changes;
    const extras = db.prepare('DELETE FROM shopping_extras WHERE week = ? AND checked = 1').run(week).changes;
    return { moved: Number(moved), extras_removed: Number(extras) };
  });
}

// ---------- Back-up ----------

// Geheimen gaan nooit mee in een back-up en blijven bij terugzetten behouden.
const SECRET_SETTINGS = ['anthropic_api_key', 'calendar_token', 'ha_token', 'homeassistant_token', 'homeassistant_url', 'homeassistant_app_url', 'homeassistant_images', 'mcp_tokens'];
const BACKUP_TABLES = ['ingredients', 'ingredient_packages', 'recipes', 'recipe_ingredients', 'meal_plan', 'plan_extras', 'shopping_state', 'shopping_done', 'shopping_extras', 'settings', 'people', 'food_log', 'weight_log'];

export function exportAll() {
  const db = getDb();
  const data = { app: 'maaltijden', version: 2, exported_at: new Date().toISOString(), tables: {} };
  for (const t of BACKUP_TABLES) {
    let rows = db.prepare(`SELECT * FROM ${t}`).all();
    if (t === 'settings') rows = rows.filter((r) => !SECRET_SETTINGS.includes(r.key));
    data.tables[t] = rows;
  }
  return data;
}

export function importAll(data) {
  if (data?.app !== 'maaltijden' || !data.tables) throw Object.assign(new Error('Dit is geen back-up van de Maaltijden-app'), { status: 400 });
  try {
    return tx((db) => {
      const secrets = db.prepare(`SELECT key, value FROM settings WHERE key IN (${SECRET_SETTINGS.map(() => '?').join(',')})`).all(...SECRET_SETTINGS);
      db.exec('PRAGMA defer_foreign_keys = ON');
      for (const t of [...BACKUP_TABLES].reverse()) db.prepare(`DELETE FROM ${t}`).run();
      const counts = {};
      for (const t of BACKUP_TABLES) {
        const rows = data.tables[t] || [];
        const cols = db.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name);
        for (const row of rows) {
          if (t === 'settings' && SECRET_SETTINGS.includes(row.key)) continue;
          const keys = Object.keys(row).filter((k) => cols.includes(k));
          db.prepare(`INSERT INTO ${t} (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`).run(...keys.map((k) => row[k]));
        }
        counts[t] = rows.length;
      }
      useCategories(getSetting('categories')); // de back-up kan eigen afdelingen hebben
      moveToJumboCategories(db); // back-up van vóór v4.21
      for (const sec of secrets) db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run(sec.key, sec.value);
      return counts;
    });
  } finally { useCategories(getSetting('categories')); } // ook als het terugzetten mislukt
}

// ---------- Afdelingen ----------

/** De app rekent met deze afdelingen (groente meetellen, vlees erbij kiezen); hernoemen mag, verwijderen niet. */
const FIXED_CATEGORIES = [AGF, VV, OV];

/** Voor de keuzelijsten en emoji in de app. */
export const categoryMeta = () => ({
  categories: [...CATEGORIES], category_emoji: categoryEmojis(),
  category_roles: { veg: currentCategory(AGF), meat: currentCategory(VV) },
});

export function listCategories() {
  const counts = new Map(getDb().prepare('SELECT category, COUNT(*) AS c FROM ingredients GROUP BY category').all().map((r) => [r.category, r.c]));
  const emoji = categoryEmojis();
  const fixed = FIXED_CATEGORIES.map(currentCategory);
  const defaults = DEFAULT_CATEGORIES.map((d) => currentCategory(d.name));
  return CATEGORIES.map((name) => ({
    name, emoji: emoji[name] || '🛒', count: counts.get(name) || 0,
    can_delete: !fixed.includes(name), can_rename: name !== OV,
    default_rank: name === OV ? defaults.length : defaults.indexOf(name), // -1 = zelf toegevoegd
  }));
}

/**
 * De hele lijst opslaan, in de gewenste volgorde: [{ was, name, emoji }]. `was` is de huidige naam, leeg bij een
 * nieuwe afdeling. Wat er niet meer in staat, wordt verwijderd; de ingrediënten gaan dan naar moves[naam] of Overig.
 */
export function saveCategories(list, moves = {}) {
  const fail = (message) => { throw Object.assign(new Error(message), { status: 400 }); };
  if (!Array.isArray(list) || !list.length) fail('Geen afdelingen ontvangen');
  const rows = list.map((c) => ({
    was: c?.was || null,
    name: String(c?.name || '').replace(/\s+/g, ' ').trim(),
    emoji: String(c?.emoji || '').trim().slice(0, 16) || '🛒',
  }));
  const seen = new Set();
  const used = new Set();
  for (const c of rows) {
    if (!c.name) fail('Geef de afdeling een naam');
    if (c.name.length > 50) fail('De naam van een afdeling mag hoogstens 50 tekens zijn');
    if (seen.has(c.name.toLowerCase())) fail(`‘${c.name}’ bestaat al`);
    seen.add(c.name.toLowerCase());
    if (c.was && (!CATEGORIES.includes(c.was) || used.has(c.was))) fail('De afdelingen zijn intussen veranderd. Open Instellingen opnieuw.');
    used.add(c.was);
  }
  if (!rows.some((c) => c.was === OV && c.name === OV)) fail(`‘${OV}’ kun je niet hernoemen of verwijderen`);
  const to = new Map(rows.filter((c) => c.was).map((c) => [c.was, c.name]));
  for (const base of FIXED_CATEGORIES) {
    if (!to.has(currentCategory(base))) fail(`‘${currentCategory(base)}’ kun je niet verwijderen: de app rekent ermee. Hernoemen kan wel.`);
  }
  const names = new Set(rows.map((c) => c.name));
  for (const old of CATEGORIES) if (!to.has(old)) to.set(old, names.has(moves?.[old]) ? moves[old] : OV);

  // Oude namen blijven doorverwijzen, zodat het raden van een afdeling en oude gegevens goed blijven werken
  const renames = {};
  for (const [old, now] of [...Object.entries(categoryRenames()).map(([k, v]) => [k, to.get(v) || OV]), ...to]) {
    if (!names.has(old)) renames[old] = now;
  }
  const config = { list: rows.map(({ name, emoji }) => ({ name, emoji })), renames };
  tx((db) => {
    const upd = db.prepare('UPDATE ingredients SET category = ? WHERE id = ?');
    for (const ing of db.prepare('SELECT id, category FROM ingredients').all()) {
      const now = to.get(ing.category);
      if (now && now !== ing.category) upd.run(now, ing.id);
    }
    setSetting('categories', config);
  });
  useCategories(config);
  return listCategories();
}


/**
 * Eigen boodschap op de doorlopende lijst. Is het een ingrediënt (gekozen, of precies dezelfde naam of alias),
 * dan telt het mee als gewoon artikel: in de goede afdeling, met prijs, en na afvinken in de voorraad.
 */
export function addRunningExtra({ name = '', ingredient_id = null, count = 1 } = {}) {
  const db = getDb();
  const label = String(name || '').trim();
  const n = Math.min(99, Math.max(1, Math.round(Number(count)) || 1));
  let ing = ingredient_id ? getIngredient(Number(ingredient_id)) : null;
  if (ingredient_id && !ing) throw Object.assign(new Error('Ingrediënt niet gevonden'), { status: 404 });
  if (!ing && !label) throw Object.assign(new Error('Wat moet er op de lijst?'), { status: 400 });
  if (!ing) {
    const target = normalizeName(label);
    const all = target ? db.prepare('SELECT * FROM ingredients ORDER BY id').all() : [];
    ing = all.find((i) => normalizeName(i.name) === target)
      || all.find((i) => String(i.aliases || '').split(',').some((a) => normalizeName(a) === target)) || null;
  }
  if (ing) {
    // Staat hij er al als eigen boodschap? Dan het aantal ophogen
    const open = db.prepare('SELECT id FROM shopping_extras WHERE week = ? AND ingredient_id = ? AND checked = 0 AND have = 0').get(RUNNING, ing.id);
    if (open) db.prepare('UPDATE shopping_extras SET count = MIN(99, count + ?) WHERE id = ?').run(n, open.id);
    else db.prepare('INSERT INTO shopping_extras (week, name, ingredient_id, count) VALUES (?, ?, ?, ?)').run(RUNNING, ing.name, ing.id, n);
    return { ok: true, name: ing.name, ingredient_id: ing.id, category: ing.category };
  }
  addShoppingExtra(RUNNING, n > 1 ? `${n}× ${label}` : label);
  return { ok: true, name: label, ingredient_id: null, category: null };
}

export function addShoppingExtra(week, name) {
  getDb().prepare('INSERT INTO shopping_extras (week, name) VALUES (?, ?)').run(week, name);
}

export function updateShoppingExtra(id, checked) {
  getDb().prepare('UPDATE shopping_extras SET checked = ?, checked_at = ? WHERE id = ?').run(checked ? 1 : 0, checked ? localToday() : null, id);
}

export function deleteShoppingExtra(id) {
  getDb().prepare('DELETE FROM shopping_extras WHERE id = ?').run(id);
}
