import { createRemoteJWKSet, jwtVerify } from 'jose';
import type { LoginAttempt } from '../application/login';

export interface GoogleConfig { GOOGLE_CLIENT_ID: string; GOOGLE_CLIENT_SECRET: string }
const keys = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'));

export function authorizationUrl(clientId: string, redirect: string, challenge: string, state: string, nonce: string) {
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.search = new URLSearchParams({
    client_id: clientId, redirect_uri: redirect, response_type: 'code', scope: 'openid',
    code_challenge: challenge, code_challenge_method: 'S256', state, nonce, prompt: 'select_account',
  }).toString();
  return url.href;
}

export async function identify(config: GoogleConfig, code: string, verifier: string, attempt: LoginAttempt) {
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(15_000),
    body: new URLSearchParams({
      grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: attempt.redirect_uri,
      client_id: config.GOOGLE_CLIENT_ID, client_secret: config.GOOGLE_CLIENT_SECRET,
    }),
  });
  if (!response.ok) return null;
  const { id_token } = await response.json<{ id_token?: string }>();
  if (!id_token) return null;
  try {
    const { payload } = await jwtVerify(id_token, keys, {
      algorithms: ['RS256'], issuer: ['https://accounts.google.com', 'accounts.google.com'],
      audience: config.GOOGLE_CLIENT_ID, requiredClaims: ['exp', 'iat', 'nonce', 'sub'],
    });
    if (payload.nonce !== attempt.nonce || (payload.azp && payload.azp !== config.GOOGLE_CLIENT_ID)) return null;
    return typeof payload.sub === 'string' && payload.sub.length > 0 ? payload.sub : null;
  } catch {
    return null;
  }
}
