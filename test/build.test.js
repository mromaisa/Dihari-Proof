import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { precacheList } from '../scripts/build.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));

test('sw.js is up to date with the shipped files (run `npm run build` after any change)', () => {
  const r = spawnSync(process.execPath, ['scripts/build.mjs', '--check'], { cwd: root, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
});

test('the offline cache holds every screen, the app shell, the manifest, icons and both vendored libraries', () => {
  const files = precacheList();
  for (const f of ['index.html', 'manifest.webmanifest', 'styles/app.css', 'src/app/main.js', 'src/app/lock.js', 'src/ui/strings.js', 'src/vendor/jsqr.mjs', 'src/vendor/qrcode.mjs', 'icons/icon-192.png', 'icons/icon-512.png']) {
    assert.ok(files.includes(f), `${f} is missing from the offline cache`);
  }
  for (const f of files) assert.ok(existsSync(new URL(`../${f}`, import.meta.url)), `${f} listed but missing on disk`);
  assert.ok(files.filter((f) => f.startsWith('src/ui/screens/')).length >= 15);
  assert.ok(!files.some((f) => /^(test|scripts|e2e)\//.test(f)), 'tests and scripts must never be shipped');
});

test('every module imported by main.js is covered by the offline cache', () => {
  const files = new Set(precacheList());
  const seen = new Set();
  const walk = (path) => {
    if (seen.has(path)) return;
    seen.add(path);
    const src = readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
    for (const m of src.matchAll(/from\s+'(\.[^']+)'/g)) {
      const resolved = new URL(m[1], new URL(`file:///${path}`)).pathname.slice(1);
      assert.ok(files.has(resolved), `${path} imports ${resolved}, which is not cached`);
      walk(resolved);
    }
  };
  walk('src/app/main.js');
});

test('the service worker never calls the network itself and only touches its own listed files', () => {
  const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  assert.doesNotMatch(sw, /\bfetch\s*\(/);
  assert.doesNotMatch(sw, /importScripts|XMLHttpRequest|WebSocket|eval\(/); // audit-allow: the test searches for these words
  assert.match(sw, /OURS\.has\(url\.pathname\)/);
  assert.match(sw, /request\.method !== 'GET'/);
});

test('the CSP is the same in index.html and _headers, and allows only our own origin', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const headers = readFileSync(new URL('../_headers', import.meta.url), 'utf8');
  const meta = /Content-Security-Policy" content="([^"]+)"/.exec(html)[1];
  const hdr = /Content-Security-Policy: (.+)/.exec(headers)[1];
  const dirs = (s) => new Set(s.split(';').map((x) => x.trim()).filter(Boolean));
  for (const d of dirs(meta)) assert.ok(dirs(hdr).has(d), `header is missing: ${d}`);
  assert.match(meta, /default-src 'none'/);
  assert.match(meta, /require-trusted-types-for 'script'/);
  assert.doesNotMatch(meta, /unsafe-inline|unsafe-eval|https?:|\*/);
});
