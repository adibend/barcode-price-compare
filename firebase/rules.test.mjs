// Firestore rules, checked in the Firebase emulator on every push.
import { readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import { assertFails, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc } from 'firebase/firestore';

let env;
before(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-sal-chacham', firestore: { rules: readFileSync('firestore.rules', 'utf8') } });
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'users/u1'), { status: 'pending', email: 'u1@example.com' });
    await setDoc(doc(ctx.firestore(), 'usage/u1_2026-12-21'), { count: 3 });
  });
});
after(() => env.cleanup());

test('a signed-in user cannot approve themselves', async () => {
  const db = env.authenticatedContext('u1', { email: 'u1@example.com', email_verified: true }).firestore();
  await assertFails(updateDoc(doc(db, 'users/u1'), { status: 'approved' }));
});

test('a signed-in user cannot reset their AI counter', async () => {
  const db = env.authenticatedContext('u1').firestore();
  await assertFails(setDoc(doc(db, 'usage/u1_2026-12-21'), { count: 0 }));
});

test("users cannot read each other's accounts", async () => {
  const db = env.authenticatedContext('u2').firestore();
  await assertFails(getDoc(doc(db, 'users/u1')));
});

test('signed-out visitors can do nothing', async () => {
  const db = env.unauthenticatedContext().firestore();
  await assertFails(getDoc(doc(db, 'users/u1')));
  await assertFails(setDoc(doc(db, 'users/x'), { status: 'approved' }));
});
