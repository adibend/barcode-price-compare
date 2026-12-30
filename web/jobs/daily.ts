/** What the daily emails say and who gets them (no network here; run-daily.ts does the sending). */
import type { Drop } from '../src/data';
import { heAgree } from '../src/he-count';
import { isDeleted, parseLists } from '../src/sync';

export interface Person {
  id: string;
  email: string;
  name: string;
  status: string;
  alerts: boolean;
  anonUids: string;
}
export interface Line {
  time: string;
  uid: string;
  email: string;
  app: string;
  kind: string;
  message: string;
}
export interface Mail {
  uid: string;
  to: string;
  subject: string;
  html: string;
  /** Log line that stops the same email from going out twice. */
  mark: string;
}

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const shekel = (n: number) => `₪${n.toFixed(2)}`;
const rtl = (html: string) => `<div dir="rtl" style="font-family:Arial,sans-serif;font-size:16px;line-height:1.5;color:#14213d">${html}</div>`;
const marked = (logs: Line[], uid: string, mark: string) => logs.some((l) => l.kind === 'alert' && l.uid === uid && l.message === mark);

/** Price drops of the last day on products in a person's lists, for people who asked for these emails. */
export function dropMails(people: Person[], lists: Map<string, string>, drops: Drop[], chains: Map<string, string>, logs: Line[], now: Date, site: string): Mail[] {
  const fresh = drops.filter((d) => now.getTime() - Date.parse(d[5]) < 26 * 3_600_000);
  const day = now.toISOString().slice(0, 10);
  return people.flatMap((p) => {
    const mark = `price drops ${day}`;
    if (!p.alerts || p.status !== 'approved' || !p.email || marked(logs, p.id, mark)) return [];
    const mine = new Set(parseLists(lists.get(p.id) ?? '').flatMap((l) => (isDeleted(l) ? [] : l.items.map((i) => i.barcode))));
    const hits = fresh.filter((d) => mine.has(d[0]));
    if (!hits.length) return [];
    const rows = hits.map(([barcode, name, chain, was, price]) => `<li><a href="${site}#/product/${barcode}">${esc(name)}</a>: <b>${shekel(price)}</b> ב${esc(chains.get(chain) ?? chain)} (היה ${shekel(was)})</li>`).join('');
    return [{
      uid: p.id,
      to: p.email,
      mark,
      subject: heAgree(hits.length === 1 ? `סל חכם: ירד המחיר של ${hits[0][1]}` : `סל חכם: ירד המחיר של ${hits.length} מוצרים ברשימות שלך`),
      html: rtl(`<p>שלום ${esc(p.name || '')},</p><p>המחיר ירד במוצרים מהרשימות שלך:</p><ul>${rows}</ul><p style="color:#5a6275;font-size:13px">לפי קובצי המחירים של הרשתות. המחיר בקופה הוא הקובע. להפסקת המיילים: <a href="${site}#/account">החשבון שלי</a>.</p>`),
    }];
  });
}

export const MISS = /^(\d{7,14}): not found$/;

/** People who scanned a barcode that had no price then and has one now. */
export function rescueMails(people: Person[], logs: Line[], priced: Map<string, string>, site: string): Mail[] {
  const byId = new Map<string, Person>();
  for (const p of people) for (const id of [p.id, ...p.anonUids.split(',').filter(Boolean)]) byId.set(id, p);
  const found = new Map<string, Mail>();
  for (const line of logs) {
    const barcode = line.kind === 'scan' ? MISS.exec(line.message)?.[1].replace(/^0+/, '') : undefined;
    const name = barcode ? priced.get(barcode) : undefined;
    const person = byId.get(line.uid);
    if (!barcode || name === undefined || !person?.email || person.status !== 'approved') continue;
    const mark = `rescued ${barcode}`;
    if (marked(logs, person.id, mark)) continue;
    found.set(`${person.id}/${barcode}`, {
      uid: person.id,
      to: person.email,
      mark,
      subject: `סל חכם: יש עכשיו מחיר ל${name || barcode}`,
      html: rtl(`<p>שלום ${esc(person.name || '')},</p><p>ראיתי שסרקת מוצר ולא היה לו מחיר (ברקוד ${barcode}). עכשיו יש: <a href="${site}#/product/${barcode}"><b>${esc(name || barcode)}</b></a>, עם המחיר בכל רשת שמוכרת אותו.</p>`),
    });
  }
  return [...found.values()];
}

/** The admin's report on the last day: counts, what went wrong, and who did what. */
export function adminReport(people: Person[], logs: Line[], since: string): { counts: Record<string, number>; html: string } {
  const recent = logs.filter((l) => l.time >= since);
  const counts: Record<string, number> = {};
  for (const l of recent) counts[l.kind] = (counts[l.kind] ?? 0) + 1;
  counts.noAnswer = recent.filter((l) => /: not found$|: no products$|: no price$/.test(l.message)).length;
  counts.waiting = people.filter((p) => p.status === 'pending').length;
  const owner = (l: Line) => (l.email !== 'anonymous' ? l.email : (people.find((p) => p.anonUids.split(',').includes(l.uid))?.email ?? `anonymous ${l.uid.slice(0, 6)}`));
  const row = (l: Line) => `<li>${esc(l.time.slice(5, 16).replace('T', ' '))} · ${esc(owner(l))} · <b>${esc(l.kind)}</b> ${esc(l.message)} <small>${esc(l.app)}</small></li>`;
  const part = (title: string, lines: Line[]) => (lines.length ? `<h3>${title} (${lines.length})</h3><ul>${lines.slice(0, 100).map(row).join('')}</ul>` : '');
  const html = `<div dir="ltr" style="font-family:Arial,sans-serif;font-size:14px"><p>${Object.entries(counts).map(([k, n]) => `${k}: <b>${n}</b>`).join(' · ')}</p>
${part('Feedback', recent.filter((l) => l.kind === 'feedback'))}${part('Errors', recent.filter((l) => l.kind === 'error'))}${part('No answer', recent.filter((l) => /: not found$|: no products$|: no price$/.test(l.message)))}${part('Everything', recent)}</div>`;
  return { counts, html };
}
