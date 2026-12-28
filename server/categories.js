// Afdelingen in de app, in de volgorde waarin je door een doorsnee Jumbo loopt: eerst de versafdelingen
// (groente, vlees, kaas, brood), dan de gangpaden (ontbijt, koffie, warme maaltijd, borrel, dranken)
// en als laatste wat koud moet blijven (zuivel en diepvries).
// Jumbo heeft geen vaste landelijke plattegrond; de namen volgen de productgroepen op jumbo.com.
export const AGF = 'Aardappelen, groente & fruit';
export const VV = 'Vlees, vis & vega';
export const KV = 'Kaas, vleeswaren & tapas';
export const BR = 'Brood & gebak';
export const OB = 'Ontbijt, beleg & bakproducten';
export const KT = 'Koffie & thee';
export const WK = 'Pasta, rijst, kruiden & wereldkeuken';
export const CO = 'Conserven, soepen, sauzen & olie';
export const SN = 'Koek, snoep & chips';
export const NZ = 'Noten & zaden';
export const FR = 'Frisdrank & sappen';
export const BW = 'Bier & wijn';
export const ZU = 'Zuivel, boter & eieren';
export const DV = 'Diepvries';
export const OV = 'Overig';

/** De standaardafdelingen met hun emoji. */
export const DEFAULT_CATEGORIES = [
  [AGF, '🥦'], [VV, '🍗'], [KV, '🧀'], [BR, '🍞'], [OB, '🥣'], [KT, '☕'], [WK, '🍚'], [CO, '🥫'],
  [SN, '🍪'], [NZ, '🥜'], [FR, '🧃'], [BW, '🍷'], [ZU, '🥛'], [DV, '🧊'], [OV, '🛒'],
].map(([name, emoji]) => ({ name, emoji }));

/**
 * De afdelingen die nu gelden, in winkelvolgorde. Aanpasbaar bij Instellingen → Afdelingen.
 * Altijd dezelfde array: useCategories() vervangt de inhoud, zodat elke import (ook de keuzelijsten
 * voor Claude) vanzelf de actuele lijst ziet.
 */
export const CATEGORIES = [];
let emojis = {};
let renames = {};

/** Zet de lijst uit de instellingen klaar: { list: [{ name, emoji }], renames: { oude naam: nieuwe naam } }. */
export function useCategories(config = null) {
  const list = config?.list?.length ? config.list : DEFAULT_CATEGORIES;
  CATEGORIES.splice(0, CATEGORIES.length, ...list.map((c) => c.name));
  emojis = Object.fromEntries(list.map((c) => [c.name, c.emoji]));
  renames = config?.renames || {};
}
useCategories();

export const categoryEmojis = () => ({ ...emojis });
export const categoryRenames = () => ({ ...renames });

/** Hoe een (standaard)afdeling nu heet: hernoemd, of samengevoegd met een andere na verwijderen. */
export function currentCategory(name) {
  if (!name || CATEGORIES.includes(name)) return name;
  return CATEGORIES.includes(renames[name]) ? renames[name] : OV;
}

/** Zelf toegevoegd: de app kan deze afdeling niet uit een productnaam raden. */
export const isOwnCategory = (name) => CATEGORIES.includes(name) && !DEFAULT_CATEGORIES.some((d) => currentCategory(d.name) === name);

/** Afdelingen van vóór v4.21 → waar de inhoud nu kan staan. De eerste geldt als de naam niets zegt. */
export const LEGACY_CATEGORIES = {
  'Zuivel, eieren & kaas': [ZU, KV],
  'Brood, ontbijt & beleg': [BR, OB, WK],
  'Pasta, rijst & wereldkeuken': [WK],
  'Conserven, soepen & sauzen': [CO],
  'Kruiden, specerijen & bakken': [WK, OB, NZ],
  'Olie, azijn & smaakmakers': [CO, FR],
  'Dranken & overig': [OV, FR, BW, KT, SN, NZ],
};

/** Sorteren in winkelvolgorde, daarbinnen op naam. */
export const categoryRank = (c) => { const i = CATEGORIES.indexOf(c); return i < 0 ? CATEGORIES.length : i; };
export const byStoreOrder = (a, b) => categoryRank(a.category) - categoryRank(b.category) || a.name.localeCompare(b.name, 'nl');
