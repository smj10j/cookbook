// PURE: food recipes -> docs/aura.json, a small plain-text feed for a private home
// screen that reads the recipes. What to buy, how much and which aisle all come from
// the site's own shopping list (docs/lib.js), so there is no second classifier here.
//
// A dish is { id, title, about?, picture?, serves, minutes, tags, buy, steps } and then,
// each only when the recipe has it, what the dish's own page shows: description, note, prep,
// cook, difficulty, course, category, protein, cuisine, methods, heat, occasions,
// ingredients, tips, goes_with, source, added, updated, step_sections, extras. The reader ignores a field it does not
// know, so fields are only ever added: none is renamed, removed or given a new meaning.
//
// Finding a dish is the page's business too, so the file carries the page's answers and a
// reader needs no filter rules of its own:
//   filters   (top level) the groups of the page's filter sheet for food, in its order:
//             { key, label, match, strict?, options: [{ key, label, more? }] }. `more: true`
//             marks a chip the page keeps folded behind "More…". `match` says how several
//             chosen chips of ONE group combine: 'any' = a dish under any of them passes,
//             'all' = only a dish under every one of them. Between groups it is always
//             "and": a dish must pass every group that has a chip chosen. `strict: true`
//             means each chip of the group has a second, stricter setting (on the page: tap
//             the chip again, "great fits only"; a third tap clears it).
//   in        (per dish) group key -> the keys of the chips this dish is under.
//   in_strict (per dish) the same for a chip in its stricter setting; only `strict` groups.
//   keywords  (per dish) the recipe's tags, as the page's search looks through them. Its
//             suggestions rank a match in the name first, then a tag, then the cuisine, then
//             an ingredient line.
// A dish passes when, for every group with chips chosen, `in[group]` (or `in_strict[group]`
// for a chip set to strict) has any / all of them, as `match` says.
import {
  aisleFor, buildPlanVerdicts, cap, filterGroups, FOOD_OCCASIONS, groupByAisle, occasionLabel, recipeMatches, shopSectionsForRecipe, shownFilterGroup,
} from '../../docs/lib.js';
import { CUISINE_GROUPS, METHOD_META, PROTEIN_GROUPS, PROTEIN_META, TIME_BUCKETS, VOCAB } from './schema.mjs';

// The reader refuses anything longer, so longer text is cut at a word and ends in "…".
// `label` is every short label (difficulty, course, category, protein, cuisine, heat, and
// each of methods and occasions); `goes` is one entry of goes_with, `source` its name.
export const LIMITS = {
  dishes: 500, title: 80, about: 300, tags: 6, tag: 24, buy: 60, words: 80, amount: 40, steps: 40, step: 600,
  description: 1500, label: 24, methods: 4, occasions: 8, sections: 12, lines: 40, heading: 60, line: 160,
  tips: 12, tip: 400, goes_with: 8, goes: 160, source: 80, url: 300, note: 600,
  extras: 12, extra: 1000,
  groups: 16, options: 60, key: 32, keywords: 24, keyword: 32, // a group's and a chip's label is a `label`
};

// The site's aisles -> the reader's. 'Other' has no counterpart: the aisle is left out.
export const AISLE_NAMES = {
  Produce: 'Fruit and veg', 'Meat & Fish': 'Meat and fish', 'Dairy & Eggs': 'Dairy and eggs', Bakery: 'Bakery',
  Pantry: 'Cupboard', Spices: 'Cupboard', Frozen: 'Frozen', Bar: 'Drinks',
};

// Same inline emphasis the site renders (inlineMd), dropped instead of turned into <em>.
const plain = (s) => String(s ?? '').replace(/\p{C}+/gu, ' ').replace(/(\*|_)(?=\S)([^*_]+?)\1/g, '$2').replace(/\s+/g, ' ').trim();
function fit(s, max) {
  const t = plain(s);
  return t.length <= max ? t : t.slice(0, max).replace(/\s+\S*$/, '').replace(/[\s,;:&–—-]+$/, '') + '…';
}

// A shopping line ("2 cans black beans", "1 bulb garlic (≈3 cloves)") -> its words and its amount.
const NUM = '[\\d½⅓⅔¼¾⅛⅜⅝⅞.]+';
const UNIT = '(?:lb|oz|kg|g|ml|l|cans?|jars?|bottles?|packages?|pkg|sticks?|heads?|bunch(?:es)?|bulbs?|ears?|pints?|quarts?|stalks?|pieces?|cartons?|loaf|loaves)';
const AMOUNT_RE = new RegExp(`^(${NUM}(?: ${UNIT})?(?: \\+ ${NUM}(?: ${UNIT})?)*) (.+)$`);
export function splitLine(line) {
  const note = line.match(/^(.*\S) (\((?:about|≈)[^)]*\))$/);
  const m = (note ? note[1] : line).match(AMOUNT_RE);
  const words = (m ? m[2] : note ? note[1] : line).replace(/^(?:tsp|tbsp|pinch|dash) (?:of )?/i, '');
  return { words: cap(words), amount: [m?.[1], note?.[2]].filter(Boolean).join(' ') };
}

// Basics everyone has (salt, oil, water…) and optional extras stay off, as on the site's
// list. Pantry items ("probably have, double-check") stay on, marked `have: true`: the
// reader starts them unchecked, as the site's list does. A line is marked only when no
// ingredient merged into it is one to buy — the same rule the site's checkbox uses.
function toBuy(recipe) {
  const rows = shopSectionsForRecipe(recipe, recipe.serves).flatMap((s) => s.items)
    .filter((it) => it.cat !== 'core' && !it.optional)
    .map((it, id) => ({ id, qty: it.hi ?? it.qty, rest: it.rest, cat: it.cat }));
  return groupByAisle(rows).aisles.flatMap(({ items }) => items).slice(0, LIMITS.buy).map((it) => {
    const { words, amount } = splitLine(it.line);
    const aisle = AISLE_NAMES[aisleFor(it.display)];
    const have = !it.cats.includes('buy');
    return { words: fit(words, LIMITS.words), ...(amount && { amount: fit(amount, LIMITS.amount) }), ...(aisle && { aisle }), ...(have && { have: true }) };
  });
}

// The words the site filters food by: Course, Dish, Protein, Cuisine, Occasion.
function tagsFor(r) {
  const words = [cap(r.category), cap(r.course), PROTEIN_META[r.protein]?.label, r.cuisine,
    ...FOOD_OCCASIONS.filter((t) => r.tags.includes(t)).map(occasionLabel)];
  return [...new Set(words.filter(Boolean).map((t) => fit(t, LIMITS.tag)))].slice(0, LIMITS.tags);
}

// Up to `max` texts of at most `each` characters; whatever comes out empty is dropped.
const texts = (items, max, each) => (Array.isArray(items) ? items : []).map((s) => fit(s, each)).filter(Boolean).slice(0, max);
const whole = (n) => (Number.isFinite(n) && n > 0 ? Math.round(n) : 0);
// The build hands over a Date, the published recipes.json a string: both give YYYY-MM-DD.
function day(v) {
  const [d] = (v instanceof Date && !isNaN(v) ? v.toISOString() : String(v ?? '')).match(/^\d{4}-\d{2}-\d{2}(?=T|$)/) ?? [];
  const real = new Date(d); // a day the calendar has: not the 31st of February
  return !isNaN(real) && real.toISOString().startsWith(d) ? d : '';
}
// A link is never cut: it is whole, https and short enough, or it is left out.
const link = (u) => (typeof u === 'string' && u.length <= LIMITS.url && /^https:\/\/[^\s\p{C}]+$/u.test(u) ? u : '');
// The site has no field for what a dish goes with: it is the "Pairs with" (or "Serve with")
// note among the recipe's extras, a sentence or two, given here a sentence at a time.
const GOES_WITH = /^(?:pairs|serve) with$/i;

// `steps` is one flat list; this says how the page groups it: each section's heading and how
// many of the steps, in order, are its own. The counts always add up to steps.length.
function stepSections(r) {
  let left = LIMITS.steps;
  const sections = r.steps.map((s) => {
    const heading = fit(s.section, LIMITS.heading);
    const count = Math.min(s.items.length, left);
    left -= count;
    return { ...(heading && { heading }), count };
  }).filter((s) => s.count);
  return sections.some((s) => s.heading) ? sections : [];
}

// What the dish's page shows beyond the card, under the site's own labels. The four
// words `tags` mixes together are also given apart, so a reader can tell which is which.
function more(r) {
  const label = (s) => fit(s, LIMITS.label);
  const name = fit(r.source?.name, LIMITS.source);
  const url = link(r.source?.url);
  const fields = {
    description: fit(r.pitch, LIMITS.description),
    note: fit(r.headnote, LIMITS.note), // the page's closing word on the dish
    prep: whole(r.times.prep),
    cook: whole(r.times.cook),
    difficulty: label(cap(r.difficulty)),
    course: label(cap(r.course)),
    category: label(cap(r.category)),
    protein: label(PROTEIN_META[r.protein]?.label),
    cuisine: label(r.cuisine),
    methods: texts((r.methods ?? []).map((m) => METHOD_META[m]?.label || m), LIMITS.methods, LIMITS.label),
    heat: r.heat === 'none' ? '' : label(cap(r.heat)),
    occasions: texts(FOOD_OCCASIONS.filter((t) => r.tags.includes(t)).map(occasionLabel), LIMITS.occasions, LIMITS.label),
    // As the recipe writes them for `serves`: its sections, its order, its amounts.
    ingredients: r.ingredients.map((s) => {
      const heading = fit(s.section, LIMITS.heading);
      return { ...(heading && { heading }), lines: texts(s.items, LIMITS.lines, LIMITS.line) };
    }).filter((s) => s.lines.length).slice(0, LIMITS.sections),
    tips: texts(r.tips, LIMITS.tips, LIMITS.tip),
    goes_with: texts((r.extras ?? []).filter((x) => GOES_WITH.test(plain(x?.label)))
      .flatMap((x) => plain(x.note).split(/(?<=[.!?]) /)), LIMITS.goes_with, LIMITS.goes),
    source: name && { name, ...(url && { url }) },
    added: day(r.created),
    updated: day(r.updated),
    step_sections: stepSections(r),
    // The page's "Make It Yours" box, whole: also the notes goes_with is made from.
    extras: (r.extras ?? []).map((x) => ({ label: fit(x?.label, LIMITS.heading), note: fit(x?.note, LIMITS.extra) }))
      .filter((x) => x.label && x.note).slice(0, LIMITS.extras),
  };
  // A field the recipe has nothing for is left out: no '', no [], no 0, no null.
  return Object.fromEntries(Object.entries(fields).filter(([, v]) => (Array.isArray(v) ? v.length : v)));
}

// What the page's filter sheet and its filtering read from recipes.json: scripts/build.mjs
// writes these same values there, and a test compares the two.
const SITE = {
  vocab: VOCAB, meta: { protein: PROTEIN_META, method: METHOD_META }, timeBuckets: TIME_BUCKETS,
  cuisineGroups: CUISINE_GROUPS, proteinGroups: PROTEIN_GROUPS,
};
// A key is passed on only as it stands, so it has to be short and plain: words of letters
// and digits, with single spaces or - _ ' & . between them ("one-pan", "Middle Eastern").
const KEY = /^[\p{L}\p{M}\p{N}]+(?:[ _'&.-][\p{L}\p{M}\p{N}]+)*$/u;
const isKey = (s) => typeof s === 'string' && s.length <= LIMITS.key && KEY.test(s);

// The groups the page's sheet shows for these recipes (filterGroups and shownFilterGroup
// in docs/lib.js decide which, in what order and under what labels), every chip included:
// the ones the page folds behind "More…" are marked, not dropped.
function filtersFor(food) {
  return filterGroups(food, SITE, 'food').filter((g) => isKey(g.key) && shownFilterGroup(g)).map((g) => ({
    key: g.key,
    label: fit(g.label, LIMITS.label),
    match: g.every ? 'all' : 'any',
    ...(g.strict && { strict: true }),
    options: g.values.filter(isKey).map((v) => ({ key: v, label: fit(g.labelFor(v), LIMITS.label), ...(g.more?.includes(v) && { more: true }) }))
      .filter((o) => o.label).slice(0, LIMITS.options),
  })).filter((g) => g.label && g.options.length).slice(0, LIMITS.groups);
}

// What finds a dish: its search words, and the chips it is under. The page's own
// recipeMatches is asked about one chip at a time, so umbrellas ("Seafood", "Asian"), time
// buckets and plan verdicts come out as on the page. A `strict` group's chosen chips each
// carry a setting ('ok' | 'great'), which is how the page holds them.
function found(r, filters, page) {
  const under = (setting) => Object.fromEntries(filters.filter((g) => setting === 'ok' || g.strict).map((g) => [g.key, g.options.map((o) => o.key)
    .filter((v) => recipeMatches(r, { ...page, q: '', filters: { [g.key]: g.strict ? new Map([[v, setting]]) : new Set([v]) } }))])
    .filter(([, keys]) => keys.length));
  const fields = { keywords: texts(r.tags, LIMITS.keywords, LIMITS.keyword), in: under('ok'), in_strict: under('great') };
  return Object.fromEntries(Object.entries(fields).filter(([, v]) => Object.keys(v).length));
}

export const sure = (r) => r?.nutrition?.confidence === 'high';

// `hasFile(path)` says whether a picture exists beside the published file.
export function auraFeed(recipes, hasFile) {
  const food = recipes.filter((r) => r.kind !== 'drink').slice(0, LIMITS.dishes);
  const filters = filtersFor(food);
  // The page judges a dish against an eating plan only on a high-confidence estimate (a thin
  // one leans every limit toward "fits"): a dish without one is under no plan here either.
  const page = { ...SITE, planVerdicts: buildPlanVerdicts(food.filter(sure)) };
  const dishes = food.map((r) => {
    const about = fit(r.tagline, LIMITS.about);
    return {
      id: r.slug,
      title: fit(r.title, LIMITS.title),
      ...(about && { about }),
      ...(r.hero && hasFile(r.hero) && { picture: r.hero }),
      serves: r.serves,
      minutes: r.times.total,
      tags: tagsFor(r),
      buy: toBuy(r),
      steps: r.steps.flatMap((s) => s.items).slice(0, LIMITS.steps).map((s) => fit(s, LIMITS.step)),
      ...more(r),
      ...found(r, filters, page),
    };
  });
  return { version: 1, filters, dishes };
}
