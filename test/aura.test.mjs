// Tests for docs/aura.json, the plain-text feed for a private home screen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { auraFeed, splitLine, AISLE_NAMES, LIMITS, sure } from '../scripts/lib/aura.mjs';
import { AISLES, EATING_PLANS, buildPlanVerdicts, filterGroups, recipeMatches, shownFilterGroup } from '../docs/lib.js';

const docs = join(dirname(fileURLToPath(import.meta.url)), '..', 'docs');
const site = JSON.parse(readFileSync(join(docs, 'recipes.json'), 'utf8')); // what the page itself loads
const { recipes } = site;
const feed = auraFeed(recipes, (p) => existsSync(join(docs, p)));

test('aura feed: every food recipe, no drinks, inside the size limits', () => {
  assert.equal(feed.version, 1);
  assert.deepEqual(feed.dishes.map((d) => d.id), recipes.filter((r) => r.kind !== 'drink').map((r) => r.slug));
  assert.ok(feed.dishes.length <= LIMITS.dishes);
  assert.ok(Buffer.byteLength(JSON.stringify(feed, null, 2)) < 2_000_000);
});

const text = (s, max, where) => {
  assert.ok(typeof s === 'string' && s && s.length <= max, `${where}: "${s}"`);
  assert.doesNotMatch(s, /\p{C}|<\/?[a-z]|\*\S|&[a-z]+;|\]\(/iu, `${where}: not plain text`);
};
// What a dish always had, and what the dish's page adds: all of the second list is optional.
const BASE = ['id', 'title', 'about', 'picture', 'serves', 'minutes', 'tags', 'buy', 'steps'];
const MORE = ['description', 'note', 'prep', 'cook', 'difficulty', 'course', 'category', 'protein', 'cuisine', 'methods', 'heat',
  'occasions', 'ingredients', 'tips', 'goes_with', 'source', 'added', 'updated', 'step_sections', 'extras'];
// And what finds a dish: the words the page's search looks through, and the filter chips it is under.
const FIND = ['keywords', 'in', 'in_strict'];

test('aura feed: every dish has the agreed shape', () => {
  const aisles = new Set(Object.values(AISLE_NAMES));
  for (const d of feed.dishes) {
    assert.deepEqual(Object.keys(d).filter((k) => !['about', 'picture', ...MORE, ...FIND].includes(k)),
      ['id', 'title', 'serves', 'minutes', 'tags', 'buy', 'steps'], d.id);
    text(d.title, LIMITS.title, d.id);
    if ('about' in d) text(d.about, LIMITS.about, d.id);
    if ('picture' in d) assert.ok(/^images\/[a-z0-9-]+\.webp$/.test(d.picture) && existsSync(join(docs, d.picture)), d.picture);
    assert.ok(Number.isInteger(d.serves) && d.serves > 0 && Number.isInteger(d.minutes) && d.minutes > 0, d.id);
    assert.ok(d.tags.length && d.tags.length <= LIMITS.tags, d.id);
    for (const t of d.tags) text(t, LIMITS.tag, d.id);
    assert.ok(d.buy.length && d.buy.length <= LIMITS.buy, d.id);
    for (const b of d.buy) {
      text(b.words, LIMITS.words, d.id);
      assert.doesNotMatch(b.words, /^[\d½⅓⅔¼¾⅛]|\((about|≈)|\bwater$/, `${d.id}: "${b.words}"`);
      if ('amount' in b) text(b.amount, LIMITS.amount, d.id);
      if ('aisle' in b) assert.ok(aisles.has(b.aisle), b.aisle);
    }
    assert.ok(d.steps.length && d.steps.length <= LIMITS.steps, d.id);
    for (const s of d.steps) text(s, LIMITS.step, d.id);
  }
});

test('aura feed: every site aisle but Other has a name', () => {
  assert.deepEqual(AISLES.filter((a) => !AISLE_NAMES[a]), ['Other']);
});

test('splitLine parts the amount from the thing', () => {
  assert.deepEqual(splitLine('2 cans black beans'), { words: 'Black beans', amount: '2 cans' });
  assert.deepEqual(splitLine('2 eggs'), { words: 'Eggs', amount: '2' });
  assert.deepEqual(splitLine('1¼ lb chicken breast'), { words: 'Chicken breast', amount: '1¼ lb' });
  assert.deepEqual(splitLine('1 bulb garlic (≈3 cloves)'), { words: 'Garlic', amount: '1 bulb (≈3 cloves)' });
  assert.deepEqual(splitLine('2 salmon fillets (about 6 oz each)'), { words: 'Salmon fillets', amount: '2 (about 6 oz each)' });
  assert.deepEqual(splitLine('soy sauce'), { words: 'Soy sauce', amount: '' });
});

test('aura feed: long text is cut at a word, emphasis and missing extras are dropped', () => {
  const [d] = auraFeed([{
    kind: 'food', slug: 'x', title: 'Very long name '.repeat(9), category: 'main', course: 'main', protein: 'fish', cuisine: 'Thai',
    serves: 2, times: { total: 5 }, tags: ['quick', 'nonsense'], hero: 'images/gone.webp',
    ingredients: [{ items: ['2 limes', '1 tsp salt', '1 cup water', '1 mango (optional)'] }], steps: [{ items: ['Stir,\n*gently*.'] }],
  }], () => false).dishes;
  assert.match(d.title, /name…$|long…$|Very…$/);
  assert.ok(d.title.length <= LIMITS.title);
  assert.ok(!('about' in d) && !('picture' in d));
  assert.deepEqual(d.tags, ['Main', 'Fish', 'Thai', 'Quick']);
  assert.deepEqual(d.buy, [{ words: 'Limes', amount: '2', aisle: 'Fruit and veg' }]);
  assert.deepEqual(d.steps, ['Stir, gently.']);
});

test('aura feed: what the shopping list leaves unchecked is marked `have`, and nothing else is', () => {
  const [d] = auraFeed([{
    kind: 'food', slug: 'y', title: 'Tacos', category: 'main', course: 'main', protein: 'fish', cuisine: 'Mexican',
    serves: 2, times: { total: 5 }, tags: [],
    ingredients: [{ items: ['2 limes', '1 tsp ground cumin', '1 tbsp soy sauce', '1 tbsp tahini', '1 tsp salt'] }], steps: [{ items: ['Stir.'] }],
  }], () => false).dishes;
  const have = Object.fromEntries(d.buy.map((b) => [b.words, b.have]));
  assert.deepEqual(have, { Limes: undefined, Cumin: true, 'Soy sauce': true, Tahini: undefined });
  // Every dish in the real feed: `have` is true or absent, and what is marked is what classify() calls pantry.
  for (const dish of feed.dishes) for (const b of dish.buy) assert.ok(b.have === undefined || b.have === true, `${dish.id}: ${b.words}`);
  assert.ok(feed.dishes.some((dish) => dish.buy.some((b) => b.have)), 'no dish has a staple');
});

// A recipe with everything the dish's page shows, and what the feed says of it.
const everything = () => ({
  kind: 'food', slug: 'z', title: 'Grilled Fish Tacos', tagline: 'Short.', pitch: 'A *long* pitch,\nover two lines.', headnote: 'A closing note.',
  category: 'main', course: 'taco', protein: 'seafood', cuisine: 'Mexican', difficulty: 'easy', heat: 'medium', methods: ['grill', 'sous-vide'],
  serves: 2, times: { prep: 10, cook: 15, total: 40 }, tags: ['quick', 'date-night', 'nonsense'],
  ingredients: [{ section: 'Fish & rub', items: ['2 cod fillets (about 6 oz each)', '1 tsp *smoked* paprika'] }, { section: null, items: ['2 limes'] }],
  steps: [{ section: 'Cook', items: ['Grill.'] }], tips: ['Rest it *briefly*.', 'Serve hot.'],
  extras: [{ label: 'From the garden', note: 'Cilantro.' }, { label: 'Pairs with', note: 'A cold lager. Warm tortillas on the side.' }],
  source: { name: 'A Cookbook', url: 'https://example.com/fish' }, created: '2026-07-03T00:00:00.000Z', updated: '2026-07-06T00:00:00.000Z',
  nutrition: { confidence: 'high', perServing: { kcal: 520, fat: 20, satfat: 5, sodium: 700, carb: 40, fiber: 7, sugar: 9, protein: 30 } },
});
const dish = (r) => auraFeed([r], () => false).dishes[0];

test('aura feed: a recipe with everything yields every new field, after the old ones', () => {
  const d = dish(everything());
  assert.deepEqual(Object.keys(d), BASE.filter((k) => k !== 'picture').concat(MORE, FIND));
  assert.deepEqual(Object.fromEntries(MORE.map((k) => [k, d[k]])), {
    description: 'A long pitch, over two lines.', note: 'A closing note.', prep: 10, cook: 15, difficulty: 'Easy',
    course: 'Taco', category: 'Main', protein: 'Shellfish', cuisine: 'Mexican',
    methods: ['Grill', 'Sous Vide'], heat: 'Medium', occasions: ['Quick', 'Date night'],
    ingredients: [{ heading: 'Fish & rub', lines: ['2 cod fillets (about 6 oz each)', '1 tsp smoked paprika'] }, { lines: ['2 limes'] }],
    tips: ['Rest it briefly.', 'Serve hot.'], goes_with: ['A cold lager.', 'Warm tortillas on the side.'],
    source: { name: 'A Cookbook', url: 'https://example.com/fish' }, added: '2026-07-03', updated: '2026-07-06',
    step_sections: [{ heading: 'Cook', count: 1 }],
    extras: [{ label: 'From the garden', note: 'Cilantro.' }, { label: 'Pairs with', note: 'A cold lager. Warm tortillas on the side.' }],
  });
  // The old fields say what they said before.
  assert.deepEqual([d.id, d.title, d.about, d.serves, d.minutes, d.tags, d.steps],
    ['z', 'Grilled Fish Tacos', 'Short.', 2, 40, ['Main', 'Taco', 'Shellfish', 'Mexican', 'Quick', 'Date night'], ['Grill.']]);
  // The build hands over a Date where the published recipes.json has a string: the day is the same.
  assert.equal(dish({ ...everything(), created: new Date('2026-07-03T00:00:00.000Z') }).added, '2026-07-03');
});

test('aura feed: a recipe with none of it yields none of the new keys', () => {
  const bare = { kind: 'food', slug: 'bare', title: 'Bare', serves: 2, times: { total: 5 }, tags: [], ingredients: [], steps: [{ items: ['Stir.'] }] };
  // (It takes 5 minutes, so it is under the page's "Under 30 min" chip: that much every dish has.)
  assert.deepEqual(dish(bare), { id: 'bare', title: 'Bare', serves: 2, minutes: 5, tags: [], buy: [], steps: ['Stir.'], in: { time: ['under-30'] } });
  // Present but empty is the same as absent: no empty strings, no empty lists, no nulls, no zeros.
  const empty = { ...bare, pitch: ' ', times: { prep: 0, cook: 0, total: 5 }, difficulty: '', heat: 'none', methods: [], cuisine: '',
    ingredients: [{ section: 'Nothing', items: [] }], tips: [' '], extras: [{ label: 'Pairs with', note: '' }, { label: '', note: 'Cod.' }],
    source: { name: '', url: 'https://example.com/' }, created: 'last summer' };
  assert.deepEqual(Object.keys(dish(empty)), Object.keys(dish(bare)));
  for (const created of ['2026-13-45', '2026-02-31', '03/07/2026', 20260703, new Date('nonsense'), null]) {
    assert.ok(!('added' in dish({ ...bare, created })), String(created));
  }
});

test('aura feed: step_sections groups the flat steps the way the page does, and only when it has headings', () => {
  const of = (steps) => dish({ ...everything(), steps });
  const items = (n) => Array.from({ length: n }, (_, i) => `Step ${i + 1}.`);
  assert.ok(!('step_sections' in of([{ section: null, items: items(3) }])));
  assert.deepEqual(of([{ items: items(1) }, { section: 'Sauce', items: items(2) }]).step_sections, [{ count: 1 }, { heading: 'Sauce', count: 2 }]);
  // Steps past the limit are dropped from the counts too, and so is a section left with none.
  const d = of([{ section: 'A', items: items(LIMITS.steps - 1) }, { section: 'B', items: items(5) }, { section: 'C', items: items(5) }]);
  assert.deepEqual(d.step_sections, [{ heading: 'A', count: LIMITS.steps - 1 }, { heading: 'B', count: 1 }]);
  assert.equal(d.steps.length, LIMITS.steps);
});

test('aura feed: new text is cut at a word, counts are capped, an unsafe link is left out', () => {
  const many = (n, s = 'word') => Array.from({ length: n }, (_, i) => `${s} ${i + 1}`);
  const long = (n) => 'several plain words '.repeat(Math.ceil(n / 20) + 1);
  const d = dish({ ...everything(), pitch: long(1500), headnote: long(LIMITS.note), cuisine: 'A cuisine with a very long name', methods: ['grill', 'stove', 'oven', 'broiler', 'smoker', 'no-cook'],
    ingredients: [{ section: long(60), items: [long(160), ...many(44, '1 lime')] }, ...many(13).map((section) => ({ section, items: ['1 lime'] }))],
    tips: [long(400), ...many(12, 'Tip')], extras: [{ label: 'Pairs with', note: `${long(LIMITS.goes).trim()}. ${many(8, 'Bread').join('. ')}.` }],
    source: { name: long(80), url: 'http://example.com/fish' } });
  const cut = (s, max) => assert.ok(s.length <= max && /several…$|plain…$|words…$/.test(s), `${s.length} > ${max}: "${s}"`);
  cut(d.description, LIMITS.description);
  cut(d.note, LIMITS.note);
  assert.equal(d.cuisine, 'A cuisine with a very…');
  assert.deepEqual(d.methods, ['Grill', 'Stove', 'Oven', 'Broiler']);
  assert.equal(d.ingredients.length, LIMITS.sections);
  assert.equal(d.ingredients[0].lines.length, LIMITS.lines);
  cut(d.ingredients[0].heading, LIMITS.heading);
  cut(d.ingredients[0].lines[0], LIMITS.line);
  assert.equal(d.tips.length, LIMITS.tips);
  cut(d.tips[0], LIMITS.tip);
  assert.equal(d.goes_with.length, LIMITS.goes_with);
  cut(d.goes_with[0], LIMITS.goes);
  cut(d.source.name, LIMITS.source);
  assert.deepEqual(Object.keys(d.source), ['name']);
  // https only, whole, and no longer than the limit: a link is never cut.
  const link = (url) => dish({ ...everything(), source: { name: 'A Cookbook', url } }).source;
  const at = (n) => 'https://example.com/'.padEnd(n, 'a');
  assert.deepEqual(link(at(LIMITS.url)), { name: 'A Cookbook', url: at(LIMITS.url) });
  for (const url of [at(LIMITS.url + 1), 'http://example.com/', 'HTTPS://example.com/', 'https://example.com/a b', 'https://example.com/\n', 'javascript:alert(1)', null, 7]) {
    assert.deepEqual(link(url), { name: 'A Cookbook' }, String(url));
  }
});

test('aura feed: every new field of every dish has the agreed type and size', () => {
  const food = new Map(recipes.map((r) => [r.slug, r]));
  const label = (s, where) => text(s, LIMITS.label, where);
  const listOf = (a, max, each, where) => {
    assert.ok(Array.isArray(a) && a.length && a.length <= max, where);
    for (const s of a) text(s, each, where);
  };
  for (const d of feed.dishes) {
    // The old keys come first and in the old order, then only the new ones, in theirs.
    const keys = Object.keys(d);
    assert.deepEqual(keys, [...BASE, ...MORE, ...FIND].filter((k) => k in d), d.id);
    for (const k of MORE) assert.ok(!(k in d) || (d[k] !== null && d[k] !== '' && d[k].length !== 0), `${d.id}: empty ${k}`);
    if ('description' in d) text(d.description, LIMITS.description, d.id);
    if ('note' in d) text(d.note, LIMITS.note, d.id);
    for (const k of ['prep', 'cook']) if (k in d) assert.ok(Number.isInteger(d[k]) && d[k] > 0, `${d.id}: ${k}`);
    for (const k of ['difficulty', 'course', 'category', 'protein', 'cuisine', 'heat']) if (k in d) label(d[k], `${d.id}: ${k}`);
    if ('methods' in d) listOf(d.methods, LIMITS.methods, LIMITS.label, `${d.id}: methods`);
    if ('occasions' in d) listOf(d.occasions, LIMITS.occasions, LIMITS.label, `${d.id}: occasions`);
    // The same words `tags` is made of, each under its own name.
    assert.deepEqual(d.tags, [...new Set([d.category, d.course, d.protein, d.cuisine, ...(d.occasions ?? [])].filter(Boolean))].slice(0, LIMITS.tags), d.id);
    if ('ingredients' in d) {
      assert.ok(Array.isArray(d.ingredients) && d.ingredients.length && d.ingredients.length <= LIMITS.sections, d.id);
      for (const s of d.ingredients) {
        assert.deepEqual(Object.keys(s).filter((k) => k !== 'heading'), ['lines'], d.id);
        if ('heading' in s) text(s.heading, LIMITS.heading, d.id);
        listOf(s.lines, LIMITS.lines, LIMITS.line, `${d.id}: ingredients`);
      }
      // As written, in the recipe's order: nothing rescaled, nothing reworded.
      const bare = (l) => l.replace(/[*_…]/g, '').replace(/\s+/g, ' ').trim();
      const written = food.get(d.id).ingredients.filter((s) => s.items.length).slice(0, LIMITS.sections);
      assert.deepEqual(d.ingredients.map((s) => s.lines.length), written.map((s) => Math.min(s.items.length, LIMITS.lines)), d.id);
      d.ingredients.forEach((s, i) => {
        assert.ok('heading' in s ? bare(written[i].section).startsWith(bare(s.heading)) : !written[i].section, `${d.id}: "${s.heading}"`);
        s.lines.forEach((l, j) => assert.ok(bare(written[i].items[j]).startsWith(bare(l)), `${d.id}: "${l}"`));
      });
    }
    if ('tips' in d) listOf(d.tips, LIMITS.tips, LIMITS.tip, `${d.id}: tips`);
    if ('goes_with' in d) listOf(d.goes_with, LIMITS.goes_with, LIMITS.goes, `${d.id}: goes_with`);
    if ('source' in d) {
      assert.deepEqual(Object.keys(d.source).filter((k) => k !== 'url'), ['name'], d.id);
      text(d.source.name, LIMITS.source, d.id);
      if ('url' in d.source) assert.ok(/^https:\/\/[^\s\p{C}]+$/u.test(d.source.url) && d.source.url.length <= LIMITS.url, d.source.url);
    }
    for (const k of ['added', 'updated']) if (k in d) assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(d[k]) && new Date(d[k]).toISOString().startsWith(d[k]), `${d.id}: ${d[k]}`);
    if ('step_sections' in d) {
      assert.equal(d.step_sections.reduce((n, s) => n + s.count, 0), d.steps.length, d.id);
      for (const s of d.step_sections) if ('heading' in s) text(s.heading, LIMITS.heading, d.id);
    }
    // Every "Make It Yours" note reaches the feed (a gluten-free or fish swap matters).
    assert.deepEqual((d.extras ?? []).length, (food.get(d.id).extras ?? []).length, `${d.id}: extras`);
    for (const x of d.extras ?? []) {
      assert.deepEqual(Object.keys(x), ['label', 'note'], d.id);
      text(x.label, LIMITS.heading, d.id);
      text(x.note, LIMITS.extra, d.id);
    }
  }
  // The site requires these of every food recipe, so every dish in the feed has them.
  for (const k of ['description', 'difficulty', 'course', 'category', 'protein', 'cuisine', 'methods', 'ingredients']) {
    assert.deepEqual(feed.dishes.filter((d) => !(k in d)).map((d) => d.id), [], `dishes without ${k}`);
  }
});

test('aura feed: the published file stays well under what the reader accepts', () => {
  const MAX = 1_500_000; // the reader refuses the whole file above 2,000,000 bytes
  assert.ok(Buffer.byteLength(JSON.stringify(feed, null, 2) + '\n') < MAX);
  assert.ok(readFileSync(join(docs, 'aura.json')).length < MAX);
});

// ── the page's filter sheet and search words, for a reader with no rules of its own ──
const plate = (slug, more) => ({ kind: 'food', slug, title: slug, serves: 2, ingredients: [], steps: [{ items: ['Stir.'] }], tags: [], times: { total: 20 }, ...more });
const option = (key, label, more) => ({ key, label, ...(more && { more: true }) });
const PLAN_OPTIONS = EATING_PLANS.map((p) => option(p.id, `${p.icon} ${p.short}`));
// One chip chosen on the page, and nothing else: what recipeMatches is asked.
const chosen = (g, key, mode = 'ok') => ({ q: '', ...site, filters: { [g.key]: g.strict ? new Map([[key, mode]]) : new Set([key]) } });

test('aura feed: the filter groups a small menu would show on the page, and the chips each dish is under', () => {
  const a = { ...everything(), slug: 'a', protein: 'fish', methods: ['grill'], times: { total: 20 }, tags: ['quick', 'al carbon', '*Garden*\n fresh'] };
  const f = auraFeed([
    a,
    plate('b', { category: 'side', protein: 'vegan', course: 'side', methods: ['no-cook'], heat: 'none', cuisine: 'Mexican', tags: ['summer'], times: { total: 45 } }),
    plate('c', { category: 'main', protein: 'beef', course: 'main', methods: ['stove'], heat: 'mild', cuisine: 'Thai', tags: ['quick'], times: { total: 90 } }),
    { kind: 'drink', slug: 'd', base: 'rum', family: 'tiki', tags: ['tropical'] },
  ], () => false);
  assert.deepEqual(Object.keys(f), ['version', 'filters', 'dishes']);
  assert.equal(f.version, 1);
  // Dish (`course`) has one chip here, so the page would not show it: neither does the feed.
  assert.deepEqual(f.filters, [
    { key: 'category', label: 'Course', match: 'any', options: [option('main', 'Main'), option('side', 'Side')] },
    { key: 'protein', label: 'Protein', match: 'any', options: [option('Seafood', 'Seafood'), option('beef', 'Beef'), option('fish', 'Fish'), option('vegan', 'Vegan')] },
    { key: 'time', label: 'Time', match: 'any', options: [option('under-30', 'Under 30 min'), option('30-45', '30–45 min'), option('45-60', '45–60 min'), option('over-60', 'Over 60 min')] },
    { key: 'tags', label: 'Occasion', match: 'any', options: [option('quick', 'Quick'), option('summer', 'Summer')] },
    { key: 'methods', label: 'Method', match: 'any', options: [option('grill', 'Grill'), option('stove', 'Stove'), option('no-cook', 'No-Cook')] },
    { key: 'heat', label: 'Heat', match: 'any', options: [option('mild', 'Mild'), option('medium', 'Medium')] },
    { key: 'cuisine', label: 'Cuisine', match: 'any', options: [option('Asian', 'Asian'), option('Mexican', 'Mexican'), option('Thai', 'Thai', true)] },
    { key: 'plan', label: 'Good for', match: 'all', strict: true, options: PLAN_OPTIONS },
  ]);
  const verdicts = buildPlanVerdicts([a]).get('a');
  const plans = (...fits) => EATING_PLANS.map((p) => p.id).filter((id) => fits.includes(verdicts[id]));
  assert.ok(plans('optimal').length && plans('ok').length && plans('avoid').length, 'the made-up dish is a great, an okay and a poor fit for some plan');
  assert.deepEqual(f.dishes.map((d) => [d.id, d.keywords, d.in, d.in_strict]), [
    ['a', ['quick', 'al carbon', 'Garden fresh'], { category: ['main'], protein: ['Seafood', 'fish'], time: ['under-30'], tags: ['quick'], methods: ['grill'],
      heat: ['medium'], cuisine: ['Mexican'], plan: plans('optimal', 'ok') }, { plan: plans('optimal') }],
    ['b', ['summer'], { category: ['side'], protein: ['vegan'], time: ['30-45'], tags: ['summer'], methods: ['no-cook'], cuisine: ['Mexican'] }, undefined],
    ['c', ['quick'], { category: ['main'], protein: ['beef'], time: ['over-60'], tags: ['quick'], methods: ['stove'], heat: ['mild'], cuisine: ['Asian', 'Thai'] }, undefined],
  ]);
  // The same dish on a thin estimate is under no plan, as its page shows no verdict for it.
  const thin = auraFeed([{ ...a, nutrition: { ...a.nutrition, confidence: 'medium' } }], () => false).dishes[0];
  assert.ok(!sure({ nutrition: { confidence: 'medium' } }) && !('plan' in thin.in) && !('in_strict' in thin), JSON.stringify([thin.in, thin.in_strict]));
});

test('aura feed: a chip whose key is not a short plain word is left out, and the lists are capped', () => {
  const pair = (i, cuisine) => [plate(`p${i}a`, { cuisine }), plate(`p${i}b`, { cuisine })];
  const odd = ['<b>Thai</b>', 'A cuisine whose name runs on and on', 'Thai*', ' Thai', 'Tex  Mex', 'Thai\u200b'];
  const f = auraFeed([...odd.flatMap((c, i) => pair(`odd${i}`, c)), ...pair(1, 'Tex-Mex'), ...pair(2, 'Middle Eastern'), ...pair(3, 'Yucatán'),
    plate('wordy', { cuisine: 'Tex-Mex', tags: ['a tag that goes on for far too long to keep', ...Array.from({ length: 30 }, (_, i) => `tag-${i}`)] })], () => false);
  const cuisine = f.filters.find((g) => g.key === 'cuisine');
  assert.deepEqual(cuisine.options.map((o) => o.key), ['Middle Eastern', 'Tex-Mex', 'Yucatán']);
  for (const d of f.dishes) assert.deepEqual(d.in.cuisine, /^odd/.test(d.id.slice(1)) ? undefined : [{ p1: 'Tex-Mex', p2: 'Middle Eastern', p3: 'Yucatán', wo: 'Tex-Mex' }[d.id.slice(0, 2)]], d.id);
  const { keywords } = f.dishes.find((d) => d.id === 'wordy');
  assert.equal(keywords.length, LIMITS.keywords);
  assert.ok(keywords[0].length <= LIMITS.keyword && keywords[0].endsWith('…') && keywords[1] === 'tag-0', keywords[0]);
  // More chips than a reader takes: the first ones stay, and no dish is said to be under one that was dropped.
  const many = auraFeed(Array.from({ length: LIMITS.options + 5 }, (_, i) => pair(i, `Cuisine ${String(i).padStart(2, '0')}`)).flat(), () => false);
  const kept = many.filters.find((g) => g.key === 'cuisine').options.map((o) => o.key);
  assert.equal(kept.length, LIMITS.options);
  assert.deepEqual(many.dishes.filter((d) => d.in.cuisine).map((d) => d.in.cuisine[0]), kept.flatMap((k) => [k, k]));
  assert.ok(many.filters.length <= LIMITS.groups);
});

test('aura feed: the filter groups are the ones the page shows, under its labels, in its order', () => {
  assert.deepEqual(Object.keys(feed), ['version', 'filters', 'dishes']);
  // The page's own function over the page's own data (recipes.json), with the page's rule for which groups show.
  const shown = filterGroups(site.recipes, site, 'food').filter((g) => shownFilterGroup(g));
  assert.deepEqual(feed.filters.map((g) => [g.key, g.label, g.match, g.strict === true, g.options.map((o) => [o.key, o.label, o.more === true])]),
    shown.map((g) => [g.key, g.label, g.every ? 'all' : 'any', !!g.strict, g.values.map((v) => [v, g.labelFor(v), !!g.more?.includes(v)])]));
  assert.deepEqual(feed.filters.map((g) => g.key), ['category', 'protein', 'time', 'tags', 'course', 'methods', 'heat', 'cuisine', 'plan']);
  // The cuisines the page keeps behind "More" are marked, and they come after the ones it shows.
  const cuisines = feed.filters.find((g) => g.key === 'cuisine').options;
  assert.ok(cuisines.some((o) => o.more) && cuisines.findIndex((o) => o.more) === cuisines.filter((o) => !o.more).length);
  const key = (s, where) => assert.ok(typeof s === 'string' && s.length <= LIMITS.key && /^[\p{L}\p{M}\p{N}]+(?:[ _'&.-][\p{L}\p{M}\p{N}]+)*$/u.test(s), `${where}: "${s}"`);
  assert.ok(feed.filters.length <= LIMITS.groups);
  for (const g of feed.filters) {
    assert.deepEqual(Object.keys(g).filter((k) => k !== 'strict'), ['key', 'label', 'match', 'options'], g.key);
    key(g.key, 'group');
    text(g.label, LIMITS.label, g.key);
    assert.ok(['any', 'all'].includes(g.match) && (!('strict' in g) || g.strict === true), g.key);
    assert.ok(g.options.length && g.options.length <= LIMITS.options, g.key);
    assert.equal(new Set(g.options.map((o) => o.key)).size, g.options.length, `${g.key}: a key twice`);
    for (const o of g.options) {
      assert.deepEqual(Object.keys(o).filter((k) => k !== 'more'), ['key', 'label'], `${g.key}: ${o.key}`);
      key(o.key, g.key);
      text(o.label, LIMITS.label, `${g.key}: ${o.key}`);
      assert.ok(!('more' in o) || o.more === true, `${g.key}: ${o.key}`);
    }
  }
  assert.equal(new Set(feed.filters.map((g) => g.key)).size, feed.filters.length);
});

test('aura feed: a dish is under a chip exactly when the page\'s recipeMatches passes it for that chip alone', () => {
  const food = recipes.filter((r) => r.kind !== 'drink');
  const page = { ...site, planVerdicts: buildPlanVerdicts(food.filter(sure)) }; // as the dish's page: only on a high-confidence estimate
  for (const g of feed.filters) for (const o of g.options) {
    const passes = (mode) => food.filter((r) => recipeMatches(r, { ...chosen(g, o.key, mode), planVerdicts: page.planVerdicts })).map((r) => r.slug);
    const under = feed.dishes.filter((d) => d.in?.[g.key]?.includes(o.key)).map((d) => d.id);
    assert.deepEqual(under, passes('ok'), `${g.key}: ${o.key}`);
    const strictly = feed.dishes.filter((d) => d.in_strict?.[g.key]?.includes(o.key)).map((d) => d.id);
    assert.deepEqual(strictly, g.strict ? passes('great') : [], `${g.key}: ${o.key}, strict`);
    for (const id of strictly) assert.ok(under.includes(id), `${id}: strictly under ${o.key} but not under it`);
  }
  // Nothing in a dish names a group or a chip the feed does not list, and both follow the feed's order.
  const order = new Map(feed.filters.map((g) => [g.key, g.options.map((o) => o.key)]));
  const strict = new Set(feed.filters.filter((g) => g.strict).map((g) => g.key));
  for (const d of feed.dishes) for (const [field, groups] of [['in', d.in], ['in_strict', d.in_strict]]) {
    if (field === 'in') assert.ok(groups && Object.keys(groups).length, `${d.id}: under no chip at all`);
    if (!groups) continue;
    assert.deepEqual(Object.keys(groups), [...order.keys()].filter((k) => k in groups), `${d.id}: ${field}`);
    for (const [k, keys] of Object.entries(groups)) {
      assert.ok(Array.isArray(keys) && keys.length && (field === 'in' || strict.has(k)), `${d.id}: ${field}.${k}`);
      assert.deepEqual(keys, order.get(k).filter((v) => keys.includes(v)), `${d.id}: ${field}.${k}`);
    }
  }
  assert.ok(feed.dishes.some((d) => d.in_strict), 'no dish is a great fit for anything');
});

test('aura feed: `keywords` are the tags the page\'s search and autocomplete look through', () => {
  const food = new Map(recipes.map((r) => [r.slug, r]));
  for (const d of feed.dishes) {
    const tags = food.get(d.id).tags.slice(0, LIMITS.keywords);
    assert.equal((d.keywords ?? []).length, tags.length, d.id);
    (d.keywords ?? []).forEach((k, i) => {
      text(k, LIMITS.keyword, d.id);
      assert.ok(k === tags[i] || tags[i].startsWith(k.replace(/…$/, '')), `${d.id}: "${k}" is not "${tags[i]}"`);
    });
  }
  assert.ok(feed.dishes.filter((d) => d.keywords).length > feed.dishes.length / 2);
});
