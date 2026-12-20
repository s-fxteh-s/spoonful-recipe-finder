// Functions that run before the routes, and small helpers the routes share
const crypto = require('node:crypto');
const { users, shopping } = require('./db');
const { lookOfTheDay, LOOK_COLOURS } = require('./quotes');

// The address of the site, needed for canonical links and the sitemap
function getSiteUrl(req) {
  return process.env.SITE_URL || process.env.RENDER_EXTERNAL_URL || `${req.protocol}://${req.get('host')}`;
}

// Everything in res.locals can be used by every EJS page
function setLocals(req, res, next) {
  res.locals.currentUser = null;

  if (req.session.userId) {
    const user = users.findById(req.session.userId);
    if (user) {
      req.user = user;
      res.locals.currentUser = user;
      res.locals.shoppingCount = shopping.count(user.id);
    } else {
      delete req.session.userId; // the account was deleted
    }
  }

  // A flash message is shown once and then removed
  res.locals.flash = req.session.flash || null;
  delete req.session.flash;

  res.locals.path = req.path;
  res.locals.siteUrl = getSiteUrl(req);
  res.locals.look = lookOfTheDay();
  res.locals.themeColour = LOOK_COLOURS[res.locals.look];

  // Forms call csrfToken(). The token is only created when a page really has a form,
  // so people who are just reading do not get a cookie.
  res.locals.csrfToken = () => {
    if (!req.session.csrfToken) {
      req.session.csrfToken = crypto.randomBytes(32).toString('hex');
    }
    return req.session.csrfToken;
  };

  next();
}

// Every form (POST request) must contain the secret token from the user's session.
// GET and HEAD only read pages and change nothing, so they do not need it.
// Another website cannot know the token, so it cannot send forms as our user.
function checkCsrf(req, res, next) {
  if (req.method === 'GET' || req.method === 'HEAD') return next();

  const formToken = (req.body && req.body._csrf) || req.get('x-csrf-token') || '';
  const sent = Buffer.from(String(formToken));
  const expected = Buffer.from(req.session.csrfToken || '');

  // timingSafeEqual always takes the same time, so the token cannot be guessed bit by bit.
  // It needs two values of the same length, so the length is checked first.
  const isValid = expected.length > 0
    && sent.length === expected.length
    && crypto.timingSafeEqual(sent, expected);

  if (isValid) return next();

  const error = new Error('Your form expired or was tampered with. Please reload the page and try again.');
  error.status = 403;
  next(error);
}

// Protects pages that need an account
function requireAuth(req, res, next) {
  if (req.user) return next();

  if (wantsJson(req)) {
    return res.status(401).json({ error: 'Please log in first.' });
  }
  if (req.method === 'GET') {
    req.session.returnTo = req.originalUrl; // come back to this page after logging in
  }
  setFlash(req, 'info', 'Please log in to use your cookbook.');
  res.redirect('/login');
}

// Saves a message to show on the next page. type is success, info or error.
function setFlash(req, type, message) {
  req.session.flash = { type, message };
}

// true if the request came from fetch() in app.js, false for a normal page or form
function wantsJson(req) {
  return req.accepts(['html', 'json']) === 'json';
}

// Only allows redirects to pages on our own site. "//evil.com" would leave the site.
function safeReturn(url, fallback) {
  const isOwnPage = typeof url === 'string'
    && url.startsWith('/')
    && !url.startsWith('//')
    && !url.startsWith('/\\');
  return isOwnPage ? url : fallback;
}

// Express 4 does not catch errors in async functions, so this sends them to the error page
function catchErrors(routeFunction) {
  return (req, res, next) => {
    routeFunction(req, res, next).catch(next);
  };
}

module.exports = { getSiteUrl, setLocals, checkCsrf, requireAuth, setFlash, wantsJson, safeReturn, catchErrors };
