// Tests for docs/aura.json, the plain-text feed for a private home screen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { pictureMark } from '../scripts/lib/picture-mark.mjs';
import { auraFeed, splitLine, AISLE_NAMES, LIMITS } from '../scripts/lib/aura.mjs';
import { AISLES } from '../docs/lib.js';

const docs = join(dirname(fileURLToPath(import.meta.url)), '..', 'docs');
const { recipes } = JSON.parse(readFileSync(join(docs, 'recipes.json'), 'utf8'));
const feed = auraFeed(recipes, pictureMark(docs));

test('aura feed: every food recipe, no drinks, inside the size limits', () => {
  assert.equal(feed.version, 1);
  assert.deepEqual(feed.dishes.map((d) => d.id), recipes.filter((r) => r.kind !== 'drink').map((r) => r.slug));
  assert.ok(feed.dishes.length <= LIMITS.dishes);
  assert.ok(Buffer.byteLength(JSON.stringify(feed, null, 2)) < 2_000_000);
});

test('aura feed: every dish has the agreed shape', () => {
  const text = (s, max, where) => {
    assert.ok(typeof s === 'string' && s && s.length <= max, `${where}: "${s}"`);
    assert.doesNotMatch(s, /\p{C}|<\/?[a-z]|\*\S|&[a-z]+;|\]\(/iu, `${where}: not plain text`);
  };
  const aisles = new Set(Object.values(AISLE_NAMES));
  for (const d of feed.dishes) {
    assert.deepEqual(Object.keys(d).filter((k) => !['about', 'picture', 'mark'].includes(k)),
      ['id', 'title', 'serves', 'minutes', 'tags', 'buy', 'steps'], d.id);
    text(d.title, LIMITS.title, d.id);
    if ('about' in d) text(d.about, LIMITS.about, d.id);
    if ('picture' in d) assert.ok(/^images\/[a-z0-9-]+\.webp$/.test(d.picture) && existsSync(join(docs, d.picture)) && /^[0-9a-f]{8}$/.test(d.mark), d.picture);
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
