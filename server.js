'use strict';
/**
 * Spoonful – recipe discovery web application
 * Express (back-end) + EJS server-side rendering (front-end) + SQLite (database)
 * + TheMealDB (external REST API, called only from the back-end).
 */
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const express = require('express');
const session = require('express-session');
const helmet = require('helmet');
const compression = require('compression');
const rateLimit = require('express-rate-limit');

const SQLiteStore = require('./src/sessionStore');
const { locals, csrfProtection } = require('./src/middleware');

const app = express();
const PROD = process.env.NODE_ENV === 'production';
const PORT = Number(process.env.PORT) || 3000;

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.set('trust proxy', 1); // correct protocol / IP when deployed behind a reverse proxy
app.disable('x-powered-by');

// Static files are cached for 7 days, so their URLs carry a short hash of the content:
// when a file changes, its URL changes and browsers fetch the new version at once.
const assetHashes = new Map();
app.locals.asset = (url) => {
  if (!PROD || !assetHashes.has(url)) {
    const file = fs.readFileSync(path.join(__dirname, 'public', url));
    assetHashes.set(url, crypto.createHash('sha256').update(file).digest('hex').slice(0, 10));
  }
  return `${url}?v=${assetHashes.get(url)}`;
};

/* ---------- Security headers (CSP, HSTS, X-Frame-Options, etc.) ---------- */
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      imgSrc: ["'self'", 'data:', 'https://www.themealdb.com'],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'"],
      formAction: ["'self'"],
      frameAncestors: ["'none'"],
      upgradeInsecureRequests: PROD ? [] : null,
    },
  },
  hsts: PROD,
}));
app.use(compression());
app.use(express.static(path.join(__dirname, 'public'), { maxAge: PROD ? '7d' : 0 }));
app.use(express.urlencoded({ extended: false, limit: '20kb' }));
app.use(express.json({ limit: '20kb' }));

// General rate limit to soften scraping / abuse of the external API through us
app.use(rateLimit({ windowMs: 60 * 1000, limit: 120, standardHeaders: 'draft-7', legacyHeaders: false }));

/* ---------- Session management ---------- */
if (PROD && !process.env.SESSION_SECRET) throw new Error('SESSION_SECRET must be set in production');
app.use(session({
  name: 'spoonful.sid',
  store: new SQLiteStore(),
  secret: process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex'),
  resave: false,
  saveUninitialized: false, // no cookie until there is something to remember (GDPR-friendly)
  rolling: true,            // sliding expiration: active users stay logged in
  cookie: {
    httpOnly: true,         // not readable by JavaScript -> mitigates XSS session theft
    sameSite: 'lax',        // not sent on cross-site POSTs -> mitigates CSRF
    secure: PROD,           // HTTPS only in production
    maxAge: 7 * 24 * 60 * 60 * 1000,
  },
}));

app.use(locals);
app.use(csrfProtection);

/* ---------- Routes ---------- */
app.use(require('./src/routes/seo'));
app.use(require('./src/routes/auth'));
app.use(require('./src/routes/pages'));
app.use(require('./src/routes/cookbook'));
app.use(require('./src/routes/shopping'));

app.get('/healthz', (req, res) => res.json({ ok: true })); // health check for the hosting platform

/* ---------- Errors ---------- */
app.use((req, res) => res.status(404).render('error', {
  title: 'Page not found – Spoonful', noindex: true, status: 404,
  message: 'We couldn’t find that page. It may have been moved, or the recipe no longer exists.',
}));

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  const status = err.status || 500;
  if (status >= 500) console.error(err);
  const message = status < 500 || err.name === 'ApiError' || err.constructor?.name === 'ApiError'
    ? err.message : 'Something went wrong on our side. Please try again.'; // never leak stack traces
  if (req.accepts(['html', 'json']) === 'json') return res.status(status).json({ error: message });
  res.status(status).render('error', { title: 'Error – Spoonful', noindex: true, status, message });
});

if (require.main === module) {
  app.listen(PORT, () => console.log(`Spoonful running on http://localhost:${PORT}`));
}
module.exports = app;
