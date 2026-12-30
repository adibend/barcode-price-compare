import { describe, expect, it } from 'vitest';
import { firebaseConfig } from '../../scripts/firebase-config.mjs';

const values = { apiKey: 'k-1', authDomain: 'x.firebaseapp.com', projectId: 'x', storageBucket: 'x.app', messagingSenderId: '1', appId: '1:1:web:a' };

describe('Firebase web config', () => {
  it('accepts JSON and the snippet as Firebase shows it', () => {
    const snippet = `const firebaseConfig = {\n${Object.entries(values).map(([k, v]) => `  ${k}: "${v}"`).join(',\n')}\n};`;
    expect(JSON.parse(firebaseConfig(snippet))).toEqual(values);
    expect(JSON.parse(firebaseConfig(JSON.stringify(values)))).toEqual(values);
  });
  it('is empty when not set, and says what is missing', () => {
    expect(firebaseConfig('')).toBe('');
    expect(() => firebaseConfig('{ apiKey: "a" }')).toThrow('projectId');
  });
});
