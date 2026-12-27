// PURE: food recipes -> docs/aura.json, a small plain-text feed for a private home
// screen that reads the recipes. What to buy, how much and which aisle all come from
// the site's own shopping list (docs/lib.js), so there is no second classifier here.
//
// A dish is { id, title, about?, picture?, serves, minutes, tags, buy, steps } and then,
// each only when the recipe has it, what the dish's own page shows: description, note, prep,
// cook, difficulty, course, category, protein, cuisine, methods, heat, occasions,
// ingredients, tips, goes_with, source, added, updated, step_sections, extras. The reader ignores a field it does not
// know, so fields are only ever added: none is renamed, removed or given a new meaning.
import { aisleFor, cap, FOOD_OCCASIONS, groupByAisle, occasionLabel, shopSectionsForRecipe } from '../../docs/lib.js';
import { METHOD_META, PROTEIN_META } from './schema.mjs';

// The reader refuses anything longer, so longer text is cut at a word and ends in "…".
// `label` is every short label (difficulty, course, category, protein, cuisine, heat, and
// each of methods and occasions); `goes` is one entry of goes_with, `source` its name.
export const LIMITS = {
  dishes: 500, title: 80, about: 300, tags: 6, tag: 24, buy: 60, words: 80, amount: 40, steps: 40, step: 600,
  description: 1500, label: 24, methods: 4, occasions: 8, sections: 12, lines: 40, heading: 60, line: 160,
  tips: 12, tip: 400, goes_with: 8, goes: 160, source: 80, url: 300, note: 600,
  extras: 12, extra: 1000,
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

// `hasFile(path)` says whether a picture exists beside the published file.
export function auraFeed(recipes, hasFile) {
  const dishes = recipes.filter((r) => r.kind !== 'drink').slice(0, LIMITS.dishes).map((r) => {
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
    };
  });
  return { version: 1, dishes };
}
