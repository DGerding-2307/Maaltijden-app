// Keukenknop: de geplande maaltijd van dit moment loggen via Home Assistant (POST /ha/:token/gegeten).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

process.env.DB_FILE = ':memory:';
process.env.OFF_DISABLED = '1';
const { openDatabase } = await import('../server/db.js');
const { createApp } = await import('../server/index.js');
const { haToken, todayISO } = await import('../server/homeassistant.js');

let server;
let base;
before(async () => {
  openDatabase(':memory:');
  server = createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://localhost:${server.address().port}`;
});
after(() => server.close());

const gegeten = (token = haToken()) => fetch(`${base}/ha/${token}/gegeten`, { method: 'POST' }).then(async (r) => ({ status: r.status, body: await r.json() }));

test('verkeerde geheime code: 404, niets gelogd', async () => {
  assert.equal((await gegeten('verkeerd')).status, 404);
});

test('niets gepland: er wordt niets gelogd', async () => {
  const r = await gegeten();
  assert.equal(r.status, 200);
  assert.equal(r.body.logged, false);
});

test('geplande maaltijd wordt gelogd, een tweede druk logt niets dubbel', async () => {
  const recipe = (await (await fetch(`${base}/api/recipes`)).json())[0];
  await fetch(`${base}/api/plan`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ date: todayISO(), meal: 'diner', recipe_id: recipe.id, servings: 1 }) });
  const eerste = await gegeten();
  assert.equal(eerste.body.logged, true, JSON.stringify(eerste.body));
  const tweede = await gegeten();
  assert.equal(tweede.body.logged, false);
  const people = await (await fetch(`${base}/api/people`)).json().catch(() => null);
  const id = people?.[0]?.id || 1;
  const dag = await (await fetch(`${base}/api/diary?persoon=${id}&datum=${todayISO()}`)).json();
  assert.equal(dag.meals.flatMap((m) => m.entries).length, 1);
});
