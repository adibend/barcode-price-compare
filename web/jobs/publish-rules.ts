/**
 * Publishes firebase/firestore.rules through the Firebase Rules API. (The firebase command line tool
 * needs extra Google Cloud permissions that the standard service account key doesn't have.)
 */
import { readFileSync } from 'node:fs';
import { get, googleToken, type Account } from './google';

async function main(): Promise<void> {
  if (!process.env.FIREBASE_SERVICE_ACCOUNT) return console.log('No Firebase yet; skipping.');
  const sa = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT) as Account;
  if (sa.project_id === 'trip-flights') throw new Error('this key belongs to Trip Flights');
  const token = (await googleToken(sa)) ?? undefined;
  const api = `https://firebaserules.googleapis.com/v1/projects/${sa.project_id}`;
  const files = [{ name: 'firestore.rules', content: readFileSync('../firebase/firestore.rules', 'utf8') }];
  const made = await get(`${api}/rulesets`, token, { method: 'POST', body: JSON.stringify({ source: { files } }) });
  if (!made.ok) throw new Error(`creating the rules: HTTP ${made.status}`);
  const release = { name: `projects/${sa.project_id}/releases/cloud.firestore`, rulesetName: ((await made.json()) as { name: string }).name };
  let done = await get(`${api}/releases/cloud.firestore`, token, { method: 'PATCH', body: JSON.stringify({ release }) });
  if (done.status === 404) done = await get(`${api}/releases`, token, { method: 'POST', body: JSON.stringify(release) });
  if (!done.ok) throw new Error(`publishing the rules: HTTP ${done.status}`);
  const live = (await (await get(`${api}/releases/cloud.firestore`, token)).json()) as { rulesetName?: string };
  if (live.rulesetName !== release.rulesetName) throw new Error('the new rules are not the live ones');
  console.log('Database rules published');
}

main().catch((error: unknown) => {
  console.log(`::error::Database rules not published: ${error instanceof SyntaxError ? 'the key file is not valid' : (error as Error).message}`);
  process.exitCode = 1;
});
