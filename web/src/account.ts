/**
 * Sign-in (Firebase Auth, loaded only when needed) and calls to the site's API.
 * Builds without FIREBASE_WEB_CONFIG have no accounts: scanning still works.
 * Test builds (FAKE_AUTH=1) use a fake user so the browser tests need no Firebase.
 */
declare const __FIREBASE__: string;
declare const __FAKE_AUTH__: boolean;
declare const __REMOTE_DATA__: boolean;
declare const __SITE__: string;

export interface User {
  uid: string;
  email: string;
  name: string;
  verified: boolean;
}

export type Status = 'pending' | 'approved' | 'blocked';

export interface Me {
  status: Status;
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
let auth: { mod: AuthModule; auth: import('firebase/auth').Auth } | null = null;

async function firebase() {
  if (auth) return auth;
  const [{ initializeApp }, mod] = await Promise.all([import('firebase/app'), import('firebase/auth')]);
  const app = initializeApp(JSON.parse(__FIREBASE__) as Record<string, string>);
  auth = { mod, auth: mod.getAuth(app) };
  auth.auth.languageCode = document.documentElement.lang || 'he';
  return auth;
}

const fromFirebase = (u: import('firebase/auth').User | null): User | null =>
  u ? { uid: u.uid, email: u.email ?? '', name: u.displayName ?? '', verified: u.emailVerified } : null;

let current: User | null = null;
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
    return (ready = Promise.resolve());
  }
  ready = firebase().then(
    (f) =>
      new Promise<void>((resolve) => {
        f.mod.onAuthStateChanged(f.auth, (u) => {
          emit(fromFirebase(u));
          resolve();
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

export async function signIn(email: string, password: string): Promise<void> {
  if (__FAKE_AUTH__) return void fake(email);
  const f = await firebase();
  await f.mod.signInWithEmailAndPassword(f.auth, email, password);
}

export async function signUp(email: string, password: string, name: string): Promise<void> {
  if (__FAKE_AUTH__) return void fake(email, name);
  const f = await firebase();
  const cred = await f.mod.createUserWithEmailAndPassword(f.auth, email, password);
  if (name) await f.mod.updateProfile(cred.user, { displayName: name });
  await f.mod.sendEmailVerification(cred.user).catch(() => undefined);
  emit(fromFirebase(cred.user));
}

export async function signInWithGoogle(): Promise<void> {
  if (__FAKE_AUTH__) return void fake('google.user@example.com', 'Google User');
  const f = await firebase();
  await f.mod.signInWithPopup(f.auth, new f.mod.GoogleAuthProvider());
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
  if (__FAKE_AUTH__) return current ? `fake:${current.uid}` : '';
  const f = await firebase();
  return (await f.auth.currentUser?.getIdToken()) ?? '';
}

function apiBase(): string {
  return __REMOTE_DATA__ ? __SITE__ : new URL('./', document.baseURI).href;
}

async function api<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(`${apiBase()}api/${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { authorization: `Bearer ${await token()}`, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new ApiError(response.status, data.error ?? 'server');
  return data;
}

export const fetchMe = () => api<Me>('me');
export const fetchUsers = () => api<{ users: AdminUser[] }>('admin/users');
export const setUserStatus = (uid: string, status: Status) => api<{ uid: string; status: Status }>(`admin/users/${encodeURIComponent(uid)}`, { status });
export const askAssistant = (message: string, lang: string) => api<AssistantAnswer>('assistant', { message, lang });

/** Firebase error code -> our i18n key. */
export function authErrorKey(error: unknown): string {
  const code = (error as { code?: string })?.code ?? '';
  if (code.includes('email-already-in-use')) return 'errEmailUsed';
  if (code.includes('weak-password')) return 'errWeakPassword';
  if (code.includes('invalid-email')) return 'errBadEmail';
  if (code.includes('popup')) return 'errPopup';
  if (code.includes('invalid-credential') || code.includes('wrong-password') || code.includes('user-not-found')) return 'errCredentials';
  return 'errGeneric';
}
