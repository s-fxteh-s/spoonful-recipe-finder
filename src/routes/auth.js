// Register, log in and log out
const crypto = require('node:crypto');
const express = require('express');
const bcrypt = require('bcryptjs');
const { rateLimit } = require('express-rate-limit');
const { users } = require('../db');
const { setFlash, safeReturn, catchErrors } = require('../middleware');

const router = express.Router();

// Cost 12 means 2^12 = 4096 rounds, which makes guessing passwords very slow
const BCRYPT_ROUNDS = 12;

// Used when somebody logs in with a username that does not exist. Without it the answer
// would come back faster, and an attacker could find out which accounts exist.
const DUMMY_HASH = bcrypt.hashSync(crypto.randomBytes(16).toString('hex'), BCRYPT_ROUNDS);

// The "Sign up free to save" button sends the recipe page as ?next=/recipe/...
// Only recipe addresses are accepted, so the link cannot send people to another website.
function isRecipePath(url) {
  return typeof url === 'string' && /^\/recipe\/\d{1,8}\/[a-z0-9-]*$/.test(url);
}

// mode is "login" or "register": both pages use the same template
function showForm(req, res, mode, errors = [], values = {}) {
  const isLogin = mode === 'login';
  res.render('auth', {
    mode,
    errors,
    values, // what the user typed, so they do not have to type it again
    noindex: true,
    title: isLogin ? 'Log in – Spoonful' : 'Create an account – Spoonful',
    description: isLogin ? 'Log in to your Spoonful cookbook.' : 'Create a free Spoonful account to save recipes.',
    returnsToRecipe: isRecipePath(req.session.returnTo),
  });
}

// Only 10 failed attempts every 15 minutes, to stop password guessing
const limitAttempts = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  skipSuccessfulRequests: true,
  handler(req, res) {
    const mode = req.path === '/register' ? 'register' : 'login';
    res.status(429);
    showForm(req, res, mode, ['Too many attempts. Please wait 15 minutes and try again.']);
  },
});

function validateRegistration(username, email, password, confirm) {
  const errors = [];

  if (!/^[A-Za-z0-9_]{3,30}$/.test(username)) {
    errors.push('Username must be 3–30 characters: letters, numbers or underscores.');
  }
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    errors.push('Please enter a valid email address.');
  }
  // bcrypt ignores everything after 72 bytes, so longer passwords are not allowed
  if (password.length < 8 || password.length > 72) {
    errors.push('Password must be between 8 and 72 characters.');
  } else if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
    errors.push('Password must contain at least one letter and one number.');
  }
  if (password !== confirm) {
    errors.push('Passwords do not match.');
  }
  return errors;
}

// Logs the user in and sends them to the page they came from
function logIn(req, res, next, userId, message) {
  const page = safeReturn(req.session.returnTo, '/cookbook');

  // A new session id at login stops session fixation attacks
  req.session.regenerate((err) => {
    if (err) return next(err);
    req.session.userId = userId;
    setFlash(req, 'success', message);
    res.redirect(page);
  });
}

/* ---------- Pages ---------- */
function openForm(req, res, mode) {
  const recipePage = isRecipePath(req.query.next) ? req.query.next : null;

  if (req.user) {
    return res.redirect(recipePage || '/cookbook'); // already logged in
  }
  if (recipePage) {
    req.session.returnTo = recipePage;
  }
  showForm(req, res, mode);
}

router.get('/register', (req, res) => openForm(req, res, 'register'));
router.get('/login', (req, res) => openForm(req, res, 'login'));

/* ---------- Register ---------- */
router.post('/register', limitAttempts, catchErrors(async (req, res, next) => {
  const username = String(req.body.username || '').trim();
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  const confirm = String(req.body.confirm || '');

  const errors = validateRegistration(username, email, password, confirm);
  if (errors.length === 0 && users.exists(username, email)) {
    errors.push('That username or email is already registered.');
  }
  if (errors.length > 0) {
    res.status(422);
    return showForm(req, res, 'register', errors, { username, email });
  }

  // Only the hash is saved, never the password
  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
  const userId = users.create(username, email, passwordHash);
  logIn(req, res, next, userId, `Welcome to Spoonful, ${username}! Start saving recipes to your cookbook.`);
}));

/* ---------- Log in ---------- */
router.post('/login', limitAttempts, catchErrors(async (req, res, next) => {
  const login = String(req.body.login || '').trim();
  const password = String(req.body.password || '');

  const user = users.findByLogin(login);
  const hash = user ? user.password_hash : DUMMY_HASH;
  const passwordIsCorrect = await bcrypt.compare(password, hash);

  if (!user || !passwordIsCorrect) {
    // The message does not say which one was wrong
    res.status(401);
    return showForm(req, res, 'login', ['Incorrect username/email or password.'], { login });
  }
  logIn(req, res, next, user.id, `Welcome back, ${user.username}!`);
}));

/* ---------- Log out ---------- */
router.post('/logout', (req, res, next) => {
  req.session.destroy((err) => {
    if (err) return next(err);
    res.clearCookie('spoonful.sid');
    res.redirect('/');
  });
});

module.exports = router;
