/**
 * Do the keys in GitHub Secrets really work? Asks each service one harmless question (nothing is sent
 * or changed) and prints OK or what to fix. This log is public: never a value, an address or a reply.
 */
import { createSign } from 'node:crypto';
import { appendFileSync } from 'node:fs';
import nodemailer from 'nodemailer';
import { firebaseConfig } from '../scripts/firebase-config.mjs';

const env = process.env;
const SITE = 'sal-chacham.adibend.workers.dev';
let problems = 0;
const say = (ok: boolean | null, what: string, fix = '') => {
  if (ok === false) problems++;
  const line = `${ok === null ? 'off ' : ok ? 'OK  ' : 'FIX '} ${what}${ok ? '' : fix && `: ${fix}`}`;
  console.log(line);
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, `${line}\n\n`);
};
const get = (url: string, token?: string, init: RequestInit = {}) =>
  fetch(url, { ...init, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), 'content-type': 'application/json' }, signal: AbortSignal.timeout(20_000) }).catch(() => new Response(null, { status: 503 }));

async function googleToken(sa: { client_email: string; private_key: string }): Promise<string | null> {
  const part = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${part({ alg: 'RS256', typ: 'JWT' })}.${part({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/cloud-platform', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 600 })}`;
  const signature = createSign('RSA-SHA256').update(unsigned).sign(sa.private_key, 'base64url');
  const res = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${signature}` }) });
  return res.ok ? ((await res.json()) as { access_token: string }).access_token : null;
}

async function firebase(): Promise<void> {
  let web: { projectId?: string; apiKey?: string } = {};
  try {
    web = JSON.parse(firebaseConfig(env.FIREBASE_WEB_CONFIG) || '{}') as typeof web;
    say(web.projectId ? true : null, 'FIREBASE_WEB_CONFIG', 'not set');
  } catch {
    say(false, 'FIREBASE_WEB_CONFIG', 'paste the whole { … } block that Firebase shows');
  }
  if (!env.FIREBASE_SERVICE_ACCOUNT) return say(null, 'FIREBASE_SERVICE_ACCOUNT', 'not set');
  let sa: { client_email: string; private_key: string; project_id: string };
  let token: string | null = null;
  try {
    sa = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT) as typeof sa;
    token = await googleToken(sa);
  } catch {
    return say(false, 'FIREBASE_SERVICE_ACCOUNT', 'not a complete key file; paste the whole downloaded .json file');
  }
  say(Boolean(token), 'FIREBASE_SERVICE_ACCOUNT key', 'Google refused it; generate a new private key');
  if (!token) return;
  const id = sa.project_id;
  say(id !== 'trip-flights', "Firebase project is this app's own", 'this key belongs to Trip Flights');
  if (web.projectId) say(web.projectId === id, 'Both Firebase secrets are from one project', 'they are from two different projects');

  const db = await get(`https://firestore.googleapis.com/v1/projects/${id}/databases/(default)/documents/users?pageSize=1`, token);
  say(db.ok, 'Firestore database', db.status === 404 || db.status === 403 ? `create it in Firebase > Firestore Database, named (default) (HTTP ${db.status})` : `HTTP ${db.status}`);

  const res = await get(`https://identitytoolkit.googleapis.com/admin/v2/projects/${id}/config`, token);
  if (!res.ok) return say(false, 'Authentication', `open Firebase > Authentication and click Get started (HTTP ${res.status})`);
  const auth = (await res.json()) as { signIn?: { email?: { enabled?: boolean }; anonymous?: { enabled?: boolean } }; authorizedDomains?: string[] };
  say(auth.signIn?.email?.enabled === true, 'Sign-in with email', 'enable Email/Password');
  say(auth.signIn?.anonymous?.enabled === true, 'Anonymous sessions', 'enable Anonymous');
  const google = await get(`https://identitytoolkit.googleapis.com/admin/v2/projects/${id}/defaultSupportedIdpConfigs/google.com`, token);
  say(google.ok && ((await google.json()) as { enabled?: boolean }).enabled === true, 'Sign-in with Google', 'enable Google');
  say(auth.authorizedDomains?.includes(SITE) === true, 'Authorized domain', `add ${SITE}`);
}

async function main(): Promise<void> {
  await firebase();

  const email = /^\S+@\S+\.\S+$/;
  say(env.ADMIN_EMAIL ? email.test(env.ADMIN_EMAIL.trim()) : null, 'ADMIN_EMAIL', env.ADMIN_EMAIL ? 'not an email address' : 'not set');

  if (!env.GROQ_API_KEY) say(null, 'GROQ_API_KEY', 'not set');
  else {
    const res = await get('https://api.groq.com/openai/v1/models', env.GROQ_API_KEY.trim());
    const models = res.ok ? ((await res.json()) as { data: { id: string }[] }).data.map((m) => m.id) : [];
    say(res.ok, 'GROQ_API_KEY', `Groq refused it (HTTP ${res.status})`);
    if (res.ok) for (const m of ['openai/gpt-oss-120b', 'openai/gpt-oss-20b']) say(models.includes(m), `Groq model ${m}`, 'no longer offered');
  }

  if (!env.RESEND_API_KEY) say(null, 'RESEND_API_KEY', 'not set');
  else {
    // A key limited to sending is refused here with "restricted_api_key": that is a working key.
    const res = await get('https://api.resend.com/domains', env.RESEND_API_KEY.trim());
    say(res.ok || (await res.text()).includes('restricted_api_key'), 'RESEND_API_KEY', `Resend refused it (HTTP ${res.status})`);
  }

  if (!env.GMAIL_USER || !env.GMAIL_APP_PASSWORD) say(null, 'GMAIL_USER and GMAIL_APP_PASSWORD', 'not both set');
  else {
    const ok = await nodemailer.createTransport({ service: 'gmail', auth: { user: env.GMAIL_USER, pass: env.GMAIL_APP_PASSWORD } }).verify().then(() => true, () => false);
    say(ok, 'Gmail sign-in', 'refused; use a 16-letter app password, not the normal password');
  }
  for (const name of ['ADMIN_EMAIL', 'GROQ_API_KEY', 'RESEND_API_KEY', 'GMAIL_USER']) if (env[name] && env[name] !== env[name]?.trim()) say(false, name, 'has a space or line break at its start or end; paste it again');
  console.log(problems ? `${problems} to fix` : 'Everything that is set works');
  if (problems) process.exitCode = 1;
}

main().catch(() => {
  console.log('The check itself failed'); // no details: they could hold a value
  process.exitCode = 1;
});
