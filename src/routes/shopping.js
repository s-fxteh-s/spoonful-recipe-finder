'use strict';
const express = require('express');
const api = require('../mealdb');
const { shopping } = require('../db');
const { requireAuth, setFlash, safeReturn } = require('../middleware');

const router = express.Router();
router.use('/shopping', requireAuth);
const wantsJson = (req) => req.accepts(['html', 'json']) === 'json';

router.get('/shopping', (req, res) => {
  const items = shopping.list(req.user.id);
  // Group by recipe for display
  const groups = [];
  for (const it of items) {
    let g = groups.find((x) => x.mealId === it.meal_id);
    if (!g) groups.push(g = { mealId: it.meal_id, mealName: it.meal_name, items: [] });
    g.items.push(it);
  }
  res.render('shopping', {
    title: 'Shopping list – Spoonful', description: 'Your shopping list.', noindex: true,
    groups, total: items.length, done: items.filter((i) => i.checked).length,
    crumbs: [{ href: '/', label: 'Home' }, { label: 'Shopping list' }],
  });
});

// Add all ingredients of a recipe. Ingredients come from the API on the server, not from the client.
router.post('/shopping/recipe/:mealId', async (req, res, next) => {
  try {
    const meal = await api.lookup(req.params.mealId);
    if (!meal) return next();
    const added = shopping.addRecipe(req.user.id, meal);
    if (wantsJson(req)) return res.json({ added, count: shopping.count(req.user.id) });
    setFlash(req, 'success', added ? `Added ${added} ingredients from “${meal.name}” to your shopping list.` : 'These ingredients are already on your list.');
    res.redirect(safeReturn(req.body.returnTo, '/shopping'));
  } catch (err) { next(err); }
});

router.post('/shopping/recipe/:mealId/delete', (req, res) => {
  shopping.removeRecipe(req.user.id, String(req.params.mealId));
  setFlash(req, 'info', 'Recipe removed from your shopping list.');
  res.redirect('/shopping');
});

router.post('/shopping/item/:id/toggle', (req, res) => {
  const row = shopping.toggle(req.user.id, Number.parseInt(req.params.id, 10) || 0);
  if (wantsJson(req)) return row ? res.json({ checked: !!row.checked, count: shopping.count(req.user.id) }) : res.status(404).json({ error: 'Not found' });
  res.redirect('/shopping');
});

router.post('/shopping/clear-checked', (req, res) => {
  const { changes } = shopping.clearChecked(req.user.id);
  setFlash(req, 'info', `Removed ${changes} ticked item${changes === 1 ? '' : 's'}.`);
  res.redirect('/shopping');
});

router.post('/shopping/clear', (req, res) => {
  shopping.clear(req.user.id);
  setFlash(req, 'info', 'Shopping list cleared.');
  res.redirect('/shopping');
});

module.exports = router;
