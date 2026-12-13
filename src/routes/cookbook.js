'use strict';
const express = require('express');
const bcrypt = require('bcryptjs');
const api = require('../mealdb');
const { favourites, history, users } = require('../db');
const { requireAuth, setFlash, safeReturn } = require('../middleware');

const router = express.Router();
// Guard only this router's own paths, so unknown URLs still fall through to the 404 page
router.use(['/cookbook', '/history', '/account'], requireAuth);

const wantsJson = (req) => req.accepts(['html', 'json']) === 'json';

router.get('/cookbook', (req, res) => {
  const sort = ['recent', 'name', 'rating'].includes(req.query.sort) ? req.query.sort : 'recent';
  res.render('cookbook', {
    title: 'My cookbook – Spoonful', description: 'Your saved recipes.', noindex: true,
    items: favourites.list(req.user.id, sort), stats: favourites.stats(req.user.id),
    recent: history.recent(req.user.id, 10), sort,
    crumbs: [{ href: '/', label: 'Home' }, { label: 'My cookbook' }],
  });
});

// Save a recipe. Details are re-fetched on the server, never trusted from the client.
router.post('/cookbook/:id', async (req, res, next) => {
  try {
    const meal = await api.lookup(req.params.id);
    if (!meal) return wantsJson(req) ? res.status(404).json({ error: 'Recipe not found' }) : next();
    favourites.add(req.user.id, meal);
    if (wantsJson(req)) return res.json({ saved: true });
    setFlash(req, 'success', `Saved “${meal.name}” to your cookbook.`);
    res.redirect(safeReturn(req.body.returnTo, `/recipe/${meal.id}/${meal.slug}`));
  } catch (err) { next(err); }
});

router.post('/cookbook/:id/delete', (req, res) => {
  favourites.remove(req.user.id, String(req.params.id));
  if (wantsJson(req)) return res.json({ saved: false });
  setFlash(req, 'info', 'Recipe removed from your cookbook.');
  res.redirect(safeReturn(req.body.returnTo, '/cookbook'));
});

router.post('/cookbook/:id/notes', (req, res) => {
  const note = String(req.body.note || '').trim().slice(0, 1000);
  const r = Number.parseInt(req.body.rating, 10);
  const rating = r >= 1 && r <= 5 ? r : null;
  const result = favourites.update(req.user.id, String(req.params.id), note, rating);
  if (wantsJson(req)) return res.json({ ok: result.changes > 0 });
  setFlash(req, result.changes ? 'success' : 'error', result.changes ? 'Your notes were saved.' : 'Save the recipe first.');
  res.redirect(safeReturn(req.body.returnTo, '/cookbook'));
});

router.post('/history/clear', (req, res) => {
  history.clear(req.user.id);
  setFlash(req, 'info', 'Search history cleared.');
  res.redirect('/cookbook');
});

// Account deletion (GDPR "right to erasure"): requires password confirmation
router.post('/account/delete', async (req, res, next) => {
  try {
    const full = users.findByLogin(req.user.username);
    if (!(await bcrypt.compare(String(req.body.password || ''), full.password_hash))) {
      setFlash(req, 'error', 'Password incorrect – account not deleted.');
      return res.redirect('/cookbook#account');
    }
    users.remove(req.user.id); // favourites + history removed via ON DELETE CASCADE
    req.session.destroy(() => { res.clearCookie('spoonful.sid'); res.redirect('/?deleted=1'); });
  } catch (err) { next(err); }
});

module.exports = router;
