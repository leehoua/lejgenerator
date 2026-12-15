// Accounts and sign-in.
// Passwords are stored as salted scrypt hashes. A session is a random token kept in an
// httpOnly cookie; only its SHA-256 is stored, so a leaked database can't be used to log in.
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import type { Request, Response } from 'express';
import type { Row } from '@libsql/client';
import type { DB } from './db.js';

const scryptAsync = promisify(scrypt) as (pw: string, salt: Buffer, keylen: number) => Promise<Buffer>;

export type Role = 'user' | 'admin';
export interface User {
  id: number;
  username: string;
  role: Role;
  mustChangePassword: boolean;
  /** A disabled account can't log in, and its sessions end. */
  disabled: boolean;
  created_at: string;
}

export const DEFAULT_ADMIN = { username: 'adminuser', password: 'adminpassword' };
export const SESSION_COOKIE = 'lej_session';
const SESSION_DAYS = 30;

export const USER_TABLES = [
  `CREATE TABLE IF NOT EXISTS users (
    id                    INTEGER PRIMARY KEY,
    username              TEXT    NOT NULL UNIQUE COLLATE NOCASE,
    password_hash         TEXT    NOT NULL,
    role                  TEXT    NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
    must_change_password  INTEGER NOT NULL DEFAULT 0,
    disabled              INTEGER NOT NULL DEFAULT 0,
    created_at            TEXT    NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS sessions (
    token_hash  TEXT    PRIMARY KEY,
    user_id     INTEGER NOT NULL,
    expires_at  TEXT    NOT NULL
  )`,
];

// ------------------------------------------------------------------ passwords

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scryptAsync(password, salt, 64);
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [kind, saltHex, hashHex] = stored.split('$');
  if (kind !== 'scrypt' || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  const actual = await scryptAsync(password, Buffer.from(saltHex, 'hex'), expected.length);
  return timingSafeEqual(actual, expected);
}

export function validateUsername(u: unknown): string | null {
  const s = String(u ?? '').trim();
  if (!/^[A-Za-z0-9_.-]{3,32}$/.test(s)) return 'Usernames are 3–32 characters: letters, numbers, dot, dash or underscore.';
  return null;
}

export function validatePassword(p: unknown): string | null {
  const s = String(p ?? '');
  if (s.length < 8) return 'Passwords need at least 8 characters.';
  if (s.length > 200) return 'That password is too long.';
  return null;
}

// --------------------------------------------------------------------- users

const toUser = (r: Row): User => ({
  id: Number(r.id),
  username: String(r.username),
  role: r.role as Role,
  mustChangePassword: Number(r.must_change_password) === 1,
  disabled: Number(r.disabled) === 1,
  created_at: String(r.created_at),
});

/** Databases made before accounts could be disabled get the new column. */
export async function migrateUsers(db: DB) {
  const cols = await db.execute('PRAGMA table_info(users)');
  if (!cols.rows.some((c) => c.name === 'disabled')) {
    await db.execute('ALTER TABLE users ADD COLUMN disabled INTEGER NOT NULL DEFAULT 0');
  }
}

/**
 * Create the default admin account the first time the app starts, when there are no
 * accounts at all. Only then: if it were re-created whenever no account is named
 * "adminuser", renaming or deleting it would bring back a login with a known password.
 */
export async function seedDefaultAdmin(db: DB) {
  const any = await db.execute('SELECT 1 FROM users LIMIT 1');
  if (any.rows.length) return;
  await db.execute({
    sql: "INSERT OR IGNORE INTO users (username, password_hash, role, must_change_password) VALUES (?, ?, 'admin', 1)",
    args: [DEFAULT_ADMIN.username, await hashPassword(DEFAULT_ADMIN.password)],
  });
}

export async function findUserByName(db: DB, username: string) {
  const r = await db.execute({ sql: 'SELECT * FROM users WHERE username = ?', args: [username.trim()] });
  return r.rows[0] ? { user: toUser(r.rows[0]), hash: String(r.rows[0].password_hash) } : undefined;
}

export async function getUser(db: DB, id: number) {
  const r = await db.execute({ sql: 'SELECT * FROM users WHERE id = ?', args: [id] });
  return r.rows[0] ? toUser(r.rows[0]) : undefined;
}

export async function listUsers(db: DB) {
  return (await db.execute('SELECT * FROM users ORDER BY role, username')).rows.map(toUser);
}

export async function createUser(db: DB, username: string, password: string, role: Role = 'user') {
  const r = await db.execute({
    sql: 'INSERT INTO users (username, password_hash, role) VALUES (?, ?, ?) RETURNING *',
    args: [username.trim(), await hashPassword(password), role],
  });
  return toUser(r.rows[0]);
}

export async function setPassword(db: DB, userId: number, password: string, mustChange = false) {
  await db.execute({
    sql: 'UPDATE users SET password_hash = ?, must_change_password = ? WHERE id = ?',
    args: [await hashPassword(password), mustChange ? 1 : 0, userId],
  });
}

/** Admins who can log in (not disabled). */
export async function countAdmins(db: DB) {
  return Number((await db.execute("SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND disabled = 0")).rows[0].n);
}

export async function renameUser(db: DB, userId: number, username: string) {
  await db.execute({ sql: 'UPDATE users SET username = ? WHERE id = ?', args: [username.trim(), userId] });
}

/** Disable or re-enable an account. Disabling also ends its sessions. */
export async function setDisabled(db: DB, userId: number, disabled: boolean) {
  await db.batch(
    [
      { sql: 'UPDATE users SET disabled = ? WHERE id = ?', args: [disabled ? 1 : 0, userId] },
      ...(disabled ? [{ sql: 'DELETE FROM sessions WHERE user_id = ?', args: [userId] }] : []),
    ],
    'write',
  );
}

// ------------------------------------------------------------------ sessions

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

export async function startSession(db: DB, userId: number, req: Request, res: Response) {
  const token = randomBytes(32).toString('hex');
  await db.batch(
    [
      "DELETE FROM sessions WHERE expires_at < datetime('now')",
      { sql: `INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, datetime('now', '+${SESSION_DAYS} days'))`, args: [sha256(token), userId] },
    ],
    'write',
  );
  const secure = req.secure || req.headers['x-forwarded-proto'] === 'https';
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}${secure ? '; Secure' : ''}`,
  );
}

function readCookie(req: Request, name: string) {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return undefined;
}

/** The signed-in user for this request, if the session is valid. */
export async function sessionUser(db: DB, req: Request) {
  const token = readCookie(req, SESSION_COOKIE);
  if (!token || !/^[0-9a-f]{64}$/.test(token)) return undefined;
  const r = await db.execute({
    sql: "SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > datetime('now') AND u.disabled = 0",
    args: [sha256(token)],
  });
  return r.rows[0] ? toUser(r.rows[0]) : undefined;
}

export async function endSession(db: DB, req: Request, res: Response) {
  const token = readCookie(req, SESSION_COOKIE);
  if (token) await db.execute({ sql: 'DELETE FROM sessions WHERE token_hash = ?', args: [sha256(token)] });
  res.setHeader('Set-Cookie', `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
}

export async function endAllSessions(db: DB, userId: number) {
  await db.execute({ sql: 'DELETE FROM sessions WHERE user_id = ?', args: [userId] });
}
