/* ===========================================================================
   Tonight's Menu — pure logic (no DOM). Imported by app.js and by the test suite.
   Everything here is a pure function so it can be unit-tested in Node.
   =========================================================================== */

// ── text helpers ─────────────────────────────────────────────────────────────
export const esc = (s) =>
  String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// Minimal inline markdown: *italic* / _italic_ -> <em>. Everything else escaped.
export const inlineMd = (s) => esc(s).replace(/(\*|_)(?=\S)([^*_]+?)\1/g, '<em>$2</em>');
export const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
// Minutes -> "35 min" / "1 hr" / "1 hr 15 min" (never "315 min").
export const fmtMin = (m) => {
  if (m == null) return '—';
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60), r = m % 60;
  return r ? `${h} hr ${r} min` : `${h} hr`;
};
export const VEG = new Set(['vegetarian', 'vegan']);

// ── quantity parsing & scaling ───────────────────────────────────────────────
const UNI_FRAC = { '½': 1 / 2, '⅓': 1 / 3, '⅔': 2 / 3, '¼': 1 / 4, '¾': 3 / 4, '⅕': 1 / 5, '⅖': 2 / 5, '⅗': 3 / 5, '⅘': 4 / 5, '⅙': 1 / 6, '⅚': 5 / 6, '⅛': 1 / 8, '⅜': 3 / 8, '⅝': 5 / 8, '⅞': 7 / 8 };
const FRAC_CLASS = '½⅓⅔¼¾⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞';
const QTY = `(?:\\d+\\s+\\d+\\/\\d+|\\d+\\/\\d+|\\d+(?:\\.\\d+)?[${FRAC_CLASS}]?|[${FRAC_CLASS}])`;
const QTY_RE = new RegExp(`^\\s*(${QTY})(?:\\s*[-–—]\\s*(${QTY}))?\\s+(.*)$`);
const FRAC_OUT = [[0, ''], [1 / 8, '⅛'], [1 / 4, '¼'], [1 / 3, '⅓'], [3 / 8, '⅜'], [1 / 2, '½'], [5 / 8, '⅝'], [2 / 3, '⅔'], [3 / 4, '¾'], [7 / 8, '⅞'], [1, '']];

export function parseNum(tok) {
  tok = String(tok).trim();
  let m;
  if ((m = tok.match(new RegExp(`^(\\d+)\\s*([${FRAC_CLASS}])$`)))) return +m[1] + UNI_FRAC[m[2]];
  if (UNI_FRAC[tok] != null) return UNI_FRAC[tok];
  if ((m = tok.match(/^(\d+)\s+(\d+)\/(\d+)$/))) return +m[1] + +m[2] / +m[3];
  if ((m = tok.match(/^(\d+)\/(\d+)$/))) return +m[1] / +m[2];
  if (/^\d*\.?\d+$/.test(tok)) return +tok;
  return null;
}

export function parseQty(text) {
  if (typeof text !== 'string') return { qty: null, hi: null, rest: String(text ?? '') };
  const m = text.match(QTY_RE);
  if (!m) return { qty: null, hi: null, rest: text };
  return { qty: parseNum(m[1]), hi: m[2] ? parseNum(m[2]) : null, rest: m[3] };
}

export function fmtQty(n) {
  if (n == null || n < 0) return '';
  const whole = Math.floor(n + 1e-9);
  const frac = n - whole;
  let best = FRAC_OUT[0], bd = Infinity;
  for (const f of FRAC_OUT) { const d = Math.abs(frac - f[0]); if (d < bd) { bd = d; best = f; } }
  let w = whole, fc = best[1];
  if (best[0] === 1) { w += 1; fc = ''; }
  if (w === 0 && fc === '') return n > 0 ? String(Math.round(n * 100) / 100) : '0';
  return (w > 0 ? String(w) : '') + fc;
}

export function scaleDisplay(item, factor) {
  if (item.qty == null) return item.rest; // unscalable (e.g. "Salt and pepper to taste")
  const lo = fmtQty(item.qty * factor);
  const hi = item.hi != null ? '–' + fmtQty(item.hi * factor) : '';
  return (lo + hi + ' ' + item.rest).trim();
}

export function clampServes(v) {
  const n = parseInt(v, 10);
  return isNaN(n) ? null : Math.max(1, Math.min(50, n));
}

// ── shopping-list classification (default checkbox state) ────────────────────
// Genuinely specialty items — kept CHECKED (you probably need to buy these).
const EXOTIC = /saffron|sumac|za'?atar|gochujang|gochugaru|harissa|ras el hanout|garam masala|dukkah|\bmiso\b|tahini|fish sauce|hoisin|oyster sauce|pomegranate molasses|tamarind|black garlic|truffle|furikake|togarashi|\bdashi\b|preserved lemon/;

// 'core'   basics everyone has (salt, oil, sugar, flour, water, butter) — unchecked, no flag
// 'pantry' common spices + standard condiments — unchecked, ⚑ flag (probably have, double-check)
// 'buy'    fresh produce, proteins, specialty items — checked
export function classify(text) {
  const t = String(text).toLowerCase();
  const fresh = /\bfresh\b/.test(t);
  if (
    /\bsalt\b/.test(t) ||
    /(black|white|ground|cracked|table)\s+pepper|peppercorns?|salt and pepper|freshly ground pepper/.test(t) ||
    (/\boil\b/.test(t) && !/oil-cured|oil-packed/.test(t)) ||
    (/\bsugar\b/.test(t) && !/sugar snap/.test(t)) ||
    (/\bbutter\b/.test(t) && !/butter lettuce|nut butter|peanut butter|almond butter/.test(t)) ||
    /\bwater\b/.test(t) ||
    /\bflour\b/.test(t) ||
    (/\bice\b/.test(t) && !/ice cream/.test(t)) ||      // ice is a given; ice cream you buy
    /cooking spray|non-?stick spray/.test(t) ||
    /\bfrom (both|the|those|these)\b|\breserved\b/.test(t)    // comes from another ingredient — nothing to buy
  ) return 'core';
  if (/\bgarden\b/.test(t)) return 'pantry';           // from their own garden — probably have it
  if (EXOTIC.test(t)) return 'buy';
  if (!fresh && /paprika|\bcumin\b|cayenne|chil[ie] (powder|flakes?)|chili flakes?|crushed red pepper|red pepper flakes?|cinnamon|nutmeg|allspice|cardamom|ground clove|\bcoriander\b|turmeric|garlic powder|onion powder|ground ginger|italian seasoning|old bay|curry powder|chili powder|chipotle|ancho|bay (leaf|leaves)|ground mustard|mustard powder|five spice|herbes de provence|dried (oregano|thyme|basil|rosemary|dill|parsley|sage|mint|tarragon|chives)/.test(t)) return 'pantry';
  if (/soy sauce|tamari|balsamic|red wine vinegar|white wine vinegar|rice (wine )?vinegar|apple cider vinegar|sherry vinegar|white vinegar|\bvinegar\b|\bhoney\b|maple syrup|dijon|whole-?grain mustard|yellow mustard|\bmustard\b|ketchup|mayonnaise|\bmayo\b|worcestershire|sriracha|hot sauce|sesame oil|vanilla extract|almond extract|baking soda|baking powder|cornstarch|corn ?starch|\bpanko\b|bread ?crumbs|tomato paste|\bbroth\b|\bstock\b|brown sugar|powdered sugar/.test(t)) return 'pantry';
  // Drink staples you almost certainly already have a bottle/jar of.
  if (/\bbitters\b|simple syrup|\bagave\b|grenadine|orgeat|\bsyrup\b/.test(t)) return 'pantry';
  return 'buy';
}

// ── ingredient normalization + smart merging (for the copied shopping list) ──
// Measure/portion words: the first one found becomes the line's unit; the rest drop.
// NB: slice/wedge/round/fillet are NOT here — they're preparations, handled below.
const MEASURE = new Set(['cup', 'cups', 'tbsp', 'tablespoon', 'tablespoons', 'tsp', 'teaspoon', 'teaspoons', 'oz', 'ounce', 'ounces', 'lb', 'lbs', 'pound', 'pounds', 'g', 'gram', 'grams', 'kg', 'ml', 'l', 'liter', 'liters', 'clove', 'cloves', 'can', 'cans', 'jar', 'jars', 'bottle', 'bottles', 'pinch', 'pinches', 'dash', 'dashes', 'handful', 'handfuls', 'sprig', 'sprigs', 'stalk', 'stalks', 'bunch', 'bunches', 'head', 'heads', 'ear', 'ears', 'bulb', 'bulbs', 'piece', 'pieces', 'strip', 'strips', 'stick', 'sticks', 'leaf', 'leaves', 'package', 'packages', 'pkg', 'quart', 'quarts', 'pint', 'pints', 'splash', 'splashes', 'barspoon', 'barspoons', 'part', 'parts']);
// Descriptors + preparations removed anywhere. "baby" is intentionally NOT here (kept distinct).
const DESC = new Set(['garden', 'steamed', 'thin', 'thick', 'good', 'best-quality', 'high-quality', 'good-quality', 'heaping', 'inch', 'thumb', 'small', 'medium', 'large', 'jumbo', 'mini', 'extra', 'fresh', 'dried', 'canned', 'ground', 'whole', 'ripe', 'raw', 'cooked', 'skinless', 'boneless', 'skin-on', 'skin', 'peeled', 'seeded', 'deseeded', 'deveined', 'drained', 'rinsed', 'packed', 'toasted', 'softened', 'melted', 'divided', 'plus', 'minced', 'chopped', 'finely', 'coarsely', 'roughly', 'diced', 'sliced', 'thinly', 'thickly', 'halved', 'quartered', 'crumbled', 'grated', 'shredded', 'julienned', 'cubed', 'freshly', 'trimmed', 'torn', 'smashed', 'pitted', 'husked', 'shucked', 'cut', 'into', 'bite', 'size', 'bite-size', 'florets', 'floret', 'fillet', 'fillets', 'filet', 'filets', 'very', 'to', 'taste', 'for', 'garnish', 'serving', 'of', 'a', 'an', 'the', 'and', 'about', 'approximately', 'each', 'more', 'as', 'needed']);
// Preparations that imply a derived form: removed from the name; recorded as `prep`.
const DERIVED = new Set(['juice', 'zest', 'peel', 'rind', 'slice', 'slices', 'wedge', 'wedges', 'round', 'rounds', 'wheel', 'wheels', 'twist', 'twists']);
const GENERIC_TAIL = new Set(['cheese']);
// Words that can't stand alone as the thing you buy ("crushed or whole tomatoes").
const ALT_ADJ = new Set(['crushed', 'stewed', 'frozen', 'red', 'green', 'yellow', 'orange', 'white', 'black', 'sweet', 'hot', 'plain', 'regular', 'smoked', 'light', 'dark']);                  // "feta cheese" -> feta
const KEEP_PLURAL = new Set(['greens', 'beans', 'peas', 'oats', 'grits', 'sprouts', 'noodles', 'asparagus', 'couscous', 'hummus', 'molasses', 'chives', 'baileys', 'bitters']);
const HERBS = new Set(['thyme', 'rosemary', 'sage', 'dill', 'parsley', 'cilantro', 'mint', 'basil', 'tarragon', 'chive', 'oregano', 'marjoram']);
const SPELL = { filet: 'fillet', filets: 'fillet', fillets: 'fillet', yoghurt: 'yogurt' };

function singular(w) {
  if (KEEP_PLURAL.has(w) || w.length <= 3) return w;
  if (w.endsWith('oes')) return w.slice(0, -2);     // tomatoes -> tomato
  if (w.endsWith('ies')) return w.slice(0, -3) + 'y'; // berries -> berry
  if (w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1);
  return w;
}
function detectPrep(t) {
  if (/\bjuiced?\b/.test(t)) return 'juice';
  if (/\bzest(ed)?\b/.test(t)) return 'zest';
  if (/\b(slice|sliced|slices|wedge|wedges|round|rounds)\b/.test(t)) return 'slice';
  return 'whole';
}
function nameTokens(seg) {
  let unit = '';
  const name = [];
  for (let w of seg.replace(/[^a-z0-9\s-]/g, ' ').split(/\s+/).filter(Boolean)) {
    if (/^[\d/.-]+$/.test(w)) continue;            // stray numbers
    w = SPELL[w] || w;
    if (MEASURE.has(w)) { if (!unit) unit = w; continue; }
    if (DESC.has(w) || DERIVED.has(w)) continue;
    name.push(singular(w));
  }
  return { unit, name };
}

// Reduce an ingredient (text after its quantity) to { key, display, unit, prep, count }.
// Two ingredients merge iff their `key` matches. `prep`/`count` feed the yield rules.
export function normalizeIngredient(rest) {
  const raw = String(rest);
  // Fold accents first (Kahlúa -> kahlua, Bénédictine -> benedictine) so names survive tokenizing.
  let t = raw.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\([^)]*\)/g, ' ');
  const prep = detectPrep(t);
  t = t.replace(/\b(zest|juice|peel|rind)\s+of\s+/g, ' ').split(',')[0]; // drop the prep clause
  const numTok = t.match(new RegExp(`(\\d+\\s+\\d+/\\d+|\\d+/\\d+|\\d+(?:\\.\\d+)?|[${FRAC_CLASS}])`));
  const count = numTok ? parseNum(numTok[0]) : null;
  t = t.replace(/\bfresh or frozen\b/g, ' ').replace(/\b(eggs?) plus [\d½]+ (yolk|white)s?\b/g, '$1').replace(/\beggs? (yolk|white)s?\b/g, 'egg');
  const alts = t.split(/\s+or\s+|\s*\/\s*/);          // "A or B" -> first option (+ borrow noun)
  let { unit, name } = nameTokens(alts[0]);
  if (alts.length > 1) {
    const last = nameTokens(alts[alts.length - 1]);
    // "2 large or 4 medium tomatoes", "1 can crushed or whole tomatoes": A has no noun of its own.
    if (!name.length) name = last.name;
    else if (name.every((w) => ALT_ADJ.has(w)) && last.name.length) {
      const head = last.name[last.name.length - 1];
      if (!name.includes(head)) name = name.concat(head);
    } else if (last.name.length > name.length) {
      const head = last.name[last.name.length - 1];
      if (!name.includes(head)) name = name.concat(head);
    }
  }
  // Bitters: every variant (Angostura, aromatic, orange, "a dash of bitters") is just one
  // bottle to buy — collapse them all to a single "bitters" line. (Match the raw text:
  // singular() would have already turned "bitters" into "bitter" in `name`.)
  if (/\bbitters\b/.test(t)) return { key: 'bitters', display: 'bitters', unit: '', prep: 'whole', count };
  // "feta cheese" and "feta" should MERGE, but "blue cheese" must not display as "blue".
  // So drop a generic trailing noun (cheese) from the KEY only, keeping it in the display.
  const display = name.join(' ') || raw.trim();
  const keyWords = name.length > 1 && GENERIC_TAIL.has(name[name.length - 1]) ? name.slice(0, -1) : name;
  return { key: [...new Set(keyWords)].sort().join(' '), display, unit, prep, count };
}

// Optional ingredients ("Optional: …" / "… (optional)") get their own copy section.
export function isOptional(line) {
  return /^\s*optional\b/i.test(String(line)) || /\(optional\)/i.test(String(line));
}
function cleanOptional(line) {
  return String(line).replace(/^\s*optional\s*:?\s*/i, '').replace(/\s*\(optional\)/i, '').trim();
}

const UNIT_ALIAS = { lbs: 'lb', pound: 'lb', pounds: 'lb', ounce: 'oz', ounces: 'oz', grams: 'g', gram: 'g' };
const fmtUnit = (q, unit) => (fmtQty(q) + (unit ? ' ' + (UNIT_ALIAS[unit] || unit) : '')).trim();

// ── purchasable units ────────────────────────────────────────────────────────
// A shopping list says what to put in the cart, not how to measure it. You can't
// buy a tablespoon of cheese or a quarter-cup of onion, so a kitchen sub-measure
// of a whole good rounds UP to the smallest thing a store actually sells — a bunch
// of cilantro, a package of feta, one onion. Weight (lb/oz) and real containers
// (can/jar/bottle/head/bunch…) are already purchasable, so they pass through.
const WEIGHT_UNITS = new Set(['oz', 'ounce', 'lb', 'pound', 'g', 'gram', 'kg', 'mg', 'ml', 'l', 'liter']);
const CONTAINER_UNITS = new Set(['can', 'jar', 'bottle', 'package', 'pkg', 'bag', 'box', 'stick',
  'block', 'carton', 'tub', 'head', 'bunch', 'bulb', 'ear', 'pint', 'quart', 'stalk', 'loaf']);
// Classify a parsed unit: 'count' (bare number, no unit), 'weight' or 'container'
// (both purchasable as-is), or 'sub' (a kitchen fraction of some whole good).
function unitKind(unit) {
  const u = String(unit || '').replace(/s$/, '').replace(/^loave$/, 'loaf');
  if (u === '') return 'count';
  if (WEIGHT_UNITS.has(u)) return 'weight';
  if (CONTAINER_UNITS.has(u)) return 'container';
  return 'sub';
}

function genericLine(g) {
  const byUnit = new Map();
  for (const e of g.entries) {
    if (unitKind(e.unit) === 'sub') continue;   // drop kitchen fractions — you buy the whole thing
    const uk = (e.unit || '').replace(/s$/, '');
    if (!byUnit.has(uk)) byUnit.set(uk, { qty: 0, unit: e.unit, hasQty: false });
    const u = byUnit.get(uk);
    if (e.qty != null) { u.qty += e.qty; u.hasQty = true; }
  }
  // Weight can be fractional (¾ lb); a can, bunch, bulb, or bare count is bought whole.
  const parts = [...byUnit.values()].filter((u) => u.hasQty)
    .map((u) => fmtUnit(unitKind(u.unit) === 'weight' ? u.qty : Math.max(1, Math.ceil(u.qty - 1e-9)), u.unit));
  // A plain count of a countable thing reads plural: "2 chicken breasts".
  const only = [...byUnit.values()].filter((u) => u.hasQty);
  const display = only.length === 1 && unitKind(only[0].unit) === 'count' && Math.ceil(only[0].qty - 1e-9) > 1
    ? pluralize(g.display) : g.display;
  return parts.length ? `${parts.join(' + ')} ${display}`.trim() : g.display;
}

// Garlic: collect cloves and express as bulbs (~10 cloves/bulb) — what you actually buy.
function garlicRule(g) {
  let cloves = 0;
  for (const e of g.entries) {
    const u = (e.unit || '').replace(/s$/, '');
    if (u === 'bulb' || u === 'head') cloves += (e.qty ?? 1) * 10;
    else cloves += e.qty ?? 1;                       // cloves, or a bare count
  }
  cloves = Math.max(1, Math.round(cloves));             // never "(≈0 cloves)" at small servings
  const bulbs = Math.max(1, Math.ceil(cloves / 10));
  return `${bulbs} bulb${bulbs !== 1 ? 's' : ''} garlic (≈${cloves} clove${cloves !== 1 ? 's' : ''})`;
}

// Citrus: estimate whole fruit. Juiced fruit also yields zest; sliced/whole fruit can't be
// juiced. ~3 tbsp juice and ~1 tbsp zest per lemon/lime.
function citrusRule(g) {
  const fruit = g.display;
  let juice = 0, zest = 0, whole = 0;
  for (const e of g.entries) {
    const u = (e.unit || '').replace(/s$/, ''), q = e.qty;
    if (e.prep === 'juice') juice += u === 'tbsp' ? (q ?? 3) / 3 : u === 'tsp' ? (q ?? 9) / 9 : u === 'cup' ? (q ?? 0) * 16 / 3 : (q ?? 1);
    else if (e.prep === 'zest') zest += u === 'tsp' ? (q ?? 3) / 3 : (q ?? 1);
    else whole += q ?? 1;
  }
  const jl = Math.ceil(juice - 1e-9), wl = Math.ceil(whole - 1e-9), zl = Math.ceil(zest - 1e-9);
  const n = Math.max(1, jl + wl + Math.max(0, zl - (jl + wl)));
  return `${n} ${fruit}${n !== 1 ? 's' : ''}`;
}

// Fresh herbs are sold in bunches regardless of the small amount a recipe calls for.
function herbRule(g) {
  let cups = 0;
  for (const e of g.entries) if ((e.unit || '').replace(/s$/, '') === 'cup') cups += e.qty ?? 0;
  const b = Math.max(1, Math.ceil(cups));
  return `${b} bunch${b !== 1 ? 'es' : ''} ${g.display}`;
}

// Bitters are bought by the bottle and used by the dash — quantity is meaningless on a list.
function bittersRule() {
  return 'bitters';
}
const BOTTLE_RE = /\b(rum|vodka|gin|tequila|mezcal|whiske?y|bourbon|scotch|rye|brandy|cognac|vermouth|liqueur|amaro|aperol|campari|prosecco|champagne|cava|wine|cointreau|triple sec|curacao|chartreuse|sherry|marsala|madeira|port|kahl|irish cream|sake|chambord|amaretto|limoncello|maraschino|cachaca|pisco|kahlua|benedictine|falernum|grenadine|drambuie|frangelico|galliano|grand marnier|club soda|soda water|tonic|ginger beer|ginger ale)\b|creme de/;
const OZ_PER = { oz: 1, ounce: 1, cup: 8, tbsp: 0.5, tablespoon: 0.5, tsp: 1 / 6, teaspoon: 1 / 6, ml: 1 / 29.57, l: 33.8, liter: 33.8, splash: 0.25, dash: 1 / 32, barspoon: 1 / 6, part: 1 };
function bottleRule(g) {
  let oz = 0;
  for (const e of g.entries) {
    const u = String(e.unit || '').replace(/s$/, '');
    if (u === 'bottle') oz += (e.qty ?? 1) * 25.4;
    else oz += (e.qty ?? 0) * (OZ_PER[u] ?? 0);
  }
  const n = Math.max(1, Math.ceil(oz / 25.4 - 1e-9));
  return `${n} bottle${n === 1 ? '' : 's'} ${g.display}`;
}

// Scallions/green onions are sold by the bunch (~7 stalks), like garlic's cloves→bulb.
function scallionRule(g) {
  let stalks = 0;
  for (const e of g.entries) {
    const k = unitKind(e.unit);
    if (k === 'count' || k === 'container') stalks += e.qty ?? 1;  // a sliced-tbsp is part of a bunch
  }
  const b = Math.max(1, Math.ceil(stalks / 7));
  return `${b} bunch${b !== 1 ? 'es' : ''} ${g.display}`;
}

// Purchase profiles: an ingredient's display name → the noun you actually buy it in.
// '' means the item is itself the count noun (an onion, an avocado). Order matters —
// the FIRST match wins, so put the specific forms (cherry tomato, canned tomato)
// before the generic one (tomato). To fix a mis-shopped item, add/adjust a row here.
const PURCHASE = [
  [/\bbaby bok choy\b/, 'head'],
  [/\b(heavy cream|whipping cream|half-and-half|buttermilk)\b|^(whole |2% |skim )?milk$/, 'carton'],
  [/\b(coconut cream|cream coconut|cream of coconut)\b/, 'can'],
  [/^(?!.*\b(pita|naan|lavash|flat|tortilla|corn|crumb)).*\b(sourdough|baguette|ciabatta|bread)\b/, 'loaf'],
  [/\bgrapefruit\b/, ''],
  [/\b(cauliflower|broccoli(?!ni)|cabbage|lettuce|romaine|radicchio|iceberg|endive)\b/, 'head'],
  [/\b(cherry|grape)\b.*\btomato|\btomato\w*\b.*\b(cherry|grape)\b|\b(blueberr|raspberr|strawberr|blackberr)\w+/, 'pint'],
  [/\b(olive(?!s? oil)|caper|artichoke|sun-?dried tomato|roasted red pepper|pepperoncini|pickle)\w*/, 'jar'],
  [/\b(coconut milk|chickpea|garbanzo|(black|kidney|cannellini|white|pinto|refried) bean|lentil|tomato (paste|puree|sauce)|(crushed|diced|whole|stewed|canned) tomato|adobo|pumpkin pur)\w*/, 'can'],
  [/\b(cheese|feta|mozzarella|cheddar|parmesan|parmigiano|gruy|swiss cheese|goat cheese|cotija|queso|ricotta|mascarpone|monterey|provolone|gouda|brie|manchego|pecorino|halloumi|paneer|burrata)\b/, 'package'],
  [/\b(tortilla|pita|naan|wrap|phyllo|filo|puff pastry|wonton|dumpling wrapper|tofu|tempeh|pasta|spaghetti|linguine|fettuccine|penne|noodle|orzo|couscous|\brice\b|quinoa|farro|barley|almond|walnut|pecan|cashew|peanut|pistachio|pine nut|hazelnut|macadamia|(sesame|sunflower|pumpkin) seed|raisin|date|dried (apricot|cranberr|cherr|fig)|cranberr|shredded coconut)\w*/, 'package'],
  [/\b(ginger|lemongrass|galangal|turmeric root|horseradish root)\b/, 'piece'],
  [/\b(asparagus|kale|chard|collard|watercress|spinach|arugula|bok choy|swiss chard)\b/, 'bunch'],
  [/\b(onion|shallot|leek|bell pepper|banana pepper|jalape|serrano|habanero|poblano|anaheim|(chile|chili) pepper|cucumber|zucchini|squash|eggplant|aubergine|carrot|potato|yam|beet|turnip|radish|parsnip|avocado|apple|pear|mango|peach|nectarine|plum|orange|banana|pineapple|kiwi|tomato|egg)\b/, ''],
];

// Pluralize a container noun (bunch→bunches) or a count-noun phrase's last word
// (red onion→red onions, cherry tomato→cherry tomatoes).
function pluralNoun(n) {
  if (n === 'loaf') return 'loaves';
  return /(s|sh|ch|x|z)$/.test(n) ? n + 'es' : n + 's';
}
function pluralize(phrase) {
  const parts = String(phrase).split(' ');
  const w = parts[parts.length - 1];
  const irr = { tomato: 'tomatoes', potato: 'potatoes', leaf: 'leaves', loaf: 'loaves', anise: 'anise', fish: 'fish' };
  parts[parts.length - 1] = irr[w]
    || (/(s|sh|ch|x|z)$/.test(w) ? w + 'es'
      : /[^aeiou]y$/.test(w) ? w.slice(0, -1) + 'ies'
      : w + 's');
  return parts.join(' ');
}

// Generic purchasable line for a profiled group: count whole units (bare counts +
// real containers), while sub-measures (tsp/tbsp/cup…) are a fraction of one unit
// and floor to a single item — you still have to buy one.
// Small things sold many-to-a-container read plural ("1 jar capers"), unlike "1 head broccoli".
const MANY_IN_CONTAINER = /^(olive|caper|tomato|seed|almond|walnut|pecan|cashew|peanut|pistachio|raisin|date|chickpea|bean|lentil|cranberry|blueberry|raspberry|strawberry|blackberry|berry|pepperoncini|pickle|artichoke|pepita|chip|noodle|tortilla)$/;
const manyDisplay = (display) => {
  const words = String(display).split(' ');
  return MANY_IN_CONTAINER.test(words[words.length - 1]) ? pluralize(display) : display;
};

// Roughly how many pieces come in one package, for things recipes count by the piece.
const PACK_SIZE = [[/tortilla/, 10], [/\b(pita|naan|flatbread|wrap)/, 6], [/wonton|dumpling wrapper|rice paper/, 40],
  [/\bolive/, 30], [/\bcaper/, 100], [/\bdate/, 12]];

function purchaseLine(noun) {
  return (g) => {
    let whole = 0, saw = false;
    for (const e of g.entries) {
      saw = true;
      const k = unitKind(e.unit);
      const u = String(e.unit || '').replace(/s$/, '');
      const perPack = noun && k === 'count' ? (PACK_SIZE.find(([re]) => re.test(g.display)) || [])[1] : null;
      if (noun === 'piece' && (/\binch|\bthumb/.test(e.rest || '') || e.prep === 'slice')) whole += 1;   // "3-inch piece" / "6 slices" = 1 piece
      else if (perPack) whole += (e.qty ?? 1) / perPack;    // 8 tortillas -> 1 package, not 8
      else if (k === 'count' || k === 'container' || u === noun) whole += e.qty ?? 1;
      else if (noun === 'pint' && u === 'cup') whole += (e.qty ?? 0) / 2;   // ~2 cups per pint
      // else: a sub-measure — contributes nothing beyond the 1-unit floor below
    }
    let n = Math.ceil(whole - 1e-9);
    if (n < 1) n = saw ? 1 : 0;
    if (noun === '') return `${n} ${n === 1 ? g.display : pluralize(g.display)}`;
    return `${n} ${n === 1 ? noun : pluralNoun(noun)} ${manyDisplay(g.display)}`;
  };
}

// Fish (or chicken) bought as counted fillets at the counter.
const FILLET_RE = /\bfill?ets?\b/i;
const EACH_RE = /\(\s*(?:about\s+)?([\d½¼¾⅓⅔.]+(?:\s*[–-]\s*[\d½¼¾⅓⅔.]+)?\s*oz)\s+each\s*\)/i;
function isFilletGroup(g) {
  return g.entries.length > 0 && g.entries.every((e) => FILLET_RE.test(e.rest || '') && unitKind(e.unit) === 'count');
}
function filletLine(g) {
  const n = Math.max(1, Math.ceil(g.entries.reduce((sum, e) => sum + (e.qty ?? 1), 0) - 1e-9));
  // Only state a size when every merged line agrees on it.
  const sizes = [...new Set(g.entries.map((e) => (String(e.rest).match(EACH_RE) || [])[1] || null))];
  const size = sizes.length === 1 && sizes[0] ? ` (about ${sizes[0].replace(/\s*-\s*/, '–')} each)` : '';
  // "filet mignon" is a cut, not a fillet of something: "2 filet mignon steaks".
  if (g.entries.some((e) => /filet mignon/i.test(e.rest || ''))) return `${n} filet mignon steak${n === 1 ? '' : 's'}${size}`;
  return `${n} ${g.display} fillet${n === 1 ? '' : 's'}${size}`;
}

const PANTRY_PRODUCT = /\b(vinegar|oil|powder|flour|salt|sauce|paste|extract|syrup|broth|stock|seasoning|spice|nectar|preserves?|jam|chips|water|juice concentrate)$/;

function ruleFor(key, display) {
  if (key === 'garlic') return garlicRule;
  if (key === 'bitters') return bittersRule;
  if (BOTTLE_RE.test(display) && !/vinegar|rice wine|cooking/.test(display)) return bottleRule;
  if (/\bsyrup\b|caramel sauce|chocolate sauce|\bespresso\b|\bcoffee\b/.test(display)) return (g) => g.display;
  if (display === 'lemon' || display === 'lime') return citrusRule;
  if (HERBS.has(key)) return herbRule;
  if (/\b(scallion|green onion)\b/.test(display)) return scallionRule;
  if (PANTRY_PRODUCT.test(display)) return null;          // generic: name (+ any weight/container)
  const hit = PURCHASE.find(([re]) => re.test(display));
  if (hit) return purchaseLine(hit[1]);
  return null;
}

// Build the merged shopping list from checked entries ({ qty (scaled), rest }).
// Returns { lines, optional }. Identical ingredients merge; staple filtering is upstream.
export function buildShoppingList(entries) {
  const groups = new Map();
  const optional = [];
  for (const e of entries) {
    if (isOptional(e.rest)) { optional.push(cleanOptional(e.rest)); continue; }
    const n = normalizeIngredient(e.rest);
    const k = n.key || n.display;
    if (!groups.has(k)) groups.set(k, { display: n.display, entries: [] });
    const qty = e.qty != null ? e.qty : n.count;
    groups.get(k).entries.push({ qty, unit: n.unit, prep: n.prep, rest: e.rest });
  }
  const lines = [];
  for (const [k, g] of groups) {
    if (isFilletGroup(g)) { lines.push(filletLine(g)); continue; }
    // Dried herbs are a jar in the spice rack, not a fresh bunch.
    if (HERBS.has(k) && g.entries.every((e) => /\bdried\b/i.test(e.rest || ''))) { lines.push(`dried ${g.display}`); continue; }
    const rule = ruleFor(k, g.display);
    lines.push(rule ? rule(g) : genericLine(g));
  }
  return { lines, optional: [...new Set(optional)] };
}

// ── aisles: group the merged list the way a store is laid out ────────────────
// aisleFor() files a normalized ingredient name into one store section. First match
// wins, so the specific forms sit above the generic ones (vinegar/fish sauce/coconut
// milk are Pantry before "wine"/"fish"/"milk" can claim them; "bell pepper" is Produce
// but "black pepper" is Spices). To fix a mis-filed item, add or reorder a row here.
export const AISLES = ['Produce', 'Meat & Fish', 'Dairy & Eggs', 'Bakery', 'Pantry', 'Spices', 'Frozen', 'Bar', 'Other'];
const AISLE_RULES = [
  ['Frozen', /ice cream|^frozen\b|^(crushed |cracked |pebble )?ice$/],
  ['Pantry', /\boils?\b|cream (of )?coconut|giardiniera|horseradish|curry paste|doubanjiang|\bmirin\b|caramel sauce|\bcoffee\b|vinegar|fish sauce|oyster sauce|soy sauce|tamari|coconut (milk|cream|aminos)|(peanut|almond|nut) butter|tomato (paste|sauce|puree|purée)|(canned|crushed|diced|whole peeled|fire-roasted|stewed) tomato|sun-?dried|chil[ie] (sauce|crisp|oil)|hot sauce|sriracha|gochujang|harissa|\bmiso\b|tahini|hoisin|worcestershire|chipotles? in adobo|\badobo\b|broth|stock|bouillon|ketchup|mayo|mustard(?! seed| powder| green)|honey|maple syrup|molasses|agave|allulose|jam|preserves?|pickled|cooking spray/],
  ['Spices', /\b(kosher |sea |flaky |smoked )?salt\b|peppercorns?|(black|white|ground|cracked) pepper|^pepper$|paprika|\bcumin\b|cayenne|chil[ie] (powder|flakes?)|red pepper flakes?|crushed red pepper|cinnamon|nutmeg|allspice|cardamom|ground (clove|ginger|coriander|mustard|turmeric|cinnamon)|coriander seed|\bturmeric\b(?! root)|garlic powder|onion powder|italian seasoning|old bay|curry powder|garam masala|five[- ]spice|za'?atar|\bsumac\b|bay lea(f|ves)|saffron|seasoning|achiote|annatto|chipotle (chile )?powder|ancho (chile )?powder|(fennel|mustard|cumin|caraway|celery|coriander|nigella) seeds?|star anise|cream of tartar|herbes de provence|dried (oregano|thyme|basil|rosemary|dill|parsley|sage|mint|tarragon|chives|chile|chili|chiles)|mustard powder|vanilla|extract|baking (soda|powder)|\byeast\b|cornstarch|corn ?starch|gelatin|cloves?$|^bay$|fenugreek|gochugaru|aleppo|taj[ií]n|taj n|^coriander$/],
  ['Bar', /\b(rum|vodka|gin|tequila|mezcal|whiske?y|bourbon|scotch|rye whiskey|brandy|cognac|armagnac|vermouth|liqueur|amaro|aperol|campari|prosecco|champagne|cava|sparkling wine|wine|beer|lager|bitters|cointreau|triple sec|curacao|curaçao|chartreuse|absinthe|sherry|marsala|madeira|port|cachaca|cachaça|pisco|kahlua|kahlúa|creme de|crème de|club soda|soda water|tonic|ginger beer|ginger ale|orgeat|grenadine|falernum|simple syrup|demerara syrup|cola|espresso|sake|irish cream|baileys?|kahl|chambord|b[eé]n[eé]dictine|dictine|drambuie|frangelico|amaretto|limoncello|st[- ]germain|maraschino)\b/],
  ['Meat & Fish', /\b(chicken|beef|steak|sirloin|ribeye|rib-eye|strip|tenderloin|flank|skirt|brisket|chuck|short rib|sausage|chorizo|bacon|pancetta|prosciutto|pork|salmon|cod|halibut|snapper|tuna|trout|sea bass|branzino|bass|tilapia|mahi|swordfish|haddock|white fish|whitefish|fish|shrimp|prawn|scallop|clam|mussel|crab|lobster|squid|calamari|octopus|anchov)\w*/],
  ['Dairy & Eggs', /\b(milk|cream|half-and-half|half and half|butter(?! lettuce)|cheese|feta|parmesan|parmigiano|pecorino|mozzarella|burrata|ricotta|mascarpone|yogurt|yoghurt|crema|cr[eè]me fra[iî]che|buttermilk|ghee|cotija|queso|paneer|halloumi|gruy[eè]re|cheddar|gouda|manchego|eggs?|egg yolks?|egg whites?)\b/],
  ['Bakery', /\b(bread|baguette|buns?|rolls?|pitas?|naan|tortillas?(?! chips?)|lavash|ciabatta|brioche|sourdough|croissants?|wraps?|english muffins?|pizza dough|puff pastry|phyllo|filo|pie crust)\b/],
  ['Produce', /\b(lettuce|romaine|greens|mesclun|arugula|spinach|kale|chard|collards?|bok choy|cabbage|watercress|endive|radicchio|frisee|frisée|onions?|shallots?|leeks?|scallions?|green onions?|garlic|ginger|lemongrass|galangal|turmeric root|(bell|banana|chile|chili|hot|sweet|shishito|padron|fresno|thai|red|green|yellow|orange) peppers?|spring mix|herbs?\b|jalape|serrano|habanero|poblano|anaheim|chiles?|chilis?|tomato|tomatillo|cucumber|zucchini|squash|eggplant|aubergine|carrot|celery|potato|yam|beet|radish|turnip|parsnip|broccoli|broccolini|cauliflower|asparagus|green beans?|haricots?|snap peas?|snow peas?|peas|corn|mushroom|avocado|lemon|lime|orange|grapefruit|apple|pear|banana|mango|pineapple|peach|nectarine|plum|apricot|cherr|berr|grapes?|figs?|pomegranate|melon|watermelon|kiwi|papaya|cilantro|parsley|basil|mint|dill|thyme|rosemary|sage|tarragon|chives?|oregano|marjoram|herbs|fennel|sprouts|brussels|okra|jicama|plantain|pumpkin|edamame|microgreens|bean sprouts|lemon ?grass)\w*/],
  ['Pantry', /\b(pasta|spaghetti|linguine|fettuccine|penne|rigatoni|orzo|noodles?|udon|soba|ramen|couscous|rice|quinoa|farro|barley|bulgur|lentils?|beans?|chickpeas?|garbanzo|flour|sugar|syrup|oil|olives?|capers?|artichoke|roasted red peppers?|pickles?|almonds?|walnuts?|pecans?|cashews?|peanuts?|pistachios?|pine nuts?|\bnuts?\b|pepitas?|hazelnuts?|macadamia|seeds?|raisins?|dates?|dried|cranberr|coconut|panko|bread ?crumbs|chocolate|cocoa|oats|cornmeal|polenta|grits|tortilla chips?|chips|crackers|tofu|tempeh|nutritional yeast|salsa|stock|wonton|rice paper|cornflakes|graham|marshmallow|pumpkin pur)\w*/],
];
export function aisleFor(name) {
  const t = String(name || '').toLowerCase().trim();
  const hit = AISLE_RULES.find(([, re]) => re.test(t));
  return hit ? hit[0] : 'Other';
}

// The merged list grouped by aisle, keeping track of which source rows each merged line
// came from (so one checkbox can tick every recipe's line for it).
//   rows: [{ id, qty (scaled), rest, optional, cat }]
//   → { aisles: [{ aisle, items: [{ key, line, ids, cats, count }] }], optional: [{ line, ids }] }
export function groupByAisle(rows) {
  const groups = new Map();
  const optional = [];
  for (const r of rows) {
    if (r.optional) { optional.push({ line: cleanOptional(r.rest), ids: [r.id] }); continue; }
    const n = normalizeIngredient(r.rest);
    const key = n.key || n.display;
    if (!groups.has(key)) groups.set(key, { key, display: n.display, rows: [] });
    groups.get(key).rows.push(r);
  }
  const by = new Map(AISLES.map((a) => [a, []]));
  for (const g of groups.values()) {
    const { lines } = buildShoppingList(g.rows.map((r) => ({ qty: r.qty, rest: r.rest })));
    by.get(aisleFor(g.display)).push({
      key: g.key, display: g.display, line: lines[0] || g.display,
      ids: g.rows.map((r) => r.id), cats: g.rows.map((r) => r.cat), count: g.rows.length,
    });
  }
  const aisles = AISLES
    .map((aisle) => ({ aisle, items: by.get(aisle).sort((a, b) => a.display.localeCompare(b.display)) }))
    .filter((a) => a.items.length);
  return { aisles, optional };
}

// Same as buildShoppingList, but the lines come out in store order (aisle by aisle) —
// what the copied / Reminders / shared list uses. Bullets stay flat (no aisle headers),
// so the Reminders Shortcut still makes exactly one reminder per item.
export function buildAisleList(entries) {
  const by = new Map(AISLES.map((a) => [a, []]));
  const opt = [];
  for (const e of entries) {
    if (isOptional(e.rest)) { opt.push(e); continue; }
    by.get(aisleFor(normalizeIngredient(e.rest).display)).push(e);
  }
  const lines = AISLES.flatMap((a) => {
    const { lines: ls } = buildShoppingList(by.get(a));
    return ls.sort((x, y) => x.replace(/^[\d\s½⅓⅔¼¾⅛.\/–-]+/, '').localeCompare(y.replace(/^[\d\s½⅓⅔¼¾⅛.\/–-]+/, '')));
  });
  return { lines, optional: buildShoppingList(opt).optional };
}

// Format the shopping list for the clipboard.
//   'dash'     -> "- item"          (universal: plaintext / RTF / markdown)
//   'checkbox' -> "- [ ] item"      (markdown task list)
//   'plain'    -> "item"            (no bullets — one reminder/line per item, for
//                                     handoff to Shortcuts or the share sheet)
export function formatShoppingList({ lines, optional }, format = 'dash') {
  if (format === 'plain') return [...lines, ...optional.map((l) => `${l} (optional)`)].join('\n');
  const bullet = format === 'checkbox' ? '- [ ] ' : '- ';
  const out = lines.map((l) => bullet + l);
  if (optional.length) out.push('', 'Optional:', ...optional.map((l) => bullet + l));
  return out.join('\n');
}

// Detects iOS/iPadOS Safari — the only platform with the `shortcuts://` deep link
// used to hand the shopping list to Apple Reminders. iPadOS Safari reports its
// platform as 'MacIntel', so a touch-capable "Mac" is treated as an iPad.
export function isIOSSafari(nav) {
  if (!nav) return false;
  const ua = nav.userAgent || '';
  if (/iPad|iPhone|iPod/.test(ua)) return true;
  return nav.platform === 'MacIntel' && nav.maxTouchPoints > 1;
}

// Per-recipe scaled shopping rows (pure; used by the overlay and by tests).
// When a variant is active (the 1C toggle), the list shops for the variant's
// swapped lines, not the as-written ones.
export function shopSectionsForRecipe(recipe, target, variant = null) {
  const factor = target / (recipe.serves || target);
  const sections = variant ? applyVariantToSections(recipe.ingredients, variant) : null;
  return (recipe.ingredients || []).map((sec, si) => ({
    section: sec.section || null,
    items: (sec.items || []).map((line, ii) => {
      const text = sections ? sections[si].items[ii].text : line;
      const p = parseQty(text);
      const cat = classify(text);
      const item = { qty: p.qty, hi: p.hi, rest: p.rest, serves: recipe.serves || target, cat, optional: isOptional(text) };
      return { ...item, display: scaleDisplay(item, factor) };
    }),
  }));
}

// ── filtering ────────────────────────────────────────────────────────────────
export function bucketMatch(total, bucket) {
  const lo = bucket.min ?? -Infinity, hi = bucket.max ?? Infinity;
  return total > lo && total <= hi;
}

// filters: { category, protein, course, methods, heat, cuisine, time } each a Set,
// plus `plan` — a Map of plan id -> 'ok' (great + okay) | 'great' (great fits only).
// Plan selections AND together ("kidney AND heart friendly"), unlike the OR-within-
// group behavior of the other facets — that's the useful health question.
export function recipeMatches(r, { q, filters, cuisineGroups = {}, proteinGroups = {}, timeBuckets = [], planVerdicts = null, cartOnly = false, selected = null }) {
  // "In cart" view: narrow the grid to just the selected recipes (for reviewing/pruning
  // the shopping list without scrolling the whole menu).
  if (cartOnly && !(selected && selected.has(r.slug))) return false;
  if (filters.plan?.size) {
    for (const [id, mode] of filters.plan) {
      const v = planVerdicts?.get(r.slug)?.[id];
      if (!v || v === 'avoid' || (mode === 'great' && v !== 'optimal')) return false;
    }
  }
  // Food facets
  if (filters.category?.size && !filters.category.has(r.category)) return false;
  if (filters.protein?.size) {
    const ok = filters.protein.has(r.protein) || [...filters.protein].some((s) => proteinGroups[s]?.includes(r.protein));
    if (!ok) return false;
  }
  if (filters.course?.size && !filters.course.has(r.course)) return false;
  if (filters.cuisine?.size) {
    const ok = filters.cuisine.has(r.cuisine) || [...filters.cuisine].some((s) => cuisineGroups[s]?.includes(r.cuisine));
    if (!ok) return false;
  }
  // Drink facets
  if (filters.base?.size && !filters.base.has(r.base)) return false;
  if (filters.family?.size && !filters.family.has(r.family)) return false;
  if (filters.strength?.size && !filters.strength.has(r.strength)) return false;
  if (filters.tags?.size && !(r.tags || []).some((t) => filters.tags.has(t))) return false;
  // Shared facets
  if (filters.heat?.size && !filters.heat.has(r.heat)) return false;
  if (filters.methods?.size && !(r.methods || []).some((m) => filters.methods.has(m))) return false;
  if (filters.time?.size) {
    const ok = [...filters.time].some((k) => { const b = timeBuckets.find((x) => x.key === k); return b && bucketMatch(r.times.total, b); });
    if (!ok) return false;
  }
  if (q) {
    const hay = [r.title, r.tagline, r.pitch, r.cuisine, r.base, r.family, (r.tags || []).join(' '),
      (r.ingredients || []).flatMap((s) => s.items).join(' ')].join(' ').toLowerCase();
    if (!hay.includes(q)) return false;
  }
  return true;
}

// ── search autocomplete (relevance-ranked suggestions) ───────────────────────
// Split a string into lowercase word tokens (letters/digits) so "Pan-Seared" and
// "orange juice" match a query against the START of any word, not just the string.
function searchWords(s) {
  return String(s || '').toLowerCase().split(/[^a-z0-9]+/i).filter(Boolean);
}

// Score one text field against a lowercased query, best (highest) match wins:
//   exact === q  >  whole field starts with q  >  a word starts with q  >  substring.
// `tiers` sets the ceiling per field so a name match always outranks a tag match,
// which outranks a keyword match, which outranks an ingredient match.
function scoreField(text, q, tiers) {
  const t = String(text || '').toLowerCase();
  if (!t) return 0;
  if (t === q) return tiers.exact;
  if (t.startsWith(q)) return tiers.prefix;
  if (searchWords(t).some((w) => w.startsWith(q))) return tiers.word;
  if (t.includes(q)) return tiers.sub;
  return 0;
}

// Field tiers, in descending priority. Ranges never overlap, so the field that
// produced a recipe's best score also decides which hint ("why it matched") shows.
const SUGGEST_TIERS = {
  name: { field: 'name', exact: 100, prefix: 95, word: 90, sub: 80 },
  tag: { field: 'tag', exact: 68, prefix: 65, word: 62, sub: 58 },
  keyword: { field: 'keyword', exact: 52, prefix: 50, word: 48, sub: 46 },
  ingredient: { field: 'ingredient', exact: 42, prefix: 40, word: 38, sub: 35 },
};

// Best (score, matched field, matched text) for one recipe against query `q`, or
// null if nothing matched. Checks name, then tags, then keyword facets (cuisine /
// base / family), then ingredient lines — keeping the single highest-scoring hit.
function scoreRecipe(r, q) {
  let best = { score: 0, field: null, text: null };
  const consider = (score, field, text) => { if (score > best.score) best = { score, field, text }; };
  consider(scoreField(r.title, q, SUGGEST_TIERS.name), 'name', r.title);
  for (const tag of r.tags || []) consider(scoreField(tag, q, SUGGEST_TIERS.tag), 'tag', tag);
  for (const kw of [r.cuisine, r.base, r.family]) if (kw) consider(scoreField(kw, q, SUGGEST_TIERS.keyword), 'keyword', kw);
  for (const sec of r.ingredients || []) for (const line of sec.items || []) {
    consider(scoreField(line, q, SUGGEST_TIERS.ingredient), 'ingredient', line);
  }
  return best.score > 0 ? best : null;
}

// Autocomplete for the search box. Given the recipes of the CURRENT section
// (caller filters food vs drink), returns up to `limit` suggestions ranked by
// relevance: name matches first, then tag/keyword matches, then ingredient
// matches; ties broken alphabetically by title. Each result carries the recipe
// plus { field, text } describing why it matched, for the dropdown hint.
export function searchSuggestions(recipes, query, limit = 5) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return [];
  const scored = [];
  for (const r of recipes || []) {
    const m = scoreRecipe(r, q);
    if (m) scored.push({ recipe: r, score: m.score, field: m.field, text: m.text });
  }
  scored.sort((a, b) => b.score - a.score || a.recipe.title.localeCompare(b.recipe.title));
  return scored.slice(0, Math.max(0, limit));
}

// ── nutrition (per-serving estimate + %DV) ───────────────────────────────────
// FDA Daily Values (2,000-calorie reference) used to express each nutrient as a
// percentage of recommended daily intake. `sugar` has no official total-sugars
// DV, so we reference the 50 g added-sugars value as a sensible yardstick.
export const DAILY_VALUES = {
  kcal: 2000, fat: 78, satfat: 20, sodium: 2300, carb: 275, fiber: 28, sugar: 50, protein: 50,
};

// Display order + formatting for the nutrition panel. `dv` keys into DAILY_VALUES;
// `indent` marks a nutrient nested under the row above it (Sat. Fat under Fat).
export const NUTRIENT_DISPLAY = [
  { key: 'kcal', label: 'Calories', unit: '', decimals: 0 },
  { key: 'fat', label: 'Total Fat', unit: 'g', decimals: 1 },
  { key: 'satfat', label: 'Saturated Fat', unit: 'g', decimals: 1, indent: true },
  { key: 'sodium', label: 'Sodium', unit: 'mg', decimals: 0 },
  { key: 'carb', label: 'Total Carbohydrate', unit: 'g', decimals: 1 },
  { key: 'fiber', label: 'Dietary Fiber', unit: 'g', decimals: 1, indent: true },
  { key: 'sugar', label: 'Sugars', unit: 'g', decimals: 1, indent: true },
  { key: 'protein', label: 'Protein', unit: 'g', decimals: 1 },
];

// Percent of the Daily Value for a nutrient amount (rounded integer, or null if
// there's no reference value to compare against).
export function pctOfDV(key, value) {
  const dv = DAILY_VALUES[key];
  if (!dv || value == null) return null;
  return Math.round((value / dv) * 100);
}

const fmtAmount = (v, decimals) => {
  if (v == null) return '0';
  const r = decimals ? Math.round(v * 10 ** decimals) / 10 ** decimals : Math.round(v);
  return String(r);
};

// Turn a recipe's stored nutrition into display rows:
//   { key, label, indent, amount: "12.3g", pct: 18 | null }
// Pass `per` to render a variant's numbers instead of the as-written estimate.
export function nutritionRows(r, per = r?.nutrition?.perServing) {
  if (!per) return [];
  return NUTRIENT_DISPLAY.map((d) => ({
    key: d.key,
    label: d.label,
    indent: !!d.indent,
    amount: fmtAmount(per[d.key], d.decimals) + d.unit,
    pct: pctOfDV(d.key, per[d.key]),
  }));
}

// True when a recipe has a usable nutrition estimate to show.
export function hasNutrition(r) {
  return !!(r?.nutrition?.perServing && r.nutrition.confidence !== 'none');
}

// ── eating-plan fit (research-backed dietary patterns, judged per serving) ──
// Ten doctor/nutritionist-backed eating plans, each compared against ONE
// SERVING of a recipe. Thresholds are per-meal shares of each plan's published
// targets: `optimal` ≈ 1/3 of the plan's strict daily target (or the plan's own
// per-serving standard where one exists — AHA Heart-Check, ADA carb bands);
// `ok` ≈ 40% of its lenient daily cap (dinner is usually the day's biggest
// meal). Past `ok`, the serving genuinely blows the plan's daily budget.
//   limits — ceilings, tiered optimal / ok / avoid.
//   goals  — encouragements (fiber, protein); missing one only downgrades a
//            verdict from optimal to ok, never to avoid.
// Extensible: add an entry here (id, name, icon, url, focus, limits/goals,
// caveat) and it appears in every plan-fit table + flag column automatically.
export const EATING_PLANS = [
  { // NHLBI DASH trials: sodium 2300 standard / 1500 strict, sat fat 6% kcal, sweets ≤5/wk, fiber 30 g/day
    id: 'dash', name: 'DASH', short: 'DASH', icon: '🩺',
    url: 'https://www.nhlbi.nih.gov/education/dash-eating-plan',
    focus: 'Blood pressure (hypertension)',
    caveat: 'NIH-trial pattern — sodium is the headline; the stricter 1,500 mg/day tier sets the ideal.',
    limits: [{ key: 'sodium', optimal: 500, ok: 920 }, { key: 'satfat', optimal: 4.5, ok: 9 }, { key: 'sugar', optimal: 8, ok: 20 }],
    goals: [{ key: 'fiber', min: 6 }],
  },
  { // Rush/NIA MIND score: butter/cheese/fried-food + sweets limits proxied via sat fat & sugars
    id: 'mind', name: 'MIND', short: 'MIND', icon: '🧠',
    url: 'https://www.nia.nih.gov/news/mind-and-mediterranean-diets-linked-fewer-signs-alzheimers-brain-pathology',
    focus: 'Brain health & memory',
    caveat: 'Food-pattern score (leafy greens, berries, olive oil) — sat fat & sweets limits are the computable proxy.',
    limits: [{ key: 'satfat', optimal: 4.5, ok: 9 }, { key: 'sugar', optimal: 8, ok: 20 }],
  },
  { // PREDIMED-style pattern: olive-oil-forward, so total fat is NOT restricted; sat fat ~7–10% kcal
    id: 'mediterranean', name: 'Mediterranean', short: 'Med', icon: '🫒',
    url: 'https://www.heart.org/en/healthy-living/healthy-eating/eat-smart/nutrition-basics/mediterranean-diet',
    focus: 'Heart health & longevity',
    caveat: 'Food-pattern diet — favors olive oil over butter; total fat is deliberately not restricted.',
    limits: [{ key: 'satfat', optimal: 5, ok: 9 }, { key: 'sugar', optimal: 10, ok: 20 }],
    goals: [{ key: 'fiber', min: 5 }],
  },
  { // NHLBI/ATP III TLC: sat fat <7% kcal (~15 g/day), sodium ≤2,300 mg/day
    id: 'tlc', name: 'TLC', short: 'TLC', icon: '📉',
    url: 'https://www.nhlbi.nih.gov/health/TLC-Therapeutic-Lifestyle-Changes-Lower-Cholesterol',
    focus: 'Lowering LDL cholesterol',
    caveat: 'Sat fat is the defining limit (<7% of calories); dietary cholesterol is not tracked here.',
    limits: [{ key: 'satfat', optimal: 5, ok: 9 }, { key: 'sodium', optimal: 767, ok: 920 }],
    goals: [{ key: 'fiber', min: 5 }],
  },
  { // AHA: optimal tier = published Heart-Check per-serving recipe limits for a main dish
    id: 'heart', name: 'AHA Heart-Healthy', short: 'Heart', icon: '❤️',
    url: 'https://www.heart.org/en/healthy-living/healthy-eating/eat-smart/nutrition-basics/aha-diet-and-lifestyle-recommendations',
    focus: 'Heart disease & stroke prevention',
    caveat: 'Ideal tier follows AHA Heart-Check per-serving recipe limits (≤600 mg sodium, ≤3.5 g sat fat).',
    limits: [{ key: 'sodium', optimal: 600, ok: 920 }, { key: 'satfat', optimal: 3.5, ok: 9 }, { key: 'sugar', optimal: 8, ok: 14 }],
  },
  { // ADA carb counting: 45–60 g carbs/meal typical, 30–45 g tighter; sodium <2,300 mg/day; fiber 14 g/1,000 kcal
    id: 'diabetes', name: 'Diabetes Plate', short: 'Diabetes', icon: '🩸',
    url: 'https://diabetes.org/food-nutrition/eating-healthy',
    focus: 'Blood sugar (diabetes & prediabetes)',
    caveat: 'Uses ADA carb-counting bands: 45–60 g carbs per meal, 30–45 g for tighter control.',
    limits: [{ key: 'carb', optimal: 45, ok: 60 }, { key: 'sodium', optimal: 500, ok: 920 }],
    goals: [{ key: 'fiber', min: 6 }],
  },
  { // NKF/KDOQI 2020, stages 3–4 non-dialysis: protein 0.55–0.8 g/kg/day (~75 kg adult), sodium <2,300 mg/day
    id: 'kidney', name: 'Kidney-Friendly', short: 'Kidney', icon: '🫘',
    url: 'https://www.kidney.org/kidney-topics/nutrition-and-kidney-disease-stages-1-5-not-dialysis',
    focus: 'Chronic kidney disease (stages 3–4)',
    caveat: 'Also watch potassium & phosphorus — not tracked here. Protein share assumes a ~75 kg adult; CKD diets are individualized.',
    limits: [{ key: 'protein', optimal: 15, ok: 24 }, { key: 'sodium', optimal: 500, ok: 920 }],
  },
  { // ADA consensus tiers: very-low-carb <26% kcal (~20–50 g/day net); low-carb ~130 g/day
    id: 'lowcarb', name: 'Low-Carb', short: 'Low-Carb', icon: '🥑',
    url: 'https://diabetesfoodhub.org/blog/all-about-low-carb-and-very-low-carb-eating-patterns',
    focus: 'Carb reduction (blood sugar & weight)',
    caveat: 'Ideal ≈ a very-low-carb (keto) meal share; okay ≈ a low-carb (130 g/day) share.',
    limits: [{ key: 'carb', optimal: 15, ok: 45 }],
  },
  { // AHA added-sugar budget: ≤25 g/day women, ≤36 g/day men — compared against TOTAL sugars
    id: 'lowsugar', name: 'Low Added Sugar', short: 'Low Sugar', icon: '🍬',
    url: 'https://www.heart.org/en/healthy-living/healthy-eating/eat-smart/sugar/how-much-sugar-is-too-much',
    focus: 'Metabolic health & weight',
    caveat: 'Compares total sugars against an added-sugar budget — fruit-forward dishes can over-flag.',
    limits: [{ key: 'sugar', optimal: 8, ok: 14 }],
  },
  { // CDC/NIH weight management on a 2,000-kcal reference day; protein goal = satiety
    id: 'balance', name: 'Calorie-Smart', short: 'Cal-Smart', icon: '⚖️',
    url: 'https://www.cdc.gov/healthy-weight-growth/about/tips-for-balancing-food-activity.html',
    focus: 'Weight management',
    caveat: 'Assumes a 2,000-calorie reference day with dinner as its biggest meal.',
    limits: [{ key: 'kcal', optimal: 600, ok: 800 }],
    goals: [{ key: 'protein', min: 20 }],
  },
];

// Tier a value against one limit rule: within `optimal` → 'optimal', within
// `ok` → 'ok', past it → 'avoid'. Missing values count as 0 (a plan can't
// object to a nutrient the dish doesn't have).
export function planTier(value, { optimal, ok }) {
  const v = value ?? 0;
  if (v <= optimal) return 'optimal';
  if (v <= ok) return 'ok';
  return 'avoid';
}

const TIER_RANK = { optimal: 0, ok: 1, avoid: 2 };

// Evaluate one plan against per-serving nutrition. The verdict is the worst
// limit tier; an unmet goal downgrades optimal → ok (never to avoid). Pass
// judgeGoals: false to skip goals for dishes that aren't a whole meal.
export function evaluatePlan(per, plan, { judgeGoals = true } = {}) {
  const limits = (plan.limits || []).map((l) => ({ ...l, value: per[l.key] ?? 0, tier: planTier(per[l.key], l) }));
  const goals = judgeGoals
    ? (plan.goals || []).map((g) => ({ ...g, value: per[g.key] ?? 0, met: (per[g.key] ?? 0) >= g.min }))
    : [];
  let verdict = 'optimal';
  for (const l of limits) if (TIER_RANK[l.tier] > TIER_RANK[verdict]) verdict = l.tier;
  if (verdict === 'optimal' && goals.some((g) => !g.met)) verdict = 'ok';
  return { plan, verdict, limits, goals };
}

// All plan verdicts for a recipe (empty when there's no usable estimate).
// Meal-building goals (fiber, protein) are only a fair demand of a MAIN — a
// salsa, a dessert or a cocktail isn't the meal's fiber source. And no plan
// considers alcohol optimal, so boozy drinks cap at "okay".
// Pass perOverride to judge every plan against a VARIANT's numbers (the 1C
// toggle) — the ⇄ hints are skipped there, since you're already in the variant.
export function evaluatePlans(r, plans = EATING_PLANS, perOverride = null) {
  if (!hasNutrition(r)) return [];
  const kind = r.kind || 'food';
  const judgeGoals = kind === 'food' && (r.category || 'main') === 'main';
  const alcoholic = kind === 'drink' && r.base !== 'non-alcoholic';
  return plans.map((p) => {
    const e = evaluatePlan(perOverride || r.nutrition.perServing, p, { judgeGoals });
    if (alcoholic) {
      e.alcohol = true;
      if (e.verdict === 'optimal') e.verdict = 'ok';
    }
    // A documented planSwaps variant (build-computed nutrition) may lift the
    // verdict — surface it only when it genuinely improves the tier.
    const swappedPer = perOverride ? null : r.nutrition.withSwaps?.[planSetKey(r.planSwaps, p.id)];
    if (swappedPer) {
      const s = evaluatePlan(swappedPer, p, { judgeGoals });
      if (alcoholic && s.verdict === 'optimal') s.verdict = 'ok';
      if (TIER_RANK[s.verdict] < TIER_RANK[e.verdict]) {
        e.swapped = s;
        e.swapText = (r.planSwaps || []).filter((x) => x.for.includes(p.id))
          .map((x) => x.note || `${x.with} (for ${x.replace})`).join('; ');
      }
    }
    return e;
  });
}

// ── recipe variants (the 1C toggle) ──────────────────────────────────────────
// withSwaps is keyed by ascending swap-entry-index sets ("0.2"); a plan's key
// is the set of entries that name it.
export function planSetKey(swaps, planId) {
  const idx = (swaps || []).map((s, i) => (s.for.includes(planId) ? i : -1)).filter((i) => i >= 0);
  return idx.length ? idx.join('.') : '';
}

// Group a recipe's planSwaps into toggleable variants: plans that share an
// identical swap set share one variant (their build-computed nutrition is
// identical). Returns [{ key, plans, swaps, perServing }] — empty when the
// recipe has no swaps or no usable variant nutrition.
export function recipeVariants(r, plans = EATING_PLANS) {
  const swaps = r?.planSwaps || [];
  if (!swaps.length || !r?.nutrition?.withSwaps) return [];
  const byKey = new Map();
  for (const p of plans) {
    const key = planSetKey(swaps, p.id);
    const per = key && r.nutrition.withSwaps[key];
    if (!per) continue;
    if (!byKey.has(key)) byKey.set(key, { key, plans: [], swaps: key.split('.').map((i) => swaps[+i]), perServing: per });
    byKey.get(key).plans.push(p);
  }
  return [...byKey.values()];
}

// ── combining swaps that touch the same ingredient line ──────────────────────
// Two swap entries can name the same `replace` line. There are two cases:
//   • a SUBSTITUTION to a different ingredient (piccata's "zoodles" vs "3 oz
//     spaghetti", kebabs' "chicken" vs "sirloin") — a real either/or, so the
//     chips stay mutually exclusive (a conflict);
//   • a REDUCTION of the SAME ingredient to different amounts (red beans "4 oz"
//     vs "6 oz") — those aren't a conflict at all: toggling both just lands on
//     the smaller portion. `resolveSwapCollisions` folds a colliding set to the
//     stricter (smallest) reduction per line; `ok:false` flags a real conflict.
//
// Comparison scales for ordering two reductions of the SAME line — enough to
// rank mass-vs-mass and volume-vs-volume (the full unit engine is in
// scripts/lib/nutrition.mjs). oz is treated as mass; both sides of a real
// collision share a unit, so relative order is what matters, not the dimension.
const SWAP_MASS_G = { g: 1, gram: 1, grams: 1, mg: 0.001, kg: 1000, kilogram: 1000, oz: 28.3495, ounce: 28.3495, ounces: 28.3495, lb: 453.592, lbs: 453.592, pound: 453.592, pounds: 453.592 };
const SWAP_VOL_ML = { tsp: 4.92892, teaspoon: 4.92892, teaspoons: 4.92892, tbsp: 14.7868, tablespoon: 14.7868, tablespoons: 14.7868, cup: 236.588, cups: 236.588, ml: 1, l: 1000, liter: 1000, litre: 1000, pint: 473.176, quart: 946.353 };
const SWAP_UNIT = new Set([...Object.keys(SWAP_MASS_G), ...Object.keys(SWAP_VOL_ML)]);
const SWAP_DESC = new Set(['fresh', 'dried', 'skin-on', 'skinless', 'boneless', 'thin', 'thick', 'small', 'medium', 'large', 'packed', 'whole', 'ground', 'ripe', 'raw', 'extra', 'virgin', 'lean', 'low-sodium', 'no-salt-added', 'reduced-sodium', 'light']);
const SWAP_EACH_RE = new RegExp(`(${QTY})(?:\\s*[-–—]\\s*(${QTY}))?\\s*([a-zA-Z]+)\\s+each\\b`, 'i');

// The comparable amount of a swap `with:` line, honoring a "(N unit each)" note
// exactly as the nutrition engine does. Returns { value, dim } (grams | ml |
// count) or null when there's no parseable quantity to order by.
export function swapMagnitude(line) {
  const t = String(line).trim();
  const lead = parseQty(t);
  const em = t.match(SWAP_EACH_RE);
  if (lead.qty != null && em) {
    const u = em[3].toLowerCase();
    const per = em[2] ? (parseNum(em[1]) + parseNum(em[2])) / 2 : parseNum(em[1]);
    const count = lead.hi != null ? (lead.qty + lead.hi) / 2 : lead.qty;
    if (per != null && SWAP_MASS_G[u]) return { value: count * per * SWAP_MASS_G[u], dim: 'mass' };
    if (per != null && SWAP_VOL_ML[u]) return { value: count * per * SWAP_VOL_ML[u], dim: 'vol' };
  }
  if (lead.qty == null) return null;
  const mid = lead.hi != null ? (lead.qty + lead.hi) / 2 : lead.qty;
  const first = (lead.rest.split(/\s+/)[0] || '').toLowerCase();
  if (SWAP_MASS_G[first]) return { value: mid * SWAP_MASS_G[first], dim: 'mass' };
  if (SWAP_VOL_ML[first]) return { value: mid * SWAP_VOL_ML[first], dim: 'vol' };
  return { value: mid, dim: 'count' };
}

// The bare ingredient name of a swap line — quantity, unit, "(… each)" note and
// prep clause stripped — so a reduction ("6 oz beans" → "4 oz beans", same name)
// is told apart from a substitution ("couscous" → "cauliflower rice").
export function swapIngredientName(line) {
  let t = String(line).toLowerCase().replace(/\([^)]*\)/g, ' ').split(',')[0];
  const q = parseQty(t.trim());
  const words = (q.qty != null ? q.rest : t).trim().split(/\s+/).filter(Boolean);
  if (words.length && SWAP_UNIT.has(words[0])) words.shift();
  const kept = words.filter((w) => !SWAP_DESC.has(w));
  if (kept.length) kept[kept.length - 1] = singular(kept[kept.length - 1]);
  return kept.join(' ').trim();
}

// Fold a set of swap entries to at most one per `replace` line. When several
// entries reduce the SAME ingredient by different amounts, keep the smallest
// portion. Returns { swaps, ok } — ok:false when two entries touch a line but
// aren't orderable reductions of one ingredient (a genuine either/or conflict).
export function resolveSwapCollisions(swaps) {
  const byLine = new Map();
  let ok = true;
  for (const s of swaps || []) {
    const line = s.replace.trim();
    const cur = byLine.get(line);
    if (!cur) { byLine.set(line, s); continue; }
    if (cur.with === s.with) continue;                       // identical swap — dedupe
    const a = swapMagnitude(cur.with), b = swapMagnitude(s.with);
    const sameFood = swapIngredientName(cur.with) === swapIngredientName(s.with);
    if (!sameFood || !a || !b || a.dim !== b.dim || a.value === b.value) { ok = false; continue; }
    if (b.value < a.value) byLine.set(line, s);               // smaller portion wins
  }
  return { swaps: [...byLine.values()], ok };
}

// Two variants conflict only when combining their swaps leaves an unorderable
// same-line collision — the UI grays the second chip out. Same-ingredient
// reductions (and identical entries) combine cleanly and are NOT conflicts.
export function variantsConflict(a, b) {
  return !resolveSwapCollisions([...(a.swaps || []), ...(b.swaps || [])]).ok;
}

// Combine selected toggle chips into one applied variant. Same-ingredient
// reductions of one line fold to the smallest portion, so selection ORDER can't
// change the result. Returns null when the combination's nutrition wasn't
// precomputed (i.e. the chips genuinely conflict).
export function combineVariants(r, chips) {
  if (!chips.length) return null;
  if (chips.length === 1) return chips[0];
  const idx = [...new Set(chips.flatMap((c) => c.swaps.map((s) => r.planSwaps.indexOf(s))))].sort((a, b) => a - b);
  const per = r.nutrition.withSwaps?.[idx.join('.')];
  if (!per) return null;
  const seen = new Set();
  const plans = chips.flatMap((c) => c.plans).filter((p) => !seen.has(p.id) && seen.add(p.id));
  return { key: idx.join('.'), plans, swaps: idx.map((i) => r.planSwaps[i]), perServing: per };
}

// Ingredient sections with a variant's swaps applied, each item marked so the
// UI can highlight what changed: { text, swapped, original? }. Same-line
// reductions are resolved to the smallest portion before applying.
export function applyVariantToSections(sections, variant) {
  const resolved = variant ? resolveSwapCollisions(variant.swaps).swaps : [];
  const map = new Map(resolved.map((s) => [s.replace.trim(), s.with]));
  return (sections || []).map((sec) => ({
    section: sec.section,
    items: (sec.items || []).map((t) => {
      const w = map.get(String(t).trim());
      return w ? { text: w, swapped: true, original: t } : { text: String(t), swapped: false };
    }),
  }));
}

// Short human label for a variant chip: the plans it suits, in words ("Heart · Low Sugar").
// What actually changes (the swap notes) goes in variantTitle / the reader's note line.
export function variantLabel(v) {
  return v.plans.map((p) => p.short).join(' · ');
}
export function variantTitle(v) {
  const who = v.plans.map((p) => p.short).join(' · ');
  const what = resolveSwapCollisions(v.swaps).swaps.map((s) => s.note || s.with).join('; ');
  return `${who}-friendly: ${what}`;
}

// slug -> { planId: verdict } for every recipe — precomputed once at boot so the
// "Good for" filter doesn't re-evaluate plans on every keystroke.
// High-confidence estimates only, as in the reader's fit table: a thin estimate leans every
// limit toward "fits", so a recipe without one gets no verdicts and is under no plan.
export function buildPlanVerdicts(recipes) {
  return new Map(recipes.filter((r) => r.nutrition?.confidence === 'high').map((r) => [r.slug,
    Object.fromEntries(evaluatePlans(r).map((e) => [e.plan.id, e.verdict]))]));
}

const nutrientUnit = (key) => NUTRIENT_DISPLAY.find((d) => d.key === key)?.unit || '';
const PLAN_NUTRIENT = { kcal: 'calories', fat: 'fat', satfat: 'sat fat', sodium: 'sodium', carb: 'carbs', fiber: 'fiber', sugar: 'sugars', protein: 'protein' };
const planAmt = (v, key) => `${Math.round(v * 10) / 10}${nutrientUnit(key)}`;

// Human reasons a plan isn't a great fit. One consistent vocabulary, matched
// to the verdict chips: every plan sets an IDEAL (within it → ✓ Great fit)
// and a per-meal MAX (within it → ~ Okay; over it → ✗ Poor fit). Goals are
// minimums that only cost the ✓.
//   avoid: "sodium: 2101mg is over this plan's 920mg-per-meal max"
//   ok:    "sodium: 683mg is over the 500mg ideal (but under the 920mg max)"
//   goal:  "fiber: 1.5g is short of the 6g goal"
export function planReasons({ limits, goals, alcohol }) {
  const out = [];
  for (const l of limits) {
    if (l.tier === 'ok') out.push(`${PLAN_NUTRIENT[l.key]}: ${planAmt(l.value, l.key)} is over the ${planAmt(l.optimal, l.key)} ideal (but under the ${planAmt(l.ok, l.key)} max)`);
    else if (l.tier === 'avoid') out.push(`${PLAN_NUTRIENT[l.key]}: ${planAmt(l.value, l.key)} is over this plan's ${planAmt(l.ok, l.key)}-per-meal max`);
  }
  for (const g of goals) if (!g.met) out.push(`${PLAN_NUTRIENT[g.key]}: ${planAmt(g.value, g.key)} is short of the ${planAmt(g.min, g.key)} goal`);
  if (!out.length && alcohol) out.push('contains alcohol — every plan advises moderation');
  return out;
}

// nutrient key -> plans whose LIMIT on that nutrient this serving breaches —
// feeds the flag column at the end of the nutrition table. tier 'ok' renders
// muted, 'avoid' gets the red ring.
export function nutrientFlags(evals) {
  const flags = {};
  for (const e of evals) {
    for (const l of e.limits) {
      if (l.tier === 'optimal') continue;
      const reason = l.tier === 'ok'
        ? `${PLAN_NUTRIENT[l.key]} ${planAmt(l.value, l.key)} is over its ${planAmt(l.optimal, l.key)} ideal (still under the ${planAmt(l.ok, l.key)} max)`
        : `${PLAN_NUTRIENT[l.key]} ${planAmt(l.value, l.key)} is over its ${planAmt(l.ok, l.key)}-per-meal max`;
      (flags[l.key] ||= []).push({ id: e.plan.id, icon: e.plan.icon, name: e.plan.name, tier: l.tier, reason });
    }
  }
  return flags;
}

const PLAN_FIT_LABEL = { optimal: '✓ Great fit', ok: '~ Okay', avoid: '✗ Poor fit' };

// One plan-fit table row: icon, linked name + focus (+ reasons when not
// optimal), and the verdict chip.
function planRowHtml(e) {
  const reasons = planReasons(e);
  const why = e.verdict !== 'optimal' && reasons.length
    ? `<span class="plan-why">${esc(reasons.join(' · '))}</span>` : '';
  const swap = e.swapped
    ? `<span class="plan-swap">⇄ ${PLAN_FIT_LABEL[e.swapped.verdict]} with ${esc(e.swapText)}</span>` : '';
  return `
        <div class="plan-row is-${e.verdict}">
          <span class="plan-icon" aria-hidden="true">${e.plan.icon}</span>
          <span class="plan-name"><a href="${esc(e.plan.url)}" target="_blank" rel="noopener" title="${esc(e.plan.caveat || e.plan.focus)}">${esc(e.plan.name)}</a>
            <span class="plan-focus">${esc(e.plan.focus)}</span>${why}${swap}</span>
          <span class="plan-fit is-${e.verdict}">${PLAN_FIT_LABEL[e.verdict]}</span>
        </div>`;
}

// The nutrition panel, rendered at the very bottom of a spread — always shown
// in full (no collapse). Built here (pure) so it can be unit-tested; app.js just
// drops the string in. Includes the eating-plan fit: a flag column on each
// nutrient row (plans that nutrient runs past) and a per-plan verdict table.
export function nutritionPanelHtml(r, { variant = null } = {}) {
  if (!hasNutrition(r)) return '';
  const rows = nutritionRows(r, variant ? variant.perServing : undefined);
  const n = r.nutrition;
  // Plan verdicts from a thin estimate would mislead (missing ingredients bias
  // every limit toward "fits") — only judge plans on high-confidence numbers.
  // With a variant active, every plan is judged against the variant's numbers.
  const evals = n.confidence === 'high' ? evaluatePlans(r, EATING_PLANS, variant?.perServing || null) : [];
  const flags = nutrientFlags(evals);
  const kcal = rows.find((x) => x.key === 'kcal');
  const body = rows.map((x) => {
    const fl = (flags[x.key] || []).map((f) =>
      `<span class="plan-flag is-${f.tier}" title="${esc(`${f.name} — ${f.reason}`)}" role="img" aria-label="${esc(`${f.name}: ${f.reason}`)}">${f.icon}</span>`).join('');
    return `
        <div class="nutri-row${x.indent ? ' is-sub' : ''}">
          <span class="nutri-name">${esc(x.label)}</span>
          <span class="nutri-amt">${esc(x.amount)}</span>
          <span class="nutri-dv">${x.pct == null ? '' : esc(x.pct + '%')}</span>
          <span class="nutri-flags">${fl}</span>
        </div>`;
  }).join('');
  // A short caveat when coverage is thin, so the estimate is never oversold.
  const note = n.confidence === 'high'
    ? 'Estimated from ingredients — per serving.'
    : `Rough estimate — ${n.matched} of ${n.considered} ingredients matched.`;
  const flagFoot = evals.length
    ? ' <span class="nutrition-foot">†Icons mark plans where this nutrient is over the ideal (faded icon) or over the per-meal max (red ring) — hover one for the numbers.</span>' : '';
  const plans = evals.length ? `
      <div class="plans">
        <div class="plans-head"><span>Eating-plan fit</span><span class="plans-sub">this serving vs. a per-meal share</span></div>
        ${evals.map(planRowHtml).join('')}
        <p class="plans-note">Each plan sets two bars per meal: an <em>ideal</em> (≈⅓ of its strict daily target) and a <em>max</em> (≈40% of its daily cap). <strong>✓ Great fit</strong> — everything is within the ideals. <strong>~ Okay</strong> — something is over an ideal but everything is under the maxes. <strong>✗ Poor fit</strong> — something is over a max, so one serving crowds the plan’s whole day. A screening aid, not medical advice; cocktails top out at <em>okay</em>.</p>
      </div>` : '';
  const variantBadge = variant
    ? ` <span class="nutrition-variant" title="${esc(variantTitle(variant))}">⇄ ${variantLabel(variant)} variant</span>` : '';
  return `
    <section class="nutrition">
      <div class="nutrition-summary">
        <span class="nutrition-label">Nutrition <span class="nutrition-est">(estimated, per serving)</span>${variantBadge}</span>
        <span class="nutrition-kcal">${kcal ? esc(kcal.amount) : ''} cal</span>
      </div>
      <div class="nutrition-panel">
        <div class="nutri-head"><span>Amount per serving · serves ${esc(r.serves)}</span><span class="nutri-dv-head">% DV*</span><span class="nutri-flag-head">${evals.length ? 'Plans†' : ''}</span></div>
        ${body}
        <p class="nutrition-note">${esc(note)} <span class="nutrition-foot">*Percent of a 2,000-calorie daily value.</span>${flagFoot}</p>
      </div>${plans}
    </section>`;
}

// ── routing (hash <-> app route) ─────────────────────────────────────────────
// Recipes are addressed as '#/<slug>'. The Food/Drinks tabs get their own hash
// ('#food' / '#drinks') so a tab choice survives a refresh and is shareable.
export function hashForKind(kind, query = '') {
  return (kind === 'drink' ? '#drinks' : '#food') + (query ? `?${query}` : '');
}

// Parse a location.hash into a route:
//   { type: 'recipe', slug }            — '#/<slug>'
//   { type: 'tab',    kind[, query] }   — '#food' | '#drinks', optionally '?protein=fish&sort=az'
//   { type: 'home',   kind: 'food' }    — empty/unknown hash (the default section)
// `query` (only present when non-empty) is the filter/sort/search state — see decodeRouteQuery.
export function parseHash(hash) {
  const h = String(hash || '').replace(/^#/, '');
  if (h.startsWith('/')) {
    let slug;
    try { slug = decodeURIComponent(h.slice(1)); } catch { slug = h.slice(1); }
    return slug ? { type: 'recipe', slug } : { type: 'home', kind: 'food' };
  }
  const [base, query = ''] = h.split(/\?(.*)/s);
  const kind = base === 'drinks' ? 'drink' : base === 'food' ? 'food' : null;
  if (!kind) return { type: 'home', kind: 'food' };
  return query ? { type: 'tab', kind, query } : { type: 'tab', kind };
}

// ── URL state: filters / search / sort live in the tab hash ──────────────────
// '#food?protein=fish,beef&time=under-30&plan=kidney,heart!&q=salmon&sort=az' — so a
// refresh, the Back button, or a shared link all land on the same filtered menu.
// Values are comma-joined and individually percent-encoded; a plan in great-only
// ("strict") mode carries a trailing '!'. The default sort (newest) is omitted.
export const FILTER_KEYS = ['category', 'protein', 'course', 'methods', 'time', 'heat', 'cuisine', 'tags',
  'base', 'family', 'strength', 'plan'];

const safeDecode = (v) => { try { return decodeURIComponent(v); } catch { return null; } };

export function encodeRouteQuery({ filters = {}, q = '', sort = 'newest', all = false } = {}) {
  const parts = [];
  // 'all=1' = the flat "everything in one list" view; only meaningful with nothing else active.
  if (all && !q && !Object.values(filters).some((f) => f && f.size)) parts.push('all=1');
  for (const key of FILTER_KEYS) {
    const f = filters[key];
    if (!f || !f.size) continue;
    const vals = key === 'plan'
      ? [...f].map(([id, mode]) => (mode === 'great' ? `${id}!` : id))
      : [...f];
    parts.push(`${key}=${vals.map((v) => encodeURIComponent(v)).join(',')}`);
  }
  if (q) parts.push(`q=${encodeURIComponent(q)}`);
  if (sort && sort !== 'newest') parts.push(`sort=${encodeURIComponent(sort)}`);
  return parts.join('&');
}

// Inverse of encodeRouteQuery. Unknown keys and undecodable values are dropped, never thrown.
// Returns { filters: { key: [values] , plan: [[id, 'ok'|'great']] }, q, sort|null }.
export function decodeRouteQuery(str) {
  const out = { filters: {}, q: '', sort: null, all: false };
  for (const part of String(str || '').split('&')) {
    const i = part.indexOf('=');
    if (i <= 0) continue;
    const key = part.slice(0, i), raw = part.slice(i + 1);
    if (key === 'q') { out.q = safeDecode(raw) || ''; continue; }
    if (key === 'sort') { out.sort = safeDecode(raw); continue; }
    if (key === 'all') { out.all = raw === '1'; continue; }
    if (!FILTER_KEYS.includes(key)) continue;
    const vals = raw.split(',').map(safeDecode).filter((v) => v);
    if (!vals.length) continue;
    out.filters[key] = key === 'plan'
      ? vals.map((v) => (v.endsWith('!') ? [v.slice(0, -1), 'great'] : [v, 'ok']))
      : vals;
  }
  return out;
}

// Every active filter value, in FILTER_KEYS order — drives the removable pills and the
// "Filters (n)" badge. Plan entries carry their mode.
export function activeFilterEntries(filters = {}) {
  const out = [];
  for (const key of FILTER_KEYS) {
    const f = filters[key];
    if (!f || !f.size) continue;
    if (key === 'plan') for (const [val, mode] of f) out.push({ key, val, mode });
    else for (const val of f) out.push({ key, val });
  }
  return out;
}

// ── sorting ──────────────────────────────────────────────────────────────────
export const SORTS = [
  { key: 'newest', label: 'Newest' },
  { key: 'az', label: 'A–Z' },
  { key: 'quickest', label: 'Quickest' },
];

// Returns a NEW array. Ties always fall back to title so the order is stable.
export function sortRecipes(list, key = 'newest') {
  const byTitle = (a, b) => String(a.title).localeCompare(String(b.title));
  const out = [...list];
  if (key === 'az') return out.sort(byTitle);
  if (key === 'quickest') {
    const t = (r) => r.times?.total ?? Infinity;
    return out.sort((a, b) => t(a) - t(b) || byTitle(a, b));
  }
  return out.sort((a, b) => String(b.created || '').localeCompare(String(a.created || '')) || byTitle(a, b));
}

// ── lanes (colour-coded menu sections) ───────────────────────────────────────
// Every recipe belongs to one lane, which picks its colour (--lane-<key>, defined in
// theme.css from scripts/lib/theme.mjs). Course beats protein: a vegan side is a side.
export const LANES = ['fish', 'chicken', 'beef', 'veg', 'sides', 'dessert', 'bar'];
export function laneFor(r) {
  if ((r.kind || 'food') === 'drink') return 'bar';
  if (r.category === 'dessert') return 'dessert';
  if (r.category === 'side') return 'sides';
  switch (r.protein) {
    case 'fish': case 'seafood': return 'fish';
    case 'chicken': return 'chicken';
    case 'beef': return 'beef';
    case 'vegetarian': case 'vegan': return 'veg';
    default: return 'sides';
  }
}

// ── shelves (the unfiltered Food home) ───────────────────────────────────────
// With no search or filter active, the Food menu is grouped into lane-coloured shelves:
// mains by protein, then sides, then desserts. Membership is laneFor(); each shelf's
// `filter` is what its "See all" applies — a test keeps the two in agreement.
export const SHELVES = [
  { key: 'fish', title: 'Fish & Shellfish', filter: { category: ['main'], protein: ['Seafood'] } },
  { key: 'chicken', title: 'Chicken', filter: { category: ['main'], protein: ['chicken'] } },
  { key: 'beef', title: 'Beef', filter: { category: ['main'], protein: ['beef'] } },
  { key: 'veg', title: 'Vegetarian & Vegan', filter: { category: ['main'], protein: ['vegetarian', 'vegan'] } },
  { key: 'sides', title: 'Sides & Sauces', filter: { category: ['side'] } },
  { key: 'dessert', title: 'Desserts', filter: { category: ['dessert'] } },
];

// → { fresh: newest `freshCount` recipes, shelves: [{ key, title, filter, count, members, items }] }
// `members` is the whole shelf in `sort` order; `items` the first `limit` shown on the shelf.
// Empty shelves are dropped.
export function buildShelves(recipes, { sort = 'newest', limit = 4, freshCount = 8 } = {}) {
  const sorted = sortRecipes(recipes, sort);
  const shelves = SHELVES.map((s) => {
    const members = sorted.filter((r) => laneFor(r) === s.key);
    return { ...s, count: members.length, members, items: members.slice(0, limit) };
  }).filter((s) => s.count);
  return { fresh: sortRecipes(recipes, 'newest').slice(0, freshCount), shelves };
}

// ── curated chip sets ────────────────────────────────────────────────────────
// Food "Occasion" filter — the free-form tags that answer "what kind of night is it?".
// Kept tight on purpose (like the drinks' Flavor list); matches on r.tags.
export const FOOD_OCCASIONS = ['weeknight', 'quick', 'one-pan', 'make-ahead', 'date-night', 'summer', 'comfort'];
export const occasionLabel = (t) => cap(String(t).replace(/-/g, ' '));

// Cuisine chips split into the ones worth showing up front (umbrella groups + any
// cuisine with at least `min` recipes) and the long tail behind "More…".
export function splitCuisineChips(values, recipes, cuisineGroups = {}, min = 2) {
  const count = {};
  recipes.forEach((r) => { count[r.cuisine] = (count[r.cuisine] || 0) + 1; });
  const primary = [], more = [];
  values.forEach((v) => ((cuisineGroups[v] || (count[v] || 0) >= min) ? primary : more).push(v));
  return { primary, more };
}

// Cuisine chips: umbrella groups (e.g. "Asian") first, then the specific cuisines.
export function cuisineChipValues(recipes, cuisineGroups = {}) {
  const present = new Set(recipes.map((r) => r.cuisine));
  const groupKeys = Object.keys(cuisineGroups).filter((g) => cuisineGroups[g].some((c) => present.has(c)));
  return [...groupKeys, ...[...present].filter((c) => !groupKeys.includes(c)).sort()];
}

// Protein chips: umbrella groups (e.g. "Seafood") first, then the specific proteins in
// their vocab order. An umbrella only appears when ≥1 member protein is actually present,
// and a member protein isn't dropped just because its umbrella shows — both are offered.
export function proteinChipValues(recipes, vocabOrder = [], proteinGroups = {}) {
  const present = new Set(recipes.map((r) => r.protein));
  const groupKeys = Object.keys(proteinGroups).filter((g) => proteinGroups[g].some((p) => present.has(p)));
  return [...groupKeys, ...vocabOrder.filter((p) => present.has(p) && !groupKeys.includes(p))];
}

// ── filter groups ────────────────────────────────────────────────────────────
// Curated flavor tags that become the Drinks "Flavor" filter (kept tight on purpose).
export const DRINK_FLAVORS = ['citrusy', 'tropical', 'creamy', 'fruity', 'herbal', 'smoky', 'spicy', 'dessert', 'refreshing', 'boozy'];
// Lane colour for a Protein chip (umbrella "seafood" + both sea lanes share fish blue).
const PROTEIN_LANE = { Seafood: 'fish', seafood: 'fish', fish: 'fish', chicken: 'chicken', beef: 'beef', vegetarian: 'veg', vegan: 'veg' };

// The filter groups of one section ('food' | 'drink'), in the order the sheet lists them.
// THE one definition: the page draws its chips from it (app.js buildFilters) and the build
// publishes the food groups in docs/aura.json (scripts/lib/aura.mjs) — so a group, chip or
// label changed here changes in both. `data` is the recipes.json payload (vocab, meta,
// timeBuckets, cuisineGroups, proteinGroups). Each group is
//   { key, label, values (the chips, in order), labelFor(value) }
// plus, where it applies: `lane(value)` (a chip's lane colour); `more` (the long-tail
// values the sheet folds behind "More…" — they are still in `values`); `every` (the
// chosen chips must ALL hold, where any other group takes ANY of its chosen chips);
// `strict` (each chip has a second, stricter mode — great fits only). What a chosen chip
// matches is recipeMatches' business; a test holds `every`/`strict` to what it does.
export function filterGroups(recipes, data, kind = 'food') {
  const kindRecipes = recipes.filter((r) => (r.kind || 'food') === kind);
  const present = (vocab, pluck) => {
    const found = new Set();
    kindRecipes.forEach((r) => [].concat(pluck(r)).filter((v) => v != null).forEach((v) => found.add(v)));
    return vocab.filter((v) => found.has(v));
  };
  const tagsPresent = new Set(kindRecipes.flatMap((r) => r.tags || []));
  const planById = Object.fromEntries(EATING_PLANS.map((p) => [p.id, p]));
  // "Good for" (eating plans) applies to both kinds. Tap cycle per chip:
  // off -> great+okay -> great-only (✓) -> off. Selections AND together.
  const planGroup = { key: 'plan', label: 'Good for', values: EATING_PLANS.map((p) => p.id), labelFor: (id) => `${planById[id].icon} ${planById[id].short}`, every: true, strict: true };
  if (kind === 'drink') {
    return [
      { key: 'base', label: 'Base', values: present(data.vocab.base, (r) => r.base), labelFor: (v) => data.meta.base[v]?.label || cap(v) },
      { key: 'family', label: 'Style', values: present(data.vocab.family, (r) => r.family), labelFor: (v) => data.meta.family[v]?.label || cap(v) },
      { key: 'strength', label: 'Strength', values: present(data.vocab.strength, (r) => r.strength), labelFor: (v) => data.meta.strength[v]?.label || cap(v) },
      { key: 'tags', label: 'Flavor', values: DRINK_FLAVORS.filter((f) => tagsPresent.has(f)), labelFor: cap },
      { key: 'heat', label: 'Heat', values: present(data.vocab.heat, (r) => r.heat).filter((h) => h !== 'none'), labelFor: cap },
      planGroup,
    ];
  }
  const cuisines = splitCuisineChips(cuisineChipValues(kindRecipes, data.cuisineGroups || {}), kindRecipes, data.cuisineGroups || {});
  return [
    { key: 'category', label: 'Course', values: present(data.vocab.category, (r) => r.category), labelFor: cap },
    { key: 'protein', label: 'Protein', values: proteinChipValues(kindRecipes, data.vocab.protein, data.proteinGroups || {}), labelFor: (v) => data.meta.protein[v]?.label || cap(v), lane: (v) => PROTEIN_LANE[v] },
    { key: 'time', label: 'Time', values: data.timeBuckets.map((b) => b.key), labelFor: (k) => data.timeBuckets.find((b) => b.key === k).label },
    { key: 'tags', label: 'Occasion', values: FOOD_OCCASIONS.filter((t) => tagsPresent.has(t)), labelFor: occasionLabel },
    { key: 'course', label: 'Dish', values: present(data.vocab.course, (r) => r.course).filter((c) => !['main', 'side', 'dessert'].includes(c)), labelFor: cap },
    { key: 'methods', label: 'Method', values: present(data.vocab.methods, (r) => r.methods), labelFor: (v) => data.meta.method[v]?.label || cap(v) },
    { key: 'heat', label: 'Heat', values: present(data.vocab.heat, (r) => r.heat).filter((h) => h !== 'none'), labelFor: cap },
    { key: 'cuisine', label: 'Cuisine', values: [...cuisines.primary, ...cuisines.more], labelFor: (v) => v, more: cuisines.more },
    planGroup,
  ];
}

// What the sheet shows of a group: its chips with the long tail folded away (`open` false,
// as the sheet opens) or out, and `more` = how many are folded. null when the group is
// not shown at all: one chip or none is no choice — but Time always shows.
export function shownFilterGroup(g, open = false) {
  const folded = !open && g.more?.length ? g.more : [];
  const values = folded.length ? g.values.filter((v) => !folded.includes(v)) : g.values;
  return values.length > 1 || g.key === 'time' ? { ...g, values, more: folded.length } : null;
}
