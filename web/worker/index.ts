/**
 * Cloudflare Worker: serves the static site, plus a small API for accounts and
 * the AI assistant. Every secret lives in Worker secrets, set from GitHub
 * Secrets at deploy time; nothing secret is in the repository.
 *
 *   GET  /api/me                      sign-in status (creates a pending account on first call)
 *   GET  /api/admin/users             admin: all accounts
 *   POST /api/admin/users/:uid        admin: {"status": "approved" | "blocked"}
 *   POST /api/assistant               approved users: {"message", "lang"} -> {"reply", "items"}
 */
import { verifyIdToken, type FirebaseUser, type ServiceAccount } from './auth';
import { Firestore } from './firestore';

export interface Env {
  ASSETS?: { fetch: (request: Request) => Promise<Response> };
  FIREBASE_SERVICE_ACCOUNT?: string;
  GEMINI_API_KEY?: string;
  GEMINI_MODEL?: string;
  RESEND_API_KEY?: string;
  ADMIN_EMAIL?: string;
  AI_DAILY_LIMIT?: string;
}

export type Status = 'pending' | 'approved' | 'blocked';

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, content-type',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...CORS } });

export function israelDay(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

export interface Deps {
  fetcher: typeof fetch;
  db: (sa: ServiceAccount) => Firestore;
  now: () => Date;
}

const defaultDeps: Deps = { fetcher: (...a) => fetch(...a), db: (sa) => new Firestore(sa), now: () => new Date() };

class HttpError extends Error {
  constructor(readonly status: number, readonly code: string) {
    super(code);
  }
}

function serviceAccount(env: Env): ServiceAccount {
  if (!env.FIREBASE_SERVICE_ACCOUNT) throw new HttpError(503, 'not_configured');
  return JSON.parse(env.FIREBASE_SERVICE_ACCOUNT) as ServiceAccount;
}

async function signedIn(request: Request, sa: ServiceAccount, deps: Deps): Promise<FirebaseUser> {
  const token = (request.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!token) throw new HttpError(401, 'sign_in');
  try {
    return await verifyIdToken(token, sa.project_id, deps.fetcher, deps.now().getTime());
  } catch {
    throw new HttpError(401, 'sign_in');
  }
}

const isAdmin = (user: FirebaseUser, env: Env) =>
  Boolean(env.ADMIN_EMAIL) && user.emailVerified && user.email === String(env.ADMIN_EMAIL).trim().toLowerCase();

async function mailAdmin(env: Env, deps: Deps, user: FirebaseUser, origin: string): Promise<void> {
  if (!env.RESEND_API_KEY || !env.ADMIN_EMAIL) return;
  const who = user.name ? `${user.name} (${user.email})` : user.email;
  await deps.fetcher('https://api.resend.com/emails', {
    method: 'POST',
    headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      from: 'סל חכם <onboarding@resend.dev>',
      to: [env.ADMIN_EMAIL],
      subject: `סל חכם: הרשמה חדשה ממתינה לאישור`,
      html: `<div dir="rtl"><p>${escapeHtml(who)} נרשם/ה וממתין/ה לאישור.</p><p><a href="${origin}/#/admin">לאישור או חסימה</a></p></div>`,
    }),
  });
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

async function me(request: Request, env: Env, deps: Deps) {
  const sa = serviceAccount(env);
  const user = await signedIn(request, sa, deps);
  const db = deps.db(sa);
  const admin = isAdmin(user, env);
  let doc = await db.get(`users/${user.uid}`);
  if (!doc) {
    const status: Status = admin ? 'approved' : 'pending';
    doc = { email: user.email, name: user.name, status, created: deps.now().toISOString() };
    if ((await db.create(`users/${user.uid}`, doc)) && !admin) {
      await mailAdmin(env, deps, user, new URL(request.url).origin).catch(() => undefined);
    }
    doc = (await db.get(`users/${user.uid}`)) ?? doc;
  } else if (admin && doc.status !== 'approved') {
    await db.patch(`users/${user.uid}`, { status: 'approved' });
    doc.status = 'approved';
  }
  const limit = Number(env.AI_DAILY_LIMIT ?? 20);
  const usage = await db.get(`usage/${user.uid}_${israelDay(deps.now())}`);
  return { status: doc.status as Status, admin, email: user.email, ai: { used: Number(usage?.count ?? 0), limit, enabled: Boolean(env.GEMINI_API_KEY) } };
}

async function requireAdmin(request: Request, env: Env, deps: Deps) {
  const sa = serviceAccount(env);
  const user = await signedIn(request, sa, deps);
  if (!isAdmin(user, env)) throw new HttpError(403, 'admin_only');
  return { db: deps.db(sa), user };
}

async function listUsers(request: Request, env: Env, deps: Deps) {
  const { db } = await requireAdmin(request, env, deps);
  const day = israelDay(deps.now());
  const [users, usage] = await Promise.all([db.list('users'), db.list('usage')]);
  const today = new Map(usage.filter((u) => u.id.endsWith(`_${day}`)).map((u) => [u.id.slice(0, -day.length - 1), Number(u.count ?? 0)]));
  return {
    users: users
      .map((u) => ({ uid: u.id, email: u.email, name: u.name, status: u.status, created: u.created, aiToday: today.get(u.id) ?? 0 }))
      .sort((a, b) => String(b.created).localeCompare(String(a.created))),
  };
}

async function setStatus(request: Request, env: Env, deps: Deps, uid: string) {
  const { db, user } = await requireAdmin(request, env, deps);
  const { status } = (await request.json()) as { status?: string };
  if (status !== 'approved' && status !== 'blocked' && status !== 'pending') throw new HttpError(400, 'bad_status');
  if (uid === user.uid) throw new HttpError(400, 'not_yourself');
  if (!(await db.get(`users/${uid}`))) throw new HttpError(404, 'no_user');
  await db.patch(`users/${uid}`, { status });
  return { uid, status };
}

export interface AssistantItem {
  query: string;
  qty: number;
}

const SYSTEM = `You help Israeli shoppers in the app "Sal Chacham", which compares supermarket prices.
Turn the user's message into a shopping list of product search terms in Hebrew, as they would appear on an Israeli product label (e.g. "חלב תנובה 3%", "קוטג' 5%", "במבה"), with quantities.
Expand common abbreviations and slang. Never invent prices, stores or deals: the app adds real prices itself.
"reply" is one or two short, friendly sentences in the user's language (he or en) about what you understood. If the message is not about shopping, reply politely and return no items.`;

const SCHEMA = {
  type: 'OBJECT',
  properties: {
    reply: { type: 'STRING' },
    items: { type: 'ARRAY', items: { type: 'OBJECT', properties: { query: { type: 'STRING' }, qty: { type: 'INTEGER' } }, required: ['query', 'qty'] } },
  },
  required: ['reply', 'items'],
};

export function cleanItems(raw: unknown): AssistantItem[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((i) => ({ query: String((i as AssistantItem)?.query ?? '').trim().slice(0, 60), qty: Math.min(20, Math.max(1, Math.round(Number((i as AssistantItem)?.qty) || 1))) }))
    .filter((i) => i.query)
    .slice(0, 30);
}

async function assistant(request: Request, env: Env, deps: Deps) {
  const sa = serviceAccount(env);
  if (!env.GEMINI_API_KEY) throw new HttpError(503, 'ai_not_configured');
  const user = await signedIn(request, sa, deps);
  const db = deps.db(sa);
  const doc = await db.get(`users/${user.uid}`);
  if (doc?.status !== 'approved') throw new HttpError(403, doc?.status === 'blocked' ? 'blocked' : 'pending');
  const body = (await request.json().catch(() => ({}))) as { message?: string; lang?: string };
  const message = String(body.message ?? '').trim().slice(0, 500);
  if (!message) throw new HttpError(400, 'empty');
  const limit = Number(env.AI_DAILY_LIMIT ?? 20);
  const used = await db.increment(`usage/${user.uid}_${israelDay(deps.now())}`, 'count');
  if (used > limit) throw new HttpError(429, 'quota');
  const model = env.GEMINI_MODEL || 'gemini-flash-latest';
  const res = await deps.fetcher(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: SYSTEM }] },
      contents: [{ role: 'user', parts: [{ text: `lang=${body.lang === 'en' ? 'en' : 'he'}\n${message}` }] }],
      generationConfig: { responseMimeType: 'application/json', responseSchema: SCHEMA, temperature: 0.2, maxOutputTokens: 800 },
    }),
  });
  if (!res.ok) throw new HttpError(502, 'ai_failed');
  const out = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
  const text = out.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
  let parsed: { reply?: string; items?: unknown } = {};
  try {
    parsed = JSON.parse(text) as typeof parsed;
  } catch {
    throw new HttpError(502, 'ai_failed');
  }
  return { reply: String(parsed.reply ?? '').slice(0, 400), items: cleanItems(parsed.items), used, limit };
}

export async function handleApi(request: Request, env: Env, deps: Deps = defaultDeps): Promise<Response> {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  const path = new URL(request.url).pathname;
  try {
    if (path === '/api/me' && request.method === 'GET') return json(await me(request, env, deps));
    if (path === '/api/admin/users' && request.method === 'GET') return json(await listUsers(request, env, deps));
    const m = path.match(/^\/api\/admin\/users\/([A-Za-z0-9_-]{1,128})$/);
    if (m && request.method === 'POST') return json(await setStatus(request, env, deps, m[1]));
    if (path === '/api/assistant' && request.method === 'POST') return json(await assistant(request, env, deps));
    if (path === '/api/health') return json({ ok: true, accounts: Boolean(env.FIREBASE_SERVICE_ACCOUNT), ai: Boolean(env.GEMINI_API_KEY), mail: Boolean(env.RESEND_API_KEY) });
    return json({ error: 'not_found' }, 404);
  } catch (error) {
    if (error instanceof HttpError) return json({ error: error.code }, error.status);
    return json({ error: 'server' }, 500);
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) return handleApi(request, env);
    if (env.ASSETS) return env.ASSETS.fetch(request);
    return new Response('Not found', { status: 404 });
  },
};
