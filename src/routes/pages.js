'use strict';
const express = require('express');
const api = require('../mealdb');
const { favourites, history, shopping } = require('../db');
const { quoteOfTheDay } = require('../quotes');

const router = express.Router();
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const favIds = (req) => (req.user ? favourites.ids(req.user.id) : new Set());

router.get('/', wrap(async (req, res) => {
  const [categories, areas] = await Promise.all([api.categories(), api.areas()]);
  let featured = null;
  try { featured = await api.random(); } catch { /* homepage still works without it */ }
  res.render('home', {
    title: 'Spoonful – Find recipes from around the world',
    description: 'Search thousands of recipes by name, ingredient, category or cuisine. Save favourites, rate them and keep cooking notes in your personal cookbook.',
    canonical: '/',
    categories, areas, featured, quote: quoteOfTheDay(),
    popular: favourites.popular(6),
    recent: req.user ? history.recent(req.user.id) : [],
    favIds: favIds(req),
  });
}));

router.get('/search', wrap(async (req, res) => {
  const q = String(req.query.q || '').trim().slice(0, 60);
  const by = ['name', 'ingredient'].includes(req.query.by) ? req.query.by : 'name';
  let results = [];
  if (q) {
    results = by === 'ingredient' ? await api.byIngredient(q) : await api.search(q);
    if (req.user) history.add(req.user.id, q);
  }
  res.render('list', {
    title: q ? `Recipes for “${q}” – Spoonful` : 'Search recipes – Spoonful',
    description: q ? `${results.length} recipes matching ${q}.` : 'Search recipes by name or ingredient.',
    canonical: null,
    noindex: true, // search result pages should not be indexed (thin / duplicate content)
    heading: q ? `${results.length} result${results.length === 1 ? '' : 's'} for “${q}”` : 'Search recipes',
    intro: q && by === 'ingredient' ? `Recipes that use ${q}.` : null,
    results, q, by, favIds: favIds(req),
    crumbs: [{ href: '/', label: 'Home' }, { label: 'Search' }],
  });
}));

router.get('/category/:slug', wrap(async (req, res, next) => {
  const cats = await api.categories();
  const cat = cats.find((c) => c.slug === req.params.slug);
  if (!cat) return next();
  const results = await api.byCategory(cat.name);
  res.render('list', {
    title: `${cat.name} recipes – Spoonful`,
    description: `Browse ${results.length} ${cat.name.toLowerCase()} recipes. ${cat.description}`.slice(0, 160),
    canonical: `/category/${cat.slug}`,
    heading: `${cat.name} recipes`, intro: cat.description,
    results, favIds: favIds(req),
    crumbs: [{ href: '/', label: 'Home' }, { label: cat.name }],
  });
}));

router.get('/cuisine/:slug', wrap(async (req, res, next) => {
  const areas = await api.areas();
  const area = areas.find((a) => api.slugify(a) === req.params.slug);
  if (!area) return next();
  const results = await api.byArea(area);
  res.render('list', {
    title: `${area} recipes – Spoonful`,
    description: `Discover ${results.length} traditional and modern ${area} recipes with step-by-step instructions.`,
    canonical: `/cuisine/${api.slugify(area)}`,
    heading: `${area} cuisine`, intro: `${results.length} ${area} dishes to try.`,
    results, favIds: favIds(req),
    crumbs: [{ href: '/', label: 'Home' }, { label: `${area} cuisine` }],
  });
}));

router.get('/random', wrap(async (req, res) => {
  const meal = await api.random();
  res.redirect(`/recipe/${meal.id}/${meal.slug}`);
}));

// JSON endpoint used by the homepage "Another one" button to swap the featured recipe in place
router.get('/api/random', wrap(async (req, res) => {
  const m = await api.random();
  res.set('Cache-Control', 'no-store').json({
    id: m.id, name: m.name, slug: m.slug, thumb: m.thumb,
    meta: [m.area, m.category].filter(Boolean).join(' · ') + ` · ${m.ingredients.length} ingredients`,
  });
}));

router.get('/recipe/:id/:slug?', wrap(async (req, res, next) => {
  const meal = await api.lookup(req.params.id);
  if (!meal) return next();
  // One canonical URL per recipe: redirect wrong/missing slugs (301 = permanent)
  if (req.params.slug !== meal.slug) return res.redirect(301, `/recipe/${meal.id}/${meal.slug}`);
  const fav = req.user ? favourites.get(req.user.id, meal.id) : null;
  let related = [];
  if (meal.category) {
    try { related = (await api.byCategory(meal.category)).filter((m) => m.id !== meal.id).slice(0, 4); } catch { /* optional */ }
  }
  const description = `How to make ${meal.name}${meal.area ? `, a ${meal.area} ${(meal.category || 'dish').toLowerCase()}` : ''}. ${meal.ingredients.length} ingredients, ${meal.steps.length} steps.`;
  // schema.org Recipe structured data -> eligible for Google recipe rich results
  const jsonLd = {
    '@context': 'https://schema.org', '@type': 'Recipe',
    name: meal.name, image: meal.thumb ? [meal.thumb] : undefined, description,
    recipeCategory: meal.category || undefined, recipeCuisine: meal.area || undefined,
    keywords: meal.tags.join(', ') || undefined,
    recipeIngredient: meal.ingredients.map((i) => `${i.measure} ${i.name}`.trim()),
    recipeInstructions: meal.steps.map((text, n) => ({ '@type': 'HowToStep', position: n + 1, text })),
    video: meal.youtube ? { '@type': 'VideoObject', name: meal.name, contentUrl: meal.youtube, thumbnailUrl: meal.thumb, description } : undefined,
    author: { '@type': 'Organization', name: 'TheMealDB' },
  };
  res.render('recipe', {
    title: `${meal.name} recipe – Spoonful`,
    description, jsonLd,
    canonical: `/recipe/${meal.id}/${meal.slug}`,
    ogImage: meal.thumb, ogType: 'article',
    meal, fav, related, favIds: favIds(req),
    onList: req.user ? shopping.hasRecipe(req.user.id, meal.id) : false,
    crumbs: [{ href: '/', label: 'Home' },
      ...(meal.category ? [{ href: `/category/${api.slugify(meal.category)}`, label: meal.category }] : []),
      { label: meal.name }],
  });
}));

router.get('/about', (req, res) => res.render('about', {
  title: 'About Spoonful', description: 'What Spoonful is, how it works and where the recipe data comes from.',
  canonical: '/about', crumbs: [{ href: '/', label: 'Home' }, { label: 'About' }],
}));

module.exports = router;
