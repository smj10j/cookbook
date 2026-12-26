// PURE: food recipes -> docs/aura.json, a small plain-text feed for a private home
// screen that reads the recipes. What to buy, how much and which aisle all come from
// the site's own shopping list (docs/lib.js), so there is no second classifier here.
import { aisleFor, cap, FOOD_OCCASIONS, groupByAisle, occasionLabel, shopSectionsForRecipe } from '../../docs/lib.js';
import { PROTEIN_META } from './schema.mjs';

// The reader refuses anything longer, so longer text is cut at a word and ends in "…".
export const LIMITS = { dishes: 500, title: 80, about: 300, tags: 6, tag: 24, buy: 60, words: 80, amount: 40, steps: 40, step: 600 };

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
// list. Pantry items ("probably have, double-check") stay on.
function toBuy(recipe) {
  const rows = shopSectionsForRecipe(recipe, recipe.serves).flatMap((s) => s.items)
    .filter((it) => it.cat !== 'core' && !it.optional)
    .map((it, id) => ({ id, qty: it.hi ?? it.qty, rest: it.rest, cat: it.cat }));
  return groupByAisle(rows).aisles.flatMap(({ items }) => items).slice(0, LIMITS.buy).map((it) => {
    const { words, amount } = splitLine(it.line);
    const aisle = AISLE_NAMES[aisleFor(it.display)];
    return { words: fit(words, LIMITS.words), ...(amount && { amount: fit(amount, LIMITS.amount) }), ...(aisle && { aisle }) };
  });
}

// The words the site filters food by: Course, Dish, Protein, Cuisine, Occasion.
function tagsFor(r) {
  const words = [cap(r.category), cap(r.course), PROTEIN_META[r.protein]?.label, r.cuisine,
    ...FOOD_OCCASIONS.filter((t) => r.tags.includes(t)).map(occasionLabel)];
  return [...new Set(words.filter(Boolean).map((t) => fit(t, LIMITS.tag)))].slice(0, LIMITS.tags);
}

// `markOf(path)` is a short fingerprint of a picture beside the published file, or '' if there is none.
// It changes when the photo does, so the reader fetches a picture again only then.
export function auraFeed(recipes, markOf) {
  const dishes = recipes.filter((r) => r.kind !== 'drink').slice(0, LIMITS.dishes).map((r) => {
    const about = fit(r.tagline, LIMITS.about);
    const mark = r.hero ? markOf(r.hero) : '';
    return {
      id: r.slug,
      title: fit(r.title, LIMITS.title),
      ...(about && { about }),
      ...(mark && { picture: r.hero, mark }),
      serves: r.serves,
      minutes: r.times.total,
      tags: tagsFor(r),
      buy: toBuy(r),
      steps: r.steps.flatMap((s) => s.items).slice(0, LIMITS.steps).map((s) => fit(s, LIMITS.step)),
    };
  });
  return { version: 1, dishes };
}
