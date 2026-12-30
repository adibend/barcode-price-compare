/**
 * Cloudflare Worker: serves the static site, plus a small API for accounts and
 * the AI assistant. Every secret lives in Worker secrets, set from GitHub
 * Secrets at deploy time; nothing secret is in the repository.
 *
 *   GET  /api/me                      sign-in status (creates a pending account on first call)
 *   GET  /api/admin/users             admin: all accounts
 *   POST /api/admin/users/:uid        admin: {"status": "approved" | "blocked", "aiLimit": 5-200}
 *   GET  /api/admin/logs?max=200      admin: newest activity
 *   POST /api/assistant               approved users: {"message", "lang"} -> {"reply", "items"}
 *   POST /api/log                     any session: one activity line
 *   POST /api/feedback                any session: a message for the admin
 *   POST /api/adopt                   note a signed-out session's id on the account
 *   GET/POST /api/lists               the account's shopping lists
 *   POST /api/alerts                  price-drop emails on or off
 *   GET/POST /api/reported/:barcode   prices shoppers saw (approved accounts can add)
 */
import { addLog, aiLimit, AI_MAX, AI_MIN, anySession, appOf, defaultDeps, escapeHtml, HttpError, isAdmin, israelDay, limit, mailAdmin, requireAdmin, serviceAccount, signedIn, type Deps, type Env } from './core';
import { adopt, feedback, getLists, getReported, log, logs, putLists, report, setAlerts } from './activity';
import type { FirebaseUser } from './auth';

export { israelDay, type Deps, type Env } from './core';

export type Status = 'pending' | 'approved' | 'blocked';

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, content-type, x-app',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...CORS } });

const aiReady = (env: Env) => Boolean(env.GROQ_API_KEY || env.GEMINI_API_KEY);

function signupMail(env: Env, deps: Deps, user: FirebaseUser, origin: string): Promise<boolean> {
  const who = user.name ? `${user.name} (${user.email})` : user.email;
  return mailAdmin(env, deps, 'סל חכם: הרשמה חדשה ממתינה לאישור', `<p>${escapeHtml(who)} נרשם/ה וממתין/ה לאישור.</p><p><a href="${origin}/#/admin">לאישור או חסימה</a></p>`);
}

async function me(request: Request, env: Env, deps: Deps) {
  const sa = serviceAccount(env);
  const user = await anySession(request, sa, deps);
  if (user.anonymous) return { status: 'anonymous', admin: false, email: '', alerts: false, ai: { used: 0, limit: 0, enabled: aiReady(env) } };
  const db = deps.db(sa);
  const admin = isAdmin(user, env);
  let doc = await db.get(`users/${user.uid}`);
  if (!doc) {
    const status: Status = admin ? 'approved' : 'pending';
    doc = { email: user.email, name: user.name, status, created: deps.now().toISOString(), lastSeen: deps.now().toISOString(), app: appOf(request) };
    if ((await db.create(`users/${user.uid}`, doc)) && !admin) {
      await signupMail(env, deps, user, new URL(request.url).origin).catch(() => undefined);
    }
    doc = (await db.get(`users/${user.uid}`)) ?? doc;
  } else {
    const status = admin ? 'approved' : doc.status;
    await db.patch(`users/${user.uid}`, { lastSeen: deps.now().toISOString(), app: appOf(request), ...(status !== doc.status ? { status } : {}) });
    doc.status = status;
  }
  const usage = await db.get(`usage/${user.uid}_${israelDay(deps.now())}`);
  return { status: doc.status as Status, admin, email: user.email, alerts: doc.alerts === true, ai: { used: Number(usage?.count ?? 0), limit: aiLimit(doc.aiLimit, env), enabled: aiReady(env) } };
}

async function listUsers(request: Request, env: Env, deps: Deps) {
  const { db } = await requireAdmin(request, env, deps);
  const day = israelDay(deps.now());
  const [users, usage] = await Promise.all([db.list('users'), db.list('usage')]);
  const today = new Map(usage.filter((u) => u.id.endsWith(`_${day}`)).map((u) => [u.id.slice(0, -day.length - 1), Number(u.count ?? 0)]));
  return {
    users: users
      .map((u) => ({ uid: u.id, email: u.email, name: u.name, status: u.status, created: u.created, lastSeen: u.lastSeen ?? '', app: u.app ?? '', anonUids: String(u.anonUids ?? '').split(',').filter(Boolean), aiToday: today.get(u.id) ?? 0, aiLimit: aiLimit(u.aiLimit, env) }))
      .sort((a, b) => String(b.created).localeCompare(String(a.created))),
  };
}

async function updateUser(request: Request, env: Env, deps: Deps, uid: string) {
  const { db, user } = await requireAdmin(request, env, deps);
  const { status, aiLimit: wanted } = (await request.json()) as { status?: string; aiLimit?: number };
  if (status === undefined && wanted === undefined) throw new HttpError(400, 'bad_request');
  if (status !== undefined && status !== 'approved' && status !== 'blocked' && status !== 'pending') throw new HttpError(400, 'bad_status');
  if (status !== undefined && uid === user.uid) throw new HttpError(400, 'not_yourself');
  if (wanted !== undefined && !Number.isFinite(Number(wanted))) throw new HttpError(400, 'bad_limit');
  const doc = await db.get(`users/${uid}`);
  if (!doc) throw new HttpError(404, 'no_user');
  const change = { ...(status ? { status } : {}), ...(wanted !== undefined ? { aiLimit: Math.min(AI_MAX, Math.max(AI_MIN, Math.round(Number(wanted)))) } : {}) };
  await db.patch(`users/${uid}`, change);
  const done = [status, wanted !== undefined ? `AI limit ${change.aiLimit} a day` : ''].filter(Boolean).join(', ');
  await addLog(db, deps, user, appOf(request), 'admin', `${doc.email}: ${done}`).catch(() => undefined);
  return { uid, ...change };
}

export interface AssistantItem {
  query: string;
  qty: number;
}

const SYSTEM = `You help Israeli shoppers in the app "Sal Chacham", which compares supermarket prices.
Turn the user's message into a shopping list of product search terms in Hebrew, as they would appear on an Israeli product label (e.g. "חלב תנובה 3%", "קוטג' 5%", "במבה"), with quantities.
Expand common abbreviations and slang. Never invent prices, stores or deals: the app adds real prices itself.
Answer with JSON only: {"reply": string, "items": [{"query": string, "qty": integer}]}.
"reply" never contains a price or an amount of money. "reply" is one or two short, friendly sentences in the user's language (he or en) about what you understood. If the message is not about shopping, reply politely and return no items.`;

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

/** The model never sees prices, so any price it writes is made up: that reply is not shown. */
export function groundedReply(reply: unknown): string {
  const text = String(reply ?? '').trim().slice(0, 400);
  return /₪|\$|ש["״]ח|שקל|shekel|\bNIS\b|\d+\.\d{2}\b/i.test(text) ? '' : text;
}

const GROQ_MODELS = ['openai/gpt-oss-120b', 'openai/gpt-oss-20b'];

/** Asks Groq (a smaller model when the first is busy), then Gemini when its key is set. */
async function askModel(env: Env, deps: Deps, text: string): Promise<string | null> {
  for (const model of env.GROQ_API_KEY ? GROQ_MODELS : []) {
    const res = await deps
      .fetcher('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: { authorization: `Bearer ${env.GROQ_API_KEY}`, 'content-type': 'application/json' },
        body: JSON.stringify({ model, temperature: 0.2, reasoning_effort: 'low', max_completion_tokens: 1500, response_format: { type: 'json_object' }, messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: text }] }),
      })
      .catch(() => null);
    if (res?.ok) return ((await res.json()) as { choices?: { message?: { content?: string } }[] }).choices?.[0]?.message?.content ?? '';
    console.log(JSON.stringify({ event: 'ai_failed', model, status: res?.status ?? 0 }));
  }
  if (!env.GEMINI_API_KEY) return null;
  const model = env.GEMINI_MODEL || 'gemini-flash-latest';
  const res = await deps.fetcher(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: SYSTEM }] },
      contents: [{ role: 'user', parts: [{ text }] }],
      generationConfig: { responseMimeType: 'application/json', responseSchema: SCHEMA, temperature: 0.2, maxOutputTokens: 800 },
    }),
  });
  if (!res.ok) return null;
  const out = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
  return out.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
}

async function assistant(request: Request, env: Env, deps: Deps) {
  const sa = serviceAccount(env);
  if (!aiReady(env)) throw new HttpError(503, 'ai_not_configured');
  const user = await signedIn(request, sa, deps);
  const db = deps.db(sa);
  const doc = await db.get(`users/${user.uid}`);
  if (doc?.status !== 'approved') throw new HttpError(403, doc?.status === 'blocked' ? 'blocked' : 'pending');
  const body = (await request.json().catch(() => ({}))) as { message?: string; lang?: string };
  const message = String(body.message ?? '').trim().slice(0, 500);
  if (!message) throw new HttpError(400, 'empty');
  limit(`ai:${user.uid}`, 6, 60_000, deps.now().getTime());
  const max = aiLimit(doc.aiLimit, env);
  const used = await db.increment(`usage/${user.uid}_${israelDay(deps.now())}`, 'count');
  if (used > max) throw new HttpError(429, 'quota');
  const note = (text: string) => addLog(db, deps, user, appOf(request), 'ai', text).catch(() => undefined);
  const text = await askModel(env, deps, `lang=${body.lang === 'en' ? 'en' : 'he'}\n${message}`);
  if (text === null) {
    await note('no answer from the AI service');
    throw new HttpError(502, 'ai_failed');
  }
  let parsed: { reply?: string; items?: unknown } = {};
  try {
    parsed = JSON.parse(text) as typeof parsed;
  } catch {
    throw new HttpError(502, 'ai_failed');
  }
  const items = cleanItems(parsed.items);
  await note(`"${message.slice(0, 120)}" -> ${items.length} items`);
  return { reply: groundedReply(parsed.reply), items, used, limit: max };
}

export async function handleApi(request: Request, env: Env, deps: Deps = defaultDeps): Promise<Response> {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  const path = new URL(request.url).pathname;
  try {
    if (path === '/api/me' && request.method === 'GET') return json(await me(request, env, deps));
    if (path === '/api/admin/users' && request.method === 'GET') return json(await listUsers(request, env, deps));
    const m = path.match(/^\/api\/admin\/users\/([A-Za-z0-9_-]{1,128})$/);
    if (m && request.method === 'POST') return json(await updateUser(request, env, deps, m[1]));
    if (path === '/api/admin/logs' && request.method === 'GET') return json(await logs(request, env, deps));
    if (path === '/api/log' && request.method === 'POST') return json(await log(request, env, deps));
    if (path === '/api/feedback' && request.method === 'POST') return json(await feedback(request, env, deps));
    if (path === '/api/adopt' && request.method === 'POST') return json(await adopt(request, env, deps));
    if (path === '/api/lists') return json(await (request.method === 'POST' ? putLists : getLists)(request, env, deps));
    if (path === '/api/alerts' && request.method === 'POST') return json(await setAlerts(request, env, deps));
    const r = path.match(/^\/api\/reported\/(\d{7,14})$/);
    if (r) limit(`reported:${request.headers.get('cf-connecting-ip') ?? ''}`, 60, 60_000, deps.now().getTime());
    if (r) return json(request.method === 'POST' ? await report(request, env, deps, r[1]) : await getReported(env, deps, r[1]));
    if (path === '/api/assistant' && request.method === 'POST') return json(await assistant(request, env, deps));
    if (path === '/api/health') return json({ ok: true, accounts: Boolean(env.FIREBASE_SERVICE_ACCOUNT), ai: aiReady(env), mail: Boolean(env.RESEND_API_KEY && env.ADMIN_EMAIL) });
    return json({ error: 'not_found' }, 404);
  } catch (error) {
    if (error instanceof HttpError) return json({ error: error.code }, error.status);
    console.error(JSON.stringify({ event: 'error', path, message: String(error).slice(0, 200) }));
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
