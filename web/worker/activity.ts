/** Activity log, feedback, lists that follow the account, and prices reported by shoppers. */
import type { FirebaseUser } from './auth';
import { addLog, anySession, appOf, escapeHtml, HttpError, isAdmin, limit, mailAdmin, requireAdmin, serviceAccount, signedIn, verify, type Deps, type Env } from './core';

/** Kinds the app may write. "ai", "admin" and "feedback" lines are written by the server itself. */
const APP_KINDS = ['signin', 'scan', 'search', 'basket', 'error', 'alert'];
const MAX_LISTS = 200_000;

async function body<T>(request: Request): Promise<Partial<T>> {
  const value = (await request.json().catch(() => null)) as Partial<T> | null;
  if (!value || typeof value !== 'object') throw new HttpError(400, 'bad_request');
  return value;
}

export async function log(request: Request, env: Env, deps: Deps) {
  const sa = serviceAccount(env);
  const user = await anySession(request, sa, deps);
  const { kind, message } = await body<{ kind: string; message: string }>(request);
  if (!APP_KINDS.includes(String(kind)) || typeof message !== 'string' || !message.trim()) throw new HttpError(400, 'bad_request');
  limit(`log:${user.uid}`, 40, 60_000, deps.now().getTime());
  await addLog(deps.db(sa), deps, user, appOf(request), String(kind), message.trim());
  return { ok: true };
}

export async function logs(request: Request, env: Env, deps: Deps) {
  const { db } = await requireAdmin(request, env, deps);
  const max = Math.min(500, Math.max(1, Number(new URL(request.url).searchParams.get('max')) || 200));
  return { logs: await db.newest('logs', 'time', max) };
}

export async function feedback(request: Request, env: Env, deps: Deps) {
  const sa = serviceAccount(env);
  const user = await anySession(request, sa, deps);
  const text = String((await body<{ text: string }>(request)).text ?? '').trim().slice(0, 2000);
  if (!text) throw new HttpError(400, 'empty');
  limit(`feedback:${user.uid}`, 10, 86_400_000, deps.now().getTime());
  const from = user.anonymous ? `anonymous ${user.uid.slice(0, 6)}` : user.email;
  await addLog(deps.db(sa), deps, user, appOf(request), 'feedback', text);
  const mailed = await mailAdmin(
    env,
    deps,
    `סל חכם: משוב מ-${from}`,
    `<p dir="auto" style="white-space:pre-wrap;font-size:15px">${escapeHtml(text)}</p><p dir="ltr" style="color:#667;font-size:12px">${escapeHtml(`${from} · ${appOf(request)}`)}</p>`,
  ).catch(() => false);
  return { ok: true, mailed };
}

/** Signing in to an existing account: the searches made before that, signed out, are noted as theirs. */
export async function adopt(request: Request, env: Env, deps: Deps) {
  const sa = serviceAccount(env);
  const user = await signedIn(request, sa, deps);
  const before: FirebaseUser = await verify(String((await body<{ token: string }>(request)).token ?? ''), sa, deps);
  if (!before.anonymous) throw new HttpError(400, 'bad_request');
  const db = deps.db(sa);
  const doc = await db.get(`users/${user.uid}`);
  if (!doc) throw new HttpError(404, 'no_user');
  const ids = String(doc.anonUids ?? '').split(',').filter(Boolean);
  if (!ids.includes(before.uid)) await db.patch(`users/${user.uid}`, { anonUids: [...ids, before.uid].slice(-20).join(',') });
  return { ok: true };
}

async function member(request: Request, env: Env, deps: Deps) {
  const sa = serviceAccount(env);
  const user = await signedIn(request, sa, deps);
  const db = deps.db(sa);
  const doc = await db.get(`users/${user.uid}`);
  if (!doc) throw new HttpError(403, 'pending');
  if (doc.status === 'blocked') throw new HttpError(403, 'blocked');
  return { db, user, approved: doc.status === 'approved' || isAdmin(user, env) };
}

export async function getLists(request: Request, env: Env, deps: Deps) {
  const { db, user } = await member(request, env, deps);
  return { data: String((await db.get(`lists/${user.uid}`))?.data ?? '') };
}

export async function putLists(request: Request, env: Env, deps: Deps) {
  const { db, user } = await member(request, env, deps);
  limit(`lists:${user.uid}`, 60, 60_000, deps.now().getTime());
  const { data } = await body<{ data: string }>(request);
  if (typeof data !== 'string' || data.length > MAX_LISTS) throw new HttpError(400, 'bad_request');
  try {
    if (!Array.isArray(JSON.parse(data))) throw new Error('not a list');
  } catch {
    throw new HttpError(400, 'bad_request');
  }
  await db.patch(`lists/${user.uid}`, { data, updated: deps.now().toISOString() });
  return { ok: true };
}

export async function setAlerts(request: Request, env: Env, deps: Deps) {
  const { db, user } = await member(request, env, deps);
  const on = (await body<{ on: boolean }>(request)).on === true;
  await db.patch(`users/${user.uid}`, { alerts: on });
  return { alerts: on };
}

export interface Reported {
  chain: string;
  price: number;
  time: string;
}

export async function getReported(env: Env, deps: Deps, barcode: string) {
  const doc = await deps.db(serviceAccount(env)).get(`reported/${barcode}`);
  return { prices: JSON.parse(String(doc?.data ?? '[]')) as Reported[] };
}

/** A price a shopper saw for a product the chains' files don't have. Approved accounts only. */
export async function report(request: Request, env: Env, deps: Deps, barcode: string) {
  const { db, user, approved } = await member(request, env, deps);
  if (!approved) throw new HttpError(403, 'pending');
  limit(`report:${user.uid}`, 30, 3_600_000, deps.now().getTime());
  const { chain, price } = await body<{ chain: string; price: number }>(request);
  const amount = Math.round(Number(price) * 100) / 100;
  if (!/^[a-z_]{2,30}$/.test(String(chain)) || !(amount > 0 && amount < 10_000)) throw new HttpError(400, 'bad_request');
  const old = JSON.parse(String((await db.get(`reported/${barcode}`))?.data ?? '[]')) as Reported[];
  const prices = [{ chain: String(chain), price: amount, time: deps.now().toISOString() }, ...old.filter((r) => r.chain !== chain)];
  await db.patch(`reported/${barcode}`, { data: JSON.stringify(prices), by: user.uid });
  return { prices };
}
