/** One email per finished pipeline run, passed or failed (notify.yml): result, version, build, commit, link. */
import { readFileSync } from 'node:fs';
import nodemailer from 'nodemailer';

const env = process.env;
const run = JSON.parse(env.RUN_JSON ?? '{}') as { name?: string; conclusion?: string; run_number?: number; head_sha?: string; head_branch?: string; html_url?: string; event?: string; display_title?: string };
const version = (JSON.parse(readFileSync('package.json', 'utf8')) as { version: string }).version;
const marks: Record<string, string> = { success: '✅ passed', cancelled: '⏹ cancelled', skipped: '⏭ skipped' };
const mark = marks[run.conclusion ?? ''] ?? `❌ ${run.conclusion ?? 'failed'}`;
const sha = (run.head_sha ?? '').slice(0, 7);
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

if (!env.GMAIL_USER || !env.GMAIL_APP_PASSWORD) {
  console.log('No GMAIL_USER / GMAIL_APP_PASSWORD secrets: no email');
} else {
  await nodemailer.createTransport({ service: 'gmail', auth: { user: env.GMAIL_USER, pass: env.GMAIL_APP_PASSWORD.replace(/\s/g, '') } }).sendMail({
    from: `"Sal Chacham" <${env.GMAIL_USER}>`,
    to: env.GMAIL_USER,
    subject: `Sal Chacham: ${run.name} ${mark} · v${version} · build ${run.run_number} · ${sha}`,
    html: `<p><b>${esc(run.name)}</b>: ${mark}</p><p>v${esc(version)} · build ${esc(run.run_number)} · commit ${esc(sha)} · branch ${esc(run.head_branch)} · ${esc(run.event)}</p><p>${esc(run.display_title)}</p><p><a href="${esc(run.html_url)}">Open the run</a></p>`,
  });
  console.log(`Sent: ${run.name} ${run.conclusion}`);
}
