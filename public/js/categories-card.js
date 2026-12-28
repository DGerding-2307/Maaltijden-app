// Instellingen → Afdelingen: volgorde, naam en emoji aanpassen, afdelingen toevoegen en verwijderen.
// Elke wijziging wordt meteen opgeslagen.
import { api, meta } from './api.js';
import { $, $$, esc, toast, modal, debounce } from './util.js';

const plural = (n) => `${n} ${n === 1 ? 'ingrediënt' : 'ingrediënten'}`;

export async function drawCategories(sec) {
  let list = await api.get('/categories');
  const body = () => list.map((c) => ({ was: c.name, name: c.name, emoji: c.emoji }));

  async function save(categories, moves = {}) {
    try {
      list = await api.put('/categories', { categories, moves });
      await meta(true); // keuzelijsten en emoji in de rest van de app
      return true;
    } catch (err) {
      toast(err.message, 'error');
      list = await api.get('/categories').catch(() => list);
      return false;
    } finally { draw(); }
  }

  function draw() {
    sec.innerHTML = `<h2>🗂️ Afdelingen</h2>
      <p class="muted">In deze volgorde staan je boodschappen op de lijst. Zet ze zoals je door jouw winkel loopt: sleep aan ⠿ of gebruik de pijltjes. Tik op een afdeling om hem aan te passen.</p>
      <ol class="dep-list">${list.map((c, i) => `<li class="dep-row" data-i="${i}">
        <span class="dep-grip" data-grip aria-hidden="true">⠿</span>
        <button type="button" class="dep-name" data-edit="${i}" aria-label="${esc(c.name)} aanpassen"><span>${esc(c.emoji)}</span>
          <span><strong>${esc(c.name)}</strong><br><span class="muted small">${plural(c.count)}</span></span></button>
        <button type="button" class="icon-btn" data-up="${i}" aria-label="${esc(c.name)} omhoog" ${i ? '' : 'disabled'}>↑</button>
        <button type="button" class="icon-btn" data-down="${i}" aria-label="${esc(c.name)} omlaag" ${i < list.length - 1 ? '' : 'disabled'}>↓</button>
      </li>`).join('')}</ol>
      <div class="row wrap"><button type="button" class="btn btn-primary" data-new>＋ Nieuwe afdeling</button>
        <button type="button" class="btn" data-default>↩️ Jumbo-volgorde</button></div>`;
  }

  async function move(from, to) {
    if (to < 0 || to >= list.length || from === to) return;
    const rows = body();
    rows.splice(to, 0, ...rows.splice(from, 1));
    await save(rows);
  }

  function edit(c) {
    const isNew = !c;
    const others = list.filter((x) => x !== c);
    const md = modal(`<h2>${isNew ? 'Nieuwe afdeling' : 'Afdeling aanpassen'}</h2>
      <form class="form" data-dep>
        <div class="dep-fields">
          <label>Emoji <input class="input" name="emoji" maxlength="16" value="${esc(c?.emoji || '🛒')}"></label>
          <label>Naam <input class="input" name="name" maxlength="50" required value="${esc(c?.name || '')}" placeholder="Bijv. Drogisterij" ${isNew || c.can_rename ? '' : 'readonly'}></label>
        </div>
        ${isNew ? `<label>Plaats in de winkel <select class="input" name="after">
          <option value="">Helemaal vooraan</option>${list.map((x, i) => `<option value="${esc(x.name)}" ${i === list.length - 2 ? 'selected' : ''}>Na ${esc(x.name)}</option>`).join('')}</select></label>` : ''}
        <div class="row end"><button class="btn btn-primary">Opslaan</button></div>
      </form>
      ${isNew ? '<p class="muted small">Na het opslaan kun je er meteen ingrediënten in zetten.</p>' : `
        <h3>Ingrediënten erin zetten</h3>
        <input class="input" type="search" data-find placeholder="Zoek een ingrediënt…" aria-label="Zoek een ingrediënt">
        <div class="dep-found" data-found></div>
        ${c.can_delete ? `<h3>Afdeling verwijderen</h3>
          <div class="row wrap">${c.count ? `<label class="grow">${plural(c.count)} verplaatsen naar <select class="input" data-target>
            ${others.map((x) => `<option ${x.name === 'Overig' ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>` : ''}
          <button type="button" class="btn btn-danger" data-delete>Verwijderen</button></div>` : ''}`}`);

    $('[data-dep]', md.el).addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = e.target;
      const row = { name: f.name.value, emoji: f.emoji.value };
      const rows = body();
      if (isNew) rows.splice(list.findIndex((x) => x.name === f.after.value) + 1, 0, row);
      else Object.assign(rows[list.indexOf(c)], row);
      if (!(await save(rows))) { if (!isNew) c = list.find((x) => x.name === c.name) || c; return; }
      md.close();
      toast('Afdeling opgeslagen', 'success');
      if (isNew) edit(list.find((x) => x.name === row.name.replace(/\s+/g, ' ').trim()));
    });
    if (isNew) return;

    let all = null;
    const showFound = async () => {
      const q = $('[data-find]', md.el).value.trim().toLowerCase();
      all ??= await api.get('/ingredients');
      const hits = q ? all.filter((i) => `${i.name} ${i.aliases || ''}`.toLowerCase().includes(q)).slice(0, 20) : [];
      $('[data-found]', md.el).innerHTML = hits.map((i) => (i.category === c.name
        ? `<div class="dep-hit"><span>${esc(i.name)}</span><span class="good small">✔ staat hier</span></div>`
        : `<button type="button" class="dep-hit" data-put="${i.id}"><span>${esc(i.name)}</span><span class="muted small">${esc(i.category)} → hierheen</span></button>`)).join('')
        || (q ? '<p class="muted small">Niets gevonden.</p>' : '');
    };
    $('[data-find]', md.el).addEventListener('input', debounce(() => showFound().catch((err) => toast(err.message, 'error')), 200));
    $('[data-found]', md.el).addEventListener('click', async (e) => {
      const b = e.target.closest('[data-put]');
      if (!b) return;
      b.disabled = true;
      try {
        await api.put(`/ingredients/${b.dataset.put}`, { category: c.name });
        const from = all.find((i) => i.id === Number(b.dataset.put));
        const old = list.find((x) => x.name === from.category);
        if (old) old.count--;
        c.count++;
        from.category = c.name;
        await showFound();
        draw();
      } catch (err) { b.disabled = false; toast(err.message, 'error'); }
    });
    $('[data-delete]', md.el)?.addEventListener('click', async () => {
      const target = $('[data-target]', md.el)?.value;
      const i = list.indexOf(c);
      if (await save(body().filter((_, n) => n !== i), target ? { [c.name]: target } : {})) {
        md.close();
        toast(`‘${c.name}’ verwijderd`, 'success');
      }
    });
  }

  sec.onclick = async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if ('new' in b.dataset) return edit(null);
    if ('edit' in b.dataset) return edit(list[b.dataset.edit]);
    if ('default' in b.dataset) {
      // Eigen afdelingen (rang -1) blijven bestaan, vlak vóór ‘Overig’
      const rank = (c) => (c.default_rank < 0 ? 98 : c.name === 'Overig' ? 99 : c.default_rank);
      const rows = [...list].sort((a, z) => rank(a) - rank(z)).map((c) => ({ was: c.name, name: c.name, emoji: c.emoji }));
      if (await save(rows)) toast('Terug in de Jumbo-volgorde', 'success');
      return;
    }
    const dir = 'up' in b.dataset ? 'up' : 'down' in b.dataset ? 'down' : null;
    if (!dir) return;
    const from = Number(b.dataset[dir]);
    const to = from + (dir === 'up' ? -1 : 1);
    await move(from, to);
    // Focus blijft op dezelfde afdeling, zodat je door kunt tikken
    const again = $(`[data-${dir}="${to}"]`, sec);
    (again?.disabled ? $(`[data-edit="${to}"]`, sec) : again)?.focus();
  };

  // Slepen met muis of vinger
  sec.onpointerdown = (e) => {
    const grip = e.target.closest('[data-grip]');
    if (!grip) return;
    e.preventDefault();
    const row = grip.closest('.dep-row');
    const ol = row.parentElement;
    row.classList.add('dragging');
    const onMove = (ev) => {
      const y = ev.clientY;
      const next = $$('.dep-row:not(.dragging)', ol).find((r) => { const b = r.getBoundingClientRect(); return y < b.top + b.height / 2; });
      if (row.nextElementSibling !== (next || null)) ol.insertBefore(row, next || null);
      if (y < 90) window.scrollBy(0, -12);
      else if (y > window.innerHeight - 110) window.scrollBy(0, 12);
    };
    const stop = (ev) => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', stop);
      window.removeEventListener('pointercancel', stop);
      row.classList.remove('dragging');
      if (ev.type === 'pointercancel') return draw();
      move(Number(row.dataset.i), [...ol.children].indexOf(row));
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', stop);
    window.addEventListener('pointercancel', stop);
  };

  draw();
}
