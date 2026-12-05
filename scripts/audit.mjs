// Zero-dependency security lint. A line may carry `audit-allow: <reason>` to be skipped; every use is visible in review. Fails the build on patterns that open XSS, leak keys or add network calls.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'coverage']);
const SKIP_FILES = new Set(['scripts/audit.mjs']);
const SCAN_EXT = /\.(js|mjs|html|css|webmanifest)$/;

const RULES = [
  [/\binnerHTML\b|\bouterHTML\b|insertAdjacentHTML|document\.write/, 'HTML injection sink (use textContent / createElement)'],
  [/\beval\s*\(|new\s+Function\s*\(|setTimeout\s*\(\s*['"`]/, 'dynamic code execution'],
  [/\blocalStorage\b|\bsessionStorage\b/, 'web storage is readable by any script; use IndexedDB'],
  [/\bfetch\s*\(|XMLHttpRequest|WebSocket|sendBeacon/, 'network call (the app must not talk to any server after load)'],
  [/https?:\/\/(?!localhost|127\.0\.0\.1|www\.w3\.org)/, 'external URL (CSP only allows same-origin)'],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----|AKIA[0-9A-Z]{16}|(api[_-]?key|secret|token)\s*[:=]\s*['"][^'"]{8,}/i, 'possible committed secret'],
  [/generateKey\([^)]*,\s*true\s*,/, 'extractable key generation'],
];

const findings = [];
function walk(dir) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const rel = relative(ROOT, full).replaceAll('\\', '/');
    if (statSync(full).isDirectory()) {
      if (!SKIP_DIRS.has(name)) walk(full);
    } else if (SCAN_EXT.test(name) && !SKIP_FILES.has(rel)) {
      readFileSync(full, 'utf8').split('\n').forEach((line, i) => {
        if (line.includes('audit-allow:')) return; // a documented, reviewable exception, e.g. a test that searches for forbidden words
        for (const [re, why] of RULES) if (re.test(line) && !(rel.startsWith('src/vendor/') && why.startsWith('external URL'))) findings.push(`${rel}:${i + 1}  ${why}\n    ${line.trim()}`);
      });
    }
  }
}
walk(ROOT);

if (findings.length) {
  console.error(`AUDIT FAILED: ${findings.length} finding(s)\n\n${findings.join('\n')}`);
  process.exit(1);
}
console.log('audit passed: no injection sinks, network calls, web storage, secrets or extractable keys found');
