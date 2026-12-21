// Puts the small test price files where the app looks for data (public/data),
// so unit-free browser tests run against known prices.
import { cpSync, rmSync, writeFileSync } from 'node:fs';

rmSync('public/data', { recursive: true, force: true });
cpSync('tests/fixtures/data', 'public/data', { recursive: true });
writeFileSync('public/version.json', JSON.stringify({ version: '0.0.0', build: 'fixture' }));
console.log('Copied fixture prices to public/data');
