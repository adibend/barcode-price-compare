// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest';
import { _test, verifyIdToken } from '../../worker/auth';
import type { Doc, Firestore } from '../../worker/firestore';
import { cleanItems, handleApi, israelDay, type Deps, type Env } from '../../worker/index';

const PROJECT = 'sal-test';
const enc = new TextEncoder();
const b64 = (o: unknown) => _test.bytesToB64url(enc.encode(JSON.stringify(o)));

let keys: CryptoKeyPair;
let jwk: JsonWebKey;

async function token(claims: Record<string, unknown>, kid = 'k1'): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const body = { aud: PROJECT, iss: `https://securetoken.google.com/${PROJECT}`, iat: now, exp: now + 3600, email_verified: true, ...claims };
  const unsigned = `${b64({ alg: 'RS256', kid })}.${b64(body)}`;
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', keys.privateKey, enc.encode(unsigned));
  return `${unsigned}.${_test.bytesToB64url(sig)}`;
}

class FakeDb {
  docs = new Map<string, Doc>();
  async get(path: string) {
    return this.docs.has(path) ? { ...this.docs.get(path)! } : null;
  }
  async create(path: string, doc: Doc) {
    if (this.docs.has(path)) return false;
    this.docs.set(path, { ...doc });
    return true;
  }
  async patch(path: string, doc: Doc) {
    this.docs.set(path, { ...(this.docs.get(path) ?? {}), ...doc });
  }
  async increment(path: string, field: string) {
    const d = this.docs.get(path) ?? {};
    const n = Number(d[field] ?? 0) + 1;
    this.docs.set(path, { ...d, [field]: n });
    return n;
  }
  async list(collection: string) {
    return [...this.docs].filter(([k]) => k.startsWith(`${collection}/`)).map(([k, v]) => ({ id: k.split('/')[1], ...v }));
  }
}

let db: FakeDb;
let sent: { url: string; body: string }[];
let gemini: unknown;

const env: Env = {
  FIREBASE_SERVICE_ACCOUNT: JSON.stringify({ project_id: PROJECT, client_email: 'x', private_key: 'x' }),
  GEMINI_API_KEY: 'g',
  RESEND_API_KEY: 'r',
  ADMIN_EMAIL: 'Boss@Example.com',
  AI_DAILY_LIMIT: '2',
};

function deps(): Deps {
  return {
    now: () => new Date(),
    db: () => db as unknown as Firestore,
    fetcher: (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('securetoken')) return new Response(JSON.stringify({ keys: [{ ...jwk, kid: 'k1', alg: 'RS256' }] }));
      sent.push({ url, body: String(init?.body ?? '') });
      if (url.includes('generativelanguage')) return new Response(JSON.stringify(gemini));
      return new Response('{}');
    }) as typeof fetch,
  };
}

const call = async (path: string, tok?: string, body?: unknown) => {
  const res = await handleApi(
    new Request(`https://site.test${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: tok ? { authorization: `Bearer ${tok}` } : {},
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    env,
    deps(),
  );
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
};

beforeEach(async () => {
  _test.reset();
  keys = (await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign', 'verify'],
  )) as CryptoKeyPair;
  jwk = await crypto.subtle.exportKey('jwk', keys.publicKey);
  db = new FakeDb();
  sent = [];
  gemini = { candidates: [{ content: { parts: [{ text: JSON.stringify({ reply: 'הבנתי', items: [{ query: 'חלב', qty: 2 }] }) }] } }] };
});

describe('worker auth', () => {
  it('accepts a valid token and rejects a wrong project or a forged one', async () => {
    const f = deps().fetcher;
    expect((await verifyIdToken(await token({ sub: 'u1', email: 'A@B.com' }), PROJECT, f)).email).toBe('a@b.com');
    await expect(verifyIdToken(await token({ sub: 'u1', aud: 'other' }), PROJECT, f)).rejects.toThrow();
    const t = await token({ sub: 'u1' });
    const forged = t.split('.');
    forged[1] = b64({ aud: PROJECT, iss: `https://securetoken.google.com/${PROJECT}`, sub: 'admin', iat: 1, exp: 9e9 });
    await expect(verifyIdToken(forged.join('.'), PROJECT, f)).rejects.toThrow('bad signature');
  });
});

describe('worker api', () => {
  it('needs sign-in', async () => {
    expect((await call('/api/me')).status).toBe(401);
  });

  it('new users wait for approval and the admin gets one email', async () => {
    const t = await token({ sub: 'u1', email: 'dana@example.com', name: 'Dana' });
    const first = await call('/api/me', t);
    expect(first.body.status).toBe('pending');
    await call('/api/me', t);
    expect(sent.filter((s) => s.url.includes('resend')).length).toBe(1);
    expect((await call('/api/assistant', t, { message: 'חלב' })).status).toBe(403);
  });

  it('the admin is approved automatically, can approve others and not block themselves', async () => {
    const boss = await token({ sub: 'boss', email: 'boss@example.com' });
    const me = await call('/api/me', boss);
    expect(me.body).toMatchObject({ status: 'approved', admin: true });
    const dana = await token({ sub: 'u1', email: 'dana@example.com' });
    await call('/api/me', dana);
    expect((await call('/api/admin/users', dana)).status).toBe(403);
    const list = await call('/api/admin/users', boss);
    expect((list.body.users as unknown[]).length).toBe(2);
    expect((await call('/api/admin/users/u1', boss, { status: 'approved' })).status).toBe(200);
    expect((await call('/api/admin/users/boss', boss, { status: 'blocked' })).status).toBe(400);
    expect((await call('/api/me', dana)).body.status).toBe('approved');
  });

  it('an unverified email cannot claim the admin address', async () => {
    const fake = await token({ sub: 'evil', email: 'boss@example.com', email_verified: false });
    expect((await call('/api/me', fake)).body).toMatchObject({ status: 'pending', admin: false });
  });

  it('assistant returns items and enforces the daily quota', async () => {
    db.docs.set('users/u1', { status: 'approved' });
    const t = await token({ sub: 'u1', email: 'dana@example.com' });
    const ok = await call('/api/assistant', t, { message: '2 חלב', lang: 'he' });
    expect(ok.body).toMatchObject({ reply: 'הבנתי', items: [{ query: 'חלב', qty: 2 }], used: 1, limit: 2 });
    expect(sent.find((s) => s.url.includes('generativelanguage'))?.body).not.toContain('GEMINI');
    await call('/api/assistant', t, { message: 'לחם' });
    expect((await call('/api/assistant', t, { message: 'עוד' })).status).toBe(429);
    expect(db.docs.get(`usage/u1_${israelDay()}`)?.count).toBe(3);
  });

  it('blocked users cannot use the assistant', async () => {
    db.docs.set('users/u1', { status: 'blocked' });
    const t = await token({ sub: 'u1' });
    const r = await call('/api/assistant', t, { message: 'חלב' });
    expect(r).toMatchObject({ status: 403, body: { error: 'blocked' } });
  });

  it('cleans what the model returns', () => {
    expect(cleanItems([{ query: ' במבה ', qty: 99 }, { query: '', qty: 1 }, { qty: 2 }, { query: 'x', qty: 0 }])).toEqual([
      { query: 'במבה', qty: 20 },
      { query: 'x', qty: 1 },
    ]);
    expect(cleanItems('nope')).toEqual([]);
  });

  it('reports which services are configured, without secrets', async () => {
    const r = await call('/api/health');
    expect(r.body).toEqual({ ok: true, accounts: true, ai: true, mail: true });
  });
});
