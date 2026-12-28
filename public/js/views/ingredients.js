import { api, meta } from '../api.js';
import { scanBarcode } from '../scanner.js';
import { scanProduct } from '../scan-flow.js';
import { mediaFields, bindMediaFields, applyShopSource, ingThumb } from '../ingredient-form.js';
import { $, esc, euro, num, toast, modal, confirmDialog, debounce, NUTRIENT_LABELS, CAT_EMOJI, rememberedSet } from '../util.js';

const openCats = rememberedSet('ingOpenCats');

const SOURCE_LABEL = { 'open prices': '🏷️ Open Prices', jumbo: '📦 eerder opgehaald', handmatig: '✍️ handmatig', schatting: '≈ schatting' };

export function nutritionBadge(i) {
  const src = String(i.nutrition_source || '');
  if (src.startsWith('Open Food Facts')) return `<span class="src src-off" title="${esc(src)}">🥫 OFF</span>`;
  if (src.startsWith('Claude')) return `<span class="src src-ai" title="${esc(src)}">✨ schatting</span>`;
  if (src.startsWith('Jumbo')) return `<span class="src" title="${esc(src)}">🏷️ Jumbo</span>`;
  if (src.startsWith('Webwinkel')) return `<span class="src" title="${esc(src)}">🛒 winkel</span>`;
  if (src.startsWith('NEVO')) return `<span class="src" title="${esc(src)}">NEVO</span>`;
  return `<span class="src" title="${esc(src)}">${esc(src || '–')}</span>`;
}

export function nutriscore(grade) {
  return grade ? `<span class="nutriscore ns-${esc(grade)}" title="Nutri-Score ${esc(grade.toUpperCase())}">${esc(grade.toUpperCase())}</span>` : '';
}

export async function render(root, params = {}) {
  const m = await meta(true);
  let all = await api.get('/ingredients');
  let q = '';
  let cat = '';

  root.innerHTML = `<div class="view ingredients">
    <div class="page-head">
      <h1>Ingrediënten & prijzen</h1>
      <div class="actions">
        <button class="btn btn-primary" data-scan-new>📷 Product scannen</button>
        <button class="btn" data-new>+ Nieuw ingrediënt</button>
        <button class="btn" data-check title="Zoek ingrediënten in de verkeerde afdeling en dubbele ingrediënten">🔍 Controleren</button>
        <button class="btn" data-off-all title="Vul voedingswaarden aan met Open Food Facts (op de achtergrond)">🥫 Voedingswaarden via Open Food Facts</button>
        <button class="btn" data-prices-all title="Haal Nederlandse winkelprijzen op uit Open Prices (op de achtergrond); handmatige prijzen blijven staan">🏷️ Prijzen via Open Prices</button>
      </div>
    </div>
    <div data-off-status></div>
    <details class="sources-info"><summary>Waar komen de voedingswaarden en prijzen vandaan?</summary>
    <p class="muted">Voedingswaarden per 100 g komen uit <a href="https://nl.openfoodfacts.org" target="_blank" rel="noopener">Open Food Facts</a>
      (open database, ODbL) – per ingrediënt de mediaan van vergelijkbare Nederlandse producten, of één product dat je zelf kiest of scant.
      Waar nog geen OFF-gegevens zijn, staan NEVO-gemiddelden of een schatting van Claude.
      Prijzen komen uit <a href="https://prices.openfoodfacts.org" target="_blank" rel="noopener">Open Prices</a>: de mediaan van recente prijzen in Nederlandse winkels.
      Waar die nog ontbreken staat een schatting; een zelf ingevulde prijs (✏️) wordt nooit automatisch overschreven.</p></details>
    <div class="filters">
      <input type="search" class="input grow" placeholder="Zoek ingrediënt…" data-q>
      <select class="input" data-cat><option value="">Alle afdelingen</option>${m.categories.map((c) => `<option>${esc(c)}</option>`).join('')}</select>
      <button class="btn btn-ghost" data-toggle-cats>Alles uitklappen</button>
    </div>
    <div class="table-wrap"><table class="data-table">
      <thead><tr><th>Ingrediënt</th><th>Afdeling</th><th class="num">kcal</th><th class="num">eiwit</th><th>Voeding</th><th class="num">1 stuk</th><th>Verpakking</th><th class="num">Prijs</th><th class="num">€/kg</th><th>Prijsbron</th><th></th></tr></thead>
      <tbody data-body></tbody>
    </table></div>
  </div>`;
  const view = $('.view', root);

  function draw() {
    const list = all.filter((i) => (!cat || i.category === cat) && (!q || `${i.name} ${i.aliases}`.toLowerCase().includes(q)));
    const groups = new Map();
    for (const i of list) {
      const c = i.category || 'Overig';
      if (!groups.has(c)) groups.set(c, []);
      groups.get(c).push(i);
    }
    const order = [...m.categories, ...Object.keys(CAT_EMOJI)];
    const rank = (c) => { const n = order.indexOf(c); return n < 0 ? order.length : n; };
    const sorted = [...groups.entries()].sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b, 'nl'));
    // Zoeken of een afdeling kiezen: alles wat gevonden is, staat open
    const isOpen = (c) => Boolean(q || cat) || openCats.has(c);
    const toggle = $('[data-toggle-cats]', view);
    toggle.hidden = Boolean(q || cat) || sorted.length < 2;
    toggle.textContent = sorted.every(([c]) => isOpen(c)) ? 'Alles inklappen' : 'Alles uitklappen';
    $('[data-body]', view).innerHTML = sorted.map(([c, items]) => `
      <tr class="cat-row ${isOpen(c) ? 'open' : ''}" data-cat-toggle="${esc(c)}" aria-expanded="${isOpen(c)}">
        <td colspan="11"><span class="cat-row-name">${CAT_EMOJI[c] || '🛒'} ${esc(c)}</span><span class="cat-row-count">${items.length}</span></td>
      </tr>${isOpen(c) ? items.map(rowHtml).join('') : ''}`).join('') || '<tr><td colspan="11" class="muted">Geen ingrediënten gevonden.</td></tr>';
  }

  function rowHtml(i) {
    return `
      <tr data-id="${i.id}" title="Tik om ${esc(i.name)} aan te passen">
        <td><span class="ing-cell">${ingThumb(i)}<span><strong>${esc(i.name)}</strong>${i.pantry ? ' <span class="badge">voorraad</span>' : ''}
          <small class="ing-sum">${num(i.kcal, 0)} kcal · ${num(i.protein)} g eiwit per 100 g${i.price_cents != null ? ` · ${euro(i.price_cents)}` : ''}</small></span></span></td>
        <td class="small">${esc(i.category)}</td>
        <td class="num">${num(i.kcal, 0)}</td>
        <td class="num">${num(i.protein)}</td>
        <td class="small">${nutritionBadge(i)} ${nutriscore(i.nutriscore)}</td>
        <td class="num">${i.unit_weight_g ? `${num(i.unit_weight_g)} g` : ''}</td>
        <td class="small">${esc(i.package_label || (i.package_grams ? `${i.package_grams} g` : ''))}</td>
        <td class="num">${euro(i.price_cents)}</td>
        <td class="num">${i.price_cents != null && i.package_grams ? euro((i.price_cents / i.package_grams) * 1000) : ''}</td>
        <td class="small" title="${esc(i.price_note || i.price_updated_at || '')}">${SOURCE_LABEL[i.price_source] || esc(i.price_source || '')}${i.price_count ? ` <span class="muted">(${i.price_count})</span>` : ''}</td>
        <td class="row-actions">
          <button class="mini" data-edit title="Bewerken">✏️</button>
          <button class="mini" data-off title="Voedingswaarden uit Open Food Facts">🥫</button>
          <button class="mini" data-prices title="Prijzen uit Open Prices">🏷️</button>
          <button class="mini danger" data-del title="Verwijderen">✕</button>
        </td>
      </tr>`;
  }

  async function reload() {
    all = await api.get('/ingredients');
    draw();
  }

  function editDialog(ing = {}, { onClose } = {}) {
    const fields = Object.entries(NUTRIENT_LABELS).map(([k, [label, unit]]) => `
      <label>${esc(label.trim())} (${unit}) <input class="input" type="number" step="any" min="0" name="${k}" value="${ing[k] ?? ''}"></label>`).join('');
    const md = modal(`
      <h2>${ing.id ? 'Ingrediënt bewerken' : 'Nieuw ingrediënt'}</h2>
      <form class="form" data-form>
        <div class="grid-2">
          <label>Naam <input class="input" name="name" required value="${esc(ing.name || '')}"></label>
          <label>Afdeling <select class="input" name="category">${m.categories.map((c) => `<option ${c === ing.category ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></label>
          <label class="span-2">Andere namen (komma's) <input class="input" name="aliases" value="${esc(ing.aliases || '')}" placeholder="worden gebruikt bij het koppelen van recepten"></label>
          <label class="span-2">Allergenen <input class="input" name="allergens" value="${esc(ing.allergens || '')}" placeholder="bv. Gluten, Melk"></label>
        </div>
        ${mediaFields(ing, { claude: m.claude.configured })}
        <h3>Voedingswaarden per 100 g</h3>
        <div class="grid-4">${fields}</div>
        <p class="muted small">Bron: ${esc(ing.nutrition_source || '–')}</p>
        <div class="row wrap">
          ${ing.id ? '<button type="button" class="btn" data-off-dialog>🥫 Zoek in Open Food Facts</button>' : ''}
          ${ing.id ? '<button type="button" class="btn" data-price-dialog>🏷️ Prijzen via Open Prices</button>' : ''}
          ${m.claude.configured && ing.id ? '<button type="button" class="btn btn-ai" data-estimate>✨ Laat Claude schatten</button>' : ''}
        </div>
        <h3>Gewicht & prijs</h3>
        <div class="grid-4">
          <label>Gewicht 1 stuk (g) <input class="input" type="number" step="any" min="0" name="unit_weight_g" value="${ing.unit_weight_g ?? ''}"></label>
          <label>Dichtheid (g/ml) <input class="input" type="number" step="any" min="0" name="density" value="${ing.density ?? 1}"></label>
          <label>Hoofdverpakking (g) <input class="input" type="number" step="any" min="0" name="package_grams" value="${ing.package_grams ?? ''}"></label>
          <label>Prijs hoofdverpakking (€) <input class="input" type="number" step="0.01" min="0" name="price" value="${ing.price_cents != null ? (ing.price_cents / 100).toFixed(2) : ''}"></label>
          <label class="span-2">Verpakkingslabel <input class="input" name="package_label" value="${esc(ing.package_label || '')}" placeholder="bv. 500 g of 6 stuks"></label>
          <label class="span-2">Open Food Facts-categorie (voor prijzen) <input class="input" name="off_category" value="${esc(ing.off_category || '')}" placeholder="bv. en:carrots"></label>
          ${ing.price_note ? `<p class="span-2 muted small">Prijs: ${esc(ing.price_note)}</p>` : ''}
          <label class="span-2 check"><input type="checkbox" name="pantry" ${ing.pantry ? 'checked' : ''}> Voorraadkast-artikel (niet standaard op de boodschappenlijst)</label>
          <label class="span-2">Tegen restjes, in alle recepten
            <select class="input" name="amount_rule">
              ${[['', 'Gewoon meeschalen'], ['round', 'Afronden op hele stuks (minimaal 1)'], ['package', 'Altijd de hele verpakking gebruiken']]
                .map(([v, l]) => `<option value="${v}" ${(ing.amount_rule || '') === v ? 'selected' : ''}>${l}</option>`).join('')}
            </select>
            <span class="muted small">Per recept kun je dit nog aanpassen in de recepteditor (⚖️).</span></label>
        </div>
        ${ing.id ? '<section data-packages></section><section data-barcodes></section>' : ''}
        <div class="row end"><button class="btn btn-primary">Opslaan</button></div>
      </form>`, { wide: true, onClose });
    const form = $('[data-form]', md.el);
    bindMediaFields(form);
    if (ing.id) packagesEditor($('[data-packages]', md.el), ing);
    if (ing.id) barcodesEditor($('[data-barcodes]', md.el), ing);
    $('[data-off-dialog]', md.el)?.addEventListener('click', () => { md.close(); offDialog(ing); });
    $('[data-price-dialog]', md.el)?.addEventListener('click', () => { md.close(); priceDialog(ing); });
    $('[data-estimate]', md.el)?.addEventListener('click', async (e) => {
      e.target.disabled = true;
      e.target.textContent = 'Claude schat…';
      try {
        const updated = await api.post(`/ingredients/${ing.id}/estimate`);
        await reload();
        editDialog(updated, { onClose });
        md.close();
        toast('Voedingswaarden geschat door Claude', 'success');
      } catch (err) { toast(err.message, 'error'); e.target.disabled = false; }
    });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      const data = Object.fromEntries(fd.entries());
      data.pantry = fd.has('pantry');
      const price = data.price;
      delete data.price;
      for (const k of [...Object.keys(NUTRIENT_LABELS), 'unit_weight_g', 'density', 'package_grams']) data[k] = data[k] === '' ? null : Number(data[k]);
      const newPrice = price === '' ? null : Math.round(Number(price) * 100);
      if (newPrice !== (ing.price_cents ?? null) || data.package_grams !== (ing.package_grams ?? null)) {
        data.price_cents = newPrice;
        data.price_source = 'handmatig';
        data.price_updated_at = new Date().toISOString().slice(0, 10);
        data.price_note = 'Zelf ingevuld';
        data.price_count = null;
      }
      const body = applyShopSource(form, data);
      try {
        if (ing.id) await api.put(`/ingredients/${ing.id}`, body);
        else await api.post('/ingredients', body);
        md.close();
        reload();
      } catch (err) { toast(err.message, 'error'); }
    });
  }

  /** Extra verpakkingen: wordt meteen opgeslagen, los van het formulier eromheen. */
  // Barcodes (v4.12): een ingrediënt kan meerdere barcodes hebben (merken, groottes)
  async function barcodesEditor(box, ing) {
    const draw = (codes) => {
      box.innerHTML = `
        <h3>Barcodes</h3>
        <p class="muted small">Scan je een van deze codes, dan weet de app dat het ${esc(ing.name)} is (voor de voorraad).</p>
        <ul class="pack-list">${codes.map((c) => `<li><span class="grow"><code>${esc(c.code)}</code>${c.label ? ` <span class="muted small">${esc(c.label)}</span>` : ''}${c.grams ? ` <span class="muted small">(${num(c.grams, 0)} g)</span>` : ''}</span>
          <button type="button" class="mini danger" data-del-code="${esc(c.code)}" aria-label="Barcode ${esc(c.code)} verwijderen">✕</button></li>`).join('') || '<li class="muted small">Nog geen barcodes</li>'}</ul>
        <div class="pack-add">
          <label>Barcode <input class="input" inputmode="numeric" data-code-input placeholder="bv. 8710400000000"></label>
          <button type="button" class="btn" data-scan-code>📷 Scannen</button>
          <button type="button" class="btn" data-add-code>Toevoegen</button>
        </div>`;
    };
    const add = async (code) => draw(await api.post(`/ingredients/${ing.id}/barcodes`, { ean: code }));
    box.addEventListener('click', async (e) => {
      try {
        const del = e.target.closest('[data-del-code]');
        if (del) return draw(await api.del(`/ingredients/${ing.id}/barcodes/${del.dataset.delCode}`));
        if (e.target.closest('[data-scan-code]')) {
          const code = await scanBarcode({ title: `Barcode voor ${ing.name}` });
          if (code) await add(code);
        }
        if (e.target.closest('[data-add-code]')) await add($('[data-code-input]', box).value);
      } catch (err) { toast(err.message, 'error'); }
      return undefined;
    });
    try { draw(await api.get(`/ingredients/${ing.id}/barcodes`)); } catch (err) { toast(err.message, 'error'); }
  }

  async function packagesEditor(box, ing) {
    const draw = (options) => {
      const extras = options.filter((o) => o.key !== 'main');
      box.innerHTML = `
        <h3>Andere verpakkingen</h3>
        <p class="muted small">Komt dit product in meer groottes? Zet ze hier. De boodschappenlijst kiest de goedkoopste combinatie waarmee je genoeg hebt.</p>
        <ul class="pack-list">${extras.map((o) => `<li>
          <span class="grow">${esc(o.label)}${o.label === `${o.grams} g` ? '' : ` <span class="muted small">(${num(o.grams, 0)} g)</span>`}</span>
          <strong>${euro(o.price_cents)}</strong>
          <button type="button" class="mini danger" data-del-pack="${esc(o.key)}" aria-label="${esc(o.label)} verwijderen">✕</button></li>`).join('')}</ul>
        <div class="pack-add">
          <label>Gewicht (g) <input class="input" type="number" step="any" min="0" inputmode="decimal" data-pack-grams></label>
          <label>Prijs (€) <input class="input" type="number" step="0.01" min="0" inputmode="decimal" data-pack-price></label>
          <label>Naam (mag leeg) <input class="input" data-pack-label placeholder="bv. 6 stuks"></label>
          <button type="button" class="btn" data-add-pack>Toevoegen</button>
        </div>`;
    };
    box.addEventListener('click', async (e) => {
      try {
        const del = e.target.closest('[data-del-pack]');
        if (del) return draw(await api.del(`/ingredients/${ing.id}/packages/${del.dataset.delPack}`));
        if (!e.target.closest('[data-add-pack]')) return undefined;
        const grams = Number($('[data-pack-grams]', box).value);
        const price = $('[data-pack-price]', box).value;
        if (!(grams > 0)) return toast('Vul het gewicht van de verpakking in', 'error');
        if (grams === Number(ing.package_grams)) return toast('Dit gewicht is de hoofdverpakking; pas die hierboven aan', 'error');
        draw(await api.post(`/ingredients/${ing.id}/packages`, { grams, price_cents: price === '' ? null : Math.round(Number(price) * 100), label: $('[data-pack-label]', box).value.trim() || null }));
      } catch (err) { toast(err.message, 'error'); }
      return undefined;
    });
    try { draw(await api.get(`/ingredients/${ing.id}/packages`)); } catch (err) { toast(err.message, 'error'); }
  }

  function offDialog(ing) {
    const md = modal(`
      <h2>🥫 Voedingswaarden voor ${esc(ing.name)}</h2>
      <p class="muted small">Zoek in <a href="https://nl.openfoodfacts.org" target="_blank" rel="noopener">Open Food Facts</a>. Kies één product,
        of de mediaan van alle gevonden producten (aanbevolen voor algemene ingrediënten zoals groente).</p>
      <form class="row wrap" data-search>
        <input class="input grow" name="q" value="${esc(ing.name)}" aria-label="Zoekterm">
        <button class="btn">Zoeken</button>
      </form>
      <form class="row wrap" data-barcode>
        <input class="input grow" name="code" inputmode="numeric" placeholder="of barcode (EAN), bv. 8710400…" aria-label="Barcode">
        <button class="btn" type="submit">Opzoeken</button>
        <button class="btn" type="button" data-scan>📷 Scan</button>
      </form>
      <div class="off-results"><p class="muted">Zoeken… (Open Food Facts staat max. 10 zoekopdrachten per minuut toe)</p></div>`, { wide: true });
    const results = $('.off-results', md.el);
    let data = null;
    const row = (p, i) => `
      <button class="off-product" data-pick="${i}" ${p.nutrition ? '' : 'disabled'}>
        ${p.image ? `<img src="${esc(p.image)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : '<span class="thumb-emoji">🥫</span>'}
        <span><strong>${esc(p.name)}</strong> ${nutriscore(p.nutriscore)}<br><span class="muted small">${esc(p.brands)} ${esc(p.quantity)}</span></span>
        <span class="num small">${p.nutrition ? `${num(p.nutrition.kcal, 0)} kcal · ${num(p.nutrition.protein)} g eiwit<br>${num(p.nutrition.carbs)} g kh · ${num(p.nutrition.fat)} g vet` : 'geen voedingswaarden'}</span>
      </button>`;
    const show = () => {
      results.innerHTML = `
        ${data.median ? `<div class="off-median">
          <div><strong>Mediaan van ${data.median.count} producten</strong><br>
            <span class="muted small">${num(data.median.nutrition.kcal, 0)} kcal · ${num(data.median.nutrition.protein)} g eiwit · ${num(data.median.nutrition.carbs)} g kh · ${num(data.median.nutrition.fat)} g vet · ${num(data.median.nutrition.salt)} g zout per 100 g</span></div>
          <button class="btn btn-primary" data-median>Gebruik mediaan</button></div>` : ''}
        ${data.products.map(row).join('') || '<p class="muted">Niets gevonden. Probeer een andere zoekterm.</p>'}
        <p class="muted small">Gegevens: © Open Food Facts-bijdragers, ODbL.</p>`;
    };
    const fail = (err) => {
      results.innerHTML = `<p class="error">${esc(err.message)}</p>`;
    };
    const search = async (q) => {
      results.innerHTML = '<p class="muted">Zoeken…</p>';
      try { data = await api.get(`/off/search?q=${encodeURIComponent(q)}`); show(); } catch (err) { fail(err); }
    };
    const lookup = async (code) => {
      results.innerHTML = '<p class="muted">Opzoeken…</p>';
      try {
        const p = await api.get(`/off/product/${encodeURIComponent(code)}`);
        data = { products: [p], median: null };
        show();
      } catch (err) { fail(err); }
    };
    const save = async (body) => {
      await api.post(`/ingredients/${ing.id}/off`, body);
      toast('Voedingswaarden bijgewerkt uit Open Food Facts', 'success');
      md.close();
      reload();
    };
    $('[data-search]', md.el).addEventListener('submit', (e) => { e.preventDefault(); search(e.target.q.value); });
    $('[data-barcode]', md.el).addEventListener('submit', (e) => { e.preventDefault(); lookup(e.target.code.value); });
    $('[data-scan]', md.el).addEventListener('click', async () => {
      const code = await scanBarcode({ title: `Product scannen voor ${ing.name}` });
      if (!code) return;
      $('[data-barcode]', md.el).code.value = code;
      lookup(code);
    });
    results.addEventListener('click', (e) => {
      if (e.target.closest('[data-median]')) return save({ median: data.median, query: data.query });
      const pick = e.target.closest('[data-pick]');
      if (pick) save({ product: data.products[Number(pick.dataset.pick)] });
    });
    search(ing.name);
  }

  // Voortgang van de achtergrondtaken (Open Food Facts en Open Prices)
  const QUEUES = [
    { url: '/off/queue', label: '🥫 Open Food Facts (voedingswaarden)', secs: 6.5, suggestion: (x) => `${num(x.kcal, 0)} kcal` },
    { url: '/prices/queue', label: '🏷️ Open Prices (prijzen)', secs: 5, suggestion: (x) => euro(x.price_cents) },
  ];
  let pollTimer = null;
  async function showQueue() {
    const box = $('[data-off-status]', view);
    if (!box) return;
    const states = await Promise.all(QUEUES.map((qd) => api.get(qd.url).catch(() => null)));
    box.innerHTML = QUEUES.map((qd, i) => {
      const st = states[i];
      if (!st || (!st.running && !st.done)) return '';
      return `<div class="notice off-status" data-queue="${i}">
        <strong>${qd.label}:</strong> ${st.running ? `bezig… ${st.done} klaar, nog ${st.pending} te gaan (±${Math.max(1, Math.ceil(st.pending * qd.secs / 60))} min)` : `klaar – ${st.updated.length} bijgewerkt, ${st.skipped.length} overgeslagen`}
        ${st.errors.length ? `<br><span class="error">${esc(st.errors.at(-1))}</span>` : ''}
        ${st.skipped.length ? `<details><summary>Overgeslagen (${st.skipped.length})</summary><ul>${st.skipped.map((x) => `<li>${esc(x.name)}: ${esc(x.reason)}
          ${x.suggestion ? ` <button class="mini" data-accept="${x.id}">toch gebruiken (${qd.suggestion(x.suggestion)})</button>` : ''}</li>`).join('')}</ul></details>` : ''}
      </div>`;
    }).join('');
    box.querySelectorAll('[data-accept]').forEach((b) => b.addEventListener('click', async () => {
      const st = states[Number(b.closest('[data-queue]').dataset.queue)];
      const x = st.skipped.find((sk) => String(sk.id) === b.dataset.accept);
      await api.put(`/ingredients/${x.id}`, x.suggestion);
      b.replaceWith('✔');
      reload();
    }));
    clearTimeout(pollTimer);
    if (states.some((st) => st?.running)) pollTimer = setTimeout(async () => { await reload(); showQueue(); }, 4000);
  }

  // Waargenomen prijzen uit Open Prices voor één ingrediënt
  async function priceDialog(ing) {
    const md = modal(`<h2>🏷️ Prijzen voor ${esc(ing.name)}</h2><div data-body><p class="muted">Prijzen zoeken in Open Prices…</p></div>`, { wide: true });
    const body = $('[data-body]', md.el);
    let r;
    try {
      r = await api.get(`/ingredients/${ing.id}/prices`);
    } catch (err) {
      body.innerHTML = `<p class="error">${esc(err.message)}</p>`;
      return;
    }
    if (!r.count) {
      body.innerHTML = `<p>Er staan nog geen recente Nederlandse prijzen voor dit ingrediënt in Open Prices.</p>
        <p class="muted small">Gezocht via ${ing.off_code ? 'de barcode, ' : ''}${ing.off_category ? `de categorie <code>${esc(ing.off_category)}</code>` : 'vergelijkbare producten uit Open Food Facts'}.
        Je kunt een categorie instellen via ✏️, of zelf prijzen toevoegen op <a href="https://prices.openfoodfacts.org" target="_blank" rel="noopener">prices.openfoodfacts.org</a>
        (bijvoorbeeld met een foto van je kassabon) – daar heeft iedereen profijt van.</p>`;
      return;
    }
    body.innerHTML = `
      <div class="off-median">
        <div><strong>${euro(r.price_cents)}</strong> per verpakking van ${num(r.package_grams, 0)} g
          <br><span class="muted small">mediaan ${euro(r.per_kg * 100)} per kg uit ${r.count} prijzen · ${esc(r.stores.join(', '))}</span></div>
        <button class="btn btn-primary" data-use>Gebruik deze prijs</button>
      </div>
      <div class="table-wrap"><table class="data-table">
        <thead><tr><th>Datum</th><th>Winkel</th><th>Product</th><th class="num">Prijs</th><th class="num">Per kg</th></tr></thead>
        <tbody>${r.observations.map((o) => `<tr>
          <td class="small">${esc(o.date || '')}</td>
          <td class="small">${esc(o.store)}${o.city ? ` <span class="muted">${esc(o.city)}</span>` : ''}</td>
          <td class="small">${esc(o.product || '')}${o.discounted ? ' <span class="badge">actie</span>' : ''}</td>
          <td class="num">${euro(o.price * 100)}<span class="muted small">${o.price_per === 'KILOGRAM' ? '/kg' : o.price_per === 'UNIT' ? '/st' : ''}</span></td>
          <td class="num">${euro(o.per_kg * 100)}</td></tr>`).join('')}</tbody>
      </table></div>
      <p class="muted small">Prijzen: © <a href="https://prices.openfoodfacts.org" target="_blank" rel="noopener">Open Prices</a>-bijdragers, ODbL. Alleen Nederlandse winkels, laatste 2 jaar; bij acties telt de normale prijs.</p>`;
    $('[data-use]', body).addEventListener('click', async () => {
      await api.post(`/ingredients/${ing.id}/prices`);
      toast('Prijs bijgewerkt uit Open Prices', 'success');
      md.close();
      reload();
    });
  }

  // Controle: afdelingen die niet lijken te kloppen en dubbele ingrediënten
  async function checkDialog() {
    const md = modal(`<h2>🔍 Ingrediënten controleren</h2><div data-body><p class="muted">Bezig met controleren…</p></div>`, { wide: true });
    const body = $('[data-body]', md.el);
    const catOptions = (sel) => m.categories.map((c) => `<option${c === sel ? ' selected' : ''}>${esc(c)}</option>`).join('');
    async function show() {
      let r;
      try { r = await api.get('/ingredients-check'); } catch (err) { body.innerHTML = `<p class="error">${esc(err.message)}</p>`; return; }
      body.innerHTML = `
        <h3>Dubbele ingrediënten (${r.dubbel.length})</h3>
        ${r.dubbel.length ? `<p class="muted small">Bij samenvoegen gaan recepten, planning, dagboek, voorraad, verpakkingen en barcodes naar het ingrediënt dat je bewaart.
          De andere naam wordt een alias. Dit kan niet ongedaan worden gemaakt.</p>
          <div class="check-list">${r.dubbel.map((g, gi) => `<div class="check-item" data-group="${gi}">
            <div>${g.ingredienten.map((i) => `<label class="check-choice"><input type="radio" name="keep-${gi}" value="${i.id}"${i.id === g.bewaren ? ' checked' : ''}>
              <strong>${esc(i.naam)}</strong> <span class="muted small">${esc(i.afdeling)} · ${i.gebruikt}× gebruikt</span></label>`).join('')}
              <small class="muted">${g.redenen.map(esc).join(' · ')}</small>
              ${(g.verkeerde_aliassen || []).length ? `<small class="muted">Verschillende producten? Haal dan de verkeerde andere naam weg:</small>
                <div class="row">${g.verkeerde_aliassen.map((a, ai) => `<button class="mini" data-unalias="${gi}-${ai}">‘${esc(a.alias)}’ weg bij ${esc(a.ingredient)}</button>`).join(' ')}</div>` : ''}</div>
            <button class="btn btn-primary" data-merge="${gi}">Samenvoegen</button>
          </div>`).join('')}</div>` : '<p class="muted">Geen dubbele ingrediënten gevonden. 👍</p>'}
        <h3>Afdeling controleren (${r.categorie.length})</h3>
        ${r.categorie.length ? `<p class="muted small">De afdeling wordt geraden uit de naam; kijk zelf of het voorstel klopt.</p>
          <div class="check-list">${r.categorie.map((c) => `<div class="check-item" data-cat-id="${c.id}">
            <div><strong>${esc(c.naam)}</strong> <span class="muted small">nu: ${esc(c.afdeling)} · ${esc(c.reden)}</span></div>
            <select class="input" data-cat-sel>${catOptions(c.voorstel || c.afdeling)}</select>
            <button class="btn" data-cat-save>Opslaan</button>
          </div>`).join('')}</div>` : '<p class="muted">Alle afdelingen lijken te kloppen. 👍</p>'}`;
      body.querySelectorAll('[data-merge]').forEach((b) => b.addEventListener('click', async () => {
        const g = r.dubbel[Number(b.dataset.merge)];
        const keep = Number(body.querySelector(`input[name="keep-${b.dataset.merge}"]:checked`).value);
        const drop = g.ingredienten.filter((i) => i.id !== keep);
        const keepName = g.ingredienten.find((i) => i.id === keep).naam;
        if (!(await confirmDialog(`${drop.map((i) => `“${i.naam}”`).join(' en ')} samenvoegen in “${keepName}”?`, 'Samenvoegen'))) return;
        try {
          for (const d of drop) await api.post(`/ingredients/${keep}/merge`, { from: d.id });
          toast(`Samengevoegd in ${keepName}`, 'success');
          await reload();
          show();
        } catch (err) { toast(err.message, 'error'); }
      }));
      body.querySelectorAll('[data-unalias]').forEach((b) => b.addEventListener('click', async () => {
        const [gi, ai] = b.dataset.unalias.split('-').map(Number);
        const a = r.dubbel[gi].verkeerde_aliassen[ai];
        try {
          const out = await api.post(`/ingredients/${a.ingredient_id}/alias/remove`, { name: a.alias });
          toast(`‘${a.alias}’ weggehaald bij ${a.ingredient}${out.relinked ? ` · ${out.relinked} receptregel(s) opnieuw gekoppeld` : ''}`, 'success');
          await reload();
          show();
        } catch (err) { toast(err.message, 'error'); }
      }));
      body.querySelectorAll('[data-cat-save]').forEach((b) => b.addEventListener('click', async () => {
        const row = b.closest('[data-cat-id]');
        try {
          await api.put(`/ingredients/${row.dataset.catId}`, { category: $('[data-cat-sel]', row).value });
          row.remove();
          reload();
        } catch (err) { toast(err.message, 'error'); }
      }));
    }
    show();
    return md;
  }

  view.addEventListener('input', debounce((e) => {
    if (e.target.matches('[data-q]')) { q = e.target.value.toLowerCase(); draw(); }
    if (e.target.matches('[data-cat]')) { cat = e.target.value; draw(); }
  }, 150));
  view.addEventListener('click', async (e) => {
    const catRow = e.target.closest('[data-cat-toggle]');
    if (catRow && !q && !cat) {
      const c = catRow.dataset.catToggle;
      openCats.toggle(c, !openCats.has(c));
      return draw();
    }
    if (e.target.closest('[data-toggle-cats]')) {
      const names = [...new Set(all.map((i) => i.category || 'Overig'))];
      openCats.replace(names.every((c) => openCats.has(c)) ? [] : names);
      return draw();
    }
    const tr = e.target.closest('[data-id]');
    const ing = tr && all.find((i) => i.id === Number(tr.dataset.id));
    try {
      if (e.target.closest('[data-new]')) return editDialog();
      if (e.target.closest('[data-check]')) return checkDialog();
      if (e.target.closest('[data-scan-new]')) {
        return scanProduct({ purpose: 'list' }).then(async (ing) => {
          if (!ing) return;
          await reload();
          q = ing.name.toLowerCase();
          $('[data-q]', view).value = ing.name;
          draw();
        });
      }
      if (e.target.closest('[data-prices-all]')) {
        await api.post('/prices/queue', {});
        toast('Prijzen worden op de achtergrond opgehaald uit Open Prices', 'success');
        return showQueue();
      }
      if (e.target.closest('[data-off-all]')) {
        await api.post('/off/queue', { scope: 'estimates' });
        toast('Open Food Facts wordt op de achtergrond doorzocht', 'success');
        return showQueue();
      }
      if (!ing) return;
      if (e.target.closest('[data-edit]')) return editDialog(ing);
      if (e.target.closest('[data-off]')) return offDialog(ing);
      if (e.target.closest('[data-prices]')) return priceDialog(ing);
      if (e.target.closest('[data-del]')) {
        if (!(await confirmDialog(`“${ing.name}” verwijderen? Recepten die het gebruiken verliezen de koppeling.`))) return;
        await api.del(`/ingredients/${ing.id}`);
        return reload();
      }
      // Ergens anders op de regel getikt: ingrediënt bewerken (ook op de telefoon, waar de knoppen klein zijn)
      if (!e.target.closest('button, a, input, select')) return editDialog(ing);
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  draw();
  showQueue();
  // Vanaf de boodschappenlijst (✏️ op een kaartje): meteen dat ingrediënt openen, daarna terug naar de lijst
  const fromLink = all.find((i) => i.id === Number(params.id));
  if (fromLink) {
    q = fromLink.name.toLowerCase();
    $('[data-q]', view).value = fromLink.name;
    draw();
    const back = params.terug?.startsWith('/') ? params.terug : null;
    // Pas terug als er geen ander venster (Open Food Facts, prijzen) voor in de plaats komt
    const goBack = () => setTimeout(() => {
      if (!document.querySelector('.modal-backdrop') && location.hash.startsWith('#/ingredienten')) location.hash = `#${back}`;
    }, 0);
    editDialog(fromLink, { onClose: back ? goBack : undefined });
  }
  return () => clearTimeout(pollTimer);
}
