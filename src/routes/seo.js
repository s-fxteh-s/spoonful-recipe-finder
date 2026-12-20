// Files for search engines: robots.txt and sitemap.xml
const express = require('express');
const api = require('../mealdb');
const { cache } = require('../db');
const { getSiteUrl, catchErrors } = require('../middleware');

const router = express.Router();

// The search, login and register pages are not blocked here. They have a "noindex" tag,
// and Google can only see that tag if it is allowed to open the page.
router.get('/robots.txt', (req, res) => {
  const lines = [
    'User-agent: *',
    'Allow: /',
    'Disallow: /cookbook',
    'Disallow: /shopping',
    'Disallow: /api/',
    'Disallow: /random',
    `Sitemap: ${getSiteUrl(req)}/sitemap.xml`,
  ];
  res.type('text/plain').send(lines.join('\n') + '\n');
});

router.get('/sitemap.xml', catchErrors(async (req, res) => {
  const categories = await api.categories();
  const areas = await api.areas();

  const pages = ['/', '/about'];
  for (const category of categories) {
    pages.push(`/category/${category.slug}`);
  }
  for (const area of areas) {
    pages.push(`/cuisine/${api.slugify(area)}`);
  }
  // Recipes that somebody has already opened on the site
  for (const row of cache.recipes()) {
    const data = JSON.parse(row.payload);
    if (data.meals) {
      const meal = data.meals[0];
      pages.push(`/recipe/${meal.idMeal}/${api.slugify(meal.strMeal)}`);
    }
  }

  // The paths only contain a-z, 0-9, - and /, so they do not need escaping in XML
  const siteUrl = getSiteUrl(req);
  let xml = '<?xml version="1.0" encoding="UTF-8"?>\n';
  xml += '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n';
  for (const page of pages) {
    xml += `  <url><loc>${siteUrl}${page}</loc></url>\n`;
  }
  xml += '</urlset>\n';

  res.type('application/xml').send(xml);
}));

module.exports = router;
