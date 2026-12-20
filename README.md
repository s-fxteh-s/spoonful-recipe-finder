# Spoonful – Recipe Finder

**Live demo:** https://spoonful-recipe-finder.onrender.com (free tier – first load can take ~30 s)

Web application for the UFCE4W-30-2 *Web Development and User Experience* coursework.

**Stack:** Node.js 22 · Express 4 · EJS (server-side rendering) · SQLite (`node:sqlite`) · TheMealDB REST API

## Run it

```
npm install
npm start
```

Open http://localhost:3000. The SQLite database is created automatically in `data/spoonful.db`.

For production set `NODE_ENV=production`, `SESSION_SECRET` and `SITE_URL` (see `.env.example`).

## Tests

```
npm test
```

15 integration tests (Node's built-in test runner) covering SEO output, CSRF, validation,
bcrypt hashing, login/sessions, access control, favourites, XSS escaping, the shopping list
(including an IDOR attempt) and cascade deletion. Requires internet access for TheMealDB.

```
npm run test:browser
```

Opens the site in Google Chrome and checks registration, saving, rating, the shopping list and
that no page scrolls sideways on phone, tablet and desktop. It needs Chrome installed.

## Deploy (Render.com)

The repo contains `render.yaml`. On render.com choose **New → Blueprint**, select this
repository and click **Apply**. `SESSION_SECRET` is generated automatically.

## Structure

```
server.js              app setup: security headers, sessions, routes, error handling
src/db.js              SQLite schema + data-access functions (prepared statements)
src/sessionStore.js    express-session store persisted in SQLite
src/mealdb.js          back-end client for TheMealDB (timeout, caching, normalisation)
src/middleware.js      current user, flash messages, CSRF protection, auth guard
src/routes/            pages, auth, cookbook (favourites), shopping, seo (robots.txt, sitemap.xml)
test/                  integration tests
scripts/               browser test (Puppeteer)
views/                 EJS templates (partials for head/footer/cards/search)
public/                CSS (mobile-first), progressive-enhancement JS, images
```
