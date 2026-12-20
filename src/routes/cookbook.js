// The personal cookbook: saved recipes, ratings, notes and deleting the account
const express = require('express');
const bcrypt = require('bcryptjs');
const api = require('../mealdb');
const { favourites, history, users } = require('../db');
const { requireAuth, setFlash, wantsJson, safeReturn, catchErrors } = require('../middleware');

const router = express.Router();

// All of these addresses need an account
router.use(['/cookbook', '/history', '/account'], requireAuth);

router.get('/cookbook', (req, res) => {
  const sort = ['recent', 'name', 'rating'].includes(req.query.sort) ? req.query.sort : 'recent';

  res.render('cookbook', {
    title: 'My cookbook – Spoonful',
    description: 'Your saved recipes.',
    noindex: true,
    items: favourites.list(req.user.id, sort),
    stats: favourites.stats(req.user.id),
    recent: history.recent(req.user.id, 10),
    sort,
    crumbs: [{ href: '/', label: 'Home' }, { label: 'My cookbook' }],
  });
});

// Save a recipe. The browser only sends the id; the details come from the API,
// so nobody can save fake recipe data.
router.post('/cookbook/:id', catchErrors(async (req, res, next) => {
  const recipe = await api.lookup(req.params.id);
  if (!recipe) {
    if (wantsJson(req)) return res.status(404).json({ error: 'Recipe not found' });
    return next();
  }

  favourites.add(req.user.id, recipe);

  if (wantsJson(req)) return res.json({ saved: true });
  setFlash(req, 'success', `Saved “${recipe.name}” to your cookbook.`);
  res.redirect(safeReturn(req.body.returnTo, `/recipe/${recipe.id}/${recipe.slug}`));
}));

router.post('/cookbook/:id/delete', (req, res) => {
  favourites.remove(req.user.id, req.params.id);

  if (wantsJson(req)) return res.json({ saved: false });
  setFlash(req, 'info', 'Recipe removed from your cookbook.');
  res.redirect(safeReturn(req.body.returnTo, '/cookbook'));
});

router.post('/cookbook/:id/notes', (req, res) => {
  const note = String(req.body.note || '').trim().slice(0, 1000);

  let rating = Number(req.body.rating);
  if (![1, 2, 3, 4, 5].includes(rating)) {
    rating = null; // no rating given
  }

  const result = favourites.update(req.user.id, req.params.id, note, rating);
  if (result.changes > 0) {
    setFlash(req, 'success', 'Your notes were saved.');
  } else {
    setFlash(req, 'error', 'Save the recipe first.');
  }
  res.redirect(safeReturn(req.body.returnTo, '/cookbook'));
});

router.post('/history/clear', (req, res) => {
  history.clear(req.user.id);
  setFlash(req, 'info', 'Search history cleared.');
  res.redirect('/cookbook');
});

// Deleting the account needs the password again
router.post('/account/delete', catchErrors(async (req, res, next) => {
  const user = users.findByLogin(req.user.username); // req.user does not contain the hash
  const passwordIsCorrect = await bcrypt.compare(String(req.body.password || ''), user.password_hash);

  if (!passwordIsCorrect) {
    setFlash(req, 'error', 'Password incorrect – account not deleted.');
    return res.redirect('/cookbook#account');
  }

  users.remove(user.id);
  req.session.destroy((err) => {
    if (err) return next(err);
    res.clearCookie('spoonful.sid');
    res.redirect('/?deleted=1');
  });
}));

module.exports = router;
