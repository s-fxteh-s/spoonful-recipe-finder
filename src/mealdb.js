// Gets recipes from TheMealDB (https://www.themealdb.com/api.php).
// Only the server calls the API. The browser never contacts it for data.
const { cache } = require('./db');

const API_URL = 'https://www.themealdb.com/api/json/v1/1';
const ONE_DAY = 24 * 60 * 60 * 1000;
const ONE_WEEK = 7 * ONE_DAY;
const TIMEOUT = 8000; // stop waiting after 8 seconds

// Sends a request to the API, for example callApi('search.php?s=cake').
// If a cacheKey is given, the answer is saved and reused until it is older than maxAge.
async function callApi(path, cacheKey, maxAge) {
  if (cacheKey) {
    const saved = cache.get(cacheKey, maxAge);
    if (saved) return saved;
  }

  try {
    const response = await fetch(`${API_URL}/${path}`, { signal: AbortSignal.timeout(TIMEOUT) });
    if (!response.ok) {
      throw new Error(`The API returned status ${response.status}`);
    }
    const data = await response.json();
    if (cacheKey) cache.set(cacheKey, data);
    return data;
  } catch (err) {
    // The API is down or too slow: an old saved copy is better than an error page
    if (cacheKey) {
      const oldCopy = cache.get(cacheKey, Infinity);
      if (oldCopy) return oldCopy;
    }
    const error = new Error('The recipe service is not responding right now. Please try again shortly.');
    error.status = 503;
    error.showToUser = true; // the error page may show this message
    throw error;
  }
}

// Makes a name safe to use in a URL: "Crème Brûlée" becomes "creme-brulee"
function slugify(text) {
  return text
    .toLowerCase()
    .normalize('NFKD')                 // splits é into e + accent
    .replace(/[\u0300-\u036f]/g, '')   // removes the accents
    .replace(/[^a-z0-9]+/g, '-')       // everything else becomes a dash
    .replace(/^-|-$/g, '');            // no dash at the start or end
}

// The API stores ingredients in 20 separate fields (strIngredient1 to strIngredient20)
function getIngredients(apiMeal) {
  const ingredients = [];
  for (let i = 1; i <= 20; i++) {
    const name = (apiMeal['strIngredient' + i] || '').trim();
    const measure = (apiMeal['strMeasure' + i] || '').trim();
    if (name) {
      ingredients.push({ name, measure });
    }
  }
  return ingredients;
}

// The API gives the instructions as one long text, so split it into steps
function getSteps(apiMeal) {
  const steps = [];
  const lines = (apiMeal.strInstructions || '').split(/\r?\n/);
  for (const line of lines) {
    // Remove numbers such as "1." or "STEP 1" because the page adds its own numbers
    const step = line.replace(/^\s*(step\s*)?\d+[.):]?\s*/i, '').trim();
    if (step.length > 2) {
      steps.push(step);
    }
  }
  return steps;
}

function getTags(apiMeal) {
  if (!apiMeal.strTags) return [];
  return apiMeal.strTags.split(',').map((tag) => tag.trim()).filter((tag) => tag !== '');
}

// Short version of a recipe, used on the recipe cards
function toCard(apiMeal) {
  return {
    id: apiMeal.idMeal,
    name: apiMeal.strMeal,
    slug: slugify(apiMeal.strMeal),
    thumb: apiMeal.strMealThumb || null,
    category: apiMeal.strCategory || null,
    area: apiMeal.strArea || null,
  };
}

// Full version of a recipe, used on the recipe page
function toRecipe(apiMeal) {
  const recipe = toCard(apiMeal);
  recipe.tags = getTags(apiMeal);
  recipe.youtube = apiMeal.strYoutube || null;
  recipe.source = apiMeal.strSource || null;
  recipe.ingredients = getIngredients(apiMeal);
  recipe.steps = getSteps(apiMeal);
  return recipe;
}

// The API returns null instead of an empty list when nothing is found
function toCards(data) {
  const meals = data.meals || [];
  return meals.map(toCard);
}

async function search(term) {
  const data = await callApi(`search.php?s=${encodeURIComponent(term)}`, `search:${term.toLowerCase()}`, ONE_DAY);
  return toCards(data);
}

async function byIngredient(name) {
  const ingredient = name.toLowerCase().replace(/\s+/g, '_'); // the API wants chicken_breast
  const data = await callApi(`filter.php?i=${encodeURIComponent(ingredient)}`, `ing:${ingredient}`, ONE_DAY);
  return toCards(data);
}

async function byCategory(category) {
  const data = await callApi(`filter.php?c=${encodeURIComponent(category)}`, `cat:${category.toLowerCase()}`, ONE_DAY);
  const cards = toCards(data);
  for (const card of cards) card.category = category; // this API call leaves the category out
  return cards;
}

async function byArea(area) {
  const data = await callApi(`filter.php?a=${encodeURIComponent(area)}`, `area:${area.toLowerCase()}`, ONE_DAY);
  const cards = toCards(data);
  for (const card of cards) card.area = area;
  return cards;
}

// Returns one full recipe, or null if it does not exist
async function lookup(id) {
  const isNumber = /^\d{1,8}$/.test(id);
  if (!isNumber) return null;

  const data = await callApi(`lookup.php?i=${id}`, `lookup:${id}`, ONE_WEEK);
  if (!data.meals) return null;
  return toRecipe(data.meals[0]);
}

// Not cached, because it should be a different recipe every time
async function random() {
  const data = await callApi('random.php');
  return toRecipe(data.meals[0]);
}

function firstSentence(text) {
  const sentences = text.split(/(?<=\.)\s/); // split at every space that follows a full stop
  return sentences[0];
}

async function categories() {
  const data = await callApi('categories.php', 'categories', ONE_WEEK);
  return data.categories.map((category) => ({
    name: category.strCategory,
    slug: slugify(category.strCategory),
    thumb: category.strCategoryThumb,
    description: firstSentence(category.strCategoryDescription),
  }));
}

async function areas() {
  const data = await callApi('list.php?a=list', 'areas', ONE_WEEK);
  const names = data.meals.map((meal) => meal.strArea);
  return names.filter((name) => name && name !== 'Unknown');
}

module.exports = { slugify, search, byIngredient, byCategory, byArea, lookup, random, categories, areas };
