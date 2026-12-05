import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { generateIdentity } from '../src/core/crypto.js';
import { EntryType } from '../src/core/constants.js';
import { createAgreement, createPairRequest } from '../src/core/agreement.js';
import { createAcceptance } from '../src/core/agreement.js';
import { issueEntry, openLedger } from '../src/core/ledger.js';
import { namedEmployer } from './helpers.js';
import { qrImage } from '../src/qr/matrix.js';
import { decodeFrame } from '../src/qr/decode.js';

const roundTrip = (text, scale) => decodeFrame(qrImage(text, scale));

test('real protocol payloads survive QR encode -> decode, at phone-camera-friendly sizes', async () => {
  const worker = await generateIdentity();
  const employer = await namedEmployer();
  const request = createPairRequest(worker, 'Ali Raza');
  const { text: agreement } = await createAgreement(employer, request, { rate: 800, date: '2027-03-01' });
  const bare = await openLedger(agreement);
  const acceptance = await createAcceptance(worker, bare.agreement);
  const state = await openLedger(agreement, [], { acceptanceText: acceptance });
  const { text: entry } = await issueEntry(employer, state, { type: EntryType.DAY, date: '2027-03-01', amount: 800 });

  for (const [name, payload] of [['pair request', request], ['agreement', agreement], ['acceptance', acceptance], ['entry', entry]]) {
    const img = qrImage(payload, 4);
    assert.ok(img.modules <= 85, `${name}: ${img.modules} modules is too dense`);
    assert.equal(roundTrip(payload, 4), payload, name);
  }
  console.log(`# QR sizes (modules): request ${qrImage(request).modules}, agreement ${qrImage(agreement).modules}, entry ${qrImage(entry).modules}`);
});

test('Urdu nickname survives the QR round trip', async () => {
  const worker = await generateIdentity();
  const request = createPairRequest(worker, 'علی رضا');
  assert.equal(roundTrip(request, 5), request);
});

test('oversized payloads are refused instead of producing an unscannable code', () => {
  assert.throws(() => qrImage('x'.repeat(3000)), RangeError);
});

test('vendored libraries match their pinned SHA-256 (supply-chain guard)', () => {
  const pins = JSON.parse(readFileSync(new URL('../src/vendor/CHECKSUMS.json', import.meta.url), 'utf8'));
  for (const [file, expected] of Object.entries(pins)) {
    const actual = createHash('sha256').update(readFileSync(new URL(`../src/vendor/${file}`, import.meta.url))).digest('hex');
    assert.equal(actual, expected, `${file} was modified`);
  }
});
