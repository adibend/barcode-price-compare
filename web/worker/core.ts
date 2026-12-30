/** Shared pieces of the Worker API: settings, errors, sign-in, mail, activity log. */
import { verifyIdToken, type FirebaseUser, type ServiceAccount } from './auth';
import { Firestore } from './firestore';

export interface Env {
  ASSETS?: { fetch: (request: Request) => Promise<Response> };
  FIREBASE_SERVICE_ACCOUNT?: string;
  GROQ_API_KEY?: string;
  GEMINI_API_KEY?: string;
  GEMINI_MODEL?: string;
  RESEND_API_KEY?: string;
  ADMIN_EMAIL?: string;
  AI_DAILY_LIMIT?: string;
}

export interface Deps {
  fetcher: typeof fetch;
  db: (sa: ServiceAccount) => Firestore;
  now: () => Date;
}

export const defaultDeps: Deps = { fetcher: (...a) => fetch(...a), db: (sa) => new Firestore(sa), now: () => new Date() };

export class HttpError extends Error {
  constructor(readonly status: number, readonly code: string) {
    super(code);
  }
}

export function israelDay(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

export function serviceAccount(env: Env): ServiceAccount {
  if (!env.FIREBASE_SERVICE_ACCOUNT) throw new HttpError(503, 'not_configured');
  return JSON.parse(env.FIREBASE_SERVICE_ACCOUNT) as ServiceAccount;
}

export async function verify(token: string, sa: ServiceAccount, deps: Deps): Promise<FirebaseUser> {
  try {
    return await verifyIdToken(token, sa.project_id, deps.fetcher, deps.now().getTime());
  } catch {
    throw new HttpError(401, 'sign_in');
  }
}

/** Whoever has a session, a signed-out visitor's anonymous one included. */
export async function anySession(request: Request, sa: ServiceAccount, deps: Deps): Promise<FirebaseUser> {
  const token = (request.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!token) throw new HttpError(401, 'sign_in');
  return verify(token, sa, deps);
}

/** A person with an account (anonymous sessions are refused). */
export async function signedIn(request: Request, sa: ServiceAccount, deps: Deps): Promise<FirebaseUser> {
  const user = await anySession(request, sa, deps);
  if (user.anonymous) throw new HttpError(401, 'sign_in');
  return user;
}

export const isAdmin = (user: FirebaseUser, env: Env) =>
  !user.anonymous && Boolean(env.ADMIN_EMAIL) && user.emailVerified && user.email === String(env.ADMIN_EMAIL).trim().toLowerCase();

export async function requireAdmin(request: Request, env: Env, deps: Deps) {
  const sa = serviceAccount(env);
  const user = await signedIn(request, sa, deps);
  if (!isAdmin(user, env)) throw new HttpError(403, 'admin_only');
  return { db: deps.db(sa), user };
}

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

/** Emails the admin through Resend. False when mail isn't set up or was refused. */
export async function mailAdmin(env: Env, deps: Deps, subject: string, html: string): Promise<boolean> {
  if (!env.RESEND_API_KEY || !env.ADMIN_EMAIL) return false;
  const res = await deps.fetcher('https://api.resend.com/emails', {
    method: 'POST',
    headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json' },
    body: JSON.stringify({ from: 'סל חכם <onboarding@resend.dev>', to: [env.ADMIN_EMAIL], subject, html: `<div dir="rtl">${html}</div>` }),
  });
  return res.ok;
}

/** App version the request came from, e.g. "1.1.0 (12) web": short, plain characters only. */
export const appOf = (request: Request) => (request.headers.get('x-app') ?? '').replace(/[^\w.() -]/g, '').slice(0, 40);

export async function addLog(db: Firestore, deps: Deps, user: FirebaseUser, app: string, kind: string, message: string): Promise<void> {
  const time = deps.now().toISOString();
  const id = `${time.replace(/\D/g, '')}-${crypto.randomUUID().slice(0, 8)}`;
  await db.create(`logs/${id}`, { time, uid: user.uid, email: user.anonymous ? 'anonymous' : user.email, app, kind, message: message.slice(0, 300) });
}

const used = new Map<string, [number, number]>();
/** Best-effort limit per server instance: at most `max` uses of `key` in each window. */
export function limit(key: string, max: number, windowMs: number, now: number): void {
  const slot = Math.floor(now / windowMs);
  const [s, n] = used.get(key) ?? [slot, 0];
  const count = s === slot ? n + 1 : 1;
  if (used.size > 5000) used.clear();
  used.set(key, [slot, count]);
  if (count > max) throw new HttpError(429, 'slow_down');
}
export const resetLimits = () => used.clear();

export const AI_MIN = 5;
export const AI_MAX = 200;
/** One person's daily AI limit: their own if the admin set one, otherwise the default. */
export function aiLimit(own: unknown, env: Env): number {
  const n = Number(own);
  return own != null && own !== '' && Number.isFinite(n) ? Math.min(AI_MAX, Math.max(AI_MIN, Math.round(n))) : Number(env.AI_DAILY_LIMIT ?? 20);
}
