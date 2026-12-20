// The shopping list
const express = require('express');
const api = require('../mealdb');
const { shopping } = require('../db');
const { requireAuth, setFlash, wantsJson, safeReturn, catchErrors } = require('../middleware');

const router = express.Router();
router.use('/shopping', requireAuth);

router.get('/shopping', (req, res) => {
  const items = shopping.list(req.user.id);

  // Put the items of each recipe together
  const groups = [];
  let done = 0;
  for (const item of items) {
    let group = groups.find((g) => g.mealId === item.meal_id);
    if (!group) {
      group = { mealId: item.meal_id, mealName: item.meal_name, items: [] };
      groups.push(group);
    }
    group.items.push(item);
    if (item.checked) done++;
  }

  res.render('shopping', {
    title: 'Shopping list – Spoonful',
    description: 'Your shopping list.',
    noindex: true,
    groups,
    total: items.length,
    done,
    crumbs: [{ href: '/', label: 'Home' }, { label: 'Shopping list' }],
  });
});

// Add all ingredients of one recipe
router.post('/shopping/recipe/:mealId', catchErrors(async (req, res, next) => {
  const recipe = await api.lookup(req.params.mealId);
  if (!recipe) return next();

  const added = shopping.addRecipe(req.user.id, recipe);

  if (wantsJson(req)) {
    return res.json({ added, count: shopping.count(req.user.id) });
  }
  if (added > 0) {
    setFlash(req, 'success', `Added ${added} ingredients from “${recipe.name}” to your shopping list.`);
  } else {
    setFlash(req, 'success', 'These ingredients are already on your list.');
  }
  res.redirect(safeReturn(req.body.returnTo, '/shopping'));
}));

router.post('/shopping/recipe/:mealId/delete', (req, res) => {
  shopping.removeRecipe(req.user.id, req.params.mealId);
  setFlash(req, 'info', 'Recipe removed from your shopping list.');
  res.redirect('/shopping');
});

// Tick or untick one item
router.post('/shopping/item/:id/toggle', (req, res) => {
  const itemId = parseInt(req.params.id, 10) || 0;
  const item = shopping.toggle(req.user.id, itemId);

  if (!wantsJson(req)) return res.redirect('/shopping');
  if (!item) return res.status(404).json({ error: 'Not found' });
  res.json({ checked: item.checked === 1, count: shopping.count(req.user.id) });
});

router.post('/shopping/clear-checked', (req, res) => {
  const removed = shopping.clearChecked(req.user.id);
  setFlash(req, 'info', removed === 1 ? 'Removed 1 ticked item.' : `Removed ${removed} ticked items.`);
  res.redirect('/shopping');
});

router.post('/shopping/clear', (req, res) => {
  shopping.clear(req.user.id);
  setFlash(req, 'info', 'Shopping list cleared.');
  res.redirect('/shopping');
});

module.exports = router;
