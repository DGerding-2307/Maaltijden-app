import { api, meta, liveSync } from '../api.js';
import { debounce, $, $$, esc, euro, CAT_EMOJI, rememberedSet, num, qty, parseISO, toast, confirmDialog, modal } from '../util.js';
import { say } from '../say.js';
import { chooseReceipt } from '../receipt.js';

const closedCats = rememberedSet('shopClosedCats');
const COUNT_UNITS = ['stuk', 'teen', 'blik', 'pak', 'zakje', 'bos', 'plak'];

function amount(item) {
  if (COUNT_UNITS.includes(item.unit) && item.quantity > 0) {
    const label = item.quantity === 1 || item.unit !== 'stuk' ? item.unit : 'stuks';
    return `${qty(item.quantity)} ${esc(label)}${item.grams > 0 ? ` (${num(item.grams, 0)} g)` : ''}`;
  }
  if (item.grams > 0 && item.ingredient_id) {
    const isLiquid = ['ml', 'l', 'el', 'tl'].includes(item.unit);
    const v = isLiquid ? item.grams / (item.density || 1) : item.grams;
    if (v >= 1000) return `${num(v / 1000, 2)} ${isLiquid ? 'l' : 'kg'}`;
    return `${num(v, 0)} ${isLiquid ? 'ml' : 'g'}`;
  }
  return `${qty(item.quantity)} ${esc(item.unit)}`;
}

/** Wat er al in huis is: in stuks als het item per stuk gaat (eieren), anders in gram. */
function inStock(item) {
  if (item.unit === 'stuk' && item.quantity > 0 && item.grams > 0) {
    const n = Math.round((item.in_stock_g / (item.grams / item.quantity)) * 10) / 10;
    return `${num(n, 1)} ${n === 1 ? 'stuk' : 'stuks'}`;
  }
  return `${num(item.in_stock_g, 0)} g`;
}

/** Naar het ingrediënt, en na opslaan of sluiten terug naar deze boodschappenlijst. */
const ingLink = (id) => `#/ingredienten?id=${id}&terug=${encodeURIComponent('/boodschappen')}`;

const WEEKDAYS = ['maandag', 'dinsdag', 'woensdag', 'donderdag', 'vrijdag', 'zaterdag', 'zondag'];
const longDate = (iso) => parseISO(iso).toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long' });

/** Wanneer je een boodschap gebruikt: vandaag, morgen of ‘wo 9 dec’. */
function useDate(iso, today) {
  const diff = Math.round((parseISO(iso) - parseISO(today)) / 86400000);
  if (diff === 0) return 'vandaag';
  if (diff === 1) return 'morgen';
  return parseISO(iso).toLocaleDateString('nl-NL', { weekday: 'short', day: 'numeric', month: 'short' });
}

/** Tot wanneer moet het goed blijven? De laatste dag dat je het gebruikt (let op de THT in de winkel). */
function useDates(item, today) {
  const dates = item.dates || [];
  if (!dates.length) return '';
  const last = dates.at(-1);
  const title = `Moet goed zijn tot en met ${longDate(last)}. Gebruikt op: ${dates.map((d) => longDate(d)).join(', ')}`;
  return `<span class="when" title="${esc(title)}">⏳ goed t/m ${esc(useDate(last, today))}</span>`;
}

/** Korte uitleg over welke dagen er op de lijst staan. */
function periodText(data) {
  if (data.weekday == null) return 'Alles wat vanaf vandaag gepland staat';
  return `Tot en met ${longDate(data.end)} · boodschappen op ${WEEKDAYS[data.weekday]}`;
}

/** Zelf kiezen: één doorlopende lijst, of alleen tot je volgende boodschappendag. */
function periodPicker(data) {
  return `<div class="shop-days no-print">
    <label class="sec-k" for="shop-period">Op de lijst</label>
    <select class="input" id="shop-period" data-weekday>
      <option value="" ${data.weekday == null ? 'selected' : ''}>Alles wat gepland staat</option>
      ${WEEKDAYS.map((d, i) => `<option value="${i}" ${data.weekday === i ? 'selected' : ''}>Tot mijn boodschappendag: ${d}</option>`).join('')}
    </select>
  </div>`;
}

/** Bij meerdere verpakkingen: de app kiest de goedkoopste, of je kiest er zelf een voor deze week. */
function packagePicker(item) {
  if ((item.package_options || []).length < 2) return '';
  const option = (o) => `<option value="${esc(o.key)}" ${item.package_choice === o.key ? 'selected' : ''}>${esc(o.label)}${o.price_cents != null ? ` · ${euro(o.price_cents)}` : ''}</option>`;
  return `<select class="pack-pick no-print" data-pack="${esc(item.key)}" aria-label="Verpakking van ${esc(item.name)}">
    <option value="" ${item.package_choice ? '' : 'selected'}>Goedkoopste</option>
    ${item.package_options.map(option).join('')}
  </select>`;
}

/** Het papieren lijstje: alleen naam, hoeveelheid en prijs van wat je nog moet halen, in winkelvolgorde. */
function printList(items, extras) {
  return `<div class="print-list"><h1>Boodschappen</h1><table>
    ${items.map((i) => `<tr><td>${esc(i.name)}</td><td>${i.package_text ? esc(i.package_text.replace(/^1× (?!.*×)/, '')) : amount(i)}</td><td>${i.cost_cents != null ? euro(i.cost_cents) : ''}</td></tr>`).join('')}
    ${extras.map((x) => `<tr><td>${esc(x.name)}</td><td></td><td></td></tr>`).join('')}
  </table></div>`;
}

export async function render(root, params) {
  let showPantry = localStorage.getItem('showPantry') === '1';
  let data;
  let cat = ''; // gekozen afdeling

  root.innerHTML = '<div class="view shopping shop-c"></div>';
  const view = $('.view', root);

  async function load() {
    [data] = await Promise.all([api.get('/shopping/lopend'), meta(true)]);
    draw();
  }

  function draw() {
    const inHouse = data.items.filter((i) => i.have && (showPantry || !i.pantry));
    const items = data.items.filter((i) => (showPantry || !i.pantry) && !i.have);
    const pantryCount = data.items.filter((i) => i.pantry).length;
    const groups = new Map();
    for (const item of items) {
      if (!groups.has(item.category)) groups.set(item.category, []);
      groups.get(item.category).push(item);
    }
    const open = items.filter((i) => !i.checked);
    const openCost = open.reduce((s, i) => s + (i.cost_cents || 0), 0);
    const doneCount = data.items.filter((i) => i.checked && !i.have).length + data.extras.filter((x) => x.checked).length;
    const shown = cat ? [...groups.entries()].filter(([c]) => c === cat) : [...groups.entries()];
    const total = items.length;
    const partly = data.weekday != null;
    const line = !data.items.length && !data.extras.length ? { mood: 'rust', text: partly ? 'Tot je volgende boodschappendag hoef je niets te halen. Kies hieronder ‘Alles wat gepland staat’ om verder vooruit te kijken 🐾' : 'Nog niets op de lijst. Plan eerst wat maaltijden, dan zet ik alles voor je klaar 🐾' }
      : !open.length ? { mood: 'blij', text: 'Alles in je mandje! Goed gedaan 🎉 Tik op ‘Klaar met boodschappen’ als je thuis bent.' }
        : open.length < total ? { mood: 'trots', text: `Nog ${open.length} ${open.length === 1 ? 'dingetje' : 'dingetjes'}! Samen zijn we zo klaar 🛒` }
          : { mood: 'hongerig', text: `${open.length} dingen op je lijstje, samen ± ${euro(openCost)}. Zullen we gaan? 🛒` };
    view.innerHTML = `
      ${say(line)}
      <div class="head-row">
        <div><h1 class="page-title">Boodschappen</h1>
          <p class="page-sub">${esc(periodText(data))} · ${data.meals} ${data.meals === 1 ? 'maaltijd' : 'maaltijden'} · ${euro(data.total_cents)}</p></div>
        <div class="actions no-print">
          <button class="btn" data-receipt>🧾 Bonnetje</button>
          <button class="btn" data-copy>📋 Kopieer</button>
          <button class="btn btn-ghost" data-print aria-label="Afdrukken">🖨️</button>
        </div>
      </div>
      ${periodPicker(data)}
      <div class="filter-chips no-print">
        <button class="tag ${cat ? '' : 'active'}" data-cat="">Alles · ${total}</button>
        ${[...groups.entries()].map(([c, list]) => `<button class="tag ${c === cat ? 'active' : ''}" data-cat="${esc(c)}" title="${esc(c)}">${CAT_EMOJI[c] || '🛒'} ${list.length}</button>`).join('')}
        <label class="tag ${showPantry ? 'active' : ''}" title="Voorraadkast tonen: zout, olie, kruiden…"><input type="checkbox" data-pantry ${showPantry ? 'checked' : ''} hidden> 🧂 Voorraad (${pantryCount})</label>
      </div>

      ${!data.items.length && !data.extras.length && !partly ? `<div class="empty"><a class="btn btn-primary" href="#/planner">Naar de planner</a></div>` : ''}

      ${shown.length > 1 ? `<div class="row end no-print"><button class="btn btn-ghost small" data-toggle-cats>${shown.every(([c]) => !closedCats.has(c)) ? 'Alles inklappen' : 'Alles uitklappen'}</button></div>` : ''}
      ${shown.map(([c, list]) => {
        const done = list.filter((i) => i.checked).length;
        return `
        <details class="shop-group shop-cat ${done === list.length ? 'all-done' : ''}" data-shop-cat="${esc(c)}" ${closedCats.has(c) ? '' : 'open'}>
          <summary class="sec-k"><span>${CAT_EMOJI[c] || '🛒'} ${esc(c)}</span><span class="shop-cat-count">${done ? `${done}/` : ''}${list.length}${done === list.length ? ' ✓' : ''}</span></summary>
          <div class="shop-tiles">
            ${list.map((i) => `
              <label class="shop-tile ${i.checked ? 'done' : ''} ${i.pantry ? 'pantry' : ''}">
                <input type="checkbox" data-key="${esc(i.key)}" ${i.checked ? 'checked' : ''} aria-label="${esc(i.name)} in je mandje">
                <span class="ph">${i.image_url ? `<img src="${esc(i.image_url)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : CAT_EMOJI[c] || '🛒'}</span>
                ${i.cost_cents != null ? `<span class="pr">${euro(i.cost_cents)}</span>` : ''}
                <span class="ck" aria-hidden="true">✓</span>
                <span class="nm">${esc(i.name)}</span>
                ${useDates(i, data.today)}
                <span class="am">${amount(i)}${i.package_text ? ` · ${esc(i.package_text)}` : ''}${i.leftover_grams > 0 ? ` · ${num(i.leftover_grams, 0)} g over` : ''}${i.in_stock_g > 0 ? ` · <span class="in-stock">🥫 ${inStock(i)} in huis</span>` : ''}</span>
                ${packagePicker(i)}
                <span class="for" title="${esc(i.recipes.join(', '))}">voor ${esc(i.recipes.slice(0, 2).join(', '))}${i.recipes.length > 2 ? ` +${i.recipes.length - 2}` : ''}</span>
                ${i.ingredient_id ? `<a class="mini no-print ing-btn" href="${ingLink(i.ingredient_id)}" title="Ingrediënt aanpassen" aria-label="${esc(i.name)}: ingrediënt aanpassen">✏️</a>` : ''}
                ${i.extra_ids?.length && !i.checked ? `<button type="button" class="mini danger no-print" data-drop-extra="${i.extra_ids.join(',')}" title="Eigen boodschap weghalen" aria-label="${esc(i.name)}: eigen boodschap weghalen">✕</button>` : ''}
                <button type="button" class="mini no-print have-btn" data-have="${esc(i.key)}" title="Heb ik al in huis – niet kopen" aria-label="${esc(i.name)} al in huis">🏠</button>
              </label>`).join('')}
          </div>
        </details>`;
      }).join('')}

      ${doneCount ? `<div class="done-bar no-print">
        <span>✔ ${doneCount} afgevinkt</span>
        <button class="btn btn-primary" data-done-to-have>✔ Klaar met boodschappen</button>
      </div>` : ''}

      ${inHouse.length ? `<details class="shop-group in-house no-print">
        <summary><h2>🏠 Al in huis (${inHouse.length})</h2></summary>
        <ul class="shop-list">${inHouse.map((i) => `<li>
          <span class="shop-name"><strong>${esc(i.name)}</strong> <span class="muted">${amount(i)}</span> ${useDates(i, data.today)}</span>
          ${i.ingredient_id ? `<a class="mini" href="${ingLink(i.ingredient_id)}" aria-label="${esc(i.name)}: ingrediënt aanpassen">✏️</a>` : ''}
          ${i.ingredient_id ? `<button class="mini" data-always="${i.ingredient_id}" title="Nooit meer op de lijst zetten (voorraadkast)">altijd in huis</button>` : ''}
          <button class="mini" data-unhave="${esc(i.key)}">toch kopen</button></li>`).join('')}</ul>
      </details>` : ''}

      <section class="shop-group">
        <h2>Extra boodschappen</h2>
        <ul class="shop-list">
          ${data.extras.map((x) => `<li class="${x.checked ? 'done' : ''}"><label><input type="checkbox" data-extra="${x.id}" ${x.checked ? 'checked' : ''}><span class="shop-name">${esc(x.name)}</span></label>
            <button class="mini danger no-print" data-del-extra="${x.id}" aria-label="Verwijderen">✕</button></li>`).join('')}
        </ul>
        <form class="row no-print" data-add-extra>
          <input class="input extra-count" type="number" name="count" min="1" max="99" value="1" aria-label="Aantal">
          <input class="input grow" placeholder="Bijv. melk, koffie, wc-papier…" name="name" autocomplete="off" aria-label="Wat wil je toevoegen?">
          <button class="btn">Toevoegen</button>
        </form>
        <div class="dep-found no-print" data-extra-hits></div>
        <p class="muted small no-print">Kies je een ingrediënt, dan komt het in de goede afdeling te staan, met prijs, en gaat het bij afvinken naar je voorraad.</p>
      </section>
      ${printList(shown.flatMap(([, list]) => list).filter((i) => !i.checked), cat ? [] : data.extras.filter((x) => !x.checked))}`;
  }

  view.addEventListener('change', async (e) => {
    const t = e.target;
    try {
      if (t.matches('[data-key]')) {
        const item = data.items.find((i) => i.key === t.dataset.key);
        item.checked = t.checked;
        let res = await api.put('/shopping/lopend/check', { key: item.key, checked: t.checked });
        // Afvinken = in voorraad: zonder bekend pakgewicht vragen we hoeveel gram het is
        if (res?.needs_grams) {
          const grams = await askGrams(item);
          if (!grams) { item.checked = false; t.checked = false; draw(); return; }
          res = await api.put('/shopping/lopend/check', { key: item.key, checked: true, grams: grams.grams, best_before: grams.best_before });
        }
        if (res?.stock_added?.length) toast(`${item.name} staat in de voorraad`, 'success');
        await load();
      } else if (t.matches('[data-pack]')) {
        await api.put('/shopping/lopend/package', { key: t.dataset.pack, choice: t.value });
        await load();
      } else if (t.matches('[data-weekday]')) {
        await api.put('/shopping/lopend/dag', { weekday: t.value === '' ? null : Number(t.value) });
        cat = '';
        await load();
      } else if (t.matches('[data-extra]')) {
        await api.put(`/shopping/extras/${t.dataset.extra}`, { checked: t.checked });
        await load();
      } else if (t.matches('[data-pantry]')) {
        showPantry = t.checked;
        try { localStorage.setItem('showPantry', showPantry ? '1' : '0'); } catch { /* opslag niet beschikbaar */ }
        draw();
      }
    } catch (err) { toast(err.message, 'error'); }
  });
  view.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = e.target.elements.name.value.trim();
    if (name) await addExtra({ name });
  });

  // Eigen boodschap: een ingrediënt (uit de suggesties of precies dezelfde naam) of vrije tekst
  async function addExtra(what) {
    try {
      const count = Number($('[data-add-extra]', view).elements.count.value) || 1;
      const r = await api.post('/shopping/lopend/extras', { ...what, count });
      toast(r.ingredient_id ? `${r.name} staat bij ${r.category}` : `${r.name} staat bij de extra boodschappen`, 'success');
      ingredients = null;
      await load();
    } catch (err) { toast(err.message, 'error'); }
  }
  let ingredients = null;
  const showHits = debounce(async () => {
    const field = $('[data-add-extra] [name=name]', view);
    const q = field.value.trim().toLowerCase();
    ingredients ??= await api.get('/ingredients').catch(() => []);
    // Eerst namen die met de tekst beginnen
    const starts = (i) => (i.name.toLowerCase().startsWith(q) ? 0 : 1);
    const hits = q.length < 2 ? [] : ingredients.filter((i) => `${i.name},${i.aliases || ''}`.toLowerCase().includes(q))
      .sort((a, b) => starts(a) - starts(b) || a.name.length - b.name.length).slice(0, 6);
    const box = $('[data-extra-hits]', view);
    if (box) box.innerHTML = hits.map((i) => `<button type="button" class="dep-hit" data-hit="${i.id}"><span>${CAT_EMOJI[i.category] || '🛒'} ${esc(i.name)}</span><span class="muted small">${esc(i.package_label || '')}${i.price_cents ? ` · ${euro(i.price_cents)}` : ''}</span></button>`).join('');
  }, 150);
  view.addEventListener('input', (e) => { if (e.target.matches('[data-add-extra] [name=name]')) showHits(); });
  // Afdeling in- of uitgeklapt: onthouden (toggle bubbelt niet, dus luisteren in de capture-fase)
  view.addEventListener('toggle', (e) => {
    const d = e.target;
    if (!d.matches?.('details.shop-cat')) return;
    closedCats.toggle(d.dataset.shopCat, !d.open);
    const btn = $('[data-toggle-cats]', view);
    if (btn) btn.textContent = $$('details.shop-cat', view).every((x) => x.open) ? 'Alles inklappen' : 'Alles uitklappen';
  }, true);
  view.addEventListener('click', async (e) => {
    const chip = e.target.closest('[data-cat]');
    if (chip) { cat = chip.dataset.cat; return draw(); }
    if (e.target.closest('[data-done-to-have]')) {
      const items = data.items.filter((i) => i.checked && !i.have).length;
      const extras = data.extras.filter((x) => x.checked).length;
      const total = items + extras;
      if (!(await confirmDialog(`${total} afgevinkte ${total === 1 ? 'boodschap' : 'boodschappen'} van de lijst halen? Ze zijn gekocht en komen niet terug.`, 'Klaar'))) return;
      await api.post('/shopping/lopend/klaar', {});
      toast('Boodschappen gedaan! De lijst is weer bij.', 'success');
      return load();
    }
    const have = e.target.closest('[data-have], [data-unhave]');
    if (have) {
      const key = have.dataset.have || have.dataset.unhave;
      await api.put('/shopping/lopend/have', { key, have: !!have.dataset.have });
      return load();
    }
    const always = e.target.closest('[data-always]');
    if (always) {
      await api.put(`/ingredients/${always.dataset.always}`, { pantry: true });
      toast('Staat voortaan bij de voorraadkast', 'success');
      return load();
    }
    if (e.target.closest('[data-del-extra]')) {
      await api.del(`/shopping/extras/${e.target.closest('[data-del-extra]').dataset.delExtra}`);
      load();
    }
    const drop = e.target.closest('[data-drop-extra]');
    if (drop) {
      e.preventDefault(); // de knop staat in het label van het vinkje
      await Promise.all(drop.dataset.dropExtra.split(',').map((id) => api.del(`/shopping/extras/${id}`)));
      return load();
    }
    const hit = e.target.closest('[data-hit]');
    if (hit) return addExtra({ ingredient_id: Number(hit.dataset.hit) });
    if (e.target.closest('[data-receipt]')) return chooseReceipt(load);
    if (e.target.closest('[data-print]')) window.print();
    if (e.target.closest('[data-toggle-cats]')) {
      const all = $$('details.shop-cat', view);
      const openAll = all.some((d) => !d.open);
      closedCats.replace(openAll ? [] : all.map((d) => d.dataset.shopCat));
      return draw();
    }
    if (e.target.closest('[data-copy]')) {
      const lines = [data.weekday == null ? 'Boodschappen' : `Boodschappen t/m ${longDate(data.end)}`];
      const items = data.items.filter((i) => !i.checked && !i.have && (showPantry || !i.pantry));
      let cat = '';
      for (const i of items) {
        if (i.category !== cat) { cat = i.category; lines.push('', `*${cat}*`); }
        const when = (i.dates || []).length ? ` · goed t/m ${useDate(i.dates.at(-1), data.today)}` : '';
        lines.push(`- ${i.name} (${amount(i)}${i.package_text ? `, ${i.package_text}` : ''})${when}`);
      }
      const extras = data.extras.filter((x) => !x.checked);
      if (extras.length) lines.push('', '*Extra*', ...extras.map((x) => `- ${x.name}`));
      try {
        await navigator.clipboard.writeText(lines.join('\n'));
        toast('Lijst gekopieerd – plak hem in WhatsApp of je notities', 'success');
      } catch {
        toast('Kopiëren lukte niet in deze browser', 'error');
      }
    }
  });

  await load();
  return liveSync(load);
}

/** Hoeveel gram heb je gekocht? (voor de voorraad, als het pakgewicht onbekend is) */
function askGrams(item) {
  return new Promise((resolve) => {
    let done = false;
    const md = modal(`<div class="sheet"><h2>${esc(item.name)} in voorraad</h2>
      <p class="muted">Hoeveel gram heb je gekocht?</p>
      <form class="form" data-f>
        <div class="grid-2">
          <label>Gewicht (g) <input class="input" type="number" step="any" min="1" inputmode="decimal" name="grams" value="${item.grams > 0 ? Math.round(item.grams) : ''}" required></label>
          <label>THT (optioneel) <input class="input" type="date" name="best_before"></label>
        </div>
        <button class="btn btn-primary cta">In voorraad</button>
      </form></div>`, { onClose: () => !done && resolve(null) });
    $('[data-f]', md.el).addEventListener('submit', (e) => {
      e.preventDefault();
      done = true;
      md.close();
      resolve({ grams: Number(e.target.grams.value), best_before: e.target.best_before.value || null });
    });
  });
}
