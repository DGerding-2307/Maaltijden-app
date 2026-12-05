import { api, meta, askClaude } from '../api.js';
import {
  $, $$, esc, euro, num, qty, minutes, toast, modal, confirmDialog, miniMarkdown, todayISO, fmtDate, addDays,
  NUTRIENT_LABELS, REFERENCE_INTAKE, meatOffered, servingsForMeal, openExternal,
} from '../util.js';
import { recipeThumb } from './recipes.js';
import { linkIngredientDialog } from '../link-ingredient.js';
import { ingThumb } from '../ingredient-form.js';
import { meatOptions, defaultPortion } from '../meat.js';
import { buddySvg } from '../buddy.js';

// Wat het maatje zegt over één portie
const HEALTH_LINES = {
  super: 'Lekker én gezond: veel goeds in één bord! 🐾',
  goed: 'Een prima keuze! Met wat extra groente is het helemaal top 🥬',
  oke: 'Lekker! Doe er een salade bij voor wat extra vitamines 🥗',
  letop: 'Smullen! Dit is meer iets voor af en toe 💛',
};

/** Bronvermelding bij een meegeleverde foto (vrije licentie). */
function photoCredit(r) {
  let c;
  try { c = r.image_credit ? JSON.parse(r.image_credit) : null; } catch { c = null; }
  if (!c) return '';
  const license = c.license_url ? `<a href="${esc(c.license_url)}" target="_blank" rel="noopener">${esc(c.license)}</a>` : esc(c.license);
  return `<figcaption class="photo-credit">Voorbeeldfoto: <a href="${esc(c.page)}" target="_blank" rel="noopener">${esc(c.author)}</a>, ${license}</figcaption>`;
}

// Links in de beschrijving: meestal de video waar het recept uit komt
const URL_RE = /https?:\/\/[^\s<>"']+[^\s<>"'.,;:!?)\]]/gi;
const VIDEO_HOSTS = /(^|\.)(youtube\.com|youtu\.be|instagram\.com|tiktok\.com|vimeo\.com|facebook\.com|fb\.watch)$/i;
function hostOf(url) {
  try { return new URL(url).hostname.replace(/^www\.|^m\./, ''); } catch { return ''; }
}
export function recipeLinks(r) {
  const urls = [...String(r.description || '').matchAll(URL_RE)].map((m) => m[0]);
  if (r.source_url && VIDEO_HOSTS.test(hostOf(r.source_url))) urls.push(r.source_url);
  return [...new Set(urls)].filter(hostOf).map((url) => ({ url, host: hostOf(url), video: VIDEO_HOSTS.test(hostOf(url)) }));
}
const PLATFORMS = { 'youtube.com': 'YouTube', 'youtu.be': 'YouTube', 'instagram.com': 'Instagram', 'tiktok.com': 'TikTok', 'vimeo.com': 'Vimeo', 'facebook.com': 'Facebook', 'fb.watch': 'Facebook' };
function linkButtons(links) {
  if (!links.length) return '';
  return `<div class="recipe-links">${links.map((l) => {
    const name = PLATFORMS[l.host.split('.').slice(-2).join('.')] || PLATFORMS[l.host] || l.host;
    return `<button class="btn ${l.video ? 'btn-primary' : ''}" data-open-url="${esc(l.url)}">${l.video ? '▶ Bekijk video' : '🔗 Open link'} <small>${esc(name)}</small></button>`;
  }).join('')}</div>`;
}
/** Beschrijving met de links als korte, klikbare tekst in plaats van een lange URL. */
function descriptionHtml(text) {
  let out = '';
  let last = 0;
  for (const m of String(text).matchAll(URL_RE)) {
    out += esc(text.slice(last, m.index)) + `<a href="${esc(m[0])}" data-open-url="${esc(m[0])}" rel="noopener">${esc(hostOf(m[0]) || m[0])}</a>`;
    last = m.index + m[0].length;
  }
  return out + esc(text.slice(last));
}

// Meervoud van telbare eenheden: 1 stuk, 2 stuks; 1 teen, 3 tenen …
const PLURAL = { stuk: 'stuks', teen: 'tenen', blik: 'blikken', pak: 'pakken', zakje: 'zakjes', bos: 'bossen', plak: 'plakken', snufje: 'snufjes', scheut: 'scheutjes', portie: 'porties' };

/** Hoeveelheid zoals berekend door de server (al geschaald, met de regels tegen restjes). */
export function scaledLine(row) {
  if (row.unit === 'naar smaak' || row.quantity == null) return `${esc(row.unit === 'naar smaak' ? '' : row.unit)}`;
  // Hele verpakking bij een eenheid als el of stuk: toon de verpakking zelf
  if (row.packages && !['g', 'kg', 'ml', 'l'].includes(row.unit)) return `${row.packages}× ${esc(row.package_label)}`;
  const amount = row.scaled_quantity ?? row.quantity;
  const unit = amount > 1 && PLURAL[row.unit] ? PLURAL[row.unit] : row.unit;
  return `${qty(amount)} ${esc(unit)}`;
}

/** Fotootje van een recept dat als ingrediënt gebruikt wordt. */
function subThumb(sub) {
  const url = sub.image_thumb || sub.image_url;
  return url ? `<img class="ing-thumb" src="${esc(url)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : '<span class="noimg">📖</span>';
}

/** Labeltje als een regel tegen restjes de hoeveelheid heeft aangepast. */
export function ruleBadge(row) {
  if (row.packages) return '<span class="badge rule" title="Gebruikt de hele verpakking, zodat je niets overhoudt">📦 hele verpakking</span>';
  if (row.amount_rule_applied === 'round') return '<span class="badge rule" title="Afgerond op hele stuks">🔢 hele stuks</span>';
  if (row.min_quantity && row.scaled_quantity <= row.min_quantity) return `<span class="badge rule" title="Minimale hoeveelheid">⬇ min. ${qty(row.min_quantity)}</span>`;
  return '';
}

export async function render(root, params) {
  const m = await meta();
  const r = await api.get(`/recipes/${params.id}`);
  let persons = Number(params.personen) || r.servings;
  // s: het recept berekend voor het gekozen aantal personen (hele verpakkingen schalen niet lineair)
  let s = r;
  async function rescale() {
    s = persons === r.servings ? r : await api.get(`/recipes/${r.id}?personen=${persons}`);
    draw();
  }
  let nutritionMode = 'pp';
  const history = [];

  root.innerHTML = `<div class="view recipe-page"></div>`;
  const view = $('.view', root);

  function draw() {
    const factor = persons / r.servings;
    const n = nutritionMode === 'pp' ? s.nutrition_per_serving : s.nutrition_total;
    view.innerHTML = `
      <div class="recipe-c-hero">
        <div class="hero-img">${recipeThumb(r)}</div>
        <a class="round-btn back" href="#/recepten" aria-label="Terug naar recepten">‹</a>
        <div class="hero-buddy">${buddySvg({ mood: r.health?.mood || 'blij' })}</div>
      </div>
      ${photoCredit(r).replace('<figcaption', '<p').replace('</figcaption>', '</p>')}
      <div class="recipe-c-head">
        <h1>${esc(r.title)} <button class="fav-big ${r.favorite ? 'on' : ''}" data-fav aria-label="Favoriet">${r.favorite ? '★' : '☆'}</button></h1>
        ${r.description ? `<p class="lead">${descriptionHtml(r.description)}</p>` : ''}
        ${linkButtons(recipeLinks(r))}
      </div>
      ${r.health ? `<div class="recipe-say"><div class="bubble">${HEALTH_LINES[r.health.level]} <span class="score s-${esc(r.health.level)}">🐾 ${esc(r.health.label)} · ${r.health.score}</span></div></div>` : ''}
      <div class="stat-pills">
        <div><b>${num(s.nutrition_per_serving.kcal, 0)}</b><small>kcal p.p.</small></div>
        <div><b>${num(s.nutrition_per_serving.protein, 0)}g</b><small>eiwit</small></div>
        <div><b>${(r.prep_minutes || 0) + (r.cook_minutes || 0) || '–'}</b><small>minuten</small></div>
        <div><b>${euro(s.cost_per_serving_cents)}</b><small>p.p.</small></div>
      </div>
      <div class="recipe-actions">
        <a class="btn btn-primary" href="#/recept/${r.id}/koken?personen=${persons}">👩‍🍳 Kookmodus</a>
        <button class="btn" data-plan>📅 Inplannen</button>
        <a class="btn" href="#/recept/${r.id}/bewerken">✏️ Bewerken</a>
        <details class="menu">
          <summary class="btn btn-ghost" aria-label="Meer">⋯</summary>
          <div class="menu-items">
            <button data-dup>Dupliceren</button>
            <button data-print>Afdrukken</button>
            ${r.source_url ? `<a href="${esc(r.source_url)}" target="_blank" rel="noopener">Originele bron ↗</a>` : ''}
            <button data-delete class="danger">🗑️ Verwijderen</button>
          </div>
        </details>
      </div>
      <div class="row wrap" style="margin-bottom:1rem">
        <div class="recipe-tags">${[r.category, r.cuisine].filter(Boolean).map((t) => `<span class="tag small">${esc(t)}</span>`).join('')}${r.tags.map((t) => `<a class="tag" href="#/recepten?tag=${encodeURIComponent(t)}">${esc(t)}</a>`).join('')}</div>
        <div class="rating" aria-label="Waardering" style="margin:0 0 0 auto">
          ${[1, 2, 3, 4, 5].map((i) => `<button data-rate="${i}" class="${(r.rating || 0) >= i ? 'on' : ''}" aria-label="${i} sterren">★</button>`).join('')}
        </div>
      </div>

      <section class="card taste-card">
        <h2>Wat vind je ervan?</h2>
        <div class="taste-btns" role="group" aria-label="Lekker of niet lekker">
          <button class="taste-btn yes ${r.taste === 1 ? 'on' : ''}" data-taste="1" aria-pressed="${r.taste === 1}">😋 Lekker</button>
          <button class="taste-btn no ${r.taste === -1 ? 'on' : ''}" data-taste="-1" aria-pressed="${r.taste === -1}">🙅 Niet lekker</button>
        </div>
        <label class="notes-edit">Notities
          <textarea class="input" data-notes rows="3" placeholder="Bv. ‘minder zout’, ‘lekker met rijst’, ‘Michel vond het te pittig’">${esc(r.notes || '')}</textarea>
        </label>
        <div class="row notes-actions"><button class="btn btn-ghost" data-save-notes hidden>Notities opslaan</button><span class="muted small" data-notes-status></span></div>
      </section>

      <div class="recipe-columns">
        <section class="card ingredients-card">
          <div class="card-head">
            <h2>Ingrediënten</h2>
            <div class="portion-ctl" role="group" aria-label="Aantal personen">
              <button class="btn icon-btn" data-persons="-1" aria-label="Minder personen">−</button>
              <span class="persons"><strong>${persons}</strong> ${persons === 1 ? 'persoon' : 'personen'}</span>
              <button class="btn icon-btn" data-persons="1" aria-label="Meer personen">+</button>
            </div>
          </div>
          <div class="quick-persons">${[1, 2, 3, 4, 6, 8, 10].map((p) => `<button class="tag ${p === persons ? 'active' : ''}" data-setpersons="${p}">${p}</button>`).join('')}</div>
          ${persons !== r.servings ? `<p class="muted small">Origineel recept voor ${r.servings} personen – hoeveelheden ×${num(factor, 2)}.</p>` : ''}
          <ul class="ingredient-list ing-tiles">
            ${s.ingredients.map((row) => `
              <li class="${row.optional ? 'optional' : ''}">
                <label title="Afvinken wat je klaar hebt staan">
                  <input type="checkbox" aria-label="${esc(row.name)} klaar">
                  ${row.sub_recipe ? subThumb(row.sub_recipe) : row.ingredient?.image_url ? ingThumb(row.ingredient) : '<span class="noimg">🥕</span>'}
                  <span class="name">${row.sub_recipe ? `<a href="#/recept/${row.sub_recipe.id}" title="Recept openen">${esc(row.name)}</a> <span class="badge sub-badge">📖 recept</span>` : esc(row.name)}${row.note ? ` <span class="muted">– ${esc(row.note)}</span>` : ''}${row.optional ? ' <span class="badge">optioneel</span>' : ''}${ruleBadge(row)}
                  ${row.sub_lines?.length ? `<span class="sub-ings muted small">${row.sub_lines.map((l) => esc(l.name)).join(', ')}</span>` : ''}
                  ${!row.ingredient_id && !row.sub_recipe_id ? ` <button type="button" class="link-btn strong" data-link-row="${row.id}" title="Niet gekoppeld aan de ingrediëntendatabase: geen voedingswaarden en prijs">🔗 koppelen</button>` : ''}</span>
                  <span class="amount">${scaledLine(row)}</span>
                  <span class="line-cost muted">${row.cost_cents != null ? euro(row.cost_cents) : ''}</span>
                </label>
              </li>`).join('')}
          </ul>
          <div class="cost-box">
            <div><span class="muted">Prijs per persoon</span><strong>${euro(s.cost_per_serving_cents)}</strong></div>
            <div><span class="muted">Totaal voor ${persons}</span><strong>${euro(s.cost_total_cents)}</strong></div>
          </div>
          <p class="muted small">Naar verhouding van de verpakking. ${priceSummary()}${r.missing_price ? ` ${r.missing_price} ingrediënt(en) zonder prijs.` : ''}
            <a href="#/ingredienten">Prijzen beheren</a></p>
          <button class="btn btn-ghost full" data-add-shopping>🛒 Op boodschappenlijst (deze week)</button>
        </section>

        <section class="card nutrition-card">
          <div class="card-head">
            <h2>Voedingswaarden</h2>
            <div class="seg">
              <button class="${nutritionMode === 'pp' ? 'active' : ''}" data-nmode="pp">Per persoon</button>
              <button class="${nutritionMode === 'total' ? 'active' : ''}" data-nmode="total">Totaal (${persons})</button>
            </div>
          </div>
          <table class="nutrition">
            <thead><tr><th></th><th>Hoeveelheid</th>${nutritionMode === 'pp' ? '<th>% RI*</th>' : ''}</tr></thead>
            <tbody>
              ${Object.entries(NUTRIENT_LABELS).map(([k, [label, unit]]) => `
                <tr class="${label.startsWith(' ') ? 'sub' : ''}">
                  <td>${esc(label.trim())}</td>
                  <td>${num(n[k], k === 'kcal' ? 0 : 1)} ${unit}</td>
                  ${nutritionMode === 'pp' ? `<td><div class="ri-bar"><span style="width:${Math.min(100, (n[k] / REFERENCE_INTAKE[k]) * 100)}%"></span></div>${num((n[k] / REFERENCE_INTAKE[k]) * 100, 0)}%</td>` : ''}
                </tr>`).join('')}
            </tbody>
          </table>
          <p class="muted small">*Referentie-inname van een gemiddelde volwassene (2000 kcal). ${sourceSummary()}
            ${r.missing_nutrition ? `<br>⚠️ ${r.missing_nutrition} ingrediënt(en) konden niet worden meegeteld.` : ''}</p>
          ${macroBar(s.nutrition_per_serving)}
        </section>
      </div>

      <section class="card steps-card">
        <h2>Bereiding</h2>
        <ol class="steps">${r.steps.map((s) => `<li><p>${esc(s)}</p></li>`).join('')}</ol>
      </section>

      <section class="card chat-card">
        <h2>✨ Vraag Claude over dit recept</h2>
        <div class="chat-suggestions">
          ${['Kan ik dit vegetarisch maken?', 'Hoe lang kan ik dit bewaren?', 'Waarmee kan ik ingrediënten vervangen?', 'Welke groente past hierbij?', 'Kan dit gezonder?']
            .map((q) => `<button class="tag" data-q="${esc(q)}">${esc(q)}</button>`).join('')}
        </div>
        <div class="chat-log">${history.map((h) => `<div class="msg ${h.role}">${h.role === 'assistant' ? miniMarkdown(h.content) : esc(h.content)}</div>`).join('')}</div>
        <form class="row" data-chat>
          <input class="input grow" placeholder="${m.claude.configured ? 'Stel een vraag…' : 'Stel eerst je API-sleutel in bij Instellingen'}" ${m.claude.configured ? '' : 'disabled'} data-question>
          <button class="btn btn-ai" ${m.claude.configured ? '' : 'disabled'}>Vraag</button>
        </form>
      </section>`;
  }

  function priceSummary() {
    const linked = r.ingredients.filter((i) => i.ingredient && !i.ingredient.pantry);
    const op = linked.filter((i) => i.ingredient.price_source === 'open prices').length;
    const own = linked.filter((i) => i.ingredient.price_source === 'handmatig').length;
    const est = linked.length - op - own;
    const parts = [];
    if (op) parts.push(`${op} uit <a href="https://prices.openfoodfacts.org" target="_blank" rel="noopener">Open Prices</a>`);
    if (own) parts.push(`${own} zelf ingevuld`);
    if (est) parts.push(`${est} geschat`);
    return parts.length ? `Prijzen: ${parts.join(', ')}.` : '';
  }

  function sourceSummary() {
    const linked = r.ingredients.filter((i) => i.ingredient);
    const off = linked.filter((i) => String(i.ingredient.nutrition_source || '').startsWith('Open Food Facts')).length;
    const ai = linked.filter((i) => String(i.ingredient.nutrition_source || '').startsWith('Claude')).length;
    const other = linked.length - off - ai;
    const parts = [];
    if (off) parts.push(`${off} via <a href="https://nl.openfoodfacts.org" target="_blank" rel="noopener">Open Food Facts</a>`);
    if (other) parts.push(`${other} NEVO-gemiddelde`);
    if (ai) parts.push(`${ai} schatting van Claude`);
    return `Bronnen per ingrediënt: ${parts.join(', ') || '–'}.`;
  }

  function macroBar(n) {
    const p = n.protein * 4;
    const c = n.carbs * 4;
    const f = n.fat * 9;
    const t = p + c + f || 1;
    return `<div class="macro">
      <div class="macro-bar"><span class="m-p" style="width:${(p / t) * 100}%"></span><span class="m-c" style="width:${(c / t) * 100}%"></span><span class="m-f" style="width:${(f / t) * 100}%"></span></div>
      <div class="macro-legend"><span><i class="m-p"></i>Eiwit ${num((p / t) * 100, 0)}%</span><span><i class="m-c"></i>Koolhydraten ${num((c / t) * 100, 0)}%</span><span><i class="m-f"></i>Vet ${num((f / t) * 100, 0)}%</span></div>
    </div>`;
  }

  async function ask(question) {
    const log = $('.chat-log', view);
    history.push({ role: 'user', content: question });
    log.insertAdjacentHTML('beforeend', `<div class="msg user">${esc(question)}</div><div class="msg assistant typing"></div>`);
    const out = log.lastElementChild;
    let text = '';
    try {
      await askClaude({ recipe_id: r.id, question, history: history.slice(0, -1) }, (t) => {
        text += t;
        out.innerHTML = miniMarkdown(text);
        out.scrollIntoView({ block: 'nearest' });
      });
      history.push({ role: 'assistant', content: text });
    } catch (err) {
      out.innerHTML = `<p class="error">${esc(err.message)}</p>`;
      history.pop();
    }
    out.classList.remove('typing');
  }

  async function planDialog() {
    const [meats, sides] = await Promise.all([meatOptions(), api.get('/recipes').then((l) => l.filter((x) => x.is_side && x.id !== r.id))]);
    const hasMeat = r.ingredients.some((row) => row.ingredient?.category === 'Vlees, vis & vega');
    const md = modal(`
      <h2>📅 ${esc(r.title)} inplannen</h2>
      <form class="form" data-form>
        <label>Datum <input type="date" class="input" name="date" value="${todayISO()}" required></label>
        <div class="quick-dates">${Array.from({ length: 7 }, (_, i) => addDays(todayISO(), i)).map((d) => `<button type="button" class="tag" data-date="${d}">${fmtDate(d, { weekday: 'short', day: 'numeric' })}</button>`).join('')}</div>
        <label>Moment <select class="input" name="meal">${m.meals.map((x) => `<option ${x === (r.category === 'Ontbijt' ? 'ontbijt' : r.category === 'Lunch' ? 'lunch' : 'diner') ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></label>
        <label>Personen <input type="number" class="input narrow" min="1" name="servings" value="${persons}" data-plan-servings></label>
        <label data-meat-row>🥩 Vlees of vis erbij${hasMeat ? ' <span class="muted small">(optioneel)</span>' : ''}
          <select class="input" name="meat"><option value="">– niets extra –</option>
            ${sides.length ? `<optgroup label="Gerechten">${sides.map((x) => `<option value="r${x.id}">${esc(x.title)}</option>`).join('')}</optgroup>` : ''}
            <optgroup label="Vlees, vis & vega">${meats.map((i) => `<option value="${i.id}">${esc(i.name)}</option>`).join('')}</optgroup></select></label>
        <div class="row end"><button class="btn btn-primary">Inplannen</button></div>
      </form>`);
    const form = $('[data-form]', md.el);
    // Bij ontbijt en lunch geen vlees of vis erbij
    const meatRow = () => {
      const hide = !meatOffered(form.meal.value);
      $('[data-meat-row]', md.el).hidden = hide;
      if (hide) form.meat.value = '';
    };
    form.meal.addEventListener('change', meatRow);
    meatRow();
    // Ontbijt, lunch en tussendoor: standaard 1 persoon, tot je het aantal zelf aanpast
    let ownServings = false;
    const setServings = () => { if (!ownServings) form.servings.value = servingsForMeal(form.meal.value, persons); };
    form.servings.addEventListener('input', () => { ownServings = true; });
    form.meal.addEventListener('change', setServings);
    setServings();
    md.el.addEventListener('click', (e) => {
      const d = e.target.closest('[data-date]');
      if (d) form.date.value = d.dataset.date;
    });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const v = form.meat.value;
      const meat = meats.find((i) => i.id === Number(v));
      const extras = v.startsWith('r') ? [{ recipe_id: Number(v.slice(1)), quantity: 1 }] : meat ? [{ ingredient_id: meat.id, ...defaultPortion(meat) }] : [];
      await api.post('/plan', { date: form.date.value, meal: form.meal.value, recipe_id: r.id, servings: Number(form.servings.value), extras });
      toast(`Ingepland op ${fmtDate(form.date.value, { weekday: 'long', day: 'numeric', month: 'long' })}`, 'success');
      md.close();
    });
  }

  // Notities: opslaan bij verlaten van het veld of met de knop
  async function saveNotes() {
    const ta = $('[data-notes]', view);
    if (!ta || ta.value === (r.notes || '')) return;
    const prev = r.notes || '';
    r.notes = ta.value; // meteen, zodat een nieuwe weergave de tekst niet kwijtraakt
    try {
      await api.patch(`/recipes/${r.id}`, { notes: r.notes });
      const btn = $('[data-save-notes]', view);
      if (btn) btn.hidden = true;
      const status = $('[data-notes-status]', view);
      if (status) status.textContent = 'Opgeslagen ✓';
    } catch (err) {
      r.notes = prev;
      toast(`Notities niet opgeslagen: ${err.message}`, 'error');
    }
  }
  view.addEventListener('input', (e) => {
    if (!e.target.matches('[data-notes]')) return;
    $('[data-save-notes]', view).hidden = e.target.value === (r.notes || '');
    $('[data-notes-status]', view).textContent = '';
  });
  view.addEventListener('focusout', (e) => { if (e.target.matches('[data-notes]')) saveNotes(); });

  view.addEventListener('click', async (e) => {
    const t = e.target;
    const link = t.closest('[data-open-url]');
    if (link) { e.preventDefault(); return openExternal(link.dataset.openUrl); }
    try {
      if (t.closest('[data-persons]')) { persons = Math.max(1, persons + Number(t.closest('[data-persons]').dataset.persons)); return rescale(); }
      if (t.closest('[data-setpersons]')) { persons = Number(t.closest('[data-setpersons]').dataset.setpersons); return rescale(); }
      if (t.closest('[data-nmode]')) { nutritionMode = t.closest('[data-nmode]').dataset.nmode; return draw(); }
      if (t.closest('[data-fav]')) { r.favorite = !r.favorite; await api.patch(`/recipes/${r.id}`, { favorite: r.favorite }); return draw(); }
      if (t.closest('[data-taste]')) {
        const v = Number(t.closest('[data-taste]').dataset.taste);
        r.taste = r.taste === v ? null : v;
        await api.patch(`/recipes/${r.id}`, { taste: r.taste });
        if (r.taste) toast(r.taste === 1 ? 'Opgeslagen als lekker 😋' : 'Opgeslagen als niet lekker', 'success');
        return draw();
      }
      if (t.closest('[data-save-notes]')) return saveNotes();
      if (t.closest('[data-rate]')) {
        const v = Number(t.closest('[data-rate]').dataset.rate);
        r.rating = r.rating === v ? null : v;
        await api.patch(`/recipes/${r.id}`, { rating: r.rating });
        return draw();
      }
      const linkBtn = t.closest('[data-link-row]');
      if (linkBtn) {
        e.preventDefault(); // knop staat in een label: niet het vinkje omzetten
        const row = r.ingredients.find((x) => x.id === Number(linkBtn.dataset.linkRow));
        const ing = await linkIngredientDialog(row.name, row.ingredient_id);
        if (!ing?.id) return;
        Object.assign(r, await api.put(`/recipes/${r.id}/ingredients/${row.id}/link`, { ingredient_id: ing.id }));
        toast(`‘${row.name}’ gekoppeld aan ${ing.name}`, 'success');
        return rescale();
      }
      if (t.closest('[data-plan]')) return planDialog();
      if (t.closest('[data-q]')) return ask(t.closest('[data-q]').dataset.q);
      if (t.closest('[data-print]')) return window.print();
      if (t.closest('[data-dup]')) {
        const copy = await api.post(`/recipes/${r.id}/duplicate`);
        location.hash = `#/recept/${copy.id}/bewerken`;
        return;
      }
      if (t.closest('[data-add-shopping]')) {
        // Plan het recept vandaag in zonder moment, zodat het op de boodschappenlijst van deze week komt.
        await api.post('/plan', { date: todayISO(), meal: 'extra', recipe_id: r.id, servings: persons });
        toast('Toegevoegd aan de boodschappenlijst van deze week', 'success');
        return;
      }
      if (t.closest('[data-delete]')) {
        if (!(await confirmDialog(`“${r.title}” verwijderen? Het verdwijnt ook uit de planning.`))) return;
        await api.del(`/recipes/${r.id}`);
        toast('Recept verwijderd');
        location.hash = '#/recepten';
      }
    } catch (err) {
      toast(err.message, 'error');
    }
  });
  view.addEventListener('submit', (e) => {
    if (!e.target.matches('[data-chat]')) return;
    e.preventDefault();
    const input = $('[data-question]', view);
    const q = input.value.trim();
    if (!q) return;
    input.value = '';
    ask(q);
  });
  view.addEventListener('change', (e) => {
    if (e.target.matches('.ingredient-list input')) e.target.closest('li').classList.toggle('done', e.target.checked);
  });

  await rescale();
}
