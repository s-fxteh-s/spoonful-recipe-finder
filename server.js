// Spoonful - recipe finder
// Back-end: Express. Pages: EJS templates. Database: SQLite. Recipes: TheMealDB API.
const path = require('node:path');
const crypto = require('node:crypto');
const express = require('express');
const session = require('express-session');
const helmet = require('helmet');
const compression = require('compression');
const { rateLimit } = require('express-rate-limit');

const SQLiteStore = require('./src/sessionStore');
const { setLocals, checkCsrf } = require('./src/middleware');

const app = express();
const PORT = process.env.PORT || 3000;
const isProduction = process.env.NODE_ENV === 'production'; // true on Render

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.set('trust proxy', 1); // Render puts a proxy in front of the app

/* ---------- Security headers ---------- */
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"], // only scripts from our own site can run (protects against XSS)
      styleSrc: ["'self'"],
      imgSrc: ["'self'", 'data:', 'https://www.themealdb.com'],
      formAction: ["'self'"],
      frameAncestors: ["'none'"], // nobody can put our site inside an iframe
      upgradeInsecureRequests: isProduction ? [] : null,
    },
  },
  hsts: isProduction, // forces HTTPS, so it is only used on the live site
}));

/* ---------- Static files and forms ---------- */
app.use(compression()); // gzip makes pages smaller and faster
app.use(express.static(path.join(__dirname, 'public'), { maxAge: isProduction ? '1h' : 0 }));
app.use(express.urlencoded({ extended: false, limit: '20kb' })); // data from HTML forms
app.use(express.json({ limit: '20kb' }));                        // data from fetch() in app.js

// Each visitor can make 120 requests per minute
app.use(rateLimit({ windowMs: 60 * 1000, limit: 120 }));

/* ---------- Sessions ---------- */
if (isProduction && !process.env.SESSION_SECRET) {
  throw new Error('SESSION_SECRET must be set in production');
}

app.use(session({
  name: 'spoonful.sid',
  store: new SQLiteStore(),
  secret: process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex'),
  resave: false,
  saveUninitialized: false, // no cookie until something has to be remembered
  rolling: true,            // the 7 days start again on every visit
  cookie: {
    httpOnly: true,         // JavaScript cannot read the cookie
    sameSite: 'lax',        // not sent with forms posted from other websites
    secure: isProduction,   // only sent over HTTPS
    maxAge: 7 * 24 * 60 * 60 * 1000,
  },
}));

app.use(setLocals);
app.use(checkCsrf);

/* ---------- Routes ---------- */
app.use(require('./src/routes/seo'));
app.use(require('./src/routes/auth'));
app.use(require('./src/routes/pages'));
app.use(require('./src/routes/cookbook'));
app.use(require('./src/routes/shopping'));

// Render calls this address to check that the app is running
app.get('/healthz', (req, res) => {
  res.json({ ok: true });
});

/* ---------- Errors ---------- */
// If no route matched, the page does not exist
app.use((req, res) => {
  res.status(404).render('error', {
    title: 'Page not found – Spoonful',
    noindex: true,
    status: 404,
    message: 'We couldn’t find that page. It may have been moved, or the recipe no longer exists.',
  });
});

// Express knows this is the error handler because it has four parameters
app.use((err, req, res, next) => {
  const status = err.status || 500;
  let message = err.message;

  // Unexpected errors go to the server log. Visitors only see a general message.
  if (status >= 500) {
    console.error(err);
    if (!err.showToUser) {
      message = 'Something went wrong on our side. Please try again.';
    }
  }

  res.status(status);
  if (req.accepts(['html', 'json']) === 'json') {
    return res.json({ error: message });
  }
  res.render('error', { title: 'Error – Spoonful', noindex: true, status, message });
});

// Only start the server when this file is run directly (the tests start it themselves)
if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`Spoonful running on http://localhost:${PORT}`);
  });
}

module.exports = app;
