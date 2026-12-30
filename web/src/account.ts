/**
 * Sign-in (Firebase Auth, loaded only when needed) and calls to the site's API.
 * Builds without FIREBASE_WEB_CONFIG have no accounts: scanning still works.
 * Test builds (FAKE_AUTH=1) use a fake user so the browser tests need no Firebase.
 */
declare const __FIREBASE__: string;
declare const __FAKE_AUTH__: boolean;
declare const __REMOTE_DATA__: boolean;
declare const __SITE__: string;
declare const __APP_VERSION__: string;
declare const __BUILD__: string;

export interface User {
  uid: string;
  email: string;
  name: string;
  verified: boolean;
}

export type Status = 'pending' | 'approved' | 'blocked';
export type LogKind = 'signin' | 'scan' | 'search' | 'basket' | 'error' | 'alert' | 'ai' | 'admin' | 'feedback';

export interface LogLine {
  id: string;
  time: string;
  uid: string;
  email: string;
  app: string;
  kind: LogKind;
  message: string;
}

export interface Reported {
  chain: string;
  price: number;
  time: string;
}

export interface Me {
  status: Status;
  /** Price-drop emails on the products in this person's lists. */
  alerts: boolean;
  admin: boolean;
  email: string;
  ai: { used: number; limit: number; enabled: boolean };
}

export interface AdminUser {
  uid: string;
  email: string;
  name: string;
  status: Status;
  created: string;
  aiToday: number;
  aiLimit: number;
  lastSeen: string;
  app: string;
  anonUids: string[];
}

export interface AssistantAnswer {
  reply: string;
  items: { query: string; qty: number }[];
  used: number;
  limit: number;
}

export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string) {
    super(code);
  }
}

const FAKE_KEY = 'sal-chacham:fake-user';

export const accountsEnabled = (): boolean => __FAKE_AUTH__ || Boolean(__FIREBASE__);

type AuthModule = typeof import('firebase/auth');
let auth: Fb | null = null;

async function firebase(): Promise<Fb> {
  if (auth) return auth;
  const [{ initializeApp }, mod] = await Promise.all([import('firebase/app'), import('firebase/auth')]);
  const app = initializeApp(JSON.parse(__FIREBASE__) as Record<string, string>);
  auth = { mod, auth: mod.getAuth(app) };
  auth.auth.languageCode = document.documentElement.lang || 'he';
  return auth;
}

const fromFirebase = (u: import('firebase/auth').User | null): User | null =>
  u && !u.isAnonymous ? { uid: u.uid, email: u.email ?? '', name: u.displayName ?? '', verified: u.emailVerified } : null;

let current: User | null = null;
/** True while there is any session, a signed-out visitor's anonymous one included. */
let session = false;
const listeners: ((u: User | null) => void)[] = [];
let ready: Promise<void> | null = null;

function emit(u: User | null) {
  current = u;
  listeners.forEach((fn) => fn(u));
}

/** Starts watching the signed-in user; resolves when the first state is known. */
export function startAuth(): Promise<void> {
  if (ready) return ready;
  if (!accountsEnabled()) return (ready = Promise.resolve());
  if (__FAKE_AUTH__) {
    const raw = localStorage.getItem(FAKE_KEY);
    current = raw ? (JSON.parse(raw) as User) : null;
    session = true;
    return (ready = Promise.resolve());
  }
  ready = firebase().then(
    (f) =>
      new Promise<void>((resolve) => {
        f.mod.onAuthStateChanged(f.auth, (u) => {
          session = Boolean(u);
          emit(fromFirebase(u));
          if (u) return resolve();
          // Signed out: an anonymous session, so activity is still logged. When that is off in
          // Firebase, or the phone is offline, the app works without it.
          f.mod.signInAnonymously(f.auth).catch(() => resolve());
        });
      }),
  );
  return ready;
}

export const currentUser = (): User | null => current;
export const onUserChange = (fn: (u: User | null) => void): void => void listeners.push(fn);

function fake(email: string, name = ''): User {
  const user = { uid: `fake-${email.replace(/\W/g, '')}`, email, name, verified: true };
  localStorage.setItem(FAKE_KEY, JSON.stringify(user));
  emit(user);
  return user;
}

interface Fb {
  mod: AuthModule;
  auth: import('firebase/auth').Auth;
}

const anonymousUser = (f: Fb) => (f.auth.currentUser?.isAnonymous ? f.auth.currentUser : null);

/** Notes the signed-out session's id on the account that just signed in. */
async function keepHistory(anonToken: string | null): Promise<void> {
  if (!anonToken) return;
  await api('me').catch(() => undefined); // makes sure the account exists
  await api('adopt', { token: anonToken }).catch(() => undefined);
}

/** After an anonymous session became an account: same id, new kind of token. */
async function upgraded(user: import('firebase/auth').User): Promise<void> {
  await user.getIdToken(true);
  emit(fromFirebase(user));
}

export async function signIn(email: string, password: string): Promise<void> {
  if (__FAKE_AUTH__) return void fake(email);
  const f = await firebase();
  const before = (await anonymousUser(f)?.getIdToken()) ?? null;
  await f.mod.signInWithEmailAndPassword(f.auth, email, password);
  void keepHistory(before);
}

export async function signUp(email: string, password: string, name: string): Promise<void> {
  if (__FAKE_AUTH__) return void fake(email, name);
  const f = await firebase();
  const anon = anonymousUser(f);
  const cred = anon
    ? await f.mod.linkWithCredential(anon, f.mod.EmailAuthProvider.credential(email, password))
    : await f.mod.createUserWithEmailAndPassword(f.auth, email, password);
  if (name) await f.mod.updateProfile(cred.user, { displayName: name });
  await f.mod.sendEmailVerification(cred.user).catch(() => undefined);
  await upgraded(cred.user);
}

export async function signInWithGoogle(): Promise<void> {
  if (__FAKE_AUTH__) return void fake('google.user@example.com', 'Google User');
  const f = await firebase();
  const provider = new f.mod.GoogleAuthProvider();
  const anon = anonymousUser(f);
  if (!anon) return void (await f.mod.signInWithPopup(f.auth, provider));
  const before = await anon.getIdToken();
  try {
    await upgraded((await f.mod.linkWithPopup(anon, provider)).user);
  } catch (error) {
    // This Google account already has an account here: sign in to it and keep the history.
    if ((error as { code?: string }).code !== 'auth/credential-already-in-use') throw error;
    const cred = f.mod.GoogleAuthProvider.credentialFromError(error as import('firebase/app').FirebaseError);
    if (!cred) throw error;
    await f.mod.signInWithCredential(f.auth, cred);
    void keepHistory(before);
  }
}

export async function resetPassword(email: string): Promise<void> {
  if (__FAKE_AUTH__) return;
  const f = await firebase();
  await f.mod.sendPasswordResetEmail(f.auth, email);
}

export async function signOut(): Promise<void> {
  if (__FAKE_AUTH__) {
    localStorage.removeItem(FAKE_KEY);
    return emit(null);
  }
  const f = await firebase();
  await f.mod.signOut(f.auth);
}

async function token(): Promise<string> {
  if (__FAKE_AUTH__) return `fake:${current?.uid ?? 'anon'}`;
  const f = await firebase();
  return (await f.auth.currentUser?.getIdToken()) ?? '';
}

function apiBase(): string {
  return __REMOTE_DATA__ ? __SITE__ : new URL('./', document.baseURI).href;
}

/** What this copy of the app is, for the admin's log: "1.1.0 (12) web". */
export const APP_LABEL = `${__APP_VERSION__} (${__BUILD__}) ${__REMOTE_DATA__ ? 'android' : 'web'}`;

async function api<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(`${apiBase()}api/${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { authorization: `Bearer ${await token()}`, 'x-app': APP_LABEL, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new ApiError(response.status, data.error ?? 'server');
  return data;
}

export const fetchMe = () => api<Me>('me');
export const fetchUsers = () => api<{ users: AdminUser[] }>('admin/users');
export const updateUser = (uid: string, change: { status?: Status; aiLimit?: number }) =>
  api<{ uid: string; status?: Status; aiLimit?: number }>(`admin/users/${encodeURIComponent(uid)}`, change);
export const fetchLogs = (max = 200) => api<{ logs: LogLine[] }>(`admin/logs?max=${max}`);
export const fetchLists = () => api<{ data: string }>('lists');
export const saveLists = (data: string) => api<{ ok: boolean }>('lists', { data });
export const setAlerts = (on: boolean) => api<{ alerts: boolean }>('alerts', { on });
export const sendFeedback = (text: string) => api<{ ok: boolean; mailed: boolean }>('feedback', { text });
export const fetchReported = (barcode: string) => api<{ prices: Reported[] }>(`reported/${barcode}`);
export const reportPrice = (barcode: string, chain: string, price: number) => api<{ prices: Reported[] }>(`reported/${barcode}`, { chain, price });

/** Adds a line to the activity log. Never gets in the user's way: failures are ignored. */
export function logActivity(kind: LogKind, message: string): void {
  if (!accountsEnabled()) return;
  void startAuth()
    .then(() => (session ? api('log', { kind, message }) : undefined))
    .catch(() => undefined);
}
export const askAssistant = (message: string, lang: string) => api<AssistantAnswer>('assistant', { message, lang });

/** Firebase error code -> our i18n key. */
export function authErrorKey(error: unknown): string {
  const code = (error as { code?: string })?.code ?? '';
  if (code.includes('email-already-in-use')) return 'errEmailUsed';
  if (code.includes('weak-password')) return 'errWeakPassword';
  if (code.includes('unauthorized-domain')) return 'errDomain';
  if (code.includes('invalid-email')) return 'errBadEmail';
  if (code.includes('popup')) return 'errPopup';
  if (code.includes('invalid-credential') || code.includes('wrong-password') || code.includes('user-not-found')) return 'errCredentials';
  return 'errGeneric';
}
