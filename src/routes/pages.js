// Public pages: home, search, category, cuisine, recipe and about
const express = require('express');
const api = require('../mealdb');
const { favourites, history, shopping } = require('../db');
const { quoteOfTheDay } = require('../quotes');
const { catchErrors } = require('../middleware');

const router = express.Router();
const HOME = { href: '/', label: 'Home' }; // first link of the breadcrumbs

// Ids of the user's saved recipes (empty for visitors without an account)
function getSavedIds(req) {
  return req.user ? favourites.ids(req.user.id) : new Set();
}

/* ---------- Home ---------- */
router.get('/', catchErrors(async (req, res) => {
  const categories = await api.categories();
  const areas = await api.areas();

  let featured = null;
  try {
    featured = await api.random();
  } catch (err) {
    // The home page still works without the featured recipe
  }

  res.render('home', {
    title: 'Spoonful – Find recipes from around the world',
    description: 'Search hundreds of recipes by name, ingredient, category or cuisine. Save favourites, rate them and keep cooking notes in your personal cookbook.',
    canonical: '/',
    categories,
    areas,
    featured,
    quote: quoteOfTheDay(),
    popular: favourites.popular(6),
    recent: req.user ? history.recent(req.user.id, 6) : [],
    favIds: getSavedIds(req),
  });
}));

/* ---------- Search ---------- */
router.get('/search', catchErrors(async (req, res) => {
  const term = String(req.query.q || '').trim().slice(0, 60);
  const searchBy = req.query.by === 'ingredient' ? 'ingredient' : 'name';

  let results = [];
  let title = 'Search recipes – Spoonful';
  let description = 'Search recipes by name or ingredient.';
  let heading = 'Search recipes';
  let intro = null;

  if (term) {
    if (searchBy === 'ingredient') {
      results = await api.byIngredient(term);
      intro = `Recipes that use ${term}.`;
    } else {
      results = await api.search(term);
    }
    if (req.user) history.add(req.user.id, term);

    const word = results.length === 1 ? 'result' : 'results';
    title = `Recipes for “${term}” – Spoonful`;
    description = `${results.length} recipes matching ${term}.`;
    heading = `${results.length} ${word} for “${term}”`;
  }

  res.render('list', {
    title,
    description,
    canonical: null,
    noindex: true, // search results should not appear in Google
    heading,
    intro,
    results,
    q: term,
    by: searchBy,
    favIds: getSavedIds(req),
    crumbs: [HOME, { label: 'Search' }],
  });
}));

/* ---------- Category and cuisine ---------- */
router.get('/category/:slug', catchErrors(async (req, res, next) => {
  const categories = await api.categories();
  const category = categories.find((c) => c.slug === req.params.slug);
  if (!category) return next(); // goes on to the 404 page

  const results = await api.byCategory(category.name);
  const description = `Browse ${results.length} ${category.name.toLowerCase()} recipes. ${category.description}`;

  res.render('list', {
    title: `${category.name} recipes – Spoonful`,
    description: description.slice(0, 160), // Google shows about 160 characters
    canonical: `/category/${category.slug}`,
    heading: `${category.name} recipes`,
    intro: category.description,
    results,
    favIds: getSavedIds(req),
    crumbs: [HOME, { label: category.name }],
  });
}));

router.get('/cuisine/:slug', catchErrors(async (req, res, next) => {
  const areas = await api.areas();
  const area = areas.find((name) => api.slugify(name) === req.params.slug);
  if (!area) return next();

  const results = await api.byArea(area);

  res.render('list', {
    title: `${area} recipes – Spoonful`,
    description: `Discover ${results.length} traditional and modern ${area} recipes with step-by-step instructions.`,
    canonical: `/cuisine/${req.params.slug}`,
    heading: `${area} cuisine`,
    intro: `${results.length} ${area} dishes to try.`,
    results,
    favIds: getSavedIds(req),
    crumbs: [HOME, { label: `${area} cuisine` }],
  });
}));

/* ---------- Random recipe ---------- */
// The "Surprise me" link
router.get('/random', catchErrors(async (req, res) => {
  const recipe = await api.random();
  res.redirect(`/recipe/${recipe.id}/${recipe.slug}`);
}));

// The "Another one" button: app.js uses this data to change the recipe without a page reload
router.get('/api/random', catchErrors(async (req, res) => {
  const recipe = await api.random();

  const details = [];
  if (recipe.area) details.push(recipe.area);
  if (recipe.category) details.push(recipe.category);
  details.push(`${recipe.ingredients.length} ingredients`);

  res.set('Cache-Control', 'no-store'); // the browser must ask for a new recipe every time
  res.json({
    id: recipe.id,
    name: recipe.name,
    slug: recipe.slug,
    thumb: recipe.thumb,
    meta: details.join(' · '),
  });
}));

/* ---------- Recipe ---------- */
// Up to four other recipes from the same category
async function getRelated(recipe) {
  if (!recipe.category) return [];
  try {
    const sameCategory = await api.byCategory(recipe.category);
    return sameCategory.filter((other) => other.id !== recipe.id).slice(0, 4);
  } catch (err) {
    return []; // the page still works without them
  }
}

function describeRecipe(recipe) {
  let text = `How to make ${recipe.name}`;
  if (recipe.area) {
    const type = recipe.category ? recipe.category.toLowerCase() : 'dish';
    text += `, a ${recipe.area} ${type}`;
  }
  return `${text}. ${recipe.ingredients.length} ingredients, ${recipe.steps.length} steps.`;
}

// Structured data (schema.org) that helps Google understand the page is a recipe.
// Fields that are undefined are left out of the JSON.
function getStructuredData(recipe, description) {
  const data = {
    '@context': 'https://schema.org',
    '@type': 'Recipe',
    name: recipe.name,
    image: recipe.thumb ? [recipe.thumb] : undefined,
    description,
    recipeCategory: recipe.category || undefined,
    recipeCuisine: recipe.area || undefined,
    keywords: recipe.tags.join(', ') || undefined,
    recipeIngredient: recipe.ingredients.map((item) => `${item.measure} ${item.name}`.trim()),
    recipeInstructions: recipe.steps.map((step, index) => ({
      '@type': 'HowToStep',
      position: index + 1,
      text: step,
    })),
    author: { '@type': 'Organization', name: 'TheMealDB' },
  };

  if (recipe.youtube) {
    data.video = {
      '@type': 'VideoObject',
      name: recipe.name,
      contentUrl: recipe.youtube,
      thumbnailUrl: recipe.thumb,
      description,
    };
  }
  return data;
}

router.get('/recipe/:id/:slug?', catchErrors(async (req, res, next) => {
  const recipe = await api.lookup(req.params.id);
  if (!recipe) return next();

  // Every recipe has one correct address. Wrong or missing names are redirected to it.
  const correctPath = `/recipe/${recipe.id}/${recipe.slug}`;
  if (req.params.slug !== recipe.slug) {
    return res.redirect(301, correctPath);
  }

  let favourite = null;
  let onList = false;
  if (req.user) {
    favourite = favourites.get(req.user.id, recipe.id);
    onList = shopping.hasRecipe(req.user.id, recipe.id);
  }

  const crumbs = [HOME];
  if (recipe.category) {
    crumbs.push({ href: `/category/${api.slugify(recipe.category)}`, label: recipe.category });
  }
  crumbs.push({ label: recipe.name });

  const description = describeRecipe(recipe);

  res.render('recipe', {
    title: `${recipe.name} recipe – Spoonful`,
    description,
    canonical: correctPath,
    ogImage: recipe.thumb,
    ogType: 'article',
    jsonLd: getStructuredData(recipe, description),
    meal: recipe,
    fav: favourite,
    onList,
    related: await getRelated(recipe),
    favIds: getSavedIds(req),
    crumbs,
  });
}));

/* ---------- About ---------- */
router.get('/about', (req, res) => {
  res.render('about', {
    title: 'About Spoonful',
    description: 'What Spoonful is, how it works and where the recipe data comes from.',
    canonical: '/about',
    crumbs: [HOME, { label: 'About' }],
  });
});

module.exports = router;
