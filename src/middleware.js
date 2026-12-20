'use strict';
const crypto = require('node:crypto');
const { users, shopping } = require('./db');
const { lookOfTheDay, LOOK_COLOURS } = require('./quotes');

/** Makes the current user, flash messages and helpers available to every view. */
function locals(req, res, next) {
  res.locals.currentUser = null;
  if (req.session.userId) {
    const user = users.findById(req.session.userId);
    if (user) { req.user = user; res.locals.currentUser = user; res.locals.shoppingCount = shopping.count(user.id); }
    else delete req.session.userId; // account no longer exists
  }
  res.locals.flash = req.session.flash || null;
  delete req.session.flash;
  res.locals.path = req.path;
  res.locals.look = lookOfTheDay(); // today's accent colour, used on every page
  res.locals.themeColour = LOOK_COLOURS[res.locals.look];
  res.locals.siteUrl = process.env.SITE_URL || process.env.RENDER_EXTERNAL_URL || `${req.protocol}://${req.get('host')}`;
  // CSRF token is created lazily, so anonymous visitors who never see a form
  // (e.g. search-engine crawlers) are not given a session.
  res.locals.csrfToken = () => {
    if (!req.session.csrfToken) req.session.csrfToken = crypto.randomBytes(32).toString('hex');
    return req.session.csrfToken;
  };
  next();
}

/** Synchroniser-token CSRF protection for every state-changing request. */
function csrfProtection(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const sent = req.body?._csrf || req.get('x-csrf-token') || '';
  const expected = req.session.csrfToken || '';
  const ok = sent.length === expected.length && expected.length > 0 &&
    crypto.timingSafeEqual(Buffer.from(sent), Buffer.from(expected));
  if (ok) return next();
  const err = new Error('Your form expired or was tampered with. Please reload the page and try again.');
  err.status = 403;
  next(err);
}

function requireAuth(req, res, next) {
  if (req.user) return next();
  if (req.method === 'GET') req.session.returnTo = req.originalUrl;
  if (req.accepts(['html', 'json']) === 'json') return res.status(401).json({ error: 'Please log in first.' });
  setFlash(req, 'info', 'Please log in to use your cookbook.');
  res.redirect('/login');
}

function setFlash(req, type, message) { req.session.flash = { type, message }; }

/** Only allow redirects back to local paths (prevents open-redirect attacks). */
function safeReturn(url, fallback = '/') {
  return typeof url === 'string' && url.startsWith('/') && !url.startsWith('//') && !url.startsWith('/\\') ? url : fallback;
}

module.exports = { locals, csrfProtection, requireAuth, setFlash, safeReturn };
