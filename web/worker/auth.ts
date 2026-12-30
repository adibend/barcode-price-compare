/** Firebase ID tokens and Google service-account tokens, with WebCrypto only. */

const enc = new TextEncoder();

function b64urlToBytes(s: string): Uint8Array<ArrayBuffer> {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function bytesToB64url(bytes: ArrayBuffer | Uint8Array): string {
  let bin = '';
  for (const b of new Uint8Array(bytes)) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

const json64 = (o: unknown) => bytesToB64url(enc.encode(JSON.stringify(o)));

export interface FirebaseUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  name: string;
  /** A signed-out visitor's session: it can only add log lines and send feedback. */
  anonymous: boolean;
}

const JWKS_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
let jwks: { at: number; keys: Record<string, JsonWebKey> } | null = null;

async function googleKeys(fetcher: typeof fetch): Promise<Record<string, JsonWebKey>> {
  if (jwks && Date.now() - jwks.at < 3600_000) return jwks.keys;
  const res = await fetcher(JWKS_URL);
  if (!res.ok) throw new Error('could not load Google keys');
  const body = (await res.json()) as { keys: (JsonWebKey & { kid: string })[] };
  jwks = { at: Date.now(), keys: Object.fromEntries(body.keys.map((k) => [k.kid, k])) };
  return jwks.keys;
}

/** Checks signature, issuer, audience and time of a Firebase ID token. */
export async function verifyIdToken(token: string, projectId: string, fetcher: typeof fetch = fetch, now = Date.now()): Promise<FirebaseUser> {
  const [h, p, s] = token.split('.');
  if (!h || !p || !s) throw new Error('bad token');
  const header = JSON.parse(new TextDecoder().decode(b64urlToBytes(h))) as { alg: string; kid: string };
  const claims = JSON.parse(new TextDecoder().decode(b64urlToBytes(p))) as Record<string, unknown>;
  if (header.alg !== 'RS256') throw new Error('bad alg');
  const jwk = (await googleKeys(fetcher))[header.kid];
  if (!jwk) throw new Error('unknown key');
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64urlToBytes(s), enc.encode(`${h}.${p}`));
  if (!ok) throw new Error('bad signature');
  const sec = Math.floor(now / 1000);
  if (claims.aud !== projectId || claims.iss !== `https://securetoken.google.com/${projectId}`) throw new Error('wrong project');
  if (typeof claims.exp !== 'number' || claims.exp < sec - 60) throw new Error('expired');
  if (typeof claims.iat !== 'number' || claims.iat > sec + 300) throw new Error('issued in the future');
  if (typeof claims.sub !== 'string' || !claims.sub) throw new Error('no subject');
  return {
    uid: claims.sub,
    email: String(claims.email ?? '').toLowerCase(),
    emailVerified: claims.email_verified === true,
    name: String(claims.name ?? ''),
    anonymous: (claims.firebase as { sign_in_provider?: string } | undefined)?.sign_in_provider === 'anonymous',
  };
}

export interface ServiceAccount {
  client_email: string;
  private_key: string;
  project_id: string;
}

function pemToDer(pem: string): ArrayBuffer {
  return b64urlToBytes(pem.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '').replace(/\+/g, '-').replace(/\//g, '_')).buffer;
}

let accessToken: { token: string; exp: number } | null = null;

/** OAuth token for Firestore, signed with the service account key. */
export async function serviceToken(sa: ServiceAccount, fetcher: typeof fetch = fetch): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  if (accessToken && accessToken.exp - 120 > now) return accessToken.token;
  const unsigned = `${json64({ alg: 'RS256', typ: 'JWT' })}.${json64({
    iss: sa.client_email,
    scope: 'https://www.googleapis.com/auth/datastore',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600,
  })}`;
  const key = await crypto.subtle.importKey('pkcs8', pemToDer(sa.private_key), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, enc.encode(unsigned));
  const res = await fetcher('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: `grant_type=${encodeURIComponent('urn:ietf:params:oauth:grant-type:jwt-bearer')}&assertion=${unsigned}.${bytesToB64url(sig)}`,
  });
  if (!res.ok) throw new Error(`token: HTTP ${res.status}`);
  const body = (await res.json()) as { access_token: string; expires_in: number };
  accessToken = { token: body.access_token, exp: now + body.expires_in };
  return body.access_token;
}

export const _test = { b64urlToBytes, bytesToB64url, reset: () => ((jwks = null), (accessToken = null)) };
