// Keukenknop: de geplande maaltijd van dit moment loggen via Home Assistant (POST /ha/:token/gegeten).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

process.env.DB_FILE = ':memory:';
process.env.OFF_DISABLED = '1';
const { openDatabase } = await import('../server/db.js');
const { createApp } = await import('../server/index.js');
const { haToken, todayISO } = await import('../server/homeassistant.js');
const tracker = await import('../server/tracker.js');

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
const openVandaag = () => {
  const id = tracker.listPeople()[0].id;
  return tracker.getDay(id, todayISO()).planned.filter((p) => !p.logged).length;
};

test('verkeerde geheime code: 404, niets gelogd', async () => {
  const voor = openVandaag();
  assert.equal((await gegeten('verkeerd')).status, 404);
  assert.equal(openVandaag(), voor);
});

test('elke druk logt één geplande maaltijd; als alles gelogd is, gebeurt er niets meer', async () => {
  let open = openVandaag();
  for (let i = 0; i < 10 && open > 0; i++) {
    const r = await gegeten();
    assert.equal(r.status, 200);
    assert.equal(r.body.logged, true, JSON.stringify(r.body));
    const nu = openVandaag();
    assert.equal(nu, open - 1);
    open = nu;
  }
  assert.equal(open, 0);
  const klaar = await gegeten();
  assert.equal(klaar.status, 200);
  assert.equal(klaar.body.logged, false);
});
