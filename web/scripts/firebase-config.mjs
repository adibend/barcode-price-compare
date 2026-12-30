import process from 'node:process';
// Reads the Firebase web config as people paste it: JSON, or the snippet Firebase shows
// (const firebaseConfig = { apiKey: "…", … };). Returns JSON text, or '' when there is none.
const KEYS = ['apiKey', 'authDomain', 'projectId', 'storageBucket', 'messagingSenderId', 'appId', 'measurementId'];

export function firebaseConfig(text) {
  if (!text?.trim()) return '';
  const out = {};
  for (const key of KEYS) {
    const value = new RegExp(`["']?\\b${key}["']?\\s*:\\s*["']([^"']+)["']`).exec(text)?.[1];
    if (value) out[key] = value;
  }
  const missing = ['apiKey', 'authDomain', 'projectId', 'appId'].filter((k) => !out[k]);
  if (missing.length) throw new Error(`FIREBASE_WEB_CONFIG has no ${missing.join(', ')}. Paste the whole { … } block from Firebase.`);
  return JSON.stringify(out);
}

// node scripts/firebase-config.mjs: prints the project id (for scripts/check-firebase-project.sh).
if (process.argv[1]?.endsWith('firebase-config.mjs')) {
  try {
    console.log(JSON.parse(firebaseConfig(process.env.FIREBASE_WEB_CONFIG) || '{}').projectId ?? '');
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
