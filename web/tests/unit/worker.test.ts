// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest';
import { _test, verifyIdToken } from '../../worker/auth';
import type { Doc, Firestore } from '../../worker/firestore';
import { resetLimits } from '../../worker/core';
import { cleanItems, groundedReply, handleApi, israelDay, type Deps, type Env } from '../../worker/index';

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
  async newest(collection: string, field: string, limit = 200) {
    return (await this.list(collection)).sort((a, b) => String((b as Doc)[field]).localeCompare(String((a as Doc)[field]))).slice(0, limit);
  }
  async list(collection: string) {
    return [...this.docs].filter(([k]) => k.startsWith(`${collection}/`)).map(([k, v]) => ({ id: k.split('/')[1], ...v }));
  }
}

let db: FakeDb;
let sent: { url: string; body: string }[];
let gemini: unknown;
let groqStatus: number;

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
      if (url.includes('api.groq.com')) return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ reply: 'מגרוק', items: [{ query: 'לחם', qty: 1 }] }) } }] }), { status: groqStatus });
      return new Response('{}');
    }) as typeof fetch,
  };
}

const call = async (path: string, tok?: string, body?: unknown, settings: Env = env) => {
  const res = await handleApi(
    new Request(`https://site.test${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'x-app': '1.1.0 (7) web', ...(tok ? { authorization: `Bearer ${tok}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    settings,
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
  resetLimits();
  groqStatus = 200;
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

  it('uses Groq first, and Gemini when Groq is busy', async () => {
    db.docs.set('users/u1', { status: 'approved' });
    const t = await token({ sub: 'u1', email: 'dana@example.com' });
    const both = { ...env, GROQ_API_KEY: 'q' };
    expect((await call('/api/assistant', t, { message: 'לחם' }, both)).body.reply).toBe('מגרוק');
    groqStatus = 429;
    expect((await call('/api/assistant', t, { message: 'חלב' }, both)).body.reply).toBe('הבנתי');
    expect(sent.filter((s) => s.url.includes('groq')).length).toBe(3); // both Groq models were tried
  });

  it('never shows a price the model made up', () => {
    expect(groundedReply('חלב עולה ₪5')).toBe('');
    expect(groundedReply('Milk is 5.90 there')).toBe('');
    expect(groundedReply('הבנתי: 2 חלב 3%')).toBe('הבנתי: 2 חלב 3%');
  });

  it("the admin sets one person's daily AI limit, kept between 5 and 200", async () => {
    const boss = await token({ sub: 'boss', email: 'boss@example.com' });
    const dana = await token({ sub: 'u1', email: 'dana@example.com' });
    await call('/api/me', dana);
    expect((await call('/api/admin/users/u1', boss, { aiLimit: 1000 })).body.aiLimit).toBe(200);
    expect((await call('/api/me', dana)).body.ai).toMatchObject({ limit: 200 });
    expect((await call('/api/admin/users/u1', dana, { aiLimit: 100 })).status).toBe(403);
    const { logs } = (await call('/api/admin/logs', boss)).body as { logs: { kind: string; message: string }[] };
    expect(logs[0]).toMatchObject({ kind: 'admin', message: 'dana@example.com: AI limit 200 a day' });
  });

  const anon = (sub: string) => token({ sub, email: undefined, firebase: { sign_in_provider: 'anonymous' } });

  it('signed-out visitors can log and send feedback, and nothing else', async () => {
    const t = await anon('anon1');
    expect((await call('/api/me', t)).body.status).toBe('anonymous');
    expect(db.docs.has('users/anon1')).toBe(false);
    expect((await call('/api/log', t, { kind: 'scan', message: '7290000000000: not found' })).status).toBe(200);
    expect((await call('/api/lists', t)).status).toBe(401);
    expect((await call('/api/assistant', t, { message: 'חלב' })).status).toBe(401);
    expect((await call('/api/feedback', t, { text: 'מעולה <b>' })).body).toMatchObject({ ok: true, mailed: true });
    const mail = sent.find((s) => s.url.includes('resend'))!.body;
    expect(mail).toContain('מעולה');
    expect(mail).not.toContain('<b>');
    const line = [...db.docs].find(([k, v]) => k.startsWith('logs/') && v.kind === 'scan')![1];
    expect(line).toMatchObject({ uid: 'anon1', email: 'anonymous', app: '1.1.0 (7) web' });
  });

  it('the log refuses kinds only the server writes, and floods', async () => {
    const t = await anon('anon1');
    expect((await call('/api/log', t, { kind: 'admin', message: 'x' })).status).toBe(400);
    expect((await call('/api/log', undefined, { kind: 'scan', message: 'x' })).status).toBe(401);
    let last = 200;
    for (let i = 0; i < 41; i++) last = (await call('/api/log', t, { kind: 'scan', message: `m${i}` })).status;
    expect(last).toBe(429);
  });

  it('only the admin reads the log', async () => {
    const dana = await token({ sub: 'u1', email: 'dana@example.com' });
    expect((await call('/api/admin/logs', dana)).status).toBe(403);
  });

  it('signing in keeps the signed-out history, but only of a real anonymous session', async () => {
    const dana = await token({ sub: 'u1', email: 'dana@example.com' });
    await call('/api/me', dana);
    expect((await call('/api/adopt', dana, { token: await anon('anon1') })).status).toBe(200);
    expect(db.docs.get('users/u1')?.anonUids).toBe('anon1');
    expect((await call('/api/adopt', dana, { token: await token({ sub: 'u2', email: 'other@example.com' }) })).status).toBe(400);
  });

  it('lists follow the account and are private to it', async () => {
    const dana = await token({ sub: 'u1', email: 'dana@example.com' });
    await call('/api/me', dana); // waiting accounts sync too
    const data = JSON.stringify([{ id: 'a', name: 'שבת', items: [], updated: '2026-12-30T00:00:00Z' }]);
    expect((await call('/api/lists', dana, { data })).status).toBe(200);
    expect((await call('/api/lists', dana)).body.data).toBe(data);
    const other = await token({ sub: 'u2', email: 'yossi@example.com' });
    await call('/api/me', other);
    expect((await call('/api/lists', other)).body.data).toBe('');
    expect((await call('/api/lists', dana, { data: 'not json' })).status).toBe(400);
    db.docs.get('users/u1')!.status = 'blocked';
    expect((await call('/api/lists', dana)).status).toBe(403);
  });

  it('approved shoppers report prices; everyone sees them', async () => {
    const dana = await token({ sub: 'u1', email: 'dana@example.com' });
    await call('/api/me', dana);
    expect((await call('/api/reported/7290000000017', dana, { chain: 'shufersal', price: 9.9 })).status).toBe(403);
    db.docs.get('users/u1')!.status = 'approved';
    await call('/api/reported/7290000000017', dana, { chain: 'shufersal', price: 9.9 });
    await call('/api/reported/7290000000017', dana, { chain: 'shufersal', price: 8.904 });
    expect((await call('/api/reported/7290000000017', dana, { chain: '<b>', price: 1 })).status).toBe(400);
    const { prices } = (await call('/api/reported/7290000000017')).body as { prices: object[] };
    expect(prices).toHaveLength(1);
    expect(prices[0]).toMatchObject({ chain: 'shufersal', price: 8.9 });
  });
});
