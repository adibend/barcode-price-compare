/** Access token for Google's Firebase APIs, from the service account in GitHub Secrets. */
import { createSign } from 'node:crypto';

export interface Account {
  client_email: string;
  private_key: string;
  project_id: string;
}

export async function googleToken(sa: Account): Promise<string | null> {
  const part = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${part({ alg: 'RS256', typ: 'JWT' })}.${part({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/cloud-platform', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 600 })}`;
  const signature = createSign('RSA-SHA256').update(unsigned).sign(sa.private_key, 'base64url');
  const res = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${signature}` }) });
  return res.ok ? ((await res.json()) as { access_token: string }).access_token : null;
}

export const get = (url: string, token?: string, init: RequestInit = {}) =>
  fetch(url, { ...init, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), 'content-type': 'application/json' }, signal: AbortSignal.timeout(20_000) }).catch(() => new Response(null, { status: 503 }));
