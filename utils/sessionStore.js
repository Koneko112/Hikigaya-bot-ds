/**
 * File-backed session store for express-session.
 *
 * Why: default MemoryStore loses sessions on restart (Render deploys) and is
 * not suitable for production. This store persists sessions in data/sessions.json,
 * so logins survive restarts and are flushed/synced like other JSON stores.
 */
const session = require('express-session');
const { createStore } = require('./jsonStore');
const { dataPath } = require('../config/paths');

const DEFAULT_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days
const CLEANUP_EVERY_MS = 15 * 60 * 1000;

function toMs(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

class JsonSessionStore extends session.Store {
  constructor(options = {}) {
    super(options);
    const file = options.file || dataPath('sessions.json');
    this.store = createStore(file, { sessions: {} }, { debounceMs: 1000 });
    this.defaultTtlMs = toMs(options.ttlMs, DEFAULT_TTL_MS);

    this._cleanupTimer = setInterval(() => {
      try { this.cleanup(); } catch (e) { console.error('[sessionStore] cleanup error:', e.message); }
    }, CLEANUP_EVERY_MS);
    if (typeof this._cleanupTimer.unref === 'function') this._cleanupTimer.unref();
  }

  _db() {
    const data = this.store.get();
    if (!data.sessions || typeof data.sessions !== 'object' || Array.isArray(data.sessions)) {
      data.sessions = {};
    }
    return data;
  }

  _expiry(sess) {
    const expires = sess && sess.cookie && sess.cookie.expires;
    if (expires) {
      const t = new Date(expires).getTime();
      if (Number.isFinite(t)) return t;
    }
    const cookie = (sess && sess.cookie) || {};
    const maxAge = typeof cookie.originalMaxAge === 'number'
      ? cookie.originalMaxAge
      : (typeof cookie.maxAge === 'number' ? cookie.maxAge : this.defaultTtlMs);
    return Date.now() + toMs(maxAge, this.defaultTtlMs);
  }

  _isExpired(entry, now = Date.now()) {
    if (!entry || typeof entry !== 'object') return true;
    const exp = Number(entry.expiresAt);
    return !Number.isFinite(exp) || exp <= now;
  }

  get(sid, cb = () => {}) {
    try {
      const db = this._db();
      const entry = db.sessions[sid];
      if (!entry) return cb(null, null);
      if (this._isExpired(entry)) {
        delete db.sessions[sid];
        this.store.markDirty();
        return cb(null, null);
      }
      return cb(null, entry.sess || null);
    } catch (err) {
      return cb(err);
    }
  }

  set(sid, sess, cb = () => {}) {
    try {
      const db = this._db();
      db.sessions[sid] = {
        sess,
        expiresAt: this._expiry(sess),
        updatedAt: Date.now(),
      };
      this.store.markDirty();
      return cb(null);
    } catch (err) {
      return cb(err);
    }
  }

  touch(sid, sess, cb = () => {}) {
    try {
      const db = this._db();
      const entry = db.sessions[sid];
      if (!entry) {
        // If touch happens before set is visible, create a minimal entry.
        db.sessions[sid] = { sess, expiresAt: this._expiry(sess), updatedAt: Date.now() };
      } else {
        entry.sess = sess;
        entry.expiresAt = this._expiry(sess);
        entry.updatedAt = Date.now();
      }
      this.store.markDirty();
      return cb(null);
    } catch (err) {
      return cb(err);
    }
  }

  destroy(sid, cb = () => {}) {
    try {
      const db = this._db();
      if (db.sessions[sid]) {
        delete db.sessions[sid];
        this.store.markDirty();
      }
      return cb(null);
    } catch (err) {
      return cb(err);
    }
  }

  clear(cb = () => {}) {
    try {
      const db = this._db();
      db.sessions = {};
      this.store.markDirty();
      return cb(null);
    } catch (err) {
      return cb(err);
    }
  }

  length(cb = () => {}) {
    try {
      this.cleanup(false);
      const db = this._db();
      return cb(null, Object.keys(db.sessions).length);
    } catch (err) {
      return cb(err);
    }
  }

  all(cb = () => {}) {
    try {
      this.cleanup(false);
      const db = this._db();
      const out = [];
      for (const [sid, entry] of Object.entries(db.sessions)) {
        if (!this._isExpired(entry)) out.push(Object.assign({ sid }, entry.sess || {}));
      }
      return cb(null, out);
    } catch (err) {
      return cb(err);
    }
  }

  cleanup(markDirty = true) {
    const db = this._db();
    const now = Date.now();
    let removed = 0;
    for (const [sid, entry] of Object.entries(db.sessions)) {
      if (this._isExpired(entry, now)) {
        delete db.sessions[sid];
        removed += 1;
      }
    }
    if (removed > 0 && markDirty) this.store.markDirty();
    return removed;
  }

  close() {
    if (this._cleanupTimer) {
      clearInterval(this._cleanupTimer);
      this._cleanupTimer = null;
    }
  }
}

module.exports = JsonSessionStore;
