'use strict';
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { db, nowIso } = require('./db');

const SCRYPT = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const TTL_DAYS = 7;
const MIN_PW = 8;
const MAX_FAILED = 5;

function hashPassword(pw, salt) {
  const s = salt || crypto.randomBytes(16).toString('hex');
  return { salt: s, hash: crypto.scryptSync(pw, s, 64, SCRYPT).toString('hex') };
}
function checkPassword(pw, salt, hash) {
  const got = crypto.scryptSync(pw, salt, 64, SCRYPT);
  const want = Buffer.from(hash, 'hex');
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}
function newPassword() {
  // 12 chars, mixed, from base64url — no ambiguous separators
  return crypto.randomBytes(9).toString('base64url');
}
function sha256(s) { return crypto.createHash('sha256').update(s).digest('hex'); }

function usernameOk(u) { return /^[a-zA-Z0-9._-]{3,32}$/.test(u); }

async function createAccount({ username, password, role, memberId, projectId }) {
  const u = String(username || '').trim().toLowerCase();
  if (!usernameOk(u)) return { error: 'bad-username' };
  if (!password || password.length < MIN_PW) return { error: 'short-password' };
  if (await db.prepare('SELECT id FROM accounts WHERE username=?').get(u)) return { error: 'taken' };
  const { salt, hash } = hashPassword(password);
  const id = await db.insertId(`INSERT INTO accounts (username,role,member_id,project_id,pw_salt,pw_hash,created_at)
    VALUES (?,?,?,?,?,?,?)`, [u, role, memberId || null, projectId || null, salt, hash, nowIso()]);
  return { id };
}

async function setPassword(accountId, password) {
  if (!password || password.length < MIN_PW) return false;
  const { salt, hash } = hashPassword(password);
  await db.prepare('UPDATE accounts SET pw_salt=?, pw_hash=?, failed=0, locked_until=NULL WHERE id=?').run(salt, hash, accountId);
  await db.prepare('DELETE FROM sessions WHERE account_id=?').run(accountId); // force re-login everywhere
  return true;
}

async function verifyLogin(username, password) {
  const a = await db.prepare('SELECT * FROM accounts WHERE username=?').get(String(username || '').trim().toLowerCase());
  if (!a) return { ok: false, reason: 'bad' };
  if (a.locked_until && a.locked_until > nowIso()) return { ok: false, reason: 'locked', until: a.locked_until };
  if (!checkPassword(password || '', a.pw_salt, a.pw_hash)) {
    const failed = a.failed + 1;
    let locked = null;
    if (failed >= MAX_FAILED) {
      const mins = Math.min(15, 1 + Math.floor(failed / MAX_FAILED));
      locked = new Date(Date.now() + mins * 60000).toISOString();
    }
    await db.prepare('UPDATE accounts SET failed=?, locked_until=? WHERE id=?').run(failed, locked, a.id);
    return { ok: false, reason: locked ? 'locked' : 'bad' };
  }
  await db.prepare('UPDATE accounts SET failed=0, locked_until=NULL, last_login_at=? WHERE id=?').run(nowIso(), a.id);
  return { ok: true, account: a };
}

async function startSession(accountId, req) {
  const token = crypto.randomBytes(32).toString('base64url');
  const exp = new Date(Date.now() + TTL_DAYS * 86400000).toISOString();
  await db.prepare('INSERT INTO sessions (id,account_id,created_at,expires_at,ua) VALUES (?,?,?,?,?)')
    .run(sha256(token), accountId, nowIso(), exp, String(req.headers['user-agent'] || '').slice(0, 120));
  return { token, exp };
}

function cookieFor(req, token, exp) {
  const secure = /^https/.test(String(req.headers['x-forwarded-proto'] || '')) || !!req.headers['x-forwarded-ssl'];
  const parts = ['sid=' + token, 'Path=/', 'HttpOnly', 'SameSite=Lax',
    'Expires=' + new Date(exp).toUTCString(), 'Max-Age=' + TTL_DAYS * 86400];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

async function sessionAccount(req) {
  const raw = (req.headers.cookie || '').split(';').map(s => s.trim()).find(s => s.startsWith('sid='));
  if (!raw) return null;
  const token = decodeURIComponent(raw.slice(4));
  const s = await db.prepare('SELECT * FROM sessions WHERE id=?').get(sha256(token));
  if (!s || s.expires_at < nowIso()) return null;
  const a = await db.prepare('SELECT * FROM accounts WHERE id=?').get(s.account_id);
  return a || null;
}
async function endSession(req) {
  const raw = (req.headers.cookie || '').split(';').map(s => s.trim()).find(s => s.startsWith('sid='));
  if (raw) await db.prepare('DELETE FROM sessions WHERE id=?').run(sha256(decodeURIComponent(raw.slice(4))));
}

async function ensureOwner() {
  const owner = await db.prepare("SELECT id FROM accounts WHERE role='owner' LIMIT 1").get();
  if (owner) return { created: false };
  const username = (process.env.OWNER_USERNAME || 'mahmoud').toLowerCase();
  const pw = process.env.OWNER_PASSWORD || newPassword();
  const { salt, hash } = hashPassword(pw);
  await db.prepare('INSERT INTO accounts (username,role,pw_salt,pw_hash,created_at) VALUES (?,?,?,?,?)')
    .run(username, 'owner', salt, hash, nowIso());
  if (process.env.OWNER_PASSWORD) return { created: true, username, fromEnv: true };
  const file = path.join(__dirname, 'data', 'FIRST-LOGIN.txt');
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, 'username: ' + username + '\npassword: ' + pw + '\n', { mode: 0o600 });
    return { created: true, username, file };
  } catch (e) {
    return { created: true, username, file: null };
  }
}

module.exports = { hashPassword, checkPassword, createAccount, setPassword, verifyLogin,
  startSession, cookieFor, sessionAccount, endSession, ensureOwner, newPassword, usernameOk, MIN_PW, sha256 };
