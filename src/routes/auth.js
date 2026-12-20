'use strict';
const express = require('express');
const bcrypt = require('bcryptjs');
const rateLimit = require('express-rate-limit');
const { users } = require('../db');
const { setFlash, safeReturn } = require('../middleware');

const router = express.Router();
const BCRYPT_ROUNDS = 12; // cost factor 12 = 2^12 key-expansion rounds (~250 ms per hash)
// Real hash of a random value, used when the account does not exist so that
// login takes the same time either way (prevents user enumeration by timing).
const DUMMY_HASH = bcrypt.hashSync(require('node:crypto').randomBytes(16).toString('hex'), BCRYPT_ROUNDS);

// Brute-force protection: max 10 login/registration attempts per IP per 15 minutes
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: 'draft-7', legacyHeaders: false,
  skipSuccessfulRequests: true,
  handler: (req, res) => res.status(429).render('auth', {
    mode: req.path.includes('register') ? 'register' : 'login', values: req.body, noindex: true,
    title: 'Too many attempts – Spoonful',
    errors: ['Too many attempts. Please wait 15 minutes and try again.'],
  }),
});

function validateRegistration({ username = '', email = '', password = '', confirm = '' }) {
  const errors = [];
  if (!/^[A-Za-z0-9_]{3,30}$/.test(username)) errors.push('Username must be 3–30 characters: letters, numbers or underscores.');
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) errors.push('Please enter a valid email address.');
  if (password.length < 8 || password.length > 72) errors.push('Password must be between 8 and 72 characters.');
  else if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) errors.push('Password must contain at least one letter and one number.');
  if (password !== confirm) errors.push('Passwords do not match.');
  return errors;
}

/**
 * "Sign up to save" links pass ?next=/recipe/... so new users return to the recipe
 * they wanted. Only recipe paths are accepted, which rules out open redirects.
 */
const RECIPE_PATH = /^\/recipe\/\d{1,8}\/[a-z0-9-]*$/;
const isRecipePath = (url) => typeof url === 'string' && RECIPE_PATH.test(url);

const renderAuth = (res, mode, extra = {}) => res.render('auth', {
  mode, values: {}, errors: [], noindex: true, returnsToRecipe: isRecipePath(res.req.session.returnTo),
  title: mode === 'login' ? 'Log in – Spoonful' : 'Create an account – Spoonful',
  description: mode === 'login' ? 'Log in to your Spoonful cookbook.' : 'Create a free Spoonful account to save recipes.',
  ...extra,
});

/** Regenerate the session ID on login to prevent session fixation. */
function startSession(req, userId, cb) {
  const returnTo = req.session.returnTo;
  req.session.regenerate((err) => {
    if (err) return cb(err);
    req.session.userId = userId;
    req.session.loginAt = Date.now();
    cb(null, safeReturn(returnTo, '/cookbook'));
  });
}

const showAuth = (mode) => (req, res) => {
  const next = isRecipePath(req.query.next) ? req.query.next : null;
  if (req.user) return res.redirect(next || '/cookbook');
  if (next) req.session.returnTo = next;
  renderAuth(res, mode);
};
router.get('/register', showAuth('register'));
router.get('/login', showAuth('login'));

router.post('/register', authLimiter, async (req, res, next) => {
  try {
    const values = { username: String(req.body.username || '').trim(), email: String(req.body.email || '').trim().toLowerCase() };
    const errors = validateRegistration({ ...req.body, ...values });
    if (!errors.length) {
      const taken = users.exists(values.username, values.email);
      if (taken) errors.push('That username or email is already registered.');
    }
    if (errors.length) return renderAuth(res.status(422), 'register', { values, errors });

    const hash = await bcrypt.hash(req.body.password, BCRYPT_ROUNDS);
    const id = users.create(values.username, values.email, hash);
    startSession(req, Number(id), (err, dest) => {
      if (err) return next(err);
      setFlash(req, 'success', `Welcome to Spoonful, ${values.username}! Start saving recipes to your cookbook.`);
      res.redirect(dest);
    });
  } catch (err) { next(err); }
});

router.post('/login', authLimiter, async (req, res, next) => {
  try {
    const login = String(req.body.login || '').trim();
    const user = login ? users.findByLogin(login) : null;
    // Always run bcrypt so response time does not reveal whether the account exists
    const ok = await bcrypt.compare(String(req.body.password || ''), user?.password_hash || DUMMY_HASH);
    if (!user || !ok) {
      return renderAuth(res.status(401), 'login', { values: { login }, errors: ['Incorrect username/email or password.'] });
    }
    startSession(req, user.id, (err, dest) => {
      if (err) return next(err);
      setFlash(req, 'success', `Welcome back, ${user.username}!`);
      res.redirect(dest);
    });
  } catch (err) { next(err); }
});

router.post('/logout', (req, res, next) => {
  req.session.destroy((err) => {
    if (err) return next(err);
    res.clearCookie('spoonful.sid');
    res.redirect('/');
  });
});

module.exports = router;
