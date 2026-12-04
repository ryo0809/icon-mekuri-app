import type { LoginAttempt } from '../application/login';

function encode(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function randomToken() {
  return encode(crypto.getRandomValues(new Uint8Array(32)));
}

export async function digest(value: string) {
  return encode(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))));
}

export function sessionStore(db: D1Database) {
  return {
    async begin(challenge: string, redirect: string) {
      const state = randomToken();
      const nonce = randomToken();
      const now = Date.now();
      await db.batch([
        db.prepare('DELETE FROM login_attempts WHERE expires_at <= ?').bind(now),
        db.prepare('DELETE FROM sessions WHERE expires_at <= ?').bind(now),
        db.prepare('INSERT INTO login_attempts(state, challenge, nonce, redirect_uri, expires_at) VALUES (?,?,?,?,?)')
          .bind(state, challenge, nonce, redirect, now + 5 * 60_000),
      ]);
      return { state, nonce };
    },
    consume(state: string, challenge: string) {
      return db.prepare('DELETE FROM login_attempts WHERE state = ? AND challenge = ? AND expires_at > ? RETURNING nonce, redirect_uri')
        .bind(state, challenge, Date.now()).first<LoginAttempt>();
    },
    async issue(userId: string) {
      const token = randomToken();
      const expiresAt = Date.now() + 24 * 60 * 60_000;
      await db.batch([
        db.prepare('INSERT INTO app_users(id) VALUES (?) ON CONFLICT(id) DO NOTHING').bind(userId),
        db.prepare('INSERT INTO sessions(token_hash, user_id, expires_at) VALUES (?, ?, ?)')
          .bind(await digest(token), userId, expiresAt),
      ]);
      return { token, expiresAt };
    },
    lookup(hash: string) {
      return db.prepare('SELECT user_id FROM sessions WHERE token_hash = ? AND expires_at > ?')
        .bind(hash, Date.now()).first<string>('user_id');
    },
    revoke(hash: string) {
      return db.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(hash).run();
    },
  };
}
