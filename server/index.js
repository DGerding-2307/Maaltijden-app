import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDatabase, getSetting, setSetting, lastBuiltinSync, getDb } from './db.js';
import * as repo from './repo.js';
import * as ai from './claude.js';
import { mondayOf, addDays, missingBuiltinRecipes, restoreBuiltinRecipes } from './seed.js';
import { searchOff, productByBarcode, ingredientNutritionFields } from './openfoodfacts.js';
import { enqueue, queueStatus, clearQueue } from './offqueue.js';
import { priceForIngredient, ingredientPriceFields } from './openprices.js';
import { enqueuePrices, priceQueueStatus, clearPriceQueue } from './pricequeue.js';
import { lookupBarcode, applyBarcode, linkBarcode, listBarcodes, unlinkBarcode } from './scan.js';
import * as stock from './stock.js';
import { checkIngredients, mergeIngredients } from './ingredient-check.js';
import * as tracker from './tracker.js';
import { buildIcs, calendarToken } from './calendar.js';
import { haToken, logNextPlanned, todayOverview, haSensorsJson, haConfig, haLink, connectHomeAssistant, disconnectHomeAssistant, pushStates, schedulePush, lastPushError } from './homeassistant.js';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { UNITS } from './calc.js';
import { updateStatus, triggerUpdate } from './updater.js';
import { uploadDir } from './paths.js';
import { mcpRoute, mcpToken, newMcpToken, removeMcpToken } from './mcp.js';
import * as buddy from './buddy.js';
import * as reminders from './reminders.js';
import * as accounts from './accounts.js';

const here = path.dirname(fileURLToPath(import.meta.url));
// Versie: uit het Docker-image (APP_VERSION) of anders uit package.json
export const APP_VERSION = process.env.APP_VERSION
  || JSON.parse(fs.readFileSync(path.join(here, '..', 'package.json'), 'utf8')).version;

// Teller die bij elke wijziging omhoog gaat; telefoons van huisgenoten verversen als hij verandert.
let changeCounter = Date.now();

/** Nieuwe of door Claude geschatte ingrediënten op de achtergrond aanvullen met Open Food Facts. */
function autoEnrich(ids) {
  if (!ids.length || process.env.OFF_DISABLED === '1') return;
  if (getSetting('off_auto', true)) enqueue(ids);
  if (getSetting('prices_auto', true)) enqueuePrices(ids);
}

/** Bij de eerste start van v2: alle ingrediënten één keer met Open Food Facts vergelijken. */
export function initialOffSync() {
  if (getSetting('off_synced', false) || process.env.OFF_DISABLED === '1') return;
  const ids = repo.listIngredients().filter((i) => !String(i.nutrition_source || '').startsWith('Open Food Facts') && i.name !== 'water' && i.name !== 'zout').map((i) => i.id);
  enqueue(ids, { onFinish: (st) => { if (st.updated.length || st.skipped.length) setSetting('off_synced', true); } });
}

/** Bij de eerste start van v2.3: geschatte prijzen vervangen door echte prijzen uit Open Prices. */
export function initialPriceSync() {
  if (getSetting('prices_synced', false) || process.env.OFF_DISABLED === '1') return;
  const ids = repo.listIngredients().filter((i) => ['schatting', 'jumbo', null].includes(i.price_source) && i.name !== 'water').map((i) => i.id);
  enqueuePrices(ids, { onFinish: (st) => { if (st.updated.length || st.skipped.length) setSetting('prices_synced', true); } });
}

export function createApp() {
  const app = express();
  app.use(express.json({ limit: '25mb' }));
  // De mobiele app test hiermee of het serveradres klopt (vanaf een ander adres, dus CORS toestaan).
  app.get('/health', (req, res) => {
    res.set('Access-Control-Allow-Origin', '*');
    res.json({ ok: true, app: 'maaltijden', version: APP_VERSION, login: !!process.env.APP_PASSWORD });
  });

  // Agenda-abonnement: beveiligd met de geheime sleutel in de link (agenda-apps kunnen niet inloggen)
  // Adres van de app voor links (achter een reverse proxy eventueel APP_URL zetten)
  const baseUrl = (req) => (process.env.APP_URL || `${req.protocol}://${req.get('host')}`).replace(/\/+$/, '');
  // Claude (MCP): eigen geheime code per persoon in de link, werkt ook met APP_PASSWORD en accounts
  // Geen OAuth: de geheime code in de link is de toegang. Claude kijkt eerst hier; een 404 zegt ‘geen inloggen nodig’
  app.get(/^\/\.well-known\/oauth-/, (req, res) => res.status(404).json({ error: 'Geen OAuth: gebruik de link met de geheime code' }));
  app.all('/mcp/:token', mcpRoute({ version: APP_VERSION, onChange: () => { changeCounter++; schedulePush(); } }));
  // Home Assistant: overzicht van vandaag (geheime code in de link, werkt ook met APP_PASSWORD)
  app.get('/ha/:token/vandaag.json', (req, res) => {
    if (req.params.token !== haToken()) return res.status(404).json({ error: 'Onbekende link' });
    res.set('Cache-Control', 'no-store');
    res.json(todayOverview(baseUrl(req)));
  });
  app.get('/ha/:token/sensoren.json', (req, res) => {
    if (req.params.token !== haToken()) return res.status(404).json({ error: 'Onbekende link' });
    res.set('Cache-Control', 'no-store');
    res.json(haSensorsJson(baseUrl(req)));
  });
  // Home Assistant: knop in de keuken logt de geplande maaltijd van dit moment als gegeten (POST, zelfde geheime code)
  app.post('/ha/:token/gegeten', (req, res) => {
    if (req.params.token !== haToken()) return res.status(404).json({ error: 'Onbekende link' });
    res.set('Cache-Control', 'no-store');
    try {
      const result = logNextPlanned(req.query.persoon);
      if (result.logged) { changeCounter++; schedulePush(); }
      res.json(result);
    } catch (e) {
      res.status(e.status || 500).json({ error: e.message });
    }
  });
  app.get('/meldingen/:token/:person.json', (req, res) => {
    res.set('Access-Control-Allow-Origin', '*');
    if (req.params.token !== reminders.reminderToken()) return res.status(404).json({ error: 'Onbekende link' });
    res.set('Cache-Control', 'no-store');
    res.json({ person_id: Number(req.params.person), reminders: reminders.scheduleFor(Number(req.params.person)) });
  });
  app.get('/agenda/:token.ics', (req, res) => {
    if (req.params.token !== calendarToken()) return res.status(404).send('Onbekende agenda');
    res.set('Content-Type', 'text/calendar; charset=utf-8');
    res.set('Cache-Control', 'no-cache');
    res.send(buildIcs({ baseUrl: `${req.protocol}://${req.get('host')}` }));
  });

  // Optionele beveiliging voor gebruik buiten je thuisnetwerk: inlogpagina met een cookie
  // (werkt ook in de mobiele app), of HTTP Basic Auth voor scripts.
  const password = process.env.APP_PASSWORD;
  if (password) {
    const token = crypto.createHash('sha256').update(`maaltijden:${password}`).digest('hex');
    const cookieOk = (req) => (req.headers.cookie || '').split(';').some((c) => c.trim() === `maaltijden_auth=${token}`);
    const basicOk = (req) => {
      const [, b64] = (req.headers.authorization || '').split(' ');
      return Buffer.from(b64 || '', 'base64').toString().split(':').slice(1).join(':') === password;
    };
    const loginPage = (error = '') => `<!doctype html><html lang="nl"><head><meta charset="utf-8">
      <meta name="viewport" content="width=device-width, initial-scale=1"><title>Inloggen – Maaltijden</title>
      <link rel="icon" href="/icon.svg"><style>
      body{margin:0;min-height:100vh;display:grid;place-items:center;font-family:system-ui,sans-serif;background:#fff7ef;color:#3a2a22}
      form{background:#fff;border:1px solid #f1e1d2;border-radius:24px;padding:1.6rem;width:min(340px,90vw);display:grid;gap:.8rem}
      img{width:64px;height:64px}h1{margin:0;font-size:1.3rem}input{font:inherit;padding:.65rem;border:1px solid #f1e1d2;border-radius:10px}
      button{font:inherit;font-weight:700;padding:.7rem;border:0;border-radius:999px;background:#e5683c;color:#fff}.err{color:#c0392b;margin:0}
      @media (prefers-color-scheme:dark){body{background:#141816;color:#e9ece9}form{background:#1d2320;border-color:#323a35}input{background:#141816;color:#e9ece9;border-color:#323a35}}
      </style></head><body><form method="post" action="/login"><img src="/icon.svg" alt=""><h1>Maaltijden</h1>
      ${error ? `<p class="err">${error}</p>` : ''}<label for="pw">Wachtwoord</label>
      <input id="pw" name="password" type="password" autocomplete="current-password" autofocus required>
      <button>Inloggen</button></form></body></html>`;
    app.get('/icon.svg', (req, res) => res.sendFile(path.join(here, '..', 'public', 'icon.svg')));
    app.post('/login', express.urlencoded({ extended: false }), (req, res) => {
      if (req.body.password !== password) return res.status(401).send(loginPage('Onjuist wachtwoord'));
      const secure = req.secure || req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
      res.set('Set-Cookie', `maaltijden_auth=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000${secure}`);
      res.redirect('/');
    });
    app.use((req, res, next) => {
      if (cookieOk(req) || basicOk(req)) return next();
      if (req.path.startsWith('/api/')) return res.status(401).json({ error: 'Inloggen vereist' });
      res.status(401).send(loginPage());
    });
  }

  app.use(express.static(path.join(here, '..', 'public')));
  app.use('/uploads', express.static(uploadDir(), { maxAge: '30d', immutable: true }));
  // Barcodescanner voor browsers zonder ingebouwde BarcodeDetector (iPhone, Firefox)
  app.use('/vendor/zxing', express.static(path.join(here, '..', 'node_modules', '@zxing', 'library', 'umd'), { maxAge: '7d' }));

  const api = express.Router();
  // Accounts: wie ben je en mag je hierbij? (zonder accounts is alles open, zoals vóór v4)
  api.use(accounts.apiGuard);
  api.get('/auth/me', (req, res) => res.json({ accounts_enabled: accounts.accountsEnabled(), user: accounts.publicUser(req.user) }));
  api.post('/auth/login', wrapAuth((req, res) => {
    const { token, user } = accounts.login(req.body.username, req.body.password);
    res.set('Set-Cookie', accounts.sessionCookie(req, token));
    return { user };
  }));
  api.post('/auth/logout', wrapAuth((req, res) => {
    accounts.logout(accounts.tokenFrom(req));
    res.set('Set-Cookie', accounts.sessionCookie(req, null));
    return { ok: true };
  }));
  // Eerste account (wordt beheerder en is meteen ingelogd) of een beheerder die iemand toevoegt
  api.post('/auth/accounts', wrapAuth((req, res) => {
    const first = !accounts.accountsEnabled();
    const user = accounts.createAccount(req.body, req.user);
    if (first) {
      const { token } = accounts.login(user.username, req.body.password);
      res.set('Set-Cookie', accounts.sessionCookie(req, token));
    }
    return { user, first };
  }));
  api.get('/auth/accounts', wrapAuth((req) => {
    if (accounts.accountsEnabled() && !req.user?.is_admin) throw Object.assign(new Error('Alleen een beheerder kan dit.'), { status: 403 });
    return accounts.listAccounts();
  }));
  api.put('/auth/accounts/:id', wrapAuth((req) => accounts.adminUpdate(req.user, Number(req.params.id), req.body)));
  api.put('/auth/password', wrapAuth((req, res) => {
    if (!req.user) throw Object.assign(new Error('Log eerst in'), { status: 401 });
    accounts.changePassword(req.user, req.body);
    const { token } = accounts.login(req.user.username, req.body.password);
    res.set('Set-Cookie', accounts.sessionCookie(req, token));
    return { ok: true };
  }));
  const wrap = (fn) => async (req, res) => {
    try {
      const out = await fn(req, res);
      if (!res.headersSent) res.json(out ?? { ok: true });
    } catch (err) {
      const { status, message } = ai.friendlyError(err);
      if (status >= 500) console.error(err);
      if (!res.headersSent) res.status(status).json({ error: message });
    }
  };
  async function buddyReaction(id) {
    const entry = tracker.getLogEntry(id);
    const day = tracker.getDay(entry.person_id, entry.date);
    const scored = day.meals.flatMap((m) => m.entries).find((e) => e.id === id) || entry;
    const name = buddy.buddyOf(day.person).name;
    const reaction = buddy.reactionFor({ entry: scored, day, streak: buddy.streakOf(entry.person_id, entry.date), name, personId: entry.person_id });
    if (getSetting('buddy_ai', false) && ai.claudeStatus().configured && reaction.mood !== 'trots') {
      try {
        Object.assign(reaction, await ai.buddyMessage({ name, food: entry.name, meal: entry.meal, level: reaction.level, nutrition: entry, kcalLeft: reaction.kcal_left }), { ai: true });
      } catch (err) { console.warn(`Berichtje van het maatje via Claude mislukt: ${err.message}`); }
    }
    return reaction;
  }
  // /auth staat vóór de algemene wrap, maar werkt hetzelfde
  function wrapAuth(fn) {
    return async (req, res) => {
      try {
        const out = await fn(req, res);
        if (!res.headersSent) res.json(out ?? { ok: true });
      } catch (err) {
        if (!res.headersSent) res.status(err.status || 500).json({ error: err.message });
      }
    };
  }
  const notFound = (what = 'Niet gevonden') => Object.assign(new Error(what), { status: 404 });
  const week = (q) => (q ? mondayOf(new Date(q + 'T12:00:00')) : mondayOf(new Date()));
  api.use((req, res, next) => {
    if (req.method !== 'GET') res.on('finish', () => { if (res.statusCode < 400) { changeCounter++; schedulePush(); } });
    next();
  });
  api.get('/changes', (req, res) => res.json({ version: changeCounter, app_version: APP_VERSION }));
  // Direct updaten (via de updater-container)
  api.get('/update', wrap((req) => updateStatus(APP_VERSION, { refresh: req.query.vernieuw === '1' })));
  api.post('/update', wrap(() => triggerUpdate()));

  // ---- Meta ----
  api.get('/meta', wrap(() => ({
    ...repo.categoryMeta(),
    units: UNITS,
    tags: repo.listTags(),
    meals: getSetting('meals', ['ontbijt', 'lunch', 'diner']),
    default_servings: getSetting('default_servings', 4),
    off_auto: getSetting('off_auto', true),
    prices_auto: getSetting('prices_auto', true),
    household: getSetting('household', ''),
    weekly_budget_cents: getSetting('weekly_budget_cents', null),
    buddy_ai: getSetting('buddy_ai', false),
    claude: ai.claudeStatus(),
    app_version: APP_VERSION,
    builtin_sync: lastBuiltinSync(),
    builtin_missing: missingBuiltinRecipes(getDb()),
  })));

  api.put('/settings', wrap((req) => {
    const allowed = ['default_servings', 'meals', 'household', 'weekly_budget_cents', 'claude_model', 'anthropic_api_key', 'off_auto', 'prices_auto', 'buddy_ai'];
    for (const key of allowed) if (key in req.body) setSetting(key, req.body[key]);
    return { ok: true, claude: ai.claudeStatus() };
  }));

  // ---- Afdelingen ----
  api.get('/categories', wrap(() => repo.listCategories()));
  api.put('/categories', wrap((req) => repo.saveCategories(req.body?.categories, req.body?.moves)));

  // ---- Recepten ----
  api.get('/recipes', wrap((req) => repo.listRecipes({
    q: req.query.q || '', tag: req.query.tag || '', category: req.query.category || '',
    favorite: req.query.favorite === '1', taste: req.query.taste || '', maxMinutes: Number(req.query.maxMinutes) || 0, sort: req.query.sort || 'title',
    maxPrice: Number(req.query.maxPrice) || 0,
    have: String(req.query.have || '').split(',').map((s) => s.trim()).filter(Boolean),
  })));
  api.get('/recipes/:id', wrap((req) => {
    const r = repo.getRecipe(Number(req.params.id), Number(req.query.personen) || null);
    if (!r) throw notFound('Recept niet gevonden');
    // Hoe gezond is één portie? (voor het maatje op de receptpagina)
    const veg = buddy.vegGramsOf(tracker.itemsFromRecipe(r.id, 1));
    const score = buddy.healthScore(r.nutrition_per_serving, { meal: r.category === 'Ontbijt' ? 'ontbijt' : r.category === 'Lunch' ? 'lunch' : 'diner', vegGrams: veg });
    return { ...r, health: { score, ...buddy.levelFor(score), veg_grams: Math.round(veg) } };
  }));

  async function prepareRows(rows = []) {
    // Ingrediënten die Claude schatte en nog niet bestaan, aanmaken in de database
    // en daarna op de achtergrond aanvullen met Open Food Facts.
    const created = [];
    for (const row of rows) {
      if (row.ingredient_id || !row.estimate) continue;
      const existing = repo.matchIngredient(row.name, row.unit);
      if (existing) {
        row.ingredient_id = existing.id;
        continue;
      }
      const newIng = repo.saveIngredient({ ...row.estimate, name: row.name.toLowerCase(), nutrition_source: 'Claude (schatting)', price_source: 'schatting' });
      row.ingredient_id = newIng.id;
      created.push(newIng.id);
    }
    autoEnrich(created);
    return rows;
  }

  // Recepten die als ingrediënt in een (ander) recept kunnen
  api.get('/recipe-options', wrap((req) => repo.subRecipeOptions(Number(req.query.voor) || null)));
  // Ingrediënten van een recept voor het dagboek (aan te passen voordat je logt)
  api.get('/recipes/:id/items', wrap((req) => tracker.itemsFromRecipe(Number(req.params.id), Number(req.query.porties) || 1)));
  api.post('/recipes', wrap(async (req) => {
    await prepareRows(req.body.ingredients);
    return repo.getRecipe(repo.saveRecipe(req.body));
  }));
  api.put('/recipes/:id', wrap(async (req) => {
    await prepareRows(req.body.ingredients);
    const id = repo.saveRecipe(req.body, Number(req.params.id));
    if (!id) throw notFound('Recept niet gevonden');
    return repo.getRecipe(id);
  }));
  api.patch('/recipes/:id', wrap((req) => {
    const id = Number(req.params.id);
    if ('favorite' in req.body) repo.setFavorite(id, req.body.favorite);
    if ('rating' in req.body) repo.setRating(id, req.body.rating);
    if ('taste' in req.body) repo.setTaste(id, req.body.taste);
    if ('notes' in req.body) repo.setNotes(id, req.body.notes);
    return repo.getRecipe(id);
  }));
  api.delete('/recipes/:id', wrap((req) => repo.deleteRecipe(Number(req.params.id))));
  api.put('/recipes/:id/ingredients/:rowId/link', wrap((req) => {
    if (!repo.linkRecipeIngredient(Number(req.params.id), Number(req.params.rowId), req.body.ingredient_id)) throw notFound();
    return repo.getRecipe(Number(req.params.id));
  }));
  api.post('/recipes/delete', wrap((req) => ({ deleted: repo.deleteRecipes(req.body.ids) })));
  api.post('/builtins/restore', wrap(() => ({ restored: restoreBuiltinRecipes(getDb()) })));
  api.post('/recipes/:id/duplicate', wrap((req) => {
    const r = repo.getRecipe(Number(req.params.id));
    if (!r) throw notFound();
    return repo.getRecipe(repo.saveRecipe({ ...r, title: `${r.title} (kopie)`, favorite: false }));
  }));

  // ---- Ingrediënten ----
  api.get('/ingredients', wrap((req) => repo.listIngredients(req.query.q || '')));
  api.get('/ingredients/match', wrap((req) => ({ match: repo.matchIngredient(req.query.name || '') })));
  api.post('/ingredients', wrap((req) => {
    const ing = repo.saveIngredient(req.body);
    if (ing.kcal == null) autoEnrich([ing.id]);
    return ing;
  }));
  api.put('/ingredients/:id', wrap((req) => repo.saveIngredient(req.body, Number(req.params.id)) || Promise.reject(notFound())));
  api.delete('/ingredients/:id', wrap((req) => repo.deleteIngredient(Number(req.params.id))));
  // Controle: afdelingen die niet kloppen en dubbele ingrediënten; samenvoegen van twee ingrediënten
  api.get('/ingredients-check', wrap(() => checkIngredients()));
  api.post('/ingredients/:id/merge', wrap((req) => mergeIngredients(Number(req.params.id), Number(req.body?.from))));
  api.get('/ingredients/:id/packages', wrap((req) => repo.getPackages(Number(req.params.id)) || Promise.reject(notFound())));
  api.post('/ingredients/:id/packages', wrap((req) => repo.savePackage(Number(req.params.id), req.body || {})));
  api.put('/ingredients/:id/packages/:packageId', wrap((req) => repo.updatePackage(Number(req.params.id), Number(req.params.packageId), req.body || {})));
  api.delete('/ingredients/:id/packages/:key', wrap((req) => repo.deletePackage(Number(req.params.id), req.params.key)));
  api.post('/ingredients/:id/alias', wrap((req) => repo.addIngredientAlias(Number(req.params.id), req.body.name) || Promise.reject(notFound())));
  api.post('/ingredients/:id/alias/remove', wrap((req) => repo.removeIngredientAlias(Number(req.params.id), req.body?.name) || Promise.reject(notFound())));
  api.post('/ingredients/:id/estimate', wrap(async (req) => {
    const ing = repo.getIngredient(Number(req.params.id));
    if (!ing) throw notFound();
    const est = await ai.estimateIngredient(ing.name);
    const update = { ...est, nutrition_source: 'Claude (schatting)' };
    // Een handmatig ingevoerde prijs niet overschrijven met een schatting.
    if (ing.price_source !== 'schatting') { delete update.price_cents; delete update.package_grams; }
    return repo.saveIngredient(update, ing.id);
  }));
  api.post('/ingredients/estimate', wrap((req) => ai.estimateIngredient(String(req.body.name || ''))));
  // Geen voedingswaarden in de winkel maar wel een barcode: aanvullen uit Open Food Facts
  const enrichFromOff = async (data) => {
    if (data.kcal == null && data.ean && process.env.OFF_DISABLED !== '1') {
      try {
        const p = await productByBarcode(data.ean);
        if (p.nutrition?.kcal != null) {
          Object.assign(data, p.nutrition, { nutrition_source: `Open Food Facts: ${p.name}`.slice(0, 200), off_code: p.code });
          data.image_url ||= p.image;
        }
      } catch { /* niet gevonden: dan zonder voedingswaarden */ }
    }
    return data;
  };
  // Gegevens van een product in een webwinkel ophalen (Claude leest de pagina)
  api.post('/ingredients/from-url', wrap(async (req) => enrichFromOff(await ai.ingredientFromShop(String(req.body.url || '')))));
  // Een product opzoeken op jumbo.com (Claude zoekt zelf) – vult het formulier, slaat nog niets op
  api.post('/ingredients/from-jumbo', wrap(async (req) => enrichFromOff(await ai.ingredientFromJumbo(String(req.body.name || '')))));
  // Opzoeken bij Jumbo én toevoegen (bij een recept van Claude). Bestaat het ingrediënt al, dan wordt dat gebruikt.
  api.post('/ingredients/add-from-jumbo', wrap(async (req) => {
    const wanted = String(req.body.name || '').trim();
    const d = await enrichFromOff(await ai.ingredientFromJumbo(wanted));
    const existing = repo.listIngredients('').find((i) => i.name.toLowerCase() === String(d.name).toLowerCase());
    if (existing) {
      // Bestaand ingrediënt: een geschatte prijs vervangen door de Jumbo-prijs; link en foto aanvullen
      const upd = {};
      if (d.price_cents != null && existing.price_source === 'schatting') {
        Object.assign(upd, { price_cents: d.price_cents, package_grams: d.package_grams ?? existing.package_grams, package_label: d.package_label || existing.package_label,
          price_source: 'handmatig', price_updated_at: new Date().toISOString().slice(0, 10), price_note: `Uit webwinkel jumbo.com (${d.product_name})`.slice(0, 200), price_count: null });
      }
      if (!existing.shop_url && d.shop_url) upd.shop_url = d.shop_url;
      if (!existing.image_url && d.image_url) upd.image_url = d.image_url;
      if (Object.keys(upd).length) repo.saveIngredient({ ...existing, ...upd }, existing.id);
      return { ingredient: repo.addIngredientAlias(existing.id, wanted), created: false, updated: Object.keys(upd), product: d };
    }
    const fields = {
      name: String(d.name).toLowerCase(), category: d.category, pantry: !!d.pantry,
      kcal: d.kcal, protein: d.protein, carbs: d.carbs, sugar: d.sugar, fat: d.fat, sat_fat: d.sat_fat, fiber: d.fiber, salt: d.salt,
      unit_weight_g: d.unit_weight_g, package_grams: d.package_grams, package_label: d.package_label,
      image_url: d.image_url, shop_url: d.shop_url, nutrition_source: d.nutrition_source, off_code: d.off_code || null,
    };
    if (d.price_cents != null) {
      // Een winkelprijs geldt als zelf ingevoerd: Open Prices overschrijft hem niet
      Object.assign(fields, { price_cents: d.price_cents, price_source: 'handmatig', price_updated_at: new Date().toISOString().slice(0, 10),
        price_note: `Uit webwinkel jumbo.com${d.product_name ? ` (${d.product_name})` : ''}`.slice(0, 200), price_count: null });
    }
    const ing = repo.saveIngredient(fields);
    if (ing.kcal == null) autoEnrich([ing.id]);
    return { ingredient: repo.addIngredientAlias(ing.id, wanted), created: true, product: d };
  }));

  // ---- Open Food Facts ----
  api.get('/off/search', wrap((req) => searchOff(String(req.query.q || ''), { pageSize: 24 })));
  api.get('/off/product/:code', wrap((req) => productByBarcode(req.params.code)));
  api.post('/ingredients/:id/off', wrap((req) => {
    const ing = repo.getIngredient(Number(req.params.id));
    if (!ing) throw notFound();
    const { product, median, query } = req.body;
    if (product?.nutrition) return repo.saveIngredient(ingredientNutritionFields({ nutrition: product.nutrition, product }), ing.id);
    if (median?.nutrition) return repo.saveIngredient(ingredientNutritionFields({ nutrition: median.nutrition, count: median.count, query }), ing.id);
    throw Object.assign(new Error('Geen voedingswaarden om op te slaan'), { status: 400 });
  }));
  api.get('/off/queue', wrap(() => queueStatus()));
  api.post('/off/queue', wrap((req) => {
    const scope = req.body.scope || 'estimates';
    let list = repo.listIngredients().filter((i) => i.name !== 'water');
    if (Array.isArray(req.body.ids)) list = list.filter((i) => req.body.ids.includes(i.id));
    else if (scope === 'estimates') list = list.filter((i) => !String(i.nutrition_source || '').startsWith('Open Food Facts'));
    return enqueue(list.map((i) => i.id), { force: !!req.body.force });
  }));
  api.delete('/off/queue', wrap(() => { clearQueue(); return queueStatus(); }));

  // ---- Open Prices ----
  api.get('/ingredients/:id/prices', wrap(async (req) => {
    const ing = repo.getIngredient(Number(req.params.id));
    if (!ing) throw notFound();
    return priceForIngredient(ing);
  }));
  api.post('/ingredients/:id/prices', wrap(async (req) => {
    const ing = repo.getIngredient(Number(req.params.id));
    if (!ing) throw notFound();
    const result = await priceForIngredient(ing);
    if (!result.count) throw notFound('Geen Nederlandse prijzen gevonden in Open Prices');
    return repo.saveIngredient(ingredientPriceFields(result), ing.id);
  }));
  api.get('/prices/queue', wrap(() => priceQueueStatus()));
  api.post('/prices/queue', wrap((req) => {
    let list = repo.listIngredients().filter((i) => i.name !== 'water');
    if (Array.isArray(req.body.ids)) list = list.filter((i) => req.body.ids.includes(i.id));
    else list = list.filter((i) => i.price_source !== 'handmatig');
    return enqueuePrices(list.map((i) => i.id), { force: !!req.body.force });
  }));
  api.delete('/prices/queue', wrap(() => { clearPriceQueue(); return priceQueueStatus(); }));

  // ---- Dagboek (calorieën) en gewicht ----
  api.get('/people', wrap(() => ({ people: tracker.listPeople(), activity: tracker.ACTIVITY, meals: tracker.MEALS })));
  api.post('/people', wrap((req) => tracker.savePerson(req.body)));
  api.put('/people/:id', wrap((req) => tracker.savePerson(req.body, Number(req.params.id)) || Promise.reject(notFound())));
  api.delete('/people/:id', wrap((req) => tracker.deletePerson(Number(req.params.id))));
  api.get('/diary', wrap((req) => tracker.getDay(Number(req.query.persoon), req.query.datum || new Date().toISOString().slice(0, 10))));
  api.post('/diary', wrap(async (req) => {
    const id = tracker.addLogEntry(req.body);
    return { id, reaction: await buddyReaction(id) };
  }));
  api.post('/diary/preview', wrap((req) => tracker.previewItems(req.body)));
  api.put('/diary/:id', wrap(async (req) => {
    if (!tracker.updateLogEntry(Number(req.params.id), req.body)) throw notFound();
    return { ok: true, reaction: Array.isArray(req.body.items) ? await buddyReaction(Number(req.params.id)) : null };
  }));
  api.delete('/diary/:id', wrap((req) => tracker.deleteLogEntry(Number(req.params.id))));
  api.post('/diary/from-plan', wrap((req) => ({ added: tracker.logPlannedDay(Number(req.body.person_id), req.body.date, req.body.plan_entry_id) })));
  api.post('/diary/copy', wrap((req) => ({ copied: tracker.copyDay(Number(req.body.person_id), req.body.from, req.body.to) })));
  api.get('/diary/recent', wrap((req) => tracker.recentEntries(Number(req.query.persoon))));
  api.get('/diary/summary', wrap((req) => tracker.summary(Number(req.query.persoon), req.query.van, req.query.tot)));
  api.get('/diary/:id', wrap((req) => tracker.getLogEntry(Number(req.params.id)) || Promise.reject(notFound())));
  api.get('/foods', wrap((req) => {
    // Zoeken in recepten en ingrediënten om toe te voegen aan het dagboek
    const q = String(req.query.q || '').trim();
    if (q.length < 2) return { recipes: [], ingredients: [] };
    return {
      recipes: repo.listRecipes({ q }).slice(0, 8).map((r) => ({ id: r.id, title: r.title, kcal_per_serving: r.kcal_per_serving })),
      ingredients: repo.listIngredients(q).slice(0, 12).map((i) => ({ id: i.id, name: i.name, kcal: i.kcal, unit_weight_g: i.unit_weight_g, image_url: i.image_url })),
    };
  }));
  // ---- Maatje ----
  api.get('/buddy', wrap((req) => {
    const personId = Number(req.query.persoon);
    const now = reminders.localNow();
    const day = tracker.getDay(personId, req.query.datum || now.date);
    return buddy.buddyState(day, { streak: buddy.streakOf(personId, now.date), hour: now.hour, personId });
  }));
  api.put('/buddy', wrap((req) => {
    const personId = Number(req.body.person_id);
    if (!tracker.getPerson(personId)) throw notFound('Persoon niet gevonden');
    buddy.saveBuddy(personId, req.body);
    return buddy.buddyOf(tracker.getPerson(personId));
  }));

  // ---- Herinneringen ----
  api.get('/reminders', wrap((req) => {
    const personId = Number(req.query.persoon);
    if (!tracker.getPerson(personId)) throw notFound('Persoon niet gevonden');
    return {
      settings: reminders.getReminders(personId),
      push_public_key: reminders.vapidKeys().publicKey,
      push_devices: reminders.subscriptionCount(personId),
      home_assistant: !!haLink(),
      schedule_url: `${baseUrl(req)}/meldingen/${reminders.reminderToken()}/${personId}.json`,
    };
  }));
  api.put('/reminders', wrap((req) => reminders.saveReminders(Number(req.body.person_id), req.body)));
  api.post('/reminders/test', wrap((req) => reminders.testReminder(Number(req.body.person_id))));
  api.post('/push/subscribe', wrap((req) => {
    if (!tracker.getPerson(Number(req.body.person_id))) throw notFound('Persoon niet gevonden');
    reminders.saveSubscription(Number(req.body.person_id), req.body.subscription);
    return { ok: true };
  }));
  api.post('/push/unsubscribe', wrap((req) => { reminders.removeSubscription(req.body.endpoint); return { ok: true }; }));
  api.get('/weight', wrap((req) => tracker.weightHistory(Number(req.query.persoon), Number(req.query.dagen) || 90)));
  api.put('/weight', wrap((req) => tracker.logWeight(req.body)));
  api.delete('/weight/:id', wrap((req) => tracker.deleteWeight(Number(req.params.id))));
  api.get('/calendar', wrap((req) => ({ url: `${req.protocol}://${req.get('host')}/agenda/${calendarToken()}.ics` })));
  api.get('/homeassistant', wrap((req) => {
    const link = haLink();
    return { ...haConfig(baseUrl(req)), preview: todayOverview(baseUrl(req)), link: link ? { url: link.url, error: lastPushError() } : null };
  }));
  // Automatisch koppelen: adres + langlevend token van Home Assistant; de app maakt de sensoren en de kaart zelf
  api.post('/homeassistant/connect', wrap((req) => connectHomeAssistant(req.body, baseUrl(req))));
  api.post('/homeassistant/sync', wrap(async () => ({ ok: await pushStates() })));
  api.post('/homeassistant/disconnect', wrap(() => { disconnectHomeAssistant(); return { ok: true }; }));
  api.post('/homeassistant/new-link', wrap((req) => { haToken(true); return haConfig(baseUrl(req)); }));
  // Koppeling met Claude (MCP), per persoon
  const mcpInfo = (req, personId) => {
    const token = mcpToken(personId);
    return { person_id: personId, url: token ? `${baseUrl(req)}/mcp/${token}` : null };
  };
  // Een gewone gebruiker alleen voor zichzelf; een beheerder (of zonder accounts) voor iedereen
  const mcpPerson = (req, v) => (req.user && !req.user.is_admin ? req.user.id : Number(v) || tracker.listPeople()[0].id);
  api.get('/mcp', wrap((req) => mcpInfo(req, mcpPerson(req, req.query.persoon))));
  api.post('/mcp/new-link', wrap((req) => { const id = mcpPerson(req, req.body?.person_id); newMcpToken(id); return mcpInfo(req, id); }));
  api.post('/mcp/disconnect', wrap((req) => { const id = mcpPerson(req, req.body?.person_id); removeMcpToken(id); return mcpInfo(req, id); }));
  api.post('/calendar/new-link', wrap((req) => ({ url: `${req.protocol}://${req.get('host')}/agenda/${calendarToken(true)}.ics` })));

  // ---- Barcode scannen ----
  api.get('/scan/:ean', wrap((req) => lookupBarcode(req.params.ean)));
  api.post('/scan/apply', wrap((req) => {
    const ing = applyBarcode(req.body);
    // Prijs via de barcode opzoeken in Open Prices (op de achtergrond)
    if (getSetting('prices_auto', true) && process.env.OFF_DISABLED !== '1' && ing.price_source !== 'handmatig') enqueuePrices([ing.id]);
    return ing;
  }));

  // ---- Voorraad (v4.12) ----
  api.get('/stock', wrap(() => stock.listStock()));
  api.post('/stock', wrap((req) => {
    const b = req.body || {};
    if (b.ean) linkBarcode(b.ingredient_id, b.ean, { grams: b.grams });
    return stock.addStock({ ...b, source: b.source || (b.ean ? 'scan' : 'manual') });
  }));
  api.put('/stock/:id', wrap((req) => stock.updateItem(Number(req.params.id), req.body || {}) || { removed: true }));
  api.delete('/stock/:id', wrap((req) => ({ removed: stock.removeItem(Number(req.params.id)) })));
  // Afboeken: zonder gram gaat het hele oudste pak eraf (uitscannen)
  api.post('/stock/consume', wrap((req) => stock.consumeIngredient(Number(req.body.ingredient_id), req.body.grams)));
  api.get('/stock/barcode/:ean', wrap((req) => stock.barcodeInfo(req.params.ean) || { known: false }));
  api.post('/stock/meals', wrap((req) => stock.addMeal(req.body || {})));
  api.put('/stock/meals/:id', wrap((req) => stock.updateMeal(Number(req.params.id), req.body || {}) || { removed: true }));
  api.delete('/stock/meals/:id', wrap((req) => ({ removed: stock.removeMeal(Number(req.params.id)) })));
  api.post('/stock/meals/:id/eat', wrap((req) => stock.eatMeal(Number(req.params.id), req.body?.portions)));
  api.post('/stock/meals/:id/plan', wrap((req) => stock.planMeal(Number(req.params.id), req.body || {})));
  api.post('/stock/cook', wrap((req) => stock.cookRecipe(req.body || {})));
  api.delete('/stock/cook/:id', wrap((req) => stock.undoCook(Number(req.params.id))));
  api.get('/ingredients/:id/barcodes', wrap((req) => listBarcodes(Number(req.params.id))));
  api.post('/ingredients/:id/barcodes', wrap((req) => linkBarcode(Number(req.params.id), req.body.ean, req.body)));
  api.delete('/ingredients/:id/barcodes/:ean', wrap((req) => unlinkBarcode(Number(req.params.id), req.params.ean)));

  // ---- Planning ----
  // Met ?persoon: gegeten-markering, dagtotaal en ongeplande dagboekregels van die persoon
  api.get('/plan', wrap((req) => {
    const plan = tracker.addDiaryToPlan(repo.getPlan(week(req.query.week), 7), Number(req.query.persoon));
    const entries = plan.entries || (plan.days || []).flatMap((d) => d.entries || []);
    const cooked = stock.cookedPlanEntries(entries.map((e) => e.id));
    for (const e of entries) e.cooked_id = cooked.get(e.id) || null;
    return plan;
  }));
  api.post('/plan', wrap((req) => ({ id: repo.addPlanEntry(req.body) })));
  api.put('/plan/:id', wrap((req) => (repo.updatePlanEntry(Number(req.params.id), req.body) ? { ok: true } : Promise.reject(notFound()))));
  api.delete('/plan/:id', wrap((req) => repo.deletePlanEntry(Number(req.params.id))));
  api.post('/plan/:id/leftovers', wrap((req) => {
    // Restjes inplannen: zelfde recept, geen extra boodschappen of kosten
    const src = repo.getPlanEntry(Number(req.params.id));
    if (!src?.recipe_id) throw notFound('Maaltijd niet gevonden');
    return { id: repo.addPlanEntry({ date: req.body.date, meal: req.body.meal || 'lunch', recipe_id: src.recipe_id, servings: Number(req.body.servings) || 1, leftover_of: src.id, note: 'restjes' }) };
  }));
  // Vlees of vis bij een maaltijd (hoeveelheid per persoon)
  api.post('/plan/:id/extras', wrap((req) => repo.addPlanExtra(Number(req.params.id), req.body)));
  api.put('/plan/extras/:id', wrap((req) => repo.updatePlanExtra(Number(req.params.id), req.body) || Promise.reject(notFound())));
  api.delete('/plan/extras/:id', wrap((req) => repo.deletePlanExtra(Number(req.params.id))));
  api.post('/plan/copy-week', wrap((req) => ({ copied: repo.copyWeek(week(req.body.from), week(req.body.to)) })));
  api.post('/plan/clear-week', wrap((req) => repo.clearWeek(week(req.body.week))));

  // ---- Boodschappen ----
  api.get('/shopping', wrap((req) => {
    const list = repo.getShoppingList(week(req.query.week), 7);
    const inStock = stock.stockByIngredient();
    for (const item of list.items) item.in_stock_g = item.ingredient_id ? inStock.get(item.ingredient_id) || 0 : 0;
    return list;
  }));
  // Afvinken = in voorraad (v4.12). Zonder pakgewicht komt { needs_grams } terug en vraagt de app om het gewicht.
  api.put('/shopping/check', wrap((req) => stock.checkShoppingItem(week(req.body.week), req.body.key, req.body.checked, { grams: req.body.grams, best_before: req.body.best_before })));
  api.put('/shopping/have', wrap((req) => repo.setShoppingHave(week(req.body.week), req.body.key, req.body.have)));
  api.put('/shopping/days', wrap((req) => ({ dates: repo.setShoppingDays(week(req.body.week), req.body.dates ?? null) })));
  api.put('/shopping/package', wrap((req) => repo.setShoppingPackage(week(req.body.week), req.body.key, req.body.choice)));
  api.post('/shopping/checked-to-have', wrap((req) => repo.shoppingCheckedToHave(week(req.body.week))));
  api.post('/shopping/extras', wrap((req) => repo.addShoppingExtra(week(req.body.week), String(req.body.name || '').trim())));
  api.put('/shopping/extras/:id', wrap((req) => repo.updateShoppingExtra(Number(req.params.id), req.body.checked)));
  api.delete('/shopping/extras/:id', wrap((req) => repo.deleteShoppingExtra(Number(req.params.id))));

  // ---- Doorlopende boodschappenlijst (v4.19): niet meer per week, maar vanaf vandaag tot je volgende boodschappendag ----
  api.get('/shopping/lopend', wrap(() => {
    const list = repo.getRunningList();
    const inStock = stock.stockByIngredient();
    for (const item of list.items) item.in_stock_g = item.ingredient_id ? inStock.get(item.ingredient_id) || 0 : 0;
    return list;
  }));
  api.put('/shopping/lopend/check', wrap((req) => stock.checkRunningItem(String(req.body.key), !!req.body.checked, { grams: req.body.grams, best_before: req.body.best_before })));
  api.put('/shopping/lopend/have', wrap((req) => repo.setRunningState(String(req.body.key), 'have', !!req.body.have) || { ok: true }));
  api.put('/shopping/lopend/package', wrap((req) => repo.setRunningPackage(String(req.body.key), req.body.choice) || { ok: true }));
  api.put('/shopping/lopend/dag', wrap((req) => ({ weekday: repo.setShoppingWeekday(req.body.weekday) })));
  api.post('/shopping/lopend/klaar', wrap(() => repo.finishRunningShopping()));
  api.post('/shopping/lopend/extras', wrap((req) => repo.addRunningExtra(req.body)));

  // ---- Back-up ----
  api.get('/backup', (req, res) => {
    res.setHeader('Content-Disposition', `attachment; filename="maaltijden-backup-${new Date().toISOString().slice(0, 10)}.json"`);
    res.json(repo.exportAll());
  });
  api.post('/restore', wrap((req) => ({ restored: repo.importAll(req.body) })));

  // ---- Foto's ----
  api.post('/uploads', wrap((req) => {
    const types = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' };
    const ext = types[req.body.media_type];
    if (!ext) throw Object.assign(new Error('Alleen JPG, PNG, WebP of GIF'), { status: 400 });
    const buf = Buffer.from(String(req.body.data || ''), 'base64');
    if (!buf.length || buf.length > 10 * 1024 * 1024) throw Object.assign(new Error('Foto is leeg of groter dan 10 MB'), { status: 400 });
    const name = `${crypto.createHash('sha256').update(buf).digest('hex').slice(0, 24)}.${ext}`;
    fs.mkdirSync(uploadDir(), { recursive: true });
    fs.writeFileSync(path.join(uploadDir(), name), buf);
    return { url: `/uploads/${name}` };
  }));

  // ---- Claude ----
  api.get('/ai/status', wrap(() => ai.claudeStatus()));
  api.post('/ai/test', wrap(() => ai.testConnection()));
  api.post('/ai/import', wrap((req) => ai.importRecipe(req.body)));
  api.post('/ai/generate', wrap((req) => ai.generateRecipe(req.body)));
  api.post('/ai/label', wrap((req) => ai.readLabel(req.body)));
  api.post('/receipt/read', wrap(async (req) => repo.prepareReceipt(await ai.readReceipt(req.body || {}))));
  api.post('/receipt/apply', wrap((req) => repo.applyReceipt(req.body || {})));
  api.post('/ai/photo', wrap(async (req) => {
    const result = await ai.analyzeMealPhoto(req.body);
    if (!result.is_food) return { ...result, items: [], preview: null };
    const items = tracker.itemsFromPhoto(result);
    const preview = tracker.previewItems({ items, meal: req.body.meal, person_id: req.body.person_id });
    return { ...result, items, preview };
  }));
  api.post('/ai/week-menu', wrap(async (req) => {
    const start = week(req.body.week);
    const dates = Array.from({ length: 7 }, (_, i) => addDays(start, i));
    const plan = repo.getPlan(start, 7);
    const existing = plan.days.flatMap((d) => d.entries.map((e) => ({ date: e.date, meal: e.meal, title: e.recipe_title || e.title })));
    return ai.suggestWeekMenu({
      dates,
      meals: req.body.meals?.length ? req.body.meals : ['diner'],
      recipes: repo.listRecipes(),
      preferences: req.body.preferences || '',
      budgetCents: Number(req.body.budget_cents) || getSetting('weekly_budget_cents', null),
      servings: Number(req.body.servings) || getSetting('default_servings', 4),
      existing,
    });
  }));
  api.post('/ai/ask', async (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    const send = (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    try {
      const recipe = req.body.recipe_id ? repo.getRecipe(Number(req.body.recipe_id)) : null;
      await ai.askStream({ recipe, question: String(req.body.question || ''), history: req.body.history || [] }, (t) => send('text', t));
      send('done', {});
    } catch (err) {
      send('error', ai.friendlyError(err).message);
    }
    res.end();
  });

  app.use('/api', api);
  app.use('/api', (req, res) => res.status(404).json({ error: 'Onbekende API-route' }));
  // SPA: alle overige routes naar index.html
  app.get(/^(?!\/api).*/, (req, res) => res.sendFile(path.join(here, '..', 'public', 'index.html')));
  return app;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  openDatabase(undefined, { appVersion: APP_VERSION });
  const added = lastBuiltinSync();
  if (!added?.fresh && (added?.recipes || added?.ingredients)) console.log(`Nieuw in deze versie: ${added.recipes} recepten, ${added.ingredients} ingrediënten`);
  const port = Number(process.env.PORT) || 3000;
  const host = process.env.HOST || '0.0.0.0';
  initialOffSync();
  initialPriceSync();
  // Home Assistant: bij het starten en elke 5 minuten bijwerken (ook als de dag wisselt)
  schedulePush(5000);
  setInterval(() => schedulePush(0), 5 * 60 * 1000).unref();
  // Herinneringen van het maatje: elke minuut kijken of er een melding moet komen
  reminders.startReminders();
  createApp().listen(port, host, () => {
    console.log(`🍽️  Maaltijden-app draait op http://${host === '0.0.0.0' ? 'localhost' : host}:${port}`);
    if (!ai.claudeStatus().configured) console.log('ℹ️  Claude is nog niet ingesteld (ANTHROPIC_API_KEY of via Instellingen).');
  });
}
