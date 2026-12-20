// Database file: creates the tables and contains every SQL query in the project.
// All queries use "?" placeholders (prepared statements) to prevent SQL injection.
const path = require('node:path');
const fs = require('node:fs');
const { DatabaseSync } = require('node:sqlite');

// The tests set DB_FILE so that they do not touch the real database
const DB_FILE = process.env.DB_FILE || path.join(__dirname, '..', 'data', 'spoonful.db');
fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });

const db = new DatabaseSync(DB_FILE);
db.exec('PRAGMA journal_mode = WAL');  // pages can be read while something is being saved
db.exec('PRAGMA foreign_keys = ON');   // SQLite ignores foreign keys unless this is on

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  username      TEXT NOT NULL UNIQUE COLLATE NOCASE,
  email         TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS favourites (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  meal_id     TEXT NOT NULL,
  meal_name   TEXT NOT NULL,
  meal_thumb  TEXT,
  category    TEXT,
  area        TEXT,
  note        TEXT NOT NULL DEFAULT '',
  rating      INTEGER CHECK (rating BETWEEN 1 AND 5),
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (user_id, meal_id)
);
CREATE INDEX IF NOT EXISTS idx_fav_user ON favourites(user_id);

CREATE TABLE IF NOT EXISTS search_history (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  term       TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_search_user ON search_history(user_id, created_at);

CREATE TABLE IF NOT EXISTS shopping_items (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  meal_id     TEXT NOT NULL,
  meal_name   TEXT NOT NULL,
  ingredient  TEXT NOT NULL,
  measure     TEXT NOT NULL DEFAULT '',
  checked     INTEGER NOT NULL DEFAULT 0 CHECK (checked IN (0, 1)),
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (user_id, meal_id, ingredient)
);
CREATE INDEX IF NOT EXISTS idx_shop_user ON shopping_items(user_id, meal_id);

CREATE TABLE IF NOT EXISTS api_cache (
  cache_key  TEXT PRIMARY KEY,
  payload    TEXT NOT NULL,
  fetched_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  sid     TEXT PRIMARY KEY,
  sess    TEXT NOT NULL,
  expires INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires);
`);

/* ---------- Users ---------- */
const users = {
  create(username, email, passwordHash) {
    const query = db.prepare('INSERT INTO users (username, email, password_hash) VALUES (?, ?, ?)');
    const result = query.run(username, email, passwordHash);
    return result.lastInsertRowid;
  },

  // Users can log in with their username or their email
  findByLogin(login) {
    return db.prepare('SELECT * FROM users WHERE username = ? OR email = ?').get(login, login);
  },

  // The password hash is left out because pages never need it
  findById(id) {
    return db.prepare('SELECT id, username, email, created_at FROM users WHERE id = ?').get(id);
  },

  exists(username, email) {
    return db.prepare('SELECT id FROM users WHERE username = ? OR email = ?').get(username, email);
  },

  // ON DELETE CASCADE also deletes the user's favourites, searches and shopping items
  remove(id) {
    db.prepare('DELETE FROM users WHERE id = ?').run(id);
  },
};

/* ---------- Favourites (the cookbook) ---------- */
const favourites = {
  list(userId, sort) {
    // ORDER BY cannot use a "?" placeholder, so only these fixed options are allowed
    let order = 'created_at DESC';
    if (sort === 'name') order = 'meal_name COLLATE NOCASE ASC';
    if (sort === 'rating') order = 'rating IS NULL, rating DESC, created_at DESC';

    return db.prepare(`SELECT * FROM favourites WHERE user_id = ? ORDER BY ${order}`).all(userId);
  },

  get(userId, mealId) {
    return db.prepare('SELECT * FROM favourites WHERE user_id = ? AND meal_id = ?').get(userId, mealId);
  },

  // Returns a Set of saved recipe ids, used to fill in the hearts on the recipe cards
  ids(userId) {
    const rows = db.prepare('SELECT meal_id FROM favourites WHERE user_id = ?').all(userId);
    const ids = new Set();
    for (const row of rows) {
      ids.add(row.meal_id);
    }
    return ids;
  },

  // OR IGNORE: saving the same recipe twice does nothing (see UNIQUE in the table)
  add(userId, meal) {
    const query = db.prepare(`
      INSERT OR IGNORE INTO favourites (user_id, meal_id, meal_name, meal_thumb, category, area)
      VALUES (?, ?, ?, ?, ?, ?)`);
    query.run(userId, meal.id, meal.name, meal.thumb, meal.category, meal.area);
  },

  update(userId, mealId, note, rating) {
    const query = db.prepare('UPDATE favourites SET note = ?, rating = ? WHERE user_id = ? AND meal_id = ?');
    return query.run(note, rating, userId, mealId);
  },

  remove(userId, mealId) {
    db.prepare('DELETE FROM favourites WHERE user_id = ? AND meal_id = ?').run(userId, mealId);
  },

  // Numbers shown at the top of the cookbook page
  stats(userId) {
    const query = db.prepare(`
      SELECT COUNT(*) AS total, ROUND(AVG(rating), 1) AS avgRating, COUNT(DISTINCT area) AS cuisines
      FROM favourites WHERE user_id = ?`);
    return query.get(userId);
  },

  // Recipes saved by the most users, shown on the home page
  popular(limit) {
    const query = db.prepare(`
      SELECT meal_id, meal_name, meal_thumb, category, area, COUNT(*) AS saves
      FROM favourites
      GROUP BY meal_id
      ORDER BY saves DESC, MAX(created_at) DESC
      LIMIT ?`);
    return query.all(limit);
  },
};

/* ---------- Search history ---------- */
const history = {
  add(userId, term) {
    db.prepare('INSERT INTO search_history (user_id, term) VALUES (?, ?)').run(userId, term);
  },

  // GROUP BY means a term that was searched many times is only shown once
  recent(userId, limit) {
    const query = db.prepare(`
      SELECT term, MAX(created_at) AS last
      FROM search_history
      WHERE user_id = ?
      GROUP BY term COLLATE NOCASE
      ORDER BY last DESC
      LIMIT ?`);
    return query.all(userId, limit);
  },

  clear(userId) {
    db.prepare('DELETE FROM search_history WHERE user_id = ?').run(userId);
  },
};

/* ---------- Shopping list ---------- */
// Every query checks user_id, so users can never change each other's items
const shopping = {
  // Adds all ingredients in one transaction: either all of them are saved or none
  addRecipe(userId, meal) {
    const query = db.prepare(`
      INSERT OR IGNORE INTO shopping_items (user_id, meal_id, meal_name, ingredient, measure)
      VALUES (?, ?, ?, ?, ?)`);
    let added = 0;

    db.exec('BEGIN');
    try {
      for (const item of meal.ingredients) {
        const result = query.run(userId, meal.id, meal.name, item.name, item.measure);
        added += result.changes; // 0 if the ingredient was already on the list
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
    return added;
  },

  list(userId) {
    return db.prepare('SELECT * FROM shopping_items WHERE user_id = ? ORDER BY created_at, meal_name, id').all(userId);
  },

  // 1 - checked turns 0 into 1 and 1 into 0. Returns undefined if the item is not this user's.
  toggle(userId, itemId) {
    const query = db.prepare('UPDATE shopping_items SET checked = 1 - checked WHERE id = ? AND user_id = ? RETURNING checked');
    return query.get(itemId, userId);
  },

  removeRecipe(userId, mealId) {
    db.prepare('DELETE FROM shopping_items WHERE user_id = ? AND meal_id = ?').run(userId, mealId);
  },

  clearChecked(userId) {
    const result = db.prepare('DELETE FROM shopping_items WHERE user_id = ? AND checked = 1').run(userId);
    return result.changes;
  },

  clear(userId) {
    db.prepare('DELETE FROM shopping_items WHERE user_id = ?').run(userId);
  },

  // Number of items still to buy, shown in the menu
  count(userId) {
    const row = db.prepare('SELECT COUNT(*) AS total FROM shopping_items WHERE user_id = ? AND checked = 0').get(userId);
    return row.total;
  },

  hasRecipe(userId, mealId) {
    const row = db.prepare('SELECT id FROM shopping_items WHERE user_id = ? AND meal_id = ? LIMIT 1').get(userId, mealId);
    return row !== undefined;
  },
};

/* ---------- Saved API responses ---------- */
const cache = {
  // Returns null if nothing is saved or if it is older than maxAge (milliseconds)
  get(key, maxAge) {
    const row = db.prepare('SELECT payload, fetched_at FROM api_cache WHERE cache_key = ?').get(key);
    if (!row) return null;

    const age = Date.now() - row.fetched_at;
    if (age > maxAge) return null;

    return JSON.parse(row.payload);
  },

  set(key, value) {
    const query = db.prepare('INSERT OR REPLACE INTO api_cache (cache_key, payload, fetched_at) VALUES (?, ?, ?)');
    query.run(key, JSON.stringify(value), Date.now());
  },

  // Every recipe saved in the cache (keys look like "lookup:52772"), used for the sitemap
  recipes() {
    return db.prepare("SELECT payload, fetched_at FROM api_cache WHERE cache_key LIKE 'lookup:%'").all();
  },
};

module.exports = { db, users, favourites, history, shopping, cache };
