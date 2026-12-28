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

export const CATEGORIES = [AGF, VV, KV, BR, OB, KT, WK, CO, SN, NZ, FR, BW, ZU, DV, OV];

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
