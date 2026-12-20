'use strict';
/**
 * Server-side client for TheMealDB (https://www.themealdb.com/api.php).
 * The browser never calls the API directly: the back-end fetches, validates,
 * normalises and caches the data in SQLite, then renders HTML.
 */
const { cache } = require('./db');

const BASE = process.env.MEALDB_BASE || 'https://www.themealdb.com/api/json/v1/1';
const DAY = 24 * 60 * 60 * 1000;
const TIMEOUT_MS = 8000;

class ApiError extends Error {
  constructor(message, status = 502) { super(message); this.status = status; }
}

async function request(endpoint, params = {}, { cacheKey, maxAge = DAY } = {}) {
  if (cacheKey) {
    const hit = cache.get(cacheKey, maxAge);
    if (hit) return hit;
  }
  const url = new URL(`${BASE}/${endpoint}`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);

  let data;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS), headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    data = await res.json();
  } catch (err) {
    // Timeout, network failure, HTTP error or invalid JSON: use a stale cached copy if we have one
    const stale = cacheKey && cache.get(cacheKey, Infinity);
    if (stale) return stale;
    throw new ApiError('The recipe service is not responding right now. Please try again shortly.', 503);
  }
  if (cacheKey) cache.set(cacheKey, data);
  return data;
}

const slugify = (s = '') =>
  s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');

/** Convert TheMealDB's flat structure into a clean object. */
function normalise(m) {
  if (!m) return null;
  const ingredients = [];
  for (let i = 1; i <= 20; i++) {
    const name = (m[`strIngredient${i}`] || '').trim();
    if (name) ingredients.push({ name, measure: (m[`strMeasure${i}`] || '').trim() });
  }
  const steps = (m.strInstructions || '')
    .split(/\r?\n+/)
    .map((s) => s.replace(/^\s*(step\s*)?\d+[.):]?\s*/i, '').trim())
    .filter((s) => s.length > 2);
  return {
    id: m.idMeal,
    name: m.strMeal,
    slug: slugify(m.strMeal),
    category: m.strCategory || null,
    area: m.strArea || null,
    thumb: m.strMealThumb || null,
    tags: (m.strTags || '').split(',').map((t) => t.trim()).filter(Boolean),
    youtube: m.strYoutube || null,
    source: m.strSource || null,
    ingredients,
    steps,
  };
}

const summary = (m) => ({ id: m.idMeal, name: m.strMeal, slug: slugify(m.strMeal), thumb: m.strMealThumb,
  category: m.strCategory || null, area: m.strArea || null });

module.exports = {
  ApiError,
  slugify,
  async search(term) {
    const data = await request('search.php', { s: term }, { cacheKey: `search:${term.toLowerCase()}`, maxAge: DAY });
    return (data.meals || []).map(summary);
  },
  async lookup(id) {
    if (!/^\d{1,8}$/.test(String(id))) return null;
    const data = await request('lookup.php', { i: id }, { cacheKey: `lookup:${id}`, maxAge: 7 * DAY });
    return normalise(data.meals?.[0]);
  },
  async random() {
    const data = await request('random.php');
    return normalise(data.meals?.[0]);
  },
  async categories() {
    const data = await request('categories.php', {}, { cacheKey: 'categories', maxAge: 7 * DAY });
    return (data.categories || []).map((c) => ({
      name: c.strCategory, slug: slugify(c.strCategory), thumb: c.strCategoryThumb,
      description: (c.strCategoryDescription || '').split(/(?<=\.)\s/)[0],
    }));
  },
  async areas() {
    const data = await request('list.php', { a: 'list' }, { cacheKey: 'areas', maxAge: 7 * DAY });
    return (data.meals || []).map((a) => a.strArea).filter((a) => a && a !== 'Unknown');
  },
  async byCategory(name) {
    const data = await request('filter.php', { c: name }, { cacheKey: `cat:${name.toLowerCase()}`, maxAge: DAY });
    return (data.meals || []).map((m) => ({ ...summary(m), category: name }));
  },
  async byArea(name) {
    const data = await request('filter.php', { a: name }, { cacheKey: `area:${name.toLowerCase()}`, maxAge: DAY });
    return (data.meals || []).map((m) => ({ ...summary(m), area: name }));
  },
  async byIngredient(name) {
    const key = name.toLowerCase().replace(/\s+/g, '_');
    const data = await request('filter.php', { i: key }, { cacheKey: `ing:${key}`, maxAge: DAY });
    return (data.meals || []).map(summary);
  },
};
