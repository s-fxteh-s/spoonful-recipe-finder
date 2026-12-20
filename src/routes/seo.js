'use strict';
const express = require('express');
const api = require('../mealdb');
const { cache } = require('../db');

const router = express.Router();
const base = (req) => process.env.SITE_URL || process.env.RENDER_EXTERNAL_URL || `${req.protocol}://${req.get('host')}`;
const esc = (s) => String(s).replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[c]));

// Search, login and register pages are NOT blocked here: they send a "noindex" meta tag,
// and a crawler can only see that tag if it is allowed to fetch the page.
router.get('/robots.txt', (req, res) => {
  res.type('text/plain').send([
    'User-agent: *', 'Allow: /',
    'Disallow: /cookbook', 'Disallow: /shopping', 'Disallow: /api/', 'Disallow: /random',
    `Sitemap: ${base(req)}/sitemap.xml`, '',
  ].join('\n'));
});

router.get('/sitemap.xml', async (req, res, next) => {
  try {
    const b = base(req);
    const [cats, areas] = await Promise.all([api.categories(), api.areas()]);
    const urls = [
      { loc: '/', priority: '1.0', changefreq: 'daily' },
      { loc: '/about', priority: '0.3', changefreq: 'yearly' },
      ...cats.map((c) => ({ loc: `/category/${c.slug}`, priority: '0.8', changefreq: 'weekly' })),
      ...areas.map((a) => ({ loc: `/cuisine/${api.slugify(a)}`, priority: '0.7', changefreq: 'weekly' })),
    ];
    // Every recipe the site has served (and therefore cached) is included
    for (const { id, fetched_at } of cache.mealIds()) {
      const meal = cache.get(`lookup:${id}`, Infinity)?.meals?.[0];
      if (meal) urls.push({ loc: `/recipe/${id}/${api.slugify(meal.strMeal)}`, priority: '0.6', lastmod: new Date(fetched_at).toISOString().slice(0, 10) });
    }
    const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${
      urls.map((u) => `  <url><loc>${esc(b + u.loc)}</loc>${u.lastmod ? `<lastmod>${u.lastmod}</lastmod>` : ''}${u.changefreq ? `<changefreq>${u.changefreq}</changefreq>` : ''}<priority>${u.priority}</priority></url>`).join('\n')
    }\n</urlset>\n`;
    res.type('application/xml').send(xml);
  } catch (err) { next(err); }
});

module.exports = router;
