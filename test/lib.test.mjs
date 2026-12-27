// Pure-logic tests — run in plain Node (no DOM). `node --test`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import {
  parseQty, fmtQty, scaleDisplay, classify, normalizeIngredient, buildShoppingList, formatShoppingList, isOptional,
  clampServes, bucketMatch, recipeMatches, searchSuggestions, cuisineChipValues, proteinChipValues, shopSectionsForRecipe, inlineMd, esc,
  parseHash, hashForKind, isIOSSafari,
  pctOfDV, nutritionRows, hasNutrition, nutritionPanelHtml, NUTRIENT_DISPLAY,
  EATING_PLANS, planTier, evaluatePlan, evaluatePlans, planReasons, nutrientFlags, buildPlanVerdicts,
  recipeVariants, applyVariantToSections, variantLabel, variantTitle, variantsConflict, combineVariants, planSetKey,
  swapMagnitude, swapIngredientName, resolveSwapCollisions,
} from '../docs/lib.js';
import {
  parseLine, normalizeName, buildIndex, matchName, toBaseUnits, lineNutrition, recipeNutrition, NUTRIENT_KEYS,
} from '../scripts/lib/nutrition.mjs';
import { validateRecipe, applyPlanSwaps } from '../scripts/lib/schema.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const data = JSON.parse(readFileSync(join(root, 'docs/recipes.json'), 'utf8'));

test('parseHash maps hashes to routes (recipe / tab / home)', () => {
  assert.deepEqual(parseHash('#/espresso-martini'), { type: 'recipe', slug: 'espresso-martini' });
  assert.deepEqual(parseHash('#/blackened%20steak'), { type: 'recipe', slug: 'blackened steak' });
  assert.deepEqual(parseHash('#drinks'), { type: 'tab', kind: 'drink' });
  assert.deepEqual(parseHash('#food'), { type: 'tab', kind: 'food' });
  // empty, bare, and unknown hashes all fall back to the default food section
  assert.deepEqual(parseHash(''), { type: 'home', kind: 'food' });
  assert.deepEqual(parseHash('#'), { type: 'home', kind: 'food' });
  assert.deepEqual(parseHash('#/'), { type: 'home', kind: 'food' });
  assert.deepEqual(parseHash('#nonsense'), { type: 'home', kind: 'food' });
});

test('hashForKind is the inverse for tabs', () => {
  assert.equal(hashForKind('drink'), '#drinks');
  assert.equal(hashForKind('food'), '#food');
  assert.equal(parseHash(hashForKind('drink')).kind, 'drink');
  assert.equal(parseHash(hashForKind('food')).kind, 'food');
});

test('parseQty handles ints, fractions, unicode, ranges, mixed', () => {
  assert.deepEqual(parseQty('1 lb sirloin steak'), { qty: 1, hi: null, rest: 'lb sirloin steak' });
  assert.deepEqual(parseQty('1½ tsp kosher salt'), { qty: 1.5, hi: null, rest: 'tsp kosher salt' });
  assert.deepEqual(parseQty('½ red onion, sliced'), { qty: 0.5, hi: null, rest: 'red onion, sliced' });
  assert.deepEqual(parseQty('2-3 cloves garlic'), { qty: 2, hi: 3, rest: 'cloves garlic' });
  assert.deepEqual(parseQty('1 1/2 cups rice'), { qty: 1.5, hi: null, rest: 'cups rice' });
  assert.deepEqual(parseQty('Salt and pepper to taste'), { qty: null, hi: null, rest: 'Salt and pepper to taste' });
});

test('parseQty never throws on non-string (defensive)', () => {
  assert.doesNotThrow(() => parseQty({ Optional: 'x' }));
  assert.doesNotThrow(() => parseQty(null));
  assert.equal(parseQty(5).qty, null);
});

test('fmtQty formats fractions', () => {
  for (const [n, s] of [[0.5, '½'], [1.5, '1½'], [1 / 3, '⅓'], [2, '2'], [0.25, '¼'], [0.125, '⅛'], [3, '3']]) {
    assert.equal(fmtQty(n), s, `fmtQty(${n})`);
  }
});

test('scaleDisplay scales the leading quantity only', () => {
  assert.equal(scaleDisplay(parseQty('1 lb sirloin steak'), 2), '2 lb sirloin steak');
  assert.equal(scaleDisplay(parseQty('½ red onion, sliced'), 2), '1 red onion, sliced');
  assert.equal(scaleDisplay(parseQty('4 cups greens'), 0.5), '2 cups greens');
  assert.equal(scaleDisplay(parseQty('Salt to taste'), 3), 'Salt to taste');
});

test('clampServes', () => {
  assert.equal(clampServes('2'), 2);
  assert.equal(clampServes(''), null);
  assert.equal(clampServes('0'), 1);
  assert.equal(clampServes('99'), 50);
  assert.equal(clampServes('abc'), null);
});

test('classify: core / pantry / buy', () => {
  const core = ['1½ tsp kosher salt', '¼ cup olive oil', '1 cup brown sugar', '2 tbsp butter', '1 cup water', '½ cup flour'];
  const pantry = ['1 tsp smoked paprika', '½ tsp cayenne pepper', '1 tsp cinnamon', '1 tsp red pepper flakes',
    '2 tbsp soy sauce', '2 tbsp balsamic vinegar', '1 tbsp honey', '1 tsp Dijon mustard', '1 tsp vanilla extract',
    '1 tsp dried oregano', '1 tsp baking powder'];
  const buy = ['2 cloves garlic, minced', '1 green bell pepper', '2 salmon fillets', '1 tbsp white miso',
    '2 tbsp tahini', '1 tbsp fish sauce', '2 tbsp fresh basil', '1 lemon', '4 cups mixed baby greens'];
  for (const s of core) assert.equal(classify(s), 'core', s);
  for (const s of pantry) assert.equal(classify(s), 'pantry', s);
  for (const s of buy) assert.equal(classify(s), 'buy', s);
});

test('normalizeIngredient strips prep words and keeps the buy-name', () => {
  const d = (s) => normalizeIngredient(s).display;
  assert.equal(d('small red onion, very thinly sliced'), 'red onion');           // #1
  assert.equal(d('cup Kalamata olives, pitted and halved'), 'kalamata olive');   // #2
  assert.equal(d('large head broccoli, cut into bite-size florets'), 'broccoli'); // #3
  assert.equal(d('ears corn, husked'), 'corn');                                  // #8
  assert.equal(d('feta cheese'), 'feta cheese');     // display keeps "cheese"…
  assert.equal(normalizeIngredient('feta cheese').key, normalizeIngredient('crumbled feta').key); // …but merges with "feta"
  assert.equal(d('crumbled blue cheese'), 'blue cheese'); // never collapses to "blue"
  assert.equal(d('skin-on salmon fillets'), 'salmon');
});

const lines = (a) => buildShoppingList(a).lines;

test('merge: same ingredient prepared differently becomes one clean line', () => {
  assert.deepEqual(lines([{ qty: 0.25, rest: 'small red onion, very thinly sliced' }]), ['1 red onion']);          // #1
  assert.deepEqual(lines([{ qty: 0.25, rest: 'cup Kalamata olives, pitted and halved' }]), ['1 jar kalamata olives']); // #2
  assert.deepEqual(lines([{ qty: 1, rest: 'large head broccoli, cut into bite-size florets' }]), ['1 head broccoli']); // #3
  assert.deepEqual(lines([{ qty: 2, rest: 'ears corn, husked' }]), ['2 ears corn']);                              // #8
  assert.deepEqual(lines([{ qty: 1, rest: 'cup cherry or grape tomatoes' }, { qty: 2, rest: 'cups cherry tomatoes' }]), ['2 pints cherry tomatoes']); // #7
  assert.deepEqual(lines([{ qty: 1, rest: 'cup feta' }, { qty: 1, rest: 'cup feta cheese' }]), ['1 package feta']);
  // Counted fillets keep their noun (you ask the counter for fillets); sizes only when all agree.
  assert.deepEqual(lines([{ qty: 2, rest: 'salmon fillets (6 oz each)' }, { qty: 1, rest: 'skin-on salmon filet' }]), ['3 salmon fillets']);
});

test('yield rules: garlic bulbs, lemon count, herb bunches', () => {
  assert.deepEqual(lines([{ qty: 3, rest: 'cloves garlic, smashed' }, { qty: 6, rest: 'cloves garlic' }]),
    ['1 bulb garlic (≈9 cloves)']);                                                                               // #6
  assert.deepEqual(lines([{ qty: null, rest: 'zest of 2 lemons' }, { qty: null, rest: 'juice of 3 lemons' }, { qty: 1, rest: 'lemon, sliced' }]),
    ['4 lemons']);                                                                                                // #9
  assert.deepEqual(lines([{ qty: 2, rest: 'tbsp lemon juice' }, { qty: 1, rest: 'lemon, sliced' }]), ['2 lemons']);
  assert.deepEqual(lines([{ qty: 5, rest: 'sprigs thyme' }, { qty: 0.5, rest: 'tsp thyme' }]), ['1 bunch thyme']); // #10
});

test('purchasable units: kitchen measures round up to the smallest thing you can buy', () => {
  // You can't buy a tablespoon of cheese or a quarter-cup of onion — round to the whole good.
  assert.deepEqual(lines([{ qty: 0.25, rest: 'cup diced onion' }]), ['1 onion']);
  assert.deepEqual(lines([{ qty: 1, rest: 'tbsp grated parmesan' }]), ['1 package parmesan']);
  assert.deepEqual(lines([{ qty: 2, rest: 'cup shredded cheddar cheese' }]), ['1 package cheddar cheese']);
  assert.deepEqual(lines([{ qty: 1, rest: 'tbsp grated ginger' }]), ['1 piece ginger']);
  assert.deepEqual(lines([{ qty: 2, rest: 'tbsp capers, drained' }]), ['1 jar capers']);
  assert.deepEqual(lines([{ qty: 0.5, rest: 'cup sliced almonds' }]), ['1 package almonds']);
  // Cherry tomatoes/berries come in pints (~2 cups); regular tomatoes are counted whole.
  assert.deepEqual(lines([{ qty: 3, rest: 'cups cherry tomatoes' }]), ['2 pints cherry tomatoes']);
  assert.deepEqual(lines([{ qty: 0.5, rest: 'cup diced tomato' }]), ['1 tomato']);
  // Heads, cans, and scallion bunches (~7 stalks/bunch).
  assert.deepEqual(lines([{ qty: 1, rest: 'cup chopped cauliflower' }]), ['1 head cauliflower']);
  assert.deepEqual(lines([{ qty: 1, rest: 'cup coconut milk' }]), ['1 can coconut milk']);
  assert.deepEqual(lines([{ qty: 11, rest: 'scallions, thinly sliced' }]), ['2 bunches scallion']);
  // Whole-piece counts pluralize and round up a fractional piece.
  assert.deepEqual(lines([{ qty: 3, rest: 'bell peppers' }]), ['3 bell peppers']);
  assert.deepEqual(lines([{ qty: 2, rest: 'avocados, diced' }]), ['2 avocados']);
  // Weight stays weight (proteins are bought by the pound); an unmapped item measured
  // only in a kitchen fraction degrades to just its name, never "1 tbsp X".
  assert.deepEqual(lines([{ qty: 1, rest: 'lb boneless chicken breast' }]), ['1 lb chicken breast']);
  assert.deepEqual(lines([{ qty: 2, rest: 'tbsp minced fresh horseradish' }]), ['horseradish']);
});

test('drinks: bitters collapse to one bottle; ice/syrup/spirits classify sanely', () => {
  // every bitters variant (Angostura, aromatic, "a dash of bitters") merges to one line
  assert.deepEqual(lines([
    { qty: 2, rest: 'dashes Angostura bitters' },
    { qty: 1, rest: 'dash of bitters' },
    { qty: 2, rest: 'dashes aromatic bitters' },
  ]), ['bitters']);
  for (const s of ['1 cup ice', 'Crushed ice']) assert.equal(classify(s), 'core', s);
  for (const s of ['2 dashes Angostura bitters', '¾ oz simple syrup', '½ oz agave syrup', '⅓ oz grenadine']) {
    assert.equal(classify(s), 'pantry', s);
  }
  for (const s of ['2 oz white rum', '1 oz triple sec', 'vanilla ice cream']) assert.equal(classify(s), 'buy', s);
});

test('does NOT over-merge distinct items', () => {
  assert.equal(lines([{ qty: 1, rest: 'green bell pepper' }, { qty: 1, rest: 'red bell pepper' }]).length, 2);
  assert.equal(lines([{ qty: 1, rest: 'cup cherry tomatoes' }, { qty: 1, rest: 'cup grape tomatoes' }]).length, 2);
  assert.equal(lines([{ qty: 1, rest: 'baby spinach' }, { qty: 1, rest: 'spinach' }]).length, 2);   // "baby" kept distinct
  assert.equal(lines([{ qty: 1, rest: 'lime, juiced' }, { qty: 1, rest: 'lemon, juiced' }]).length, 2);
});

test('optional items get their own section; copy format toggles', () => {
  const res = buildShoppingList([
    { qty: 2, rest: 'cloves garlic' },
    { qty: null, rest: 'Optional: garlic powder, smoked paprika, or fresh rosemary/thyme sprigs' },
  ]);
  assert.deepEqual(res.optional, ['garlic powder, smoked paprika, or fresh rosemary/thyme sprigs']);  // #4
  assert.ok(isOptional('Optional: capers') && isOptional('1 tbsp capers (optional)'));
  const dash = formatShoppingList(res, 'dash');
  assert.ok(dash.startsWith('- 1 bulb garlic'));
  assert.ok(/\nOptional:\n- garlic powder/.test(dash));                                               // #4 section placement
  assert.ok(formatShoppingList(res, 'checkbox').includes('- [ ] 1 bulb garlic'));                     // #5 checklist format
});

test('shopping list "plain" format has no bullets (one line per reminder/share item)', () => {
  const res = buildShoppingList([
    { qty: 2, rest: 'cloves garlic' },
    { qty: null, rest: 'Optional: fresh rosemary sprigs' },
  ]);
  const plain = formatShoppingList(res, 'plain');
  assert.equal(plain, '1 bulb garlic (≈2 cloves)\nfresh rosemary sprigs (optional)');
});

test('isIOSSafari detects iPhone/iPad UAs and touch-capable "MacIntel" (iPadOS), not desktop/other', () => {
  assert.equal(isIOSSafari({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15' }), true);
  assert.equal(isIOSSafari({ userAgent: 'Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X) AppleWebKit/605.1.15' }), true);
  // iPadOS Safari reports platform 'MacIntel' but is touch-capable, unlike a real Mac.
  assert.equal(isIOSSafari({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_6) AppleWebKit/605.1.15', platform: 'MacIntel', maxTouchPoints: 5 }), true);
  assert.equal(isIOSSafari({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_6) AppleWebKit/605.1.15', platform: 'MacIntel', maxTouchPoints: 0 }), false);
  assert.equal(isIOSSafari({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' }), false);
  assert.equal(isIOSSafari({ userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36' }), false);
  assert.equal(isIOSSafari(undefined), false);
});

test('filtering: bucketMatch + recipeMatches', () => {
  assert.equal(bucketMatch(25, { max: 30 }), true);
  assert.equal(bucketMatch(45, { min: 30, max: 45 }), true);
  assert.equal(bucketMatch(30, { min: 30, max: 45 }), false);
  const empty = { category: new Set(), protein: new Set(), course: new Set(), methods: new Set(), heat: new Set(), cuisine: new Set(), time: new Set() };
  const r = data.recipes[0];
  assert.equal(recipeMatches(r, { q: '', filters: empty, cuisineGroups: {}, timeBuckets: [] }), true);
  const f2 = { ...empty, protein: new Set([r.protein === 'beef' ? 'chicken' : 'beef']) };
  // a protein filter that excludes r
  const filt = { category: new Set(), protein: new Set(['__none__']), course: new Set(), methods: new Set(), heat: new Set(), cuisine: new Set(), time: new Set() };
  assert.equal(recipeMatches(r, { q: '', filters: filt, cuisineGroups: {}, timeBuckets: [] }), false);
});

test('cartOnly narrows to the selected recipes', () => {
  const empty = { category: new Set(), protein: new Set(), course: new Set(), methods: new Set(), heat: new Set(), cuisine: new Set(), time: new Set() };
  const [a, b] = data.recipes;
  const selected = new Set([a.slug]);
  // In-cart view: only the selected slug matches, regardless of other (empty) facets.
  assert.equal(recipeMatches(a, { q: '', filters: empty, cartOnly: true, selected }), true);
  assert.equal(recipeMatches(b, { q: '', filters: empty, cartOnly: true, selected }), false);
  // Off (default), the cart selection has no effect on matching.
  assert.equal(recipeMatches(b, { q: '', filters: empty, cartOnly: false, selected }), true);
  // On with no/absent selection can't match anything (guards a null selected set).
  assert.equal(recipeMatches(a, { q: '', filters: empty, cartOnly: true, selected: null }), false);
  assert.equal(recipeMatches(a, { q: '', filters: empty, cartOnly: true, selected: new Set() }), false);
});

test('searchSuggestions: ranks name > tag > ingredient, caps at limit, reports why', () => {
  const R = [
    { slug: 'pan-seared-cod', title: 'Pan-Seared Cod', tags: [], cuisine: 'American', ingredients: [{ items: ['2 cod fillets'] }] },
    { slug: 'panzanella', title: 'Salmon Panzanella Salad', tags: [], cuisine: 'Italian', ingredients: [{ items: ['bread'] }] },
    { slug: 'pancetta-pasta', title: 'Rigatoni', tags: [], cuisine: 'Italian', ingredients: [{ items: ['4 oz pancetta'] }] },
    { slug: 'skillet', title: 'Skillet Chicken', tags: ['one-pan'], cuisine: 'American', ingredients: [{ items: ['chicken'] }] },
    { slug: 'unrelated', title: 'Tacos', tags: ['spicy'], cuisine: 'Mexican', ingredients: [{ items: ['tortillas'] }] },
  ];
  const out = searchSuggestions(R, 'pan', 5);
  // The unrelated recipe (no "pan" anywhere) is excluded.
  assert.ok(!out.some((s) => s.recipe.slug === 'unrelated'), 'non-matches are dropped');
  // Name matches (title contains "pan") all outrank the tag-only and ingredient-only hits.
  const nameSlugs = out.filter((s) => s.field === 'name').map((s) => s.recipe.slug);
  assert.deepEqual(new Set(nameSlugs), new Set(['pan-seared-cod', 'panzanella']), 'both title matches surface as name hits');
  const ranks = out.map((s) => s.recipe.slug);
  assert.ok(ranks.indexOf('skillet') > ranks.indexOf('pan-seared-cod'), 'tag match ranks below a name match');
  assert.ok(ranks.indexOf('pancetta-pasta') > ranks.indexOf('skillet'), 'ingredient match ranks below a tag match');
  // The hint explains non-name matches.
  assert.equal(out.find((s) => s.recipe.slug === 'skillet').field, 'tag');
  assert.equal(out.find((s) => s.recipe.slug === 'pancetta-pasta').field, 'ingredient');
  assert.equal(out.find((s) => s.recipe.slug === 'pancetta-pasta').text, '4 oz pancetta');
});

test('searchSuggestions: empty query yields nothing; honors the limit', () => {
  const R = Array.from({ length: 8 }, (_, i) => ({ slug: `r${i}`, title: `Salsa Number ${i}`, tags: [], ingredients: [] }));
  assert.deepEqual(searchSuggestions(R, '', 5), []);
  assert.deepEqual(searchSuggestions(R, '   ', 5), []);
  assert.equal(searchSuggestions(R, 'salsa', 5).length, 5, 'never more than the limit');
  assert.equal(searchSuggestions(R, 'salsa', 3).length, 3);
});

test('searchSuggestions: only searches the recipes it is given (section scoping)', () => {
  // Callers pass just the current section's recipes; a query can only surface those.
  const food = data.recipes.filter((r) => (r.kind || 'food') === 'food');
  const drinks = data.recipes.filter((r) => r.kind === 'drink');
  const foodSlugs = new Set(food.map((r) => r.slug));
  for (const s of searchSuggestions(food, 'a', 5)) assert.ok(foodSlugs.has(s.recipe.slug), 'food scope stays food');
  const drinkSlugs = new Set(drinks.map((r) => r.slug));
  for (const s of searchSuggestions(drinks, 'a', 5)) assert.ok(drinkSlugs.has(s.recipe.slug), 'drink scope stays drink');
});

test('Asian cuisine umbrella matches member cuisines', () => {
  const filters = { category: new Set(), protein: new Set(), course: new Set(), methods: new Set(), heat: new Set(), cuisine: new Set(['Asian']), time: new Set() };
  const ctx = { q: '', filters, cuisineGroups: data.cuisineGroups, timeBuckets: data.timeBuckets };
  const matched = data.recipes.filter((r) => recipeMatches(r, ctx)).map((r) => r.cuisine);
  assert.ok(matched.length > 1);
  assert.ok(matched.every((c) => data.cuisineGroups.Asian.includes(c)));
});

test('Seafood protein umbrella matches both fish and shellfish', () => {
  const filters = { category: new Set(), protein: new Set(['Seafood']), course: new Set(), methods: new Set(), heat: new Set(), cuisine: new Set(), time: new Set() };
  const ctx = { q: '', filters, cuisineGroups: data.cuisineGroups, proteinGroups: data.proteinGroups, timeBuckets: data.timeBuckets };
  const matched = data.recipes.filter((r) => (r.kind || 'food') === 'food' && recipeMatches(r, ctx)).map((r) => r.protein);
  assert.ok(matched.length > 1, 'umbrella should match several recipes');
  // every match is a member protein, and BOTH member lanes are actually represented
  assert.ok(matched.every((p) => data.proteinGroups.Seafood.includes(p)));
  assert.ok(matched.includes('fish'), 'Seafood umbrella must include fish (salmon, cod, …)');
  assert.ok(matched.includes('seafood'), 'Seafood umbrella must include shellfish/mixed');
});

test('specific fish/seafood protein filters stay narrow under the umbrella', () => {
  const base = { category: new Set(), course: new Set(), methods: new Set(), heat: new Set(), cuisine: new Set(), time: new Set() };
  const ctx = (protein) => ({ q: '', filters: { ...base, protein: new Set([protein]) }, proteinGroups: data.proteinGroups, timeBuckets: data.timeBuckets });
  const fishOnly = data.recipes.filter((r) => recipeMatches(r, ctx('fish'))).map((r) => r.protein);
  assert.ok(fishOnly.length > 0 && fishOnly.every((p) => p === 'fish'), 'Fish chip = finfish only');
  const shellOnly = data.recipes.filter((r) => recipeMatches(r, ctx('seafood'))).map((r) => r.protein);
  assert.ok(shellOnly.length > 0 && shellOnly.every((p) => p === 'seafood'), 'Shellfish chip = shellfish only');
});

test('proteinChipValues lists the umbrella first, then present specifics in vocab order', () => {
  const recipes = [{ protein: 'chicken' }, { protein: 'fish' }, { protein: 'seafood' }, { protein: 'beef' }];
  const chips = proteinChipValues(recipes, data.vocab.protein, data.proteinGroups);
  assert.equal(chips[0], 'Seafood', 'umbrella leads');
  assert.deepEqual(chips, ['Seafood', 'beef', 'chicken', 'fish', 'seafood']);
  // umbrella is suppressed when no member protein is present
  const noSea = proteinChipValues([{ protein: 'beef' }, { protein: 'chicken' }], data.vocab.protein, data.proteinGroups);
  assert.ok(!noSea.includes('Seafood'));
});

test('inlineMd italicizes and escapes', () => {
  assert.equal(inlineMd('a *b* c'), 'a <em>b</em> c');
  assert.equal(esc('<x>&"'), '&lt;x&gt;&amp;&quot;');
});

// ── NUTRITION ENGINE (build-time): parse, match, convert, sum ────────────────
const NDB = {
  'olive oil': { unit: 'tsp', g: 4.5, n: { kcal: 40, protein: 0, carb: 0, fat: 4.5, satfat: 0.6, fiber: 0, sugar: 0, sodium: 0 }, aliases: ['extra-virgin olive oil'] },
  'granulated sugar': { unit: 'tsp', g: 4.2, n: { kcal: 16, protein: 0, carb: 4.2, fat: 0, satfat: 0, fiber: 0, sugar: 4.2, sodium: 0 }, aliases: ['sugar'] },
  'kosher salt': { unit: 'tsp', g: 6, n: { kcal: 0, protein: 0, carb: 0, fat: 0, satfat: 0, fiber: 0, sugar: 0, sodium: 1900 }, aliases: ['salt'] },
  'cherry tomato': { unit: 'tomato', g: 17, density: 0.67, n: { kcal: 3, protein: 0.15, carb: 0.65, fat: 0.03, satfat: 0.004, fiber: 0.2, sugar: 0.43, sodium: 1 }, aliases: ['grape tomato'] },
  salmon: { unit: 'fillet', g: 170, n: { kcal: 280, protein: 39, carb: 0, fat: 13, satfat: 3, fiber: 0, sugar: 0, sodium: 86 } },
  garlic: { unit: 'clove', g: 3, n: { kcal: 4, protein: 0.2, carb: 1, fat: 0, satfat: 0, fiber: 0.1, sugar: 0, sodium: 1 } },
  'white rum': { unit: 'oz', g: 28, n: { kcal: 65, protein: 0, carb: 0, fat: 0, satfat: 0, fiber: 0, sugar: 0, sodium: 0 } },
};
const NIDX = buildIndex(NDB);
const near = (a, b, eps = 0.05) => Math.abs(a - b) <= eps;

test('nutrition parseLine: quantity (midpoint of ranges), unit token, name', () => {
  assert.deepEqual(parseLine('1 tbsp olive oil'), { qty: 1, unit: 'tbsp', name: 'olive oil', rest: 'tbsp olive oil', each: null });
  assert.deepEqual(parseLine('1½ tsp kosher salt').qty, 1.5);
  assert.equal(parseLine('2–3 cloves garlic').qty, 2.5);              // range → midpoint
  assert.equal(parseLine('2 salmon fillets (about 6 oz each)').unit, '');  // count, not a unit
  assert.equal(parseLine('2 salmon fillets (about 6 oz each)').name, 'salmon fillets');
  assert.equal(parseLine('1 (14.5 oz) can whole peeled tomatoes').unit, 'can'); // paren size stripped
  assert.equal(parseLine('½ red onion, thinly sliced').name, 'red onion'); // prep clause dropped at comma
});

test('nutrition normalizeName strips accents/punctuation and singularises', () => {
  assert.equal(normalizeName('Jalapeños'), 'jalapeno');
  assert.equal(normalizeName('Extra-Virgin Olive Oil'), 'extra virgin olive oil'); // hyphens → spaces
  assert.equal(normalizeName('Cherry Tomatoes'), 'cherry tomato');
});

test('nutrition matchName: aliases, descriptor-peeling, trailing nouns', () => {
  assert.equal(matchName('extra-virgin olive oil', NDB, NIDX), 'olive oil');
  assert.equal(matchName('sugar', NDB, NIDX), 'granulated sugar');
  assert.equal(matchName('small red onion', NDB, NIDX), null);     // not in this mini-db
  assert.equal(matchName('skin-on salmon fillets', NDB, NIDX), 'salmon');
  assert.equal(matchName('grape tomatoes', NDB, NIDX), 'cherry tomato');
});

test('nutrition toBaseUnits converts every unit family into the base unit', () => {
  const oil = NDB['olive oil'];
  assert.ok(near(toBaseUnits(parseLine('1 tbsp olive oil'), oil), 3));        // 1 tbsp = 3 tsp
  assert.ok(near(toBaseUnits(parseLine('1 cup olive oil'), oil), 48, 0.1));   // 1 cup = 48 tsp
  // bare count against a piece base
  assert.equal(toBaseUnits(parseLine('2 salmon fillets'), NDB.salmon), 2);
  // mass against a piece base (1 lb / 170 g)
  assert.ok(near(toBaseUnits({ qty: 1, unit: 'lb' }, NDB.salmon), 453.592 / 170, 0.01));
  // volume against a piece base, via density (1 cup cherry tomatoes)
  assert.ok(near(toBaseUnits(parseLine('1 cup cherry tomatoes'), NDB['cherry tomato']), 236.588 * 0.67 / 17, 0.1));
  // fluid oz in a drink against an oz base
  assert.equal(toBaseUnits(parseLine('2 oz white rum'), NDB['white rum'], 'drink'), 2);
});

test('nutrition parseLine skips size descriptors before the unit; plural sibilants', () => {
  assert.equal(parseLine('1 heaping tsp kosher salt').unit, 'tsp');      // descriptor skipped
  assert.equal(parseLine('1 small pinch flaky sea salt').unit, 'pinch');
  assert.equal(parseLine('2 large cloves garlic').unit, 'clove');
  assert.equal(parseLine('2–3 dashes Angostura bitters').unit, 'dash');  // dashes → dash
});

test('nutrition: bare count of a WEIGHT-based item needs `each` (no silent over-count)', () => {
  // Olives stored per cup. "6 olives" must NOT be read as 6 cups (the bug that made
  // a salad read 9,000 mg sodium). Without `each` it's unresolved…
  const noEach = { unit: 'cup', g: 135, n: { kcal: 188, protein: 1.4, carb: 10, fat: 18, satfat: 2.4, fiber: 4.4, sugar: 0, sodium: 1556 } };
  assert.equal(toBaseUnits({ qty: 6, unit: '' }, noEach), null);
  // …with a per-piece weight it converts honestly (6 × 4 g ÷ 135 g/cup ≈ 0.18 cup).
  const withEach = { ...noEach, each: 4 };
  assert.ok(near(toBaseUnits({ qty: 6, unit: '' }, withEach), 6 * 4 / 135, 0.001));
  // Proteins stored per-oz, counted by piece, resolve via `each` (170 g ≈ 6 oz).
  const fish = { unit: 'oz', g: 28, each: 170, n: { kcal: 58, protein: 5.6, carb: 0, fat: 3.8, satfat: 0.8, fiber: 0, sugar: 0, sodium: 13 } };
  assert.ok(near(toBaseUnits({ qty: 2, unit: '' }, fish), 2 * 170 / 28, 0.01)); // 2 fillets ≈ 12 oz
});

test('nutrition lineNutrition: skips garnish/taste lines, flags unknowns', () => {
  assert.equal(lineNutrition('Salt and pepper, to taste', NDB, NIDX).status, 'skip');
  assert.equal(lineNutrition('Lime wheel, for garnish', NDB, NIDX).status, 'skip');
  assert.equal(lineNutrition('Ice', NDB, NIDX).status, 'skip');
  assert.equal(lineNutrition('2 cups dragonfruit foam', NDB, NIDX).status, 'unmatched'); // has qty, no match
  const ok = lineNutrition('1 tsp granulated sugar', NDB, NIDX);
  assert.equal(ok.status, 'ok');
  assert.ok(near(ok.nutrients.kcal, 16));
});

test('nutrition recipeNutrition: per-serving totals + coverage/confidence', () => {
  const recipe = {
    kind: 'food', serves: 2,
    ingredients: [{ section: null, items: [
      '2 tbsp olive oil',          // 6 tsp → 240 kcal, 27g fat
      '2 cloves garlic, minced',   // 2 cloves
      'Salt and pepper to taste',  // skipped
    ] }],
  };
  const nut = recipeNutrition(recipe, NDB, NIDX);
  assert.equal(nut.serves, 2);
  assert.equal(nut.considered, 2);          // taste line not counted
  assert.equal(nut.matched, 2);
  assert.equal(nut.confidence, 'high');
  assert.ok(near(nut.perServing.kcal, (240 + 8) / 2, 1));     // ((6*40)+(2*4))/2
  assert.ok(near(nut.perServing.fat, 27 / 2, 0.2));
  for (const k of NUTRIENT_KEYS) assert.equal(typeof nut.perServing[k], 'number');
});

test('nutrition recipeNutrition: low coverage downgrades confidence', () => {
  const recipe = { kind: 'food', serves: 1, ingredients: [{ section: null, items: [
    '1 tsp olive oil', '2 cups xantham mystery', '3 cups unobtainium', '4 oz phantom',
  ] }] };
  const nut = recipeNutrition(recipe, NDB, NIDX);
  assert.equal(nut.matched, 1);
  assert.equal(nut.considered, 4);
  assert.equal(nut.confidence, 'low');
  assert.ok(nut.unmatched.length >= 3);
});

// ── NUTRITION DISPLAY (front-end, pure) ──────────────────────────────────────
const sampleRecipe = (over = {}) => ({
  serves: 2,
  nutrition: { confidence: 'high', matched: 8, considered: 8, perServing: {
    kcal: 500, protein: 25, carb: 40, fat: 22, satfat: 6, fiber: 7, sugar: 9, sodium: 1150,
  } },
  ...over,
});

test('pctOfDV against FDA daily values', () => {
  assert.equal(pctOfDV('kcal', 1000), 50);
  assert.equal(pctOfDV('sodium', 2300), 100);
  assert.equal(pctOfDV('protein', 25), 50);
  assert.equal(pctOfDV('fat', 39), 50);
  assert.equal(pctOfDV('nonexistent', 5), null);
});

test('nutritionRows maps perServing to labelled rows with %DV', () => {
  const rows = nutritionRows(sampleRecipe());
  assert.equal(rows.length, NUTRIENT_DISPLAY.length);
  const cal = rows.find((r) => r.key === 'kcal');
  assert.equal(cal.amount, '500');
  assert.equal(cal.pct, 25);                       // 500/2000
  const sodium = rows.find((r) => r.key === 'sodium');
  assert.equal(sodium.amount, '1150mg');
  assert.equal(sodium.pct, 50);
  assert.ok(rows.find((r) => r.key === 'satfat').indent, 'sat fat nested');
  assert.deepEqual(nutritionRows({}), []);          // no nutrition → no rows
});

test('hasNutrition + nutritionPanelHtml render an always-expanded estimate', () => {
  assert.equal(hasNutrition(sampleRecipe()), true);
  assert.equal(hasNutrition({ nutrition: { confidence: 'none', perServing: {} } }), false);
  assert.equal(nutritionPanelHtml({}), '');         // nothing to show
  const html = nutritionPanelHtml(sampleRecipe());
  assert.match(html, /<section class="nutrition">/);
  assert.doesNotMatch(html, /<details|<summary/);   // no collapse affordance
  assert.match(html, /500 cal/);
  assert.match(html, /Sodium/);
  assert.match(html, /50%/);                         // a %DV figure rendered
  assert.match(html, /estimated, per serving/i);
});

test('nutritionPanelHtml adds a caveat when coverage is thin', () => {
  const html = nutritionPanelHtml(sampleRecipe({ nutrition: {
    confidence: 'partial', matched: 4, considered: 8,
    perServing: { kcal: 200, protein: 5, carb: 10, fat: 8, satfat: 2, fiber: 1, sugar: 3, sodium: 300 },
  } }));
  assert.match(html, /4 of 8 ingredients/);
  // A thin estimate biases every plan limit toward "fits" — never judge plans on it.
  assert.doesNotMatch(html, /plans-head|plan-row|plan-flag/);
});

// ── EATING-PLAN FIT (pure) ───────────────────────────────────────────────────
test('EATING_PLANS data sanity: 10 plans, unique ids/icons, real links, valid rules', () => {
  assert.equal(EATING_PLANS.length, 10);
  const keys = new Set(NUTRIENT_DISPLAY.map((d) => d.key));
  assert.equal(new Set(EATING_PLANS.map((p) => p.id)).size, EATING_PLANS.length, 'ids unique');
  assert.equal(new Set(EATING_PLANS.map((p) => p.icon)).size, EATING_PLANS.length, 'icons unique');
  for (const p of EATING_PLANS) {
    assert.ok(p.name && p.focus && p.caveat && p.short, `${p.id} carries name/short/focus/caveat`);
    assert.match(p.url, /^https:\/\//, `${p.id} links to more information`);
    assert.ok(p.limits.length >= 1, `${p.id} has at least one limit`);
    for (const l of p.limits) {
      assert.ok(keys.has(l.key), `${p.id} limit ${l.key} is a tracked nutrient`);
      assert.ok(l.optimal <= l.ok, `${p.id} ${l.key}: optimal ≤ ok`);
    }
    for (const g of p.goals || []) assert.ok(keys.has(g.key), `${p.id} goal ${g.key} is tracked`);
  }
});

test('planTier: the three tiers, inclusive at each boundary', () => {
  const rule = { optimal: 140, ok: 300 };            // the MIND-sodium worked example
  assert.equal(planTier(120, rule), 'optimal');      // meets the plan → no icon
  assert.equal(planTier(140, rule), 'optimal');
  assert.equal(planTier(200, rule), 'ok');           // fine, but not optimal
  assert.equal(planTier(300, rule), 'ok');
  assert.equal(planTier(301, rule), 'avoid');        // over the cap → red ring
  assert.equal(planTier(null, rule), 'optimal');     // absent nutrient can't offend
});

test('evaluatePlan: worst limit wins; an unmet goal only downgrades optimal → ok', () => {
  const plan = { id: 'x', name: 'X', icon: '🧪', url: 'https://example.com', focus: 't',
    limits: [{ key: 'sodium', optimal: 500, ok: 920 }], goals: [{ key: 'fiber', min: 10 }] };
  assert.equal(evaluatePlan({ sodium: 400, fiber: 12 }, plan).verdict, 'optimal');
  assert.equal(evaluatePlan({ sodium: 400, fiber: 2 }, plan).verdict, 'ok');       // goal miss
  assert.equal(evaluatePlan({ sodium: 700, fiber: 12 }, plan).verdict, 'ok');      // limit ok-tier
  assert.equal(evaluatePlan({ sodium: 1500, fiber: 12 }, plan).verdict, 'avoid');  // limit blown
  const short = evaluatePlan({ sodium: 400, fiber: 2 }, plan);
  assert.ok(planReasons(short).some((s) => /fiber: 2g is short of the 10g goal/.test(s)), 'unmet goal explained');
  assert.equal(evaluatePlan({ sodium: 400, fiber: 2 }, plan, { judgeGoals: false }).verdict, 'optimal',
    'goals are waived for dishes that are not a whole meal');
});

test('evaluatePlans judges the sample dinner sensibly (salty → poor DASH fit)', () => {
  const evals = evaluatePlans(sampleRecipe());       // sodium 1150, satfat 6, carb 40, kcal 500
  assert.equal(evals.length, EATING_PLANS.length);
  const by = (id) => evals.find((e) => e.plan.id === id);
  assert.equal(by('dash').verdict, 'avoid', '1150mg sodium blows the DASH per-meal cap');
  assert.equal(by('balance').verdict, 'optimal', '500 kcal + 25g protein is calorie-smart');
  assert.equal(by('lowsugar').verdict, 'ok', '9g sugars is over the ideal but under the cap');
  assert.equal(by('kidney').verdict, 'avoid', '25g protein exceeds the CKD per-meal share');
  assert.deepEqual(evaluatePlans({}), [], 'no nutrition → no verdicts');
  const reasons = planReasons(by('dash'));
  assert.ok(reasons.some((s) => /sodium: 1150mg is over this plan's 920mg-per-meal max/.test(s)), `max reason: ${reasons}`);
});

test('sides/desserts skip meal-building goals; boozy drinks cap at okay', () => {
  const salsa = sampleRecipe({ category: 'side', nutrition: { confidence: 'high', matched: 5, considered: 5,
    perServing: { kcal: 60, protein: 1, carb: 6, fat: 2, satfat: 0.3, fiber: 1, sugar: 3, sodium: 150 } } });
  const dash = evaluatePlans(salsa).find((e) => e.plan.id === 'dash');
  assert.equal(dash.verdict, 'optimal', 'a low-sodium salsa is not dinged for lacking fiber');
  const daiquiri = sampleRecipe({ kind: 'drink', base: 'rum', serves: 1,
    nutrition: { confidence: 'high', matched: 4, considered: 4,
      perServing: { kcal: 200, protein: 0, carb: 8, fat: 0, satfat: 0, fiber: 0, sugar: 7, sodium: 5 } } });
  const evals = evaluatePlans(daiquiri);
  assert.ok(evals.every((e) => e.verdict !== 'optimal'), 'no plan rates alcohol optimal');
  const balance = evals.find((e) => e.plan.id === 'balance');
  assert.equal(balance.verdict, 'ok');
  assert.ok(planReasons(balance).some((s) => /alcohol/.test(s)), 'the cap is explained');
  const mocktail = evaluatePlans({ ...daiquiri, base: 'non-alcoholic' });
  assert.ok(mocktail.some((e) => e.verdict === 'optimal'), 'zero-proof drinks can still rate great');
});

test('nutrientFlags groups breached limits by nutrient with tier + reason', () => {
  const flags = nutrientFlags(evaluatePlans(sampleRecipe()));
  const sodium = flags.sodium.map((f) => f.id);
  assert.ok(sodium.includes('dash') && sodium.includes('heart') && sodium.includes('kidney'));
  assert.ok(flags.sodium.every((f) => f.tier === 'avoid'), '1150mg is past every sodium cap');
  assert.ok(flags.satfat.every((f) => f.tier === 'ok'), '6g sat fat is ok-tier everywhere');
  assert.equal(flags.kcal, undefined, '500 kcal offends no plan — no icon at all');
  assert.match(flags.sodium[0].reason, /over its 920mg-per-meal max/);
});

// ── PLAN SWAPS (1B: structured swaps that flip a verdict) ────────────────────
const minimalFood = (over = {}) => ({
  title: 'T', slug: 't', tagline: 'x', pitch: 'x', serves: 2,
  times: { prep: 1, cook: 1, total: 2 }, difficulty: 'easy', heat: 'none',
  protein: 'fish', methods: ['stove'], cuisine: 'American', course: 'main',
  ingredients: [{ section: null, items: ['1 tbsp soy sauce', '1 lemon'] }],
  steps: [{ section: null, items: ['cook'] }],
  ...over,
});

test('planSwaps validation: unknown plan, missing line, and bad shape are build errors', () => {
  assert.deepEqual(validateRecipe(minimalFood(), 'f'), []);
  const good = minimalFood({ planSwaps: [{ for: ['kidney'], replace: '1 tbsp soy sauce', with: '1 tbsp low-sodium soy sauce' }] });
  assert.deepEqual(validateRecipe(good, 'f'), []);
  const badPlan = minimalFood({ planSwaps: [{ for: ['atkins'], replace: '1 tbsp soy sauce', with: 'x' }] });
  assert.ok(validateRecipe(badPlan, 'f').some((e) => /unknown plan "atkins"/.test(e)));
  const badLine = minimalFood({ planSwaps: [{ for: ['dash'], replace: '2 tbsp soy sauce', with: 'x' }] });
  assert.ok(validateRecipe(badLine, 'f').some((e) => /not found among ingredients/.test(e)), 'replace must match a real line');
  const badShape = minimalFood({ planSwaps: [{ replace: '1 tbsp soy sauce', with: 'y' }] });
  assert.ok(validateRecipe(badShape, 'f').some((e) => /non-empty "for"/.test(e)));
});

test('applyPlanSwaps substitutes exactly the named lines, without mutating input', () => {
  const secs = [{ section: 'A', items: ['1 tbsp soy sauce', '1 lemon'] }];
  const out = applyPlanSwaps(secs, [{ for: ['dash'], replace: '1 tbsp soy sauce', with: '1 tbsp low-sodium soy sauce' }]);
  assert.deepEqual(out[0].items, ['1 tbsp low-sodium soy sauce', '1 lemon']);
  assert.equal(secs[0].items[0], '1 tbsp soy sauce', 'input untouched');
});

test('a planSwaps variant lifts the verdict and renders in the fit table', () => {
  const per = { kcal: 500, protein: 25, carb: 40, fat: 22, satfat: 4, fiber: 7, sugar: 7, sodium: 1150 };
  const r = sampleRecipe({
    planSwaps: [{ for: ['dash'], replace: '3 tbsp soy sauce', with: '3 tbsp low-sodium soy sauce', note: 'low-sodium soy sauce' }],
    nutrition: { confidence: 'high', matched: 8, considered: 8, perServing: per,
      withSwaps: { '0': { ...per, sodium: 600 } } },   // key = entry-index set
  });
  const dash = evaluatePlans(r).find((e) => e.plan.id === 'dash');
  assert.equal(dash.verdict, 'avoid', 'as written, sodium blows the cap');
  assert.equal(dash.swapped.verdict, 'ok', 'the swap brings it under');
  assert.match(dash.swapText, /low-sodium soy sauce/);
  const html = nutritionPanelHtml(r);
  assert.match(html, /plan-swap/);
  assert.match(html, /with low-sodium soy sauce/);
  // A swap that does not improve the tier is not surfaced.
  const noGain = sampleRecipe({ nutrition: { confidence: 'high', matched: 8, considered: 8, perServing: per, withSwaps: { '0': per } } });
  assert.equal(evaluatePlans(noGain).find((e) => e.plan.id === 'dash').swapped, undefined);
});

// ── RECIPE VARIANTS (1C: the interactive planSwaps toggle) ───────────────────
const swapRecipe = () => sampleRecipe({
  slug: 'swap-test',
  ingredients: [{ section: 'Sauce', items: ['1½ cups orange juice', '1 lemon'] }],
  planSwaps: [
    { for: ['heart', 'lowsugar'], replace: '1½ cups orange juice', with: '¾ cup orange juice', note: 'half the OJ' },
    { for: ['kidney'], replace: '1 lemon', with: '½ lemon', note: 'half the lemon' },
  ],
  nutrition: { confidence: 'high', matched: 8, considered: 8,
    perServing: { kcal: 500, protein: 25, carb: 40, fat: 22, satfat: 3, fiber: 7, sugar: 16, sodium: 400 },
    withSwaps: {   // keyed by entry-index sets: entry 0 = heart+lowsugar, entry 1 = kidney
      '0': { kcal: 460, protein: 25, carb: 32, fat: 22, satfat: 3, fiber: 7, sugar: 8, sodium: 400 },
      '1': { kcal: 495, protein: 20, carb: 39, fat: 22, satfat: 3, fiber: 7, sugar: 15, sodium: 380 },
      '0.1': { kcal: 455, protein: 20, carb: 31, fat: 22, satfat: 3, fiber: 7, sugar: 7, sodium: 380 },
    } },
});

test('recipeVariants groups plans that share an identical swap set', () => {
  const vs = recipeVariants(swapRecipe());
  assert.equal(vs.length, 2, 'heart+lowsugar share a variant; kidney gets its own');
  const shared = vs.find((v) => v.plans.length === 2);
  assert.deepEqual(shared.plans.map((p) => p.id).sort(), ['heart', 'lowsugar']);
  assert.equal(shared.swaps.length, 1);
  assert.equal(shared.perServing.sugar, 8);
  assert.match(variantLabel(shared), /Heart/);
  assert.doesNotMatch(variantLabel(shared), /❤️/, 'chips read in words, not emoji');
  assert.match(variantTitle(shared), /half the OJ/);
  assert.deepEqual(recipeVariants(sampleRecipe()), [], 'no swaps → no variants');
});

test('applyVariantToSections swaps exactly the named lines and marks them', () => {
  const r = swapRecipe();
  const v = recipeVariants(r).find((x) => x.plans.length === 2);
  const secs = applyVariantToSections(r.ingredients, v);
  assert.deepEqual(secs[0].items[0], { text: '¾ cup orange juice', swapped: true, original: '1½ cups orange juice' });
  assert.equal(secs[0].items[1].swapped, false, 'the kidney-only swap is not in this variant');
  const plain = applyVariantToSections(r.ingredients, null);
  assert.ok(plain[0].items.every((i) => !i.swapped));
});

test('a variant re-judges every plan against its numbers (no ⇄ hints inside)', () => {
  const r = swapRecipe();
  const v = recipeVariants(r).find((x) => x.plans.length === 2);
  const base = evaluatePlans(r).find((e) => e.plan.id === 'lowsugar');
  assert.equal(base.verdict, 'avoid');
  assert.ok(base.swapped, 'as-written view hints at the swap');
  const inVariant = evaluatePlans(r, EATING_PLANS, v.perServing).find((e) => e.plan.id === 'lowsugar');
  assert.equal(inVariant.verdict, 'optimal', '8g sugars fits the plan');
  assert.equal(inVariant.swapped, undefined, 'no hint once the variant is applied');
  const html = nutritionPanelHtml(r, { variant: v });
  assert.match(html, /460 cal/);
  assert.match(html, /nutrition-variant/);
  assert.doesNotMatch(html, /plan-swap/);
});

test('shopSectionsForRecipe shops for the active variant', () => {
  const r = swapRecipe();
  const v = recipeVariants(r).find((x) => x.plans.length === 2);
  const rows = shopSectionsForRecipe(r, 2, v)[0].items.map((i) => i.display);
  assert.ok(rows[0].includes('cup orange juice') && rows[0].startsWith('¾'), `swapped: ${rows[0]}`);
  const plain = shopSectionsForRecipe(r, 2)[0].items.map((i) => i.display);
  assert.ok(plain[0].startsWith('1½'), 'as-written without a variant');
});

test('variant chips combine additively; conflicting chips are detected', () => {
  const r = swapRecipe();
  const chips = recipeVariants(r);
  assert.equal(planSetKey(r.planSwaps, 'heart'), '0');
  assert.equal(planSetKey(r.planSwaps, 'kidney'), '1');
  const a = chips.find((c) => c.key === '0'), b = chips.find((c) => c.key === '1');
  assert.equal(variantsConflict(a, b), false, 'disjoint lines can combine');
  const combo = combineVariants(r, [b, a]);              // selection order is irrelevant
  assert.equal(combo.key, '0.1', 'the union set drives the lookup');
  assert.equal(combo.perServing.kcal, 455, 'combined nutrition is the precomputed union');
  assert.equal(combo.swaps.length, 2);
  assert.deepEqual(combo.plans.map((p) => p.id).sort(), ['heart', 'kidney', 'lowsugar']);
  assert.equal(combineVariants(r, [a]), a, 'a single chip is itself');
  // Two REDUCTIONS of the same ingredient are NOT a conflict — they fold to the
  // smaller portion (½ cup wins over ¾ cup), so both chips can be on at once.
  const reduce = { ...r, planSwaps: [
    { for: ['heart'], replace: '1½ cups orange juice', with: '¾ cup orange juice' },
    { for: ['kidney'], replace: '1½ cups orange juice', with: '½ cup orange juice' },
  ], nutrition: { ...r.nutrition, withSwaps: { '0': r.nutrition.withSwaps['0'], '1': r.nutrition.withSwaps['1'] } } };
  const rChips = recipeVariants(reduce);
  assert.equal(variantsConflict(rChips[0], rChips[1]), false, 'same-ingredient reductions combine');
  assert.deepEqual(resolveSwapCollisions(reduce.planSwaps).swaps.map((s) => s.with), ['½ cup orange juice'], 'folds to the smallest portion');
  // A true conflict: a SUBSTITUTION to a DIFFERENT ingredient on the same line.
  const clash = { ...r, planSwaps: [
    { for: ['heart'], replace: '1½ cups orange juice', with: '¾ cup orange juice' },
    { for: ['kidney'], replace: '1½ cups orange juice', with: '2 cups diced mango' },
  ], nutrition: { ...r.nutrition, withSwaps: { '0': r.nutrition.withSwaps['0'], '1': r.nutrition.withSwaps['1'] } } };
  const cChips = recipeVariants(clash);
  assert.equal(variantsConflict(cChips[0], cChips[1]), true, 'different ingredient on the same line → conflict');
  assert.equal(combineVariants(clash, cChips), null, 'no precomputed union for a conflict');
});

// ── per-piece "(N unit each)" size notes ─────────────────────────────────────
test('nutrition honors a "(N unit each)" note so a counted portion can be shrunk', () => {
  const salmon = { unit: 'oz', g: 28, each: 170, n: { kcal: 58, protein: 5.6, carb: 0, fat: 3.8, satfat: 0.8, fiber: 0, sugar: 0, sodium: 13 } };
  const p = parseLine('2 salmon fillets (about 5 oz each), skin-on');
  assert.equal(p.unit, '', 'the count is still the quantity, not a unit');
  assert.equal(p.name, 'salmon fillets', 'the note does not pollute the name');
  assert.deepEqual(p.each, { qty: 5, unit: 'oz' });
  assert.ok(near(toBaseUnits(p, salmon), 10, 0.01), '2 × 5 oz = 10 oz total');
  assert.ok(near(toBaseUnits(parseLine('2 fillets (5–6 oz each)'), salmon), 11, 0.01), 'a range averages');
  // no note → falls back to the DB per-piece weight (170 g ≈ 12 oz for two)
  assert.ok(near(toBaseUnits(parseLine('2 salmon fillets'), salmon), 2 * 170 / 28, 0.01));
  // "each" only fires on a bare count — a real unit token is untouched
  assert.equal(parseLine('2 tbsp capers').each, null);
});

// ── combining swaps that touch the same ingredient line ──────────────────────
test('swapMagnitude / swapIngredientName order reductions and spot substitutions', () => {
  assert.ok(swapMagnitude('¼ tsp kosher salt').value < swapMagnitude('½ tsp kosher salt').value);
  assert.equal(swapMagnitude('10 oz salmon fillets').dim, 'mass');
  // per-piece notes fold into a total before comparison
  assert.ok(swapMagnitude('2 salmon fillets (about 4 oz each)').value < swapMagnitude('2 salmon fillets (about 5 oz each)').value);
  assert.equal(swapIngredientName('6 oz dried red kidney beans, soaked overnight'), swapIngredientName('4 oz dried red kidney beans, soaked overnight'));
  assert.notEqual(swapIngredientName('¼ cup couscous'), swapIngredientName('1½ cups cauliflower rice'));
});

test('resolveSwapCollisions: reductions fold to the smallest; substitutions conflict', () => {
  const reduce = resolveSwapCollisions([
    { replace: 'B', with: '6 oz dried red kidney beans' },
    { replace: 'B', with: '4 oz dried red kidney beans' },
  ]);
  assert.equal(reduce.ok, true);
  assert.deepEqual(reduce.swaps.map((s) => s.with), ['4 oz dried red kidney beans'], 'smallest portion wins');
  // couscous → cauliflower rice is an either/or substitution, not a reduction
  assert.equal(resolveSwapCollisions([
    { replace: 'C', with: '¼ cup couscous' },
    { replace: 'C', with: '1½ cups cauliflower rice' },
  ]).ok, false);
  // zoodles vs less pasta (different dimensions) is also a real conflict
  assert.equal(resolveSwapCollisions([
    { replace: 'S', with: '3 oz thin spaghetti' },
    { replace: 'S', with: '2 medium zucchini, spiralized' },
  ]).ok, false);
  // disjoint lines never collide; identical entries dedupe cleanly
  assert.equal(resolveSwapCollisions([{ replace: 'A', with: 'x' }, { replace: 'B', with: 'y' }]).ok, true);
  assert.equal(resolveSwapCollisions([{ replace: 'A', with: 'x' }, { replace: 'A', with: 'x' }]).swaps.length, 1);
});

// DATA GATE: build.mjs (which precomputes withSwaps) and lib.js (which decides
// combinability) must agree — a combinable chip pair MUST have a precomputed
// union, and a conflicting pair must NOT, or a toggle strands or double-counts.
test('build precomputes exactly the combinable chip unions — no stranded toggles', () => {
  for (const r of data.recipes) {
    if (!r.planSwaps?.length) continue;
    const chips = recipeVariants(r);
    for (let i = 0; i < chips.length; i++) for (let j = i + 1; j < chips.length; j++) {
      const idx = [...new Set([...chips[i].swaps, ...chips[j].swaps].map((s) => r.planSwaps.indexOf(s)))].sort((a, b) => a - b).join('.');
      const combinable = !variantsConflict(chips[i], chips[j]);
      assert.equal(!!r.nutrition.withSwaps[idx], combinable, `${r.slug}: chips ${chips[i].key}+${chips[j].key} combinable=${combinable} but withSwaps[${idx}]=${!!r.nutrition.withSwaps[idx]}`);
    }
  }
});

test('same-ingredient reduction swaps combine in the cookbook (red-beans-and-rice)', () => {
  const r = data.recipes.find((x) => x.slug === 'red-beans-and-rice');
  assert.ok(r, 'red-beans-and-rice exists');
  const chips = recipeVariants(r);
  const kidney = chips.find((c) => c.plans.some((p) => p.id === 'kidney'));
  const balance = chips.find((c) => c.plans.some((p) => p.id === 'balance'));
  assert.ok(kidney && balance, 'both a kidney and a balance chip exist');
  assert.equal(variantsConflict(kidney, balance), false, 'both reduce the beans → combinable, not a conflict');
  const combo = combineVariants(r, [kidney, balance]);
  assert.ok(combo, 'the union nutrition is precomputed');
  const smaller = resolveSwapCollisions([...kidney.swaps, ...balance.swaps]).swaps.find((s) => /beans/.test(s.with)).with;
  const applied = applyVariantToSections(r.ingredients, combo).flatMap((s) => s.items).filter((i) => i.swapped).map((i) => i.text);
  assert.ok(applied.includes(smaller), `combined applies the smaller bean line "${smaller}" (${applied.join('; ')})`);
});

// DATA GATE: an authored swap that stops lifting its verdict is dead weight —
// fail the build so recipe edits can't silently strand planSwaps.
test('every authored planSwap genuinely lifts its declared plan verdicts', () => {
  let recipesWithSwaps = 0;
  for (const r of data.recipes) {
    if (!r.planSwaps?.length) continue;
    recipesWithSwaps++;
    const evals = evaluatePlans(r);
    for (const id of new Set(r.planSwaps.flatMap((s) => s.for))) {
      const e = evals.find((x) => x.plan.id === id);
      assert.ok(e?.swapped, `${r.slug}: the ${id} swap no longer improves the verdict (still ${e?.verdict})`);
    }
    assert.ok(recipeVariants(r).length >= 1, `${r.slug} exposes a toggleable variant`);
  }
  assert.ok(recipesWithSwaps >= 40, `the cookbook stays broadly tweakable (${recipesWithSwaps} recipes with swaps)`);
});

// ── GOOD-FOR FILTER (plan facet: AND semantics, ok/great modes) ─────────────
test('recipeMatches plan facet: AND across plans, great-only mode, needs verdicts', () => {
  const mk = (slug, per) => sampleRecipe({ slug, nutrition: { confidence: 'high', matched: 8, considered: 8, perServing: per } });
  const great = mk('fit-great', { kcal: 450, protein: 12, carb: 30, fat: 10, satfat: 2, fiber: 7, sugar: 5, sodium: 300 });
  const okay = mk('fit-okay', { kcal: 450, protein: 20, carb: 30, fat: 10, satfat: 2, fiber: 7, sugar: 5, sodium: 300 });
  const poor = mk('fit-poor', { kcal: 450, protein: 40, carb: 30, fat: 10, satfat: 2, fiber: 7, sugar: 5, sodium: 300 });
  const verdicts = buildPlanVerdicts([great, okay, poor]);
  const match = (r, plan) => recipeMatches(r, { q: '', filters: { plan }, planVerdicts: verdicts });
  const both = new Map([['kidney', 'ok'], ['heart', 'ok']]);
  assert.equal(match(great, both), true, '12g protein + 300mg sodium fits kidney AND heart');
  assert.equal(match(okay, both), true, '20g protein is kidney-okay');
  assert.equal(match(poor, both), false, '40g protein blows the kidney cap');
  const strict = new Map([['kidney', 'great'], ['heart', 'ok']]);
  assert.equal(match(great, strict), true);
  assert.equal(match(okay, strict), false, 'great-only mode drops merely-okay fits');
  assert.equal(recipeMatches(great, { q: '', filters: { plan: both } }), false, 'no verdicts context → no false positives');
  assert.equal(match(great, new Map()), true, 'empty plan filter matches everything');
});

test('nutritionPanelHtml renders the flag column and the eating-plan fit table', () => {
  const html = nutritionPanelHtml(sampleRecipe());
  assert.match(html, /Eating-plan fit/);
  assert.equal([...html.matchAll(/class="plan-row/g)].length, EATING_PLANS.length, 'one row per plan');
  assert.equal([...html.matchAll(/href="https:\/\//g)].length, EATING_PLANS.length, 'every plan links out');
  assert.match(html, /plan-flag is-avoid/);          // red-ringed icon on the sodium row
  assert.match(html, /plan-flag is-ok/);             // muted icon for merely-over-ideal
  assert.match(html, /✓ Great fit/);
  assert.match(html, /~ Okay/);
  assert.match(html, /✗ Poor fit/);
  assert.match(html, /not medical advice/);
});

// ── DATA REGRESSION: every recipe must render shopping rows without throwing ──
test('every shipped recipe produces clean shopping rows (regression for the crash bug)', () => {
  for (const r of data.recipes) {
    assert.doesNotThrow(() => {
      const secs = shopSectionsForRecipe(r, 4);
      for (const sec of secs) for (const it of sec.items) {
        assert.equal(typeof it.display, 'string', `${r.slug} row display must be a string`);
        assert.ok(['core', 'pantry', 'buy'].includes(it.cat), `${r.slug} row cat valid`);
      }
    }, `${r.slug} should not throw in shopSectionsForRecipe`);
  }
});

test('every shipped recipe carries a per-serving nutrition estimate', () => {
  for (const r of data.recipes) {
    assert.ok(r.nutrition && r.nutrition.perServing, `${r.slug} has nutrition.perServing`);
    for (const k of NUTRIENT_KEYS) {
      const v = r.nutrition.perServing[k];
      assert.equal(typeof v, 'number', `${r.slug} ${k} is a number`);
      assert.ok(isFinite(v) && v >= 0, `${r.slug} ${k} is finite & non-negative (${v})`);
    }
    assert.ok(['high', 'partial', 'low', 'none'].includes(r.nutrition.confidence), `${r.slug} confidence valid`);
    // The panel must render without throwing for every shipped recipe.
    assert.doesNotThrow(() => nutritionPanelHtml(r), `${r.slug} nutrition panel renders`);
  }
});

test('every recipe has a real (non-empty) nutrition estimate — DB covers the menu', () => {
  for (const r of data.recipes) {
    // Calories should be a positive estimate for any real dish/drink (the DB covers it).
    assert.ok(r.nutrition.perServing.kcal > 0, `${r.slug} has a calorie estimate`);
    assert.notEqual(r.nutrition.confidence, 'none', `${r.slug} matched at least some ingredients`);
  }
});

test('protein-lane mains carry a realistic protein estimate (piece-count guard)', () => {
  const meat = new Set(['beef', 'chicken', 'fish', 'seafood', 'pork']);
  for (const r of data.recipes) {
    if (r.kind === 'drink' || !meat.has(r.protein) || (r.category && r.category !== 'main')) continue;
    // A meat/fish dinner should never read like a garnish — catches the "2 fillets
    // counted as 2 oz" regression, where protein collapsed to single digits.
    assert.ok(r.nutrition.perServing.protein >= 12,
      `${r.slug}: protein ${r.nutrition.perServing.protein}g too low for a ${r.protein} main`);
  }
});

test('no shipped recipe has an implausible sodium estimate (over-count guard)', () => {
  for (const r of data.recipes) {
    // Even the saltiest plate shouldn't clear ~4,000 mg/serving; a higher number
    // means a per-piece item was read as cups (the kalamata-olive regression).
    assert.ok(r.nutrition.perServing.sodium < 4000,
      `${r.slug}: sodium ${r.nutrition.perServing.sodium}mg/serving is implausibly high`);
  }
});

// The database itself: well-formed entries with physically-plausible numbers.
const nutritionDb = JSON.parse(readFileSync(join(root, 'data/nutrition.json'), 'utf8'));
test('nutrition database entries are well-formed and physically plausible', () => {
  for (const [key, e] of Object.entries(nutritionDb)) {
    assert.equal(typeof e.unit, 'string', `${key}: unit is a string`);
    assert.ok(typeof e.g === 'number' && e.g > 0, `${key}: g is a positive number`);
    assert.ok(e.n && typeof e.n === 'object', `${key}: has nutrient object`);
    for (const k of NUTRIENT_KEYS) {
      const v = e.n[k];
      assert.ok(typeof v === 'number' && isFinite(v) && v >= 0, `${key}.${k} is a non-negative number (${v})`);
    }
    // Calories can't materially undercut what protein+fat alone supply (carbs
    // ignored to stay robust to fiber; 15% slack absorbs rounding and real-data
    // variance), and can't exceed pure-fat density (~9 kcal/g). Catches the classic
    // per-100g data-entry slip and sign errors.
    const floor = 0.85 * (4 * e.n.protein + 9 * e.n.fat) - 3;
    assert.ok(e.n.kcal >= floor, `${key}: kcal ${e.n.kcal} below protein+fat floor ${floor.toFixed(1)}`);
    assert.ok(e.n.kcal <= 9 * e.g + 2, `${key}: kcal ${e.n.kcal} exceeds 9 kcal/g ceiling for ${e.g}g`);
  }
});

test('every shipped ingredient/step/tip is a string (no YAML-map artifacts)', () => {
  for (const r of data.recipes) {
    for (const field of ['ingredients', 'steps']) {
      for (const sec of r[field]) for (const it of sec.items) {
        assert.equal(typeof it, 'string', `${r.slug} ${field} item must be a string, got ${JSON.stringify(it)}`);
      }
    }
    for (const t of r.tips || []) assert.equal(typeof t, 'string', `${r.slug} tip must be a string`);
  }
});

// ── Round 1 presentation: routing state, sorting, lanes, curated chips, palette ──
import {
  fmtMin, encodeRouteQuery, decodeRouteQuery, activeFilterEntries, SORTS, sortRecipes,
  laneFor, LANES, FOOD_OCCASIONS, occasionLabel, splitCuisineChips, FILTER_KEYS,
} from '../docs/lib.js';
import { PALETTE, PAPER, LANES as THEME_LANES, themeCss } from '../scripts/lib/theme.mjs';

const shipped = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'docs', 'recipes.json'), 'utf8')).recipes;

test('fmtMin reads as hours past 60 minutes (never "315 min")', () => {
  assert.equal(fmtMin(25), '25 min');
  assert.equal(fmtMin(60), '1 hr');
  assert.equal(fmtMin(75), '1 hr 15 min');
  assert.equal(fmtMin(315), '5 hr 15 min');
  assert.equal(fmtMin(null), '—');
});

test('parseHash / hashForKind carry an optional filter query on tab routes', () => {
  assert.equal(hashForKind('food', 'protein=beef'), '#food?protein=beef');
  assert.equal(hashForKind('drink', ''), '#drinks');
  assert.deepEqual(parseHash('#food?protein=beef&sort=az'), { type: 'tab', kind: 'food', query: 'protein=beef&sort=az' });
  assert.deepEqual(parseHash('#drinks?q=gin'), { type: 'tab', kind: 'drink', query: 'q=gin' });
  assert.deepEqual(parseHash('#food?'), { type: 'tab', kind: 'food' }, 'an empty query is no query');
  assert.deepEqual(parseHash('#nonsense?protein=beef'), { type: 'home', kind: 'food' });
});

test('encodeRouteQuery / decodeRouteQuery round-trip filters, plans, search and sort', () => {
  const filters = {
    protein: new Set(['beef', 'fish']), cuisine: new Set(['Middle Eastern', 'Italian-American']),
    time: new Set(['under-30']), plan: new Map([['kidney', 'ok'], ['heart', 'great']]), heat: new Set(),
  };
  const q = encodeRouteQuery({ filters, q: 'salmon, lemon & dill', sort: 'az' });
  assert.match(q, /^protein=beef,fish&time=under-30&cuisine=Middle%20Eastern,Italian-American&plan=kidney,heart!&q=/);
  const back = decodeRouteQuery(q);
  assert.deepEqual(back.filters.protein, ['beef', 'fish']);
  assert.deepEqual(back.filters.cuisine, ['Middle Eastern', 'Italian-American']);
  assert.deepEqual(back.filters.plan, [['kidney', 'ok'], ['heart', 'great']]);
  assert.equal(back.q, 'salmon, lemon & dill');
  assert.equal(back.sort, 'az');
  assert.equal(encodeRouteQuery({ filters: {}, q: '', sort: 'newest' }), '', 'defaults encode to nothing');
});

test('decodeRouteQuery drops unknown keys and undecodable values instead of throwing', () => {
  const d = decodeRouteQuery('evil=1&protein=%E0%A4%A,beef&cuisine=&=x&sort=quickest');
  assert.deepEqual(d.filters, { protein: ['beef'] });
  assert.equal(d.sort, 'quickest');
  assert.deepEqual(decodeRouteQuery(''), { filters: {}, q: '', sort: null, all: false });
});

test('activeFilterEntries lists every active value in FILTER_KEYS order', () => {
  const e = activeFilterEntries({ heat: new Set(['hot']), protein: new Set(['beef']), plan: new Map([['dash', 'great']]) });
  assert.deepEqual(e, [{ key: 'protein', val: 'beef' }, { key: 'heat', val: 'hot' }, { key: 'plan', val: 'dash', mode: 'great' }]);
  assert.ok(FILTER_KEYS.includes('tags'), 'occasion/flavor tags are part of the URL state');
});

test('sortRecipes: newest / A–Z / quickest, stable by title, never mutating the input', () => {
  const list = [
    { title: 'B', created: '2026-07-01', times: { total: 40 } },
    { title: 'A', created: '2026-09-01', times: { total: 40 } },
    { title: 'C', created: '2026-07-01', times: { total: 10 } },
  ];
  const before = list.map((r) => r.title).join();
  assert.deepEqual(sortRecipes(list, 'newest').map((r) => r.title), ['A', 'B', 'C']);
  assert.deepEqual(sortRecipes(list, 'az').map((r) => r.title), ['A', 'B', 'C']);
  assert.deepEqual(sortRecipes(list, 'quickest').map((r) => r.title), ['C', 'A', 'B']);
  assert.equal(list.map((r) => r.title).join(), before, 'input order untouched');
  assert.deepEqual(SORTS.map((s) => s.key), ['newest', 'az', 'quickest']);
});

test('laneFor: course beats protein; every shipped recipe lands in a real lane', () => {
  assert.equal(laneFor({ protein: 'seafood', category: 'main' }), 'fish');
  assert.equal(laneFor({ protein: 'vegan', category: 'side' }), 'sides');
  assert.equal(laneFor({ protein: 'vegetarian', category: 'dessert' }), 'dessert');
  assert.equal(laneFor({ kind: 'drink', base: 'gin' }), 'bar');
  for (const r of shipped) assert.ok(LANES.includes(laneFor(r)), `${r.slug} has a lane`);
});

test('every food Occasion chip matches at least one shipped recipe (no dead filters)', () => {
  const tags = new Set(shipped.filter((r) => (r.kind || 'food') === 'food').flatMap((r) => r.tags || []));
  for (const t of FOOD_OCCASIONS) assert.ok(tags.has(t), `occasion "${t}" is used by some recipe`);
  assert.equal(occasionLabel('date-night'), 'Date night');
});

test('splitCuisineChips keeps umbrellas + repeat cuisines up front, singletons behind More', () => {
  const recipes = [{ cuisine: 'Thai' }, { cuisine: 'Thai' }, { cuisine: 'Burmese' }, { cuisine: 'Mexican' }, { cuisine: 'Mexican' }];
  const { primary, more } = splitCuisineChips(['Asian', 'Burmese', 'Mexican', 'Thai'], recipes, { Asian: ['Thai', 'Burmese'] });
  assert.deepEqual(primary, ['Asian', 'Mexican', 'Thai']);
  assert.deepEqual(more, ['Burmese']);
});

// WCAG relative-luminance contrast, for the palette guards below.
function contrast(a, b) {
  const lum = (hex) => {
    const c = hex.replace('#', '').match(/../g).map((x) => parseInt(x, 16) / 255)
      .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

test('palette: both themes define the same tokens and every lane in LANES', () => {
  assert.deepEqual(Object.keys(PALETTE).sort(), Object.keys(PAPER).sort());
  for (const theme of ['dark', 'paper']) assert.deepEqual(Object.keys(THEME_LANES[theme]).sort(), [...LANES].sort());
  const css = themeCss();
  assert.match(css, /:root \{/);
  assert.match(css, /:root\[data-theme="paper"\] \{/);
  for (const lane of LANES) assert.match(css, new RegExp(`--lane-${lane}:`));
});

test('palette: text, muted text and every lane colour stay readable (≥ 4.5:1) in both themes', () => {
  for (const [name, t, lanes] of [['dark', PALETTE, THEME_LANES.dark], ['paper', PAPER, THEME_LANES.paper]]) {
    for (const bg of [t.bg, t.surface]) {
      for (const [label, fg] of [['ink', t.ink], ['muted', t.muted], ['good', t.good], ['warn', t.warn], ['bad', t.bad], ...Object.entries(lanes)]) {
        assert.ok(contrast(fg, bg) >= 4.5, `${name}: ${label} ${fg} on ${bg} is ${contrast(fg, bg).toFixed(2)}:1`);
      }
    }
  }
});


// ── Round 2: shelves ──
import { SHELVES, buildShelves } from '../docs/lib.js';

test('buildShelves: every shipped food recipe lands on exactly one shelf, and each "See all" filter matches it', () => {
  const data = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'docs', 'recipes.json'), 'utf8'));
  const food = data.recipes.filter((r) => (r.kind || 'food') === 'food');
  const { fresh, shelves } = buildShelves(food);
  assert.equal(shelves.reduce((n, s) => n + s.count, 0), food.length, 'no recipe is lost or double-shelved');
  for (const s of shelves) {
    const filters = Object.fromEntries(Object.entries(s.filter).map(([k, v]) => [k, new Set(v)]));
    const ctx = { q: '', filters, proteinGroups: data.proteinGroups || {}, cuisineGroups: data.cuisineGroups || {}, timeBuckets: data.timeBuckets };
    const matched = food.filter((r) => recipeMatches(r, ctx)).map((r) => r.slug).sort();
    assert.deepEqual(matched, s.members.map((r) => r.slug).sort(), `"${s.title}" See all shows exactly its shelf`);
    assert.ok(s.items.length <= 4);
  }
  assert.equal(fresh.length, 8);
  assert.ok(fresh.every((r, i) => i === 0 || String(fresh[i - 1].created) >= String(r.created)), 'Just added is newest first');
});

test('buildShelves: order follows the sort, empty shelves are dropped', () => {
  const rs = [
    { title: 'B', category: 'main', protein: 'beef', created: '2026-01-01', times: { total: 10 } },
    { title: 'A', category: 'main', protein: 'beef', created: '2026-02-01', times: { total: 50 } },
    { title: 'C', category: 'dessert', protein: 'vegetarian', created: '2026-03-01', times: { total: 5 } },
  ];
  const { shelves } = buildShelves(rs, { sort: 'quickest' });
  assert.deepEqual(shelves.map((s) => s.key), ['beef', 'dessert']);
  assert.deepEqual(shelves[0].members.map((r) => r.title), ['B', 'A']);
  assert.deepEqual(SHELVES.map((s) => s.key), ['fish', 'chicken', 'beef', 'veg', 'sides', 'dessert']);
});


// ── Round 4: aisles ──
import { AISLES, aisleFor, groupByAisle, buildAisleList } from '../docs/lib.js';

test('aisleFor files ingredients the way a store is laid out (specific beats generic)', () => {
  const cases = {
    'bell pepper': 'Produce', 'black pepper': 'Spices', 'garlic': 'Produce', 'cilantro': 'Produce',
    'butter lettuce': 'Produce', 'butter': 'Dairy & Eggs', 'peanut butter': 'Pantry',
    'coconut milk': 'Pantry', 'milk': 'Dairy & Eggs', 'fish sauce': 'Pantry', 'salmon fillet': 'Meat & Fish',
    'white wine vinegar': 'Pantry', 'dry white wine': 'Bar', 'bourbon': 'Bar', 'corn tortilla': 'Bakery',
    'tortilla chips': 'Pantry', 'vanilla ice cream': 'Frozen', 'ice': 'Frozen', 'smoked paprika': 'Spices',
    'kosher salt': 'Spices', 'linguine': 'Pantry', 'avocado oil': 'Pantry', 'olive oil': 'Pantry', 'egg': 'Dairy & Eggs', 'cedar grilling plank': 'Other',
  };
  for (const [name, aisle] of Object.entries(cases)) assert.equal(aisleFor(name), aisle, name);
  assert.equal(AISLES.at(-1), 'Other');
});

test('aisle coverage: almost every shipped ingredient lands in a real aisle', () => {
  const data = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'docs', 'recipes.json'), 'utf8'));
  let total = 0; const other = [];
  for (const r of data.recipes) for (const s of r.ingredients) for (const line of s.items) {
    if (isOptional(line)) continue;
    total++;
    const name = normalizeIngredient(parseQty(line).rest).display;
    if (aisleFor(name) === 'Other') other.push(name);
  }
  assert.ok(other.length / total < 0.03, `only ${other.length}/${total} in "Other": ${[...new Set(other)].join(', ')}`);
});

test('groupByAisle merges the same item across dishes and remembers every source row', () => {
  const rows = [
    { id: 'a|0|0', qty: 3, rest: 'cloves garlic, minced', cat: 'buy' },
    { id: 'b|0|0', qty: 4, rest: 'cloves garlic, sliced', cat: 'buy' },
    { id: 'a|0|1', qty: 1, rest: 'tsp smoked paprika', cat: 'pantry' },
    { id: 'b|0|1', qty: 1, rest: 'lb sirloin steak', cat: 'buy' },
    { id: 'b|0|2', qty: null, rest: 'Flaky salt, for serving (optional)', cat: 'core', optional: true },
  ];
  const { aisles, optional } = groupByAisle(rows);
  assert.deepEqual(aisles.map((a) => a.aisle), ['Produce', 'Meat & Fish', 'Spices'], 'store order, empty aisles dropped');
  const garlic = aisles[0].items[0];
  assert.deepEqual(garlic.ids, ['a|0|0', 'b|0|0']);
  assert.equal(garlic.count, 2);
  assert.match(garlic.line, /bulb/, 'merged into what you buy');
  assert.equal(optional.length, 1);
});

test('buildAisleList puts the copied lines in store order', () => {
  const { lines } = buildAisleList([
    { qty: 1, rest: 'tsp smoked paprika' }, { qty: 1, rest: 'lb sirloin steak' },
    { qty: 1, rest: 'cup cherry tomatoes' }, { qty: 2, rest: 'oz bourbon' },
  ]);
  const idx = (re) => lines.findIndex((l) => re.test(l));
  assert.ok(idx(/tomato/) < idx(/sirloin/) && idx(/sirloin/) < idx(/paprika/) && idx(/paprika/) < idx(/bourbon/), lines.join(' / '));
});

test('purchasable units: olive OIL is not sold by the jar (only olives are)', () => {
  assert.deepEqual(buildShoppingList([{ qty: 1, rest: 'tbsp extra-virgin olive oil' }]).lines, ['extra-virgin olive oil']);
  assert.match(buildShoppingList([{ qty: 2, rest: 'tbsp Kalamata olives, sliced' }]).lines[0], /^1 jar/);
});


// ── Data standards (CLAUDE.md) — guards from the consistency audit ──
{
  const data = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'docs', 'recipes.json'), 'utf8'));
  const ingText = (r) => r.ingredients.flatMap((s) => s.items).join(' | ');

  test('a "gluten-free" tag never sits on a dish whose ingredients contain wheat (use gluten-free-option + a note)', () => {
    const WHEAT = /\b(soy sauce|gochujang|oyster sauce|hoisin|couscous|naan|bread|panko|flour(?! tortilla)|pasta|spaghetti|linguine|orzo|udon|pita|lavash|beer|malt)\b/i;
    const SAFE = /tamari|coconut aminos|gluten-free|rice flour|almond flour|chickpea flour|corn tortilla|cornstarch/gi;
    for (const r of data.recipes) {
      if (!(r.tags || []).includes('gluten-free')) continue;
      const hit = ingText(r).replace(SAFE, '').match(WHEAT);
      assert.ok(!hit, `${r.slug} is tagged gluten-free but lists "${hit?.[0]}"`);
    }
  });

  test('every recipe has 2–4 chef tips and a tagline of a sensible length', () => {
    for (const r of data.recipes) {
      const n = (r.tips || []).length;
      assert.ok(n >= 2 && n <= 4, `${r.slug} has ${n} tips`);
      const w = r.tagline.trim().split(/\s+/).length;
      assert.ok(w >= 6 && w <= 18, `${r.slug} tagline is ${w} words (CLAUDE.md: ~8–14)`);
    }
  });

  test('no dish is built on pork, lamb, duck, or turkey (Stephen & Lauren don\'t eat them)', () => {
    for (const r of data.recipes) {
      const hit = ingText(r).match(/\b(pork|bacon|pancetta|prosciutto|ham|lamb|duck|turkey|veal|lard)\b/i);
      assert.ok(!hit, `${r.slug} lists "${hit?.[0]}"`);
    }
  });
}


// ── Shopping list audit (Reminders output): every line is something you can buy ──
test('purchasable units: counted fish fillets keep their noun and size', () => {
  assert.deepEqual(buildShoppingList([{ qty: 2, rest: 'salmon fillets (about 6 oz each), skin-on' }]).lines, ['2 salmon fillets (about 6 oz each)']);
  assert.deepEqual(buildShoppingList([{ qty: 1, rest: 'sea bass fillets (about 5 oz each), skin on' }]).lines, ['1 sea bass fillet (about 5 oz each)']);
  assert.deepEqual(buildShoppingList([{ qty: 2, rest: 'filet mignon steaks (about 6 oz each)' }]).lines, ['2 filet mignon steaks (about 6 oz each)']);
});

test('purchasable units: spirits, liqueurs and mixers are bought by the bottle', () => {
  assert.deepEqual(buildShoppingList([{ qty: 2, rest: 'oz white rum' }]).lines, ['1 bottle white rum']);
  assert.deepEqual(buildShoppingList([{ qty: 30, rest: 'oz bourbon' }]).lines, ['2 bottles bourbon'], 'a 750 ml bottle is ~25 oz');
  assert.deepEqual(buildShoppingList([{ qty: 0.5, rest: 'cup dry white wine' }]).lines, ['1 bottle dry white wine']);
  assert.deepEqual(buildShoppingList([{ qty: 0.75, rest: 'oz Kahlúa' }]).lines, ['1 bottle kahlua'], 'accents fold, the name survives');
  assert.deepEqual(buildShoppingList([{ qty: 1, rest: 'oz club soda' }]).lines, ['1 bottle club soda']);
  assert.deepEqual(buildShoppingList([{ qty: 1, rest: 'tbsp rice wine vinegar' }]).lines, ['rice wine vinegar'], 'vinegar is not a bottle of wine');
  assert.deepEqual(buildShoppingList([{ qty: 0.75, rest: 'cup dry Marsala' }]).lines, ['1 bottle dry marsala'], 'fortified cooking wines are bottles too');
  assert.equal(aisleFor('dry Marsala'), 'Bar');
});

test('purchasable units: pantry products named after produce are not the produce', () => {
  for (const [rest, want] of [['tbsp apple cider vinegar', 'apple cider vinegar'], ['tbsp avocado oil', 'avocado oil'],
    ['tsp onion powder', 'onion powder'], ['cup chickpea flour', 'chickpea flour']]) {
    assert.deepEqual(buildShoppingList([{ qty: 1, rest }]).lines, [want], rest);
  }
});

test('purchasable units: whole goods never print as fractions, and pieces pack sensibly', () => {
  assert.deepEqual(buildShoppingList([{ qty: 0.5, rest: 'fennel bulb, diced' }]).lines, ['1 bulb fennel']);
  assert.deepEqual(buildShoppingList([{ qty: 0.5, rest: 'bunch broccolini, trimmed' }]).lines, ['1 bunch broccolini']);
  assert.deepEqual(buildShoppingList([{ qty: 0.5, rest: '(14.5 oz) can crushed or whole tomatoes' }]).lines, ['1 can crushed tomatoes']);
  assert.deepEqual(buildShoppingList([{ qty: 8, rest: 'corn tortillas, warmed' }]).lines, ['1 package corn tortillas']);
  assert.deepEqual(buildShoppingList([{ qty: 4, rest: 'pita breads' }]).lines, ['1 package pita bread']);
  assert.deepEqual(buildShoppingList([{ qty: 6, rest: 'Kalamata olives, halved' }]).lines, ['1 jar kalamata olives']);
  assert.deepEqual(buildShoppingList([{ qty: 3, rest: 'inch piece ginger, sliced' }]).lines, ['1 piece ginger']);
  assert.deepEqual(buildShoppingList([{ qty: 0.5, rest: 'clove garlic, minced' }]).lines, ['1 bulb garlic (≈1 clove)'], 'never ≈0 cloves');
  assert.deepEqual(buildShoppingList([{ qty: 4, rest: 'baby bok choy, halved' }]).lines, ['4 heads baby bok choy']);
});

test('purchasable units: alternatives, garnishes, eggs and units read like a grocery list', () => {
  assert.deepEqual(buildShoppingList([{ qty: 2, rest: 'large or 4 medium fresh tomatoes, diced' }]).lines, ['2 tomatoes']);
  assert.deepEqual(buildShoppingList([{ qty: 0.75, rest: 'cup fresh or frozen corn kernels' }]).lines, ['corn kernel']);
  assert.deepEqual(buildShoppingList([{ qty: 1, rest: 'oz lime juice' }, { qty: 1, rest: 'Lime wheel, for garnish' }]).lines, ['2 limes']);
  assert.deepEqual(buildShoppingList([{ qty: 1, rest: 'large egg plus 1 yolk' }, { qty: 2, rest: 'egg yolks' }]).lines, ['3 eggs']);
  assert.deepEqual(buildShoppingList([{ qty: 1, rest: 'lbs boneless skinless chicken breasts' }]).lines, ['1 lb chicken breast']);
  assert.deepEqual(buildShoppingList([{ qty: 2, rest: 'boneless skinless chicken breasts' }]).lines, ['2 chicken breasts']);
  assert.deepEqual(buildShoppingList([{ qty: 1, rest: 'cup heavy cream' }]).lines, ['1 carton heavy cream']);
  assert.deepEqual(buildShoppingList([{ qty: 2, rest: 'oz fresh grapefruit juice' }]).lines, ['1 grapefruit']);
  assert.deepEqual(buildShoppingList([{ qty: 0.75, rest: 'oz simple syrup' }]).lines, ['simple syrup']);
  assert.deepEqual(buildShoppingList([{ qty: 0.5, rest: 'tsp dried oregano' }]).lines, ['dried oregano'], 'not "1 bunch oregano"');
  assert.deepEqual(buildShoppingList([{ qty: 2, rest: 'tbsp fresh oregano, chopped' }]).lines, ['1 bunch oregano']);
});

test('garden produce starts unchecked + flagged (they grow it) and merges with store-bought', () => {
  assert.equal(classify('2 sprigs garden thyme'), 'pantry');
  assert.equal(normalizeIngredient('sprigs garden thyme').display, 'thyme');
  assert.equal(classify('Skin from both fillets'), 'core', 'nothing to buy');
});

test('every recipe\'s copied list is buyable at ½×, 1× and 2× servings', () => {
  const data = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'docs', 'recipes.json'), 'utf8'));
  const BAD = [
    [/undefined|NaN|\[object|^0 |≈0 /, 'junk'],
    [/(^|\s)(\d+\.\d+|[½⅓⅔¼¾⅛])\s+(bulb|bunch|can|jar|package|head|pint|bottle|carton|loaf|piece|egg|lemon|lime|onion|avocado)s?\b/i, 'fractional whole good'],
    [/^[\d½⅓⅔¼¾⅛.\s]*(tsp|tbsp|teaspoons?|tablespoons?|cups?|pinch|dash|sprigs?)\b/i, 'kitchen measure'],
    [/^\d+ (salmon|cod|halibut|snapper|tuna|tilapia|sea bass|trout|swordfish)$/i, 'bare fish count'],
    [/^\d[\d½¼¾.]*\s*oz (rum|vodka|gin|tequila|mezcal|bourbon|whiske?y|brandy|cognac|liqueur|vermouth|club soda)\b/i, 'spirit by the ounce'],
    [/\blbs\b/, 'unit spelling'],
  ];
  for (const r of data.recipes) {
    for (const factor of [0.5, 1, 2]) {
      const target = Math.max(1, Math.round((r.serves || 2) * factor));
      const entries = shopSectionsForRecipe(r, target, null).flatMap((s) => s.items)
        .filter((it) => it.cat === 'buy' && !it.optional)
        .map((it) => ({ qty: it.qty != null ? (it.hi ?? it.qty) * (target / (it.serves || target)) : null, rest: it.rest }));
      for (const line of formatShoppingList(buildAisleList(entries), 'plain').split('\n').filter(Boolean)) {
        for (const [re, why] of BAD) assert.ok(!re.test(line), `${r.slug} ×${factor}: "${line}" (${why})`);
      }
    }
  }
});

test('buildPlanVerdicts: a recipe whose page shows no verdict (a thin estimate) is under no "Good for" chip', () => {
  const r = { ...sampleRecipe(), slug: 'thin', kind: 'food' };
  const under = (confidence) => {
    const one = { ...r, nutrition: { ...r.nutrition, confidence } };
    const planVerdicts = buildPlanVerdicts([one]);
    return EATING_PLANS.filter((p) => recipeMatches(one, { q: '', filters: { plan: new Map([[p.id, 'ok']]) }, planVerdicts })).length;
  };
  assert.ok(under('high') > 0);
  assert.equal(under('partial'), 0);
  assert.equal(under('low'), 0);
});

// ── filter groups: ONE definition, for the page's filter sheet and for docs/aura.json ──
import { filterGroups, shownFilterGroup } from '../docs/lib.js';

test('filterGroups: the food and the drink groups, in the page\'s order, under its labels', () => {
  assert.deepEqual(filterGroups(data.recipes, data, 'food').map((g) => [g.key, g.label]), [['category', 'Course'], ['protein', 'Protein'],
    ['time', 'Time'], ['tags', 'Occasion'], ['course', 'Dish'], ['methods', 'Method'], ['heat', 'Heat'], ['cuisine', 'Cuisine'], ['plan', 'Good for']]);
  assert.deepEqual(filterGroups(data.recipes, data, 'drink').map((g) => [g.key, g.label]),
    [['base', 'Base'], ['family', 'Style'], ['strength', 'Strength'], ['tags', 'Flavor'], ['heat', 'Heat'], ['plan', 'Good for']]);
});

test('filterGroups: the chips are what that section\'s recipes have, in vocabulary order, under the site\'s labels', () => {
  const recipes = [
    { kind: 'food', category: 'main', protein: 'fish', course: 'taco', methods: ['grill', 'stove'], heat: 'hot', cuisine: 'Thai', tags: ['quick', 'summer', 'garden'] },
    { kind: 'food', category: 'side', protein: 'vegan', course: 'side', methods: ['no-cook'], heat: 'none', cuisine: 'Thai', tags: ['one-pan'] },
    { category: 'main', protein: 'beef', course: 'main', methods: ['sous-vide'], heat: 'mild', cuisine: 'Burmese', tags: [] }, // no kind: food
    { kind: 'food', category: 'main', protein: 'chicken', course: 'salad', methods: ['grill'], heat: 'mild', cuisine: 'Peruvian', tags: [] },
    { kind: 'drink', base: 'rum', family: 'tiki', strength: 'medium', methods: ['shaken'], heat: 'none', tags: ['tropical', 'boozy', 'summer'] },
    { kind: 'drink', base: 'gin', family: 'sour', strength: 'spirit-forward', methods: ['stirred'], heat: 'none', tags: ['citrusy'] },
  ];
  const chips = (kind) => Object.fromEntries(filterGroups(recipes, data, kind).map((g) => [g.key, g.values.map((v) => [v, g.labelFor(v)])]));
  const times = [['under-30', 'Under 30 min'], ['30-45', '30–45 min'], ['45-60', '45–60 min'], ['over-60', 'Over 60 min']];
  const plans = EATING_PLANS.map((p) => [p.id, `${p.icon} ${p.short}`]);
  assert.deepEqual(chips('food'), {
    category: [['main', 'Main'], ['side', 'Side']],
    protein: [['Seafood', 'Seafood'], ['beef', 'Beef'], ['chicken', 'Chicken'], ['fish', 'Fish'], ['vegan', 'Vegan']],
    time: times,
    tags: [['quick', 'Quick'], ['one-pan', 'One pan'], ['summer', 'Summer']],
    course: [['salad', 'Salad'], ['taco', 'Taco']],
    methods: [['grill', 'Grill'], ['stove', 'Stove'], ['sous-vide', 'Sous Vide'], ['no-cook', 'No-Cook']],
    heat: [['mild', 'Mild'], ['hot', 'Hot']],
    cuisine: [['Asian', 'Asian'], ['Thai', 'Thai'], ['Burmese', 'Burmese'], ['Peruvian', 'Peruvian']],
    plan: plans,
  });
  assert.deepEqual(chips('drink'), {
    base: [['gin', 'Gin'], ['rum', 'Rum']], family: [['sour', 'Sour'], ['tiki', 'Tiki']],
    strength: [['medium', 'Balanced'], ['spirit-forward', 'Spirit-Forward']],
    tags: [['citrusy', 'Citrusy'], ['tropical', 'Tropical'], ['boozy', 'Boozy']], heat: [], plan: plans,
  });
  const food = Object.fromEntries(filterGroups(recipes, data, 'food').map((g) => [g.key, g]));
  assert.deepEqual(food.protein.values.map(food.protein.lane), ['fish', 'beef', 'chicken', 'fish', 'veg']);
  assert.equal(food.protein.labelFor('seafood'), 'Shellfish');
  // The long tail of cuisines is named, not dropped: the sheet folds it behind "More".
  assert.deepEqual(food.cuisine.more, ['Burmese', 'Peruvian']);
  assert.deepEqual(Object.values(food).filter((g) => g.more || g.every || g.strict).map((g) => g.key), ['cuisine', 'plan']);
  assert.ok(food.plan.every && food.plan.strict && !food.cuisine.every && !food.cuisine.strict);

  // What the sheet shows of a group: the tail closed (as it opens) or open; nothing for a group with one chip, but always Time.
  assert.deepEqual([shownFilterGroup(food.cuisine).values, shownFilterGroup(food.cuisine).more], [['Asian', 'Thai'], 2]);
  assert.deepEqual([shownFilterGroup(food.cuisine, true).values, shownFilterGroup(food.cuisine, true).more], [food.cuisine.values, 0]);
  assert.equal(shownFilterGroup(food.category).values, food.category.values);
  assert.equal(shownFilterGroup({ key: 'heat', values: ['mild'] }), null);
  assert.equal(shownFilterGroup({ key: 'cuisine', values: ['Asian', 'Thai', 'Burmese'], more: ['Thai', 'Burmese'] }), null);
  assert.deepEqual(shownFilterGroup({ key: 'time', values: ['under-30'] }).values, ['under-30']);
  assert.equal(filterGroups(recipes, data, 'drink').map((g) => shownFilterGroup(g)).filter(Boolean).some((g) => g.key === 'heat'), false);
});

test('filterGroups says how a group\'s choices combine (`every`) and that it has a stricter mode (`strict`): recipeMatches agrees', () => {
  const planVerdicts = buildPlanVerdicts(data.recipes);
  for (const kind of ['food', 'drink']) {
    const recipes = data.recipes.filter((r) => (r.kind || 'food') === kind);
    for (const g of filterGroups(data.recipes, data, kind)) {
      const chosen = (vals, mode = 'ok') => new Set(recipes.filter((r) => recipeMatches(r, { q: '', ...data, planVerdicts,
        filters: { [g.key]: g.key === 'plan' ? new Map(vals.map((v) => [v, mode])) : new Set(vals) } })).map((r) => r.slug));
      const one = new Map(g.values.map((v) => [v, chosen([v])]));
      for (const a of g.values) for (const b of g.values) {
        const want = recipes.map((r) => r.slug).filter((s) => (g.every ? one.get(a).has(s) && one.get(b).has(s) : one.get(a).has(s) || one.get(b).has(s)));
        assert.deepEqual([...chosen([a, b])], want, `${kind} ${g.key}: ${a} + ${b}`);
      }
      if (!g.strict) continue;
      // The stricter mode only ever narrows a chip, and for some chip it really does.
      const strict = new Map(g.values.map((v) => [v, chosen([v], 'great')]));
      for (const v of g.values) for (const s of strict.get(v)) assert.ok(one.get(v).has(s), `${g.key} ${v}: ${s} is a strict match but not an ordinary one`);
      assert.ok(g.values.some((v) => strict.get(v).size < one.get(v).size), `${kind} ${g.key}: strict changes nothing`);
    }
  }
});
