export interface LoginAttempt {
  nonce: string;
  redirect_uri: string;
}

export interface LoginPorts {
  consume(state: string, challenge: string): Promise<LoginAttempt | null>;
  identify(code: string, verifier: string, attempt: LoginAttempt): Promise<string | null>;
  issue(userId: string): Promise<{ token: string; expiresAt: number }>;
}

export async function completeLogin(ports: LoginPorts, state: string, challenge: string, code: string, verifier: string) {
  const attempt = await ports.consume(state, challenge);
  if (!attempt) return null;
  const userId = await ports.identify(code, verifier, attempt);
  if (!userId) return null;
  return { userId, ...await ports.issue(userId) };
}
