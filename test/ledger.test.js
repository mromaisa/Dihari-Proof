import test from 'node:test';
import assert from 'node:assert/strict';
import { generateIdentity, sign, signedBytes } from '../src/core/crypto.js';
import { DOMAIN, EntryType } from '../src/core/constants.js';
import { createAcceptance, createAgreement, createPairRequest, parsePairRequest, verifyAcceptance, verifyAgreement } from '../src/core/agreement.js';
import { parseEntry } from '../src/core/entry.js';
import { DihariError } from '../src/core/errors.js';
import { acceptEntry, issueEntry, openLedger } from '../src/core/ledger.js';
import { issue, namedEmployer } from './helpers.js';

const RATE = 800;

async function setup() {
  const worker = await generateIdentity();
  const employer = await namedEmployer();
  const { text: agreementText } = await createAgreement(employer, createPairRequest(worker, 'Ali Raza'), {
    rate: RATE,
    date: '2027-03-01',
  });
  const bare = await openLedger(agreementText);
  const acceptanceText = await createAcceptance(worker, bare.agreement);
  const empState = await openLedger(agreementText, [], { acceptanceText });
  const workerState = await openLedger(agreementText, [], { expectedWorkerKey: worker.publicKeyB64, acceptanceText });
  return { worker, employer, agreementText, acceptanceText, empState, workerState };
}

const day = (date) => ({ type: EntryType.DAY, date, amount: RATE });

async function threeDays(ctx) {
  const texts = [];
  let s = ctx.empState;
  for (const d of ['2027-03-01', '2027-03-02', '2027-03-03']) {
    const r = await issue(ctx, s, day(d));
    texts.push(r.text);
    s = r.state;
  }
  return { texts, state: s };
}

test('pairing and entries round-trip; worker accepts everything the employer issued', async () => {
  const ctx = await setup();
  const { texts } = await threeDays(ctx);
  let w = ctx.workerState;
  for (const t of texts) w = await acceptEntry(w, t);
  assert.equal(w.summary.days, 3);
  assert.equal(w.summary.earned, 2400);
});

test('balance = earned - money paid (advances and payments are one type)', async () => {
  const ctx = await setup();
  let s = (await issue(ctx, ctx.empState, day('2027-03-01'))).state;
  s = (await issue(ctx, s, day('2027-03-02'))).state;
  s = (await issue(ctx, s, day('2027-03-03'))).state;
  s = (await issue(ctx, s, { type: EntryType.MONEY, date: '2027-03-03', amount: 500 })).state;
  s = (await issue(ctx, s, { type: EntryType.MONEY, date: '2027-03-04', amount: 1000 })).state;
  assert.deepEqual(s.summary, { days: 3, earned: 2400, paid: 1500, balance: 900 });
});

test('every payload fits comfortably in one QR (< 500 chars)', async () => {
  const ctx = await setup();
  const { texts } = await threeDays(ctx);
  assert.ok(ctx.agreementText.length < 500, `agreement ${ctx.agreementText.length}`);
  assert.ok(ctx.acceptanceText.length < 500, `acceptance ${ctx.acceptanceText.length}`);
  for (const t of texts) assert.ok(t.length < 500, `entry ${t.length}`);
});

test('editing a stored entry is detected on reload', async () => {
  const ctx = await setup();
  const { texts } = await threeDays(ctx);
  const arr = JSON.parse(texts[1]);
  arr[5] = 5000; // employer-denied or worker-inflated amount
  await assert.rejects(openLedger(ctx.agreementText, [texts[0], JSON.stringify(arr), texts[2]], { acceptanceText: ctx.acceptanceText }), { code: 'BAD_SIGNATURE' });
});

test('deleting a stored entry is detected', async () => {
  const ctx = await setup();
  const { texts } = await threeDays(ctx);
  await assert.rejects(openLedger(ctx.agreementText, [texts[0], texts[2]], { acceptanceText: ctx.acceptanceText }), { code: 'SEQUENCE_GAP' });
});

test('reordering or swapping entries is detected', async () => {
  const ctx = await setup();
  const { texts } = await threeDays(ctx);
  await assert.rejects(openLedger(ctx.agreementText, [texts[1], texts[0], texts[2]], { acceptanceText: ctx.acceptanceText }), DihariError);
});

test('entry signed by a different key is rejected', async () => {
  const ctx = await setup();
  const attacker = await generateIdentity();
  const { texts } = await threeDays(ctx);
  const arr = JSON.parse(texts[0]);
  arr[7] = await sign(attacker.privateKey, signedBytes(DOMAIN.ENTRY, arr.slice(0, 7)));
  await assert.rejects(acceptEntry(ctx.workerState, JSON.stringify(arr)), { code: 'BAD_SIGNATURE' });
});

test('an agreement signature cannot be replayed as an entry signature (domain separation)', async () => {
  const ctx = await setup();
  const { texts } = await threeDays(ctx);
  const arr = JSON.parse(texts[0]);
  arr[7] = await sign(ctx.employer.privateKey, signedBytes(DOMAIN.AGREEMENT, arr.slice(0, 7)));
  await assert.rejects(acceptEntry(ctx.workerState, JSON.stringify(arr)), { code: 'BAD_SIGNATURE' });
});

test('duplicate scan is reported, not double counted', async () => {
  const ctx = await setup();
  const { texts } = await threeDays(ctx);
  let w = await acceptEntry(ctx.workerState, texts[0]);
  await assert.rejects(acceptEntry(w, texts[0]), { code: 'DUPLICATE' });
  assert.equal(w.summary.days, 1);
});

test('employer double-signing the same sequence number is flagged as CONFLICT', async () => {
  const ctx = await setup();
  const first = await issue(ctx, ctx.empState, day('2027-03-01'));
  const a = await issue(ctx, first.state, day('2027-03-02'));
  const b = await issue(ctx, first.state, day('2027-03-03')); // fork
  let w = await acceptEntry(ctx.workerState, first.text);
  w = await acceptEntry(w, a.text);
  await assert.rejects(acceptEntry(w, b.text), { code: 'CONFLICT' });
});

test('entry from another pair is rejected', async () => {
  const one = await setup();
  const two = await setup();
  const { text } = await issueEntry(two.employer, two.empState, day('2027-03-01'));
  await assert.rejects(acceptEntry(one.workerState, text), { code: 'WRONG_PAIR' });
});

test('agreement meant for another worker is rejected by the worker', async () => {
  const ctx = await setup();
  const stranger = await generateIdentity();
  await assert.rejects(verifyAgreement(ctx.agreementText, { expectedWorkerKey: stranger.publicKeyB64 }), { code: 'WRONG_WORKER' });
});

test('business rules: day amount must equal rate, no double day, no backdating', async () => {
  const ctx = await setup();
  await assert.rejects(issue(ctx, ctx.empState, { ...day('2027-03-01'), amount: 700 }), { code: 'RULE_VIOLATION' });
  const s = (await issue(ctx, ctx.empState, day('2027-03-05'))).state;
  await assert.rejects(issue(ctx, s, day('2027-03-05')), { code: 'RULE_VIOLATION' });
  await assert.rejects(issue(ctx, s, day('2027-03-04')), { code: 'RULE_VIOLATION' });
  await assert.rejects(issue(ctx, s, { type: EntryType.MONEY, date: '2027-03-06', amount: 0 }), { code: 'RULE_VIOLATION' });
});

test('a worker key cannot issue entries (only the employer key matches the agreement)', async () => {
  const ctx = await setup();
  await assert.rejects(issueEntry(ctx.worker, ctx.empState, day('2027-03-01')), { code: 'RULE_VIOLATION' });
});

test('private keys are non-extractable', async () => {
  const { privateKey } = await generateIdentity();
  await assert.rejects(crypto.subtle.exportKey('pkcs8', privateKey));
  await assert.rejects(crypto.subtle.exportKey('jwk', privateKey));
});

test('fuzz: 400 single-character mutations of a valid entry never pass and never crash', async () => {
  const ctx = await setup();
  const { texts } = await threeDays(ctx);
  const original = texts[0];
  const alphabet = 'abcXYZ019_-[]",{}. \u0000\u202e';
  for (let i = 0; i < 400; i++) {
    const idx = Math.floor(Math.random() * original.length);
    let ch = alphabet[Math.floor(Math.random() * alphabet.length)];
    if (ch === original[idx]) ch = '#';
    const mutated = original.slice(0, idx) + ch + original.slice(idx + 1);
    await assert.rejects(acceptEntry(ctx.workerState, mutated), (e) => e instanceof DihariError, `mutation @${idx}`);
  }
});

test('hostile payloads only ever raise DihariError and never pollute prototypes', async () => {
  const ctx = await setup();
  const junk = [
    '', 'null', 'true', '0', '"x"', '{}', '[]', '[1]', '[[[[[[[[', '__proto__',
    '{"__proto__":{"polluted":1}}', '[2,"x",1,0,"2027-01-01",1,"a","b"]',
    '[2,"AAAAAAAAAAA",1.5,0,"2027-03-01",800,"AAAAAAAAAAAAAAAAAAAAAA","' + 'A'.repeat(86) + '"]',
    '[2,"AAAAAAAAAAA",1,0,"2027-02-30",800,"AAAAAAAAAAAAAAAAAAAAAA","' + 'A'.repeat(86) + '"]',
    '[2,"AAAAAAAAAAA",1,9,"2027-03-01",800,"AAAAAAAAAAAAAAAAAAAAAA","' + 'A'.repeat(86) + '"]',
    '[2,"AAAAAAAAAAA",1,0,"2027-03-01",-5,"AAAAAAAAAAAAAAAAAAAAAA","' + 'A'.repeat(86) + '"]',
    '[2,"AAAAAAAAAAA",1,0,"2027-03-01",1e309,"AAAAAAAAAAAAAAAAAAAAAA","' + 'A'.repeat(86) + '"]',
    '[2,{"a":1},1,0,"2027-03-01",800,[],"' + 'A'.repeat(86) + '"]',
    '[3,"AAAAAAAAAAA",1,0,"2027-03-01",800,"AAAAAAAAAAAAAAAAAAAAAA","' + 'A'.repeat(86) + '"]',
    'x'.repeat(100000), '[' + '1,'.repeat(5000) + '1]',
    null, undefined, 42, {}, [],
  ];
  for (const j of junk) {
    await assert.rejects(parseEntry(j), DihariError, `parseEntry(${String(j).slice(0, 30)})`);
    assert.throws(() => parsePairRequest(j), DihariError);
    await assert.rejects(verifyAgreement(j), DihariError);
    await assert.rejects(acceptEntry(ctx.workerState, j), DihariError);
  }
  assert.equal({}.polluted, undefined);
});

test('nickname rules: Urdu allowed; markup, control chars and long names rejected', async () => {
  const w = await generateIdentity();
  assert.doesNotThrow(() => createPairRequest(w, 'علی رضا'));
  for (const n of ['<img src=x onerror=alert(1)>', 'a\nb', '', ' ', 'a'.repeat(25), 'a  b', '"; DROP TABLE'])
    assert.throws(() => createPairRequest(w, n), DihariError, n);
});

// ---------- acceptance and agreement binding (the third scan)

test('the worker\'s acceptance verifies, and is rejected when forged, replayed across domains or for another agreement', async () => {
  const ctx = await setup();
  const agreement = ctx.empState.agreement;
  assert.equal(await verifyAcceptance(ctx.acceptanceText, agreement), true);

  const attacker = await generateIdentity();
  const forged = JSON.parse(ctx.acceptanceText);
  forged[3] = await sign(attacker.privateKey, signedBytes(DOMAIN.ACCEPT, forged.slice(0, 3)));
  await assert.rejects(verifyAcceptance(JSON.stringify(forged), agreement), { code: 'BAD_SIGNATURE' });

  const wrongDomain = JSON.parse(ctx.acceptanceText);
  wrongDomain[3] = await sign(ctx.worker.privateKey, signedBytes(DOMAIN.ENTRY, wrongDomain.slice(0, 3)));
  await assert.rejects(verifyAcceptance(JSON.stringify(wrongDomain), agreement), { code: 'BAD_SIGNATURE' });

  const other = await setup();
  await assert.rejects(verifyAcceptance(other.acceptanceText, agreement), { code: 'WRONG_PAIR' });

  const edited = JSON.parse(ctx.acceptanceText);
  edited[2] = edited[2].replace(/^./, edited[2][0] === 'A' ? 'B' : 'A');
  await assert.rejects(verifyAcceptance(JSON.stringify(edited), agreement), DihariError);
});

test('only the agreement\'s worker can create an acceptance', async () => {
  const ctx = await setup();
  const stranger = await generateIdentity();
  await assert.rejects(createAcceptance(stranger, ctx.empState.agreement), { code: 'WRONG_WORKER' });
  await assert.rejects(createAcceptance(ctx.employer, ctx.empState.agreement), { code: 'WRONG_WORKER' });
});

test('no entry can exist before the acceptance: not issued, not accepted, not stored', async () => {
  const ctx = await setup();
  const bare = await openLedger(ctx.agreementText);
  assert.equal(bare.accepted, false);
  await assert.rejects(issue(ctx, bare, day('2027-03-01')), { code: 'NOT_ACCEPTED' });
  const { texts } = await threeDays(ctx);
  await assert.rejects(acceptEntry(bare, texts[0]), { code: 'NOT_ACCEPTED' });
  await assert.rejects(openLedger(ctx.agreementText, [texts[0]]), { code: 'NOT_ACCEPTED' });
});

test('a tampered stored acceptance makes the ledger refuse to open', async () => {
  const ctx = await setup();
  const bad = JSON.parse(ctx.acceptanceText);
  bad[3] = bad[3].slice(0, -2) + (bad[3].endsWith('AA') ? 'BB' : 'AA');
  await assert.rejects(openLedger(ctx.agreementText, [], { acceptanceText: JSON.stringify(bad) }), DihariError);
});

test('entries are bound to the agreement id: an older agreement between the same two people cannot accept them', async () => {
  const ctx = await setup();
  const { text: secondAgreement } = await createAgreement(ctx.employer, createPairRequest(ctx.worker, 'Ali Raza'), { rate: RATE, date: '2027-04-01' });
  const bare = await openLedger(secondAgreement);
  const acceptance2 = await createAcceptance(ctx.worker, bare.agreement);
  const state2 = await openLedger(secondAgreement, [], { acceptanceText: acceptance2 });
  assert.notEqual(state2.agreement.hash, ctx.empState.agreement.hash);
  const { text } = await issue(ctx, ctx.empState, day('2027-03-01'));
  assert.equal(JSON.parse(text)[1], ctx.empState.agreement.hash, 'the entry carries the agreement hash');
  await assert.rejects(acceptEntry(state2, text), { code: 'WRONG_PAIR' });
});

test('a skipped entry reports the exact number that is missing', async () => {
  const ctx = await setup();
  const { texts } = await threeDays(ctx);
  await assert.rejects(acceptEntry(ctx.workerState, texts[2]), (e) => e.code === 'SEQUENCE_GAP' && e.detail === '1');
  const w = await acceptEntry(ctx.workerState, texts[0]);
  await assert.rejects(acceptEntry(w, texts[2]), (e) => e.code === 'SEQUENCE_GAP' && e.detail === '2');
});
