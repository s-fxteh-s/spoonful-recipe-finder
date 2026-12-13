'use strict';
/**
 * Database layer. Uses Node's built-in SQLite driver (node:sqlite), so the
 * project has no native build step. All queries use prepared statements with
 * bound parameters, which prevents SQL injection.
 */
const path = require('node:path');
const fs = require('node:fs');
const { DatabaseSync } = require('node:sqlite');

const DB_FILE = process.env.DB_FILE || path.join(__dirname, '..', 'data', 'spoonful.db');
fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });

const db = new DatabaseSync(DB_FILE);
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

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
  create: (username, email, passwordHash) =>
    db.prepare('INSERT INTO users (username, email, password_hash) VALUES (?, ?, ?)')
      .run(username, email, passwordHash).lastInsertRowid,
  findByLogin: (login) =>
    db.prepare('SELECT * FROM users WHERE username = ? OR email = ?').get(login, login),
  findById: (id) =>
    db.prepare('SELECT id, username, email, created_at FROM users WHERE id = ?').get(id),
  exists: (username, email) =>
    db.prepare('SELECT username, email FROM users WHERE username = ? OR email = ?').get(username, email),
  remove: (id) => db.prepare('DELETE FROM users WHERE id = ?').run(id),
};

/* ---------- Favourites ---------- */
const favourites = {
  list: (userId, sort = 'recent') => {
    const order = {
      recent: 'created_at DESC',
      name: 'meal_name COLLATE NOCASE ASC',
      rating: 'rating IS NULL, rating DESC, created_at DESC',
    }[sort] || 'created_at DESC'; // whitelist - never interpolate user input
    return db.prepare(`SELECT * FROM favourites WHERE user_id = ? ORDER BY ${order}`).all(userId);
  },
  get: (userId, mealId) =>
    db.prepare('SELECT * FROM favourites WHERE user_id = ? AND meal_id = ?').get(userId, mealId),
  ids: (userId) =>
    new Set(db.prepare('SELECT meal_id FROM favourites WHERE user_id = ?').all(userId).map((r) => r.meal_id)),
  add: (userId, m) =>
    db.prepare(`INSERT OR IGNORE INTO favourites (user_id, meal_id, meal_name, meal_thumb, category, area)
                VALUES (?, ?, ?, ?, ?, ?)`)
      .run(userId, m.id, m.name, m.thumb || null, m.category || null, m.area || null),
  update: (userId, mealId, note, rating) =>
    db.prepare('UPDATE favourites SET note = ?, rating = ? WHERE user_id = ? AND meal_id = ?')
      .run(note, rating, userId, mealId),
  remove: (userId, mealId) =>
    db.prepare('DELETE FROM favourites WHERE user_id = ? AND meal_id = ?').run(userId, mealId),
  stats: (userId) =>
    db.prepare(`SELECT COUNT(*) AS total, ROUND(AVG(rating), 1) AS avgRating,
                       COUNT(DISTINCT area) AS cuisines
                FROM favourites WHERE user_id = ?`).get(userId),
  popular: (limit = 6) =>
    db.prepare(`SELECT meal_id, meal_name, meal_thumb, category, area, COUNT(*) AS saves
                FROM favourites GROUP BY meal_id ORDER BY saves DESC, MAX(created_at) DESC LIMIT ?`).all(limit),
};

/* ---------- Search history ---------- */
const history = {
  add: (userId, term) => db.prepare('INSERT INTO search_history (user_id, term) VALUES (?, ?)').run(userId, term),
  recent: (userId, limit = 6) =>
    db.prepare(`SELECT term, MAX(created_at) AS last FROM search_history WHERE user_id = ?
                GROUP BY term COLLATE NOCASE ORDER BY last DESC LIMIT ?`).all(userId, limit),
  clear: (userId) => db.prepare('DELETE FROM search_history WHERE user_id = ?').run(userId),
};

/* ---------- Shopping list ---------- */
const shopping = {
  /** Adds every ingredient of a recipe in one transaction (all or nothing). */
  addRecipe: (userId, meal) => {
    const ins = db.prepare(`INSERT OR IGNORE INTO shopping_items (user_id, meal_id, meal_name, ingredient, measure)
                            VALUES (?, ?, ?, ?, ?)`);
    db.exec('BEGIN');
    try {
      let added = 0;
      for (const i of meal.ingredients) added += Number(ins.run(userId, meal.id, meal.name, i.name, i.measure).changes);
      db.exec('COMMIT');
      return added;
    } catch (e) { db.exec('ROLLBACK'); throw e; }
  },
  list: (userId) =>
    db.prepare(`SELECT * FROM shopping_items WHERE user_id = ? ORDER BY created_at, meal_name, id`).all(userId),
  // Every write includes user_id, so a user can never change another user's items (prevents IDOR)
  toggle: (userId, itemId) =>
    db.prepare('UPDATE shopping_items SET checked = 1 - checked WHERE id = ? AND user_id = ? RETURNING checked').get(itemId, userId),
  removeRecipe: (userId, mealId) => db.prepare('DELETE FROM shopping_items WHERE user_id = ? AND meal_id = ?').run(userId, mealId),
  clearChecked: (userId) => db.prepare('DELETE FROM shopping_items WHERE user_id = ? AND checked = 1').run(userId),
  clear: (userId) => db.prepare('DELETE FROM shopping_items WHERE user_id = ?').run(userId),
  count: (userId) => db.prepare('SELECT COUNT(*) AS n FROM shopping_items WHERE user_id = ? AND checked = 0').get(userId).n,
  hasRecipe: (userId, mealId) => !!db.prepare('SELECT 1 FROM shopping_items WHERE user_id = ? AND meal_id = ? LIMIT 1').get(userId, mealId),
};

/* ---------- API response cache ---------- */
const cache = {
  get: (key, maxAgeMs) => {
    const row = db.prepare('SELECT payload, fetched_at FROM api_cache WHERE cache_key = ?').get(key);
    if (!row || Date.now() - row.fetched_at > maxAgeMs) return null;
    return JSON.parse(row.payload);
  },
  set: (key, value) =>
    db.prepare(`INSERT INTO api_cache (cache_key, payload, fetched_at) VALUES (?, ?, ?)
                ON CONFLICT(cache_key) DO UPDATE SET payload = excluded.payload, fetched_at = excluded.fetched_at`)
      .run(key, JSON.stringify(value), Date.now()),
  mealIds: () =>
    db.prepare(`SELECT substr(cache_key, 8) AS id, fetched_at FROM api_cache WHERE cache_key LIKE 'lookup:%'`).all(),
};

module.exports = { db, users, favourites, history, shopping, cache };
