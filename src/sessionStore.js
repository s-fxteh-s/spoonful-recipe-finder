// Saves sessions in the "sessions" table, so users stay logged in if the server restarts.
// express-session calls these methods itself: get, set, destroy and touch.
// Each one reports back with callback(error, result).
const session = require('express-session');
const { db } = require('./db');

const FIFTEEN_MINUTES = 15 * 60 * 1000;

function getExpiry(sessionData) {
  return new Date(sessionData.cookie.expires).getTime();
}

class SQLiteStore extends session.Store {
  constructor() {
    super();
    const timer = setInterval(() => this.deleteExpired(), FIFTEEN_MINUTES);
    timer.unref(); // the timer should not keep the program running by itself
  }

  // Load a session
  get(sid, callback) {
    try {
      const row = db.prepare('SELECT sess FROM sessions WHERE sid = ? AND expires > ?').get(sid, Date.now());
      callback(null, row ? JSON.parse(row.sess) : null);
    } catch (err) {
      callback(err);
    }
  }

  // Save a session
  set(sid, sessionData, callback) {
    try {
      const query = db.prepare('INSERT OR REPLACE INTO sessions (sid, sess, expires) VALUES (?, ?, ?)');
      query.run(sid, JSON.stringify(sessionData), getExpiry(sessionData));
      callback(null);
    } catch (err) {
      callback(err);
    }
  }

  // Delete a session (used at logout)
  destroy(sid, callback) {
    try {
      db.prepare('DELETE FROM sessions WHERE sid = ?').run(sid);
      callback(null);
    } catch (err) {
      callback(err);
    }
  }

  // The user is still active, so move the expiry date forward
  touch(sid, sessionData, callback) {
    try {
      db.prepare('UPDATE sessions SET expires = ? WHERE sid = ?').run(getExpiry(sessionData), sid);
      callback(null);
    } catch (err) {
      callback(err);
    }
  }

  deleteExpired() {
    db.prepare('DELETE FROM sessions WHERE expires <= ?').run(Date.now());
  }
}

module.exports = SQLiteStore;
