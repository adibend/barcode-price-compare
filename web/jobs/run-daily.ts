/**
 * Daily emails (GitHub Actions, daily-mail.yml), after the morning's prices are in:
 *  - the admin's report on yesterday's activity;
 *  - price drops on products in people's lists (for those who switched it on);
 *  - "there is a price now" for barcodes that had none when someone scanned them.
 *
 * Until USER_MAIL_LIVE is "1", every email for a user goes to the admin instead, marked with who would
 * get it. The repository and its run logs are public: this prints counts only, never who or what.
 */
import { readFileSync, existsSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { appendFileSync } from 'node:fs';
import nodemailer from 'nodemailer';
import { Firestore } from '../worker/firestore';
import type { ServiceAccount } from '../worker/auth';
import type { Drop } from '../src/data';
import { adminReport, dropMails, MISS, rescueMails, type Line, type Mail, type Person } from './daily';

const env = process.env;
const say = (line: string) => {
  console.log(line);
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, `${line}\n`);
};
const missing = ['FIREBASE_SERVICE_ACCOUNT', 'GMAIL_USER', 'GMAIL_APP_PASSWORD'].filter((k) => !env[k]);
if (missing.length) {
  say(`Daily emails are off. Missing GitHub secrets: ${missing.join(', ')}`);
  process.exit(0);
}

async function main(): Promise<void> {
  const LIVE = env.USER_MAIL_LIVE === '1';
  const site = (env.SITE_URL ?? '').replace(/\/?$/, '/');
  const folder = env.PRICES_DIR ?? '../prices';
  const admin = env.GMAIL_USER as string;
  const now = new Date();
  const db = new Firestore(JSON.parse(env.FIREBASE_SERVICE_ACCOUNT as string) as ServiceAccount);

  const people: Person[] = (await db.list('users')).map((u) => ({ id: u.id, email: String(u.email ?? ''), name: String(u.name ?? ''), status: String(u.status ?? ''), alerts: u.alerts === true, anonUids: String(u.anonUids ?? '') }));
  const logs = (await db.newest('logs', 'time', 5000, new Date(now.getTime() - 7 * 86_400_000).toISOString())) as unknown as Line[];

  // Only the barcodes people missed are read from the price file.
  const missed = new Set(logs.map((l) => MISS.exec(l.message)?.[1].replace(/^0+/, '')).filter(Boolean));
  const priced = new Map<string, string>();
  const chains = new Map<string, string>();
  for (const [i, line] of gunzipSync(readFileSync(`${folder}/prices.tsv.gz`)).toString('utf8').split('\n').entries()) {
    const fields = line.split('\t');
    if (i === 0) for (const part of (fields[2] ?? '').split('|')) chains.set(part.split('=')[0], (part.split('=')[1] ?? '').replace(/[A-Za-z ]+$/, '').trim());
    else if (missed.has(fields[0])) priced.set(fields[0], fields[1]);
  }
  const drops: Drop[] = existsSync(`${folder}/drops.json`) ? (JSON.parse(readFileSync(`${folder}/drops.json`, 'utf8')) as { drops: Drop[] }).drops : [];
  const lists = new Map<string, string>();
  for (const p of people.filter((x) => x.alerts && x.status === 'approved')) lists.set(p.id, String((await db.get(`lists/${p.id}`))?.data ?? ''));

  const post = nodemailer.createTransport({ service: 'gmail', auth: { user: admin, pass: env.GMAIL_APP_PASSWORD?.replace(/\s/g, '') } });
  const from = `"סל חכם" <${admin}>`;
  const day = now.toISOString().slice(0, 10);
  const mark = `admin report ${day}`;
  const report = adminReport(people, logs, new Date(now.getTime() - 86_400_000).toISOString());
  // The prices are refreshed twice a day; the report goes out once.
  if (logs.some((l) => l.uid === 'daily-job' && l.message === mark)) say('Report already sent today');
  else {
  await post.sendMail({ from, to: admin, subject: `Sal Chacham: activity, last 24 hours (${Object.values(report.counts).reduce((a, b) => a + b, 0) ? 'details inside' : 'quiet day'})`, html: report.html });
  say(`Report sent to the admin: ${Object.entries(report.counts).map(([k, n]) => `${k} ${n}`).join(', ')}`);
    await db.create(`logs/${now.toISOString().replace(/\D/g, '')}-report`, { time: now.toISOString(), uid: 'daily-job', email: 'daily job', app: 'daily job', kind: 'alert', message: mark });
  }

  const mails: Mail[] = [...dropMails(people, lists, drops, chains, logs, now, site), ...rescueMails(people, logs, priced, site)];
  let sent = 0;
  let failed = 0;
  for (const m of mails) {
    const note = LIVE ? '' : `[test · would be sent to ${m.to}] `;
    try {
      await post.sendMail({ from, to: LIVE ? m.to : admin, subject: note + m.subject, html: (note ? `<p style="background:#fff4d6;padding:8px">${note.replace(/[<>&]/g, '')}</p>` : '') + m.html });
      const time = new Date().toISOString();
      await db.create(`logs/${time.replace(/\D/g, '')}-${Math.random().toString(36).slice(2, 10)}`, { time, uid: m.uid, email: m.to, app: 'daily job', kind: 'alert', message: m.mark });
      sent++;
    } catch {
      failed++; // the reason can hold an address, so it stays out of this public log
    }
  }
  say(`Emails for users: ${sent} ${LIVE ? 'sent' : 'sent to the admin as a rehearsal'}, ${failed} failed`);
  if (failed) process.exitCode = 1;
}

main().catch((error: unknown) => {
  // Status codes and error names only: a full message could hold personal data.
  say(`Daily emails failed: ${/\b(\w+ )?\w+ \d{3}\b/.exec(String(error))?.[0] ?? (error as Error)?.name ?? 'error'}`);
  process.exit(1);
});
