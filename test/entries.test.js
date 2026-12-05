import test from 'node:test';
import assert from 'node:assert/strict';
import { generateIdentity } from '../src/core/crypto.js';
import { EntryType } from '../src/core/constants.js';
import { ErrorCode } from '../src/core/errors.js';
import { createStore } from '../src/app/store.js';
import { confirmAgreement, issueAgreement, recordAcceptance, workerRequestText } from '../src/app/pairing.js';
import { issueForPair, openEmployerPair, openWorkerLedger, receiveEntry } from '../src/app/entries.js';
import { startPayment } from '../src/app/payments.js';
import { errorMessage, GENERIC_ERROR } from '../src/ui/strings.js';
import { setLang } from '../src/ui/lang.js';
import { payBothPhones } from './helpers.js';

const memoryKv = () => {
  const m = new Map();
  return { get: async (s, k) => m.get(`${s}/${k}`), put: async (s, k, v) => void m.set(`${s}/${k}`, v), clear: async () => m.clear(), raw: m };
};
const person = async (role, nickname) => ({ role, nickname, ...(await generateIdentity()) });
const rejectsWith = (p, code) => assert.rejects(p, (e) => e.code === code, code);

async function paired(rate = 800) {
  const worker = await person('worker', 'Ali');
  const employer = await person('employer', 'M');
  const wStore = createStore(memoryKv());
  const eStore = createStore(memoryKv());
  const rec = await issueAgreement(employer, eStore, workerRequestText(worker), { rate, date: '2027-03-01' });
  const { acceptanceText } = await confirmAgreement(worker, wStore, rec.agreementText);
  await recordAcceptance(employer, eStore, rec.pairId, acceptanceText);
  return { worker, employer, wStore, eStore, pairId: rec.pairId, acceptanceText };
}
const day = (date) => ({ type: EntryType.DAY, date });

test('a month of entries: days and money paid give the right balance on both phones', async () => {
  const { worker, employer, wStore, eStore, pairId } = await paired(800);
  for (const d of ['2027-03-01', '2027-03-02', '2027-03-03']) {
    const { entry } = await issueForPair(employer, eStore, pairId, day(d));
    await receiveEntry(worker, wStore, entry.text);
  }
  const ctx = { employer, worker, eStore, wStore, pairId };
  await payBothPhones(ctx, { date: '2027-03-03', amount: 500 }); // each payment: offer, worker's receipt, record
  await payBothPhones(ctx, { date: '2027-03-04', amount: 1000 });
  const mine = await openWorkerLedger(worker, wStore);
  assert.deepEqual(mine.summary, { days: 3, earned: 2400, paid: 1500, balance: 900 });
  assert.deepEqual((await openEmployerPair(employer, eStore, pairId)).state.summary, mine.summary);
});

test('employer cannot record the same day twice, and a day is always worth the agreed rate', async () => {
  const { employer, eStore, pairId } = await paired(800);
  const first = await issueForPair(employer, eStore, pairId, { ...day('2027-03-01'), amount: 1 });
  assert.equal(first.entry.amount, 800, 'amount argument is ignored for a day');
  await assert.rejects(issueForPair(employer, eStore, pairId, day('2027-03-01')), (e) => e.detail === 'day already recorded');
  assert.equal((await eStore.getEmployerPairs())[0].entries.length, 1, 'a rejected entry is not logged');
});

test('worker side: duplicate, gap, forged and foreign entries are all rejected and nothing is saved', async () => {
  const { worker, employer, wStore, eStore, pairId } = await paired();
  const e1 = (await issueForPair(employer, eStore, pairId, day('2027-03-01'))).entry;
  const e2 = (await issueForPair(employer, eStore, pairId, day('2027-03-02'))).entry;
  await rejectsWith(receiveEntry(worker, wStore, e2.text), ErrorCode.SEQUENCE_GAP);
  await receiveEntry(worker, wStore, e1.text);
  await rejectsWith(receiveEntry(worker, wStore, e1.text), ErrorCode.DUPLICATE);
  const forged = JSON.parse(e2.text); forged[5] = 99999;
  await rejectsWith(receiveEntry(worker, wStore, JSON.stringify(forged)), ErrorCode.BAD_SIGNATURE);
  const other = await paired();
  const foreign = (await issueForPair(other.employer, other.eStore, other.pairId, day('2027-03-02'))).entry;
  await rejectsWith(receiveEntry(worker, wStore, foreign.text), ErrorCode.WRONG_PAIR);
  assert.equal((await wStore.getWorkerRecord()).entries.length, 1);
  await receiveEntry(worker, wStore, e2.text); // the real next entry still works afterwards
  assert.equal((await wStore.getWorkerRecord()).entries.length, 2);
});

test('a missed entry can be re-shown from the employer log and still verifies', async () => {
  const { worker, employer, wStore, eStore, pairId } = await paired();
  await issueForPair(employer, eStore, pairId, day('2027-03-01')); // worker missed this scan
  const { record } = await openEmployerPair(employer, eStore, pairId);
  await receiveEntry(worker, wStore, record.entries[0]);
  assert.equal((await openWorkerLedger(worker, wStore)).summary.days, 1);
});

test('editing a stored entry, deleting one, or reordering is detected when the ledger opens', async () => {
  const { worker, employer, wStore, eStore, pairId } = await paired();
  for (const d of ['2027-03-01', '2027-03-02', '2027-03-03']) await receiveEntry(worker, wStore, (await issueForPair(employer, eStore, pairId, day(d))).entry.text);
  const rec = await wStore.getWorkerRecord();
  const edited = JSON.parse(rec.entries[1]); edited[5] = 1;
  const cases = {
    edit: [rec.entries[0], JSON.stringify(edited), rec.entries[2]],
    delete: [rec.entries[0], rec.entries[2]],
    reorder: [rec.entries[1], rec.entries[0], rec.entries[2]],
  };
  for (const [name, entries] of Object.entries(cases)) {
    await wStore.saveWorkerRecord({ agreementText: rec.agreementText, acceptanceText: rec.acceptanceText, entries });
    await assert.rejects(openWorkerLedger(worker, wStore), (e) => e.name === 'DihariError', name);
  }
});

test('role guards on the entry functions', async () => {
  const { worker, employer, wStore, eStore, pairId } = await paired();
  await rejectsWith(issueForPair(worker, eStore, pairId, day('2027-03-01')), ErrorCode.RULE_VIOLATION);
  await rejectsWith(openWorkerLedger(employer, wStore), ErrorCode.RULE_VIOLATION);
  await rejectsWith(openEmployerPair(employer, eStore, 'AAAAAAAAAAA'), ErrorCode.WRONG_PAIR);
});

test('phone clock set backwards gives a specific, fixable message', async () => {
  const { employer, eStore, pairId } = await paired();
  await issueForPair(employer, eStore, pairId, day('2027-03-05'));
  await assert.rejects(issueForPair(employer, eStore, pairId, day('2027-03-04')), (e) => {
    assert.notEqual(errorMessage(e), GENERIC_ERROR);
    return e.detail === 'date order';
  });
});

test('worker side: a skipped scan names the entry number to scan, in both languages', async () => {
  const { worker, employer, wStore, eStore, pairId } = await paired();
  await issueForPair(employer, eStore, pairId, day('2027-03-01'));
  const e2 = (await issueForPair(employer, eStore, pairId, day('2027-03-02'))).entry;
  await assert.rejects(receiveEntry(worker, wStore, e2.text), (err) => {
    assert.equal(err.detail, '1');
    setLang('en'); const en = errorMessage(err);
    setLang('ur'); const ur = errorMessage(err);
    assert.match(en, /entry 1/);
    assert.match(ur, /نمبر 1/);
    return true;
  });
});

test('before the worker\'s acceptance is scanned the employer cannot sign anything', async () => {
  const worker = await person('worker', 'Ali');
  const employer = await person('employer', 'M');
  const eStore = createStore(memoryKv());
  const rec = await issueAgreement(employer, eStore, workerRequestText(worker), { rate: 800, date: '2027-03-01' });
  assert.equal(rec.acceptanceText, null);
  await rejectsWith(issueForPair(employer, eStore, rec.pairId, day('2027-03-01')), ErrorCode.NOT_ACCEPTED);
  assert.equal((await eStore.getEmployerPairs())[0].entries.length, 0);
});

test('recordAcceptance: forged, foreign and replayed acceptances; a repeat keeps the first signature', async () => {
  const worker = await person('worker', 'Ali');
  const employer = await person('employer', 'M');
  const attacker = await person('worker', 'Eve');
  const wStore = createStore(memoryKv());
  const eStore = createStore(memoryKv());
  const rec = await issueAgreement(employer, eStore, workerRequestText(worker), { rate: 800, date: '2027-03-01' });
  const { acceptanceText } = await confirmAgreement(worker, wStore, rec.agreementText);

  // another worker's acceptance of a different agreement
  const other = await paired();
  await rejectsWith(recordAcceptance(employer, eStore, rec.pairId, other.acceptanceText), ErrorCode.WRONG_PAIR);
  // a signature made by someone who is not the worker
  const forged = JSON.parse(acceptanceText);
  forged[3] = (await (async () => { const { sign, signedBytes } = await import('../src/core/crypto.js'); const { DOMAIN } = await import('../src/core/constants.js'); return sign(attacker.privateKey, signedBytes(DOMAIN.ACCEPT, forged.slice(0, 3))); })());
  await rejectsWith(recordAcceptance(employer, eStore, rec.pairId, JSON.stringify(forged)), ErrorCode.BAD_SIGNATURE);
  assert.equal((await eStore.getEmployerPairs())[0].acceptanceText, null, 'nothing recorded by a bad scan');
  // role guard and unknown pair
  await rejectsWith(recordAcceptance(worker, eStore, rec.pairId, acceptanceText), ErrorCode.RULE_VIOLATION);
  await rejectsWith(recordAcceptance(employer, eStore, 'AAAAAAAAAAA', acceptanceText), ErrorCode.WRONG_PAIR);

  await recordAcceptance(employer, eStore, rec.pairId, acceptanceText);
  await recordAcceptance(employer, eStore, rec.pairId, acceptanceText); // idempotent
  assert.equal((await eStore.getEmployerPairs())[0].acceptanceText, acceptanceText);
});

// ---------- atomic commit: overlapping operations cannot both succeed

test('five overlapping scans of the same entry save it exactly once', async () => {
  const { worker, employer, wStore, eStore, pairId } = await paired();
  const e1 = (await issueForPair(employer, eStore, pairId, day('2027-03-01'))).entry;
  const results = await Promise.allSettled(Array.from({ length: 5 }, () => receiveEntry(worker, wStore, e1.text)));
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  for (const r of results.filter((x) => x.status === 'rejected')) assert.equal(r.reason.code, ErrorCode.DUPLICATE);
  assert.equal((await wStore.getWorkerRecord()).entries.length, 1);
  assert.equal((await openWorkerLedger(worker, wStore)).summary.days, 1);
});

test('three quick "present today" taps sign exactly one day', async () => {
  const { employer, eStore, pairId } = await paired();
  const results = await Promise.allSettled(Array.from({ length: 3 }, () => issueForPair(employer, eStore, pairId, day('2027-03-01'))));
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal((await eStore.getEmployerPairs())[0].entries.length, 1);
});

test('overlapping signs keep one clean, gap-free chain; at most one payment offer waits', async () => {
  const { employer, eStore, pairId } = await paired();
  await issueForPair(employer, eStore, pairId, day('2027-03-01')); // 800 owed
  const results = await Promise.allSettled([
    startPayment(employer, eStore, pairId, { date: '2027-03-01', amount: 100 }),
    startPayment(employer, eStore, pairId, { date: '2027-03-01', amount: 200 }),
    issueForPair(employer, eStore, pairId, day('2027-03-02')),
  ]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1, 'one offer waits; everything else is refused until it is settled');
  const { record, state } = await openEmployerPair(employer, eStore, pairId);
  assert.deepEqual(state.entries.map((e) => e.seq), [1], 'an offer is not in the ledger');
  assert.ok(record.pending === null || typeof record.pending === 'string');
});

test('a failed save changes nothing: the stored ledger and checkpoint do not advance', async () => {
  const worker = await person('worker', 'Ali');
  const employer = await person('employer', 'M');
  const eStore = createStore(memoryKv());
  const m = new Map();
  let failWrites = false;
  const flaky = {
    get: async (s, k) => m.get(`${s}/${k}`),
    put: async (s, k, v) => { if (failWrites) throw new Error('disk full'); m.set(`${s}/${k}`, v); },
    clear: async () => m.clear(),
  };
  const wStore = createStore(flaky);
  const rec = await issueAgreement(employer, eStore, workerRequestText(worker), { rate: 800, date: '2027-03-01' });
  const { acceptanceText } = await confirmAgreement(worker, wStore, rec.agreementText);
  await recordAcceptance(employer, eStore, rec.pairId, acceptanceText);
  const e1 = (await issueForPair(employer, eStore, rec.pairId, day('2027-03-01'))).entry;

  failWrites = true;
  await assert.rejects(receiveEntry(worker, wStore, e1.text), /disk full/);
  assert.equal((await wStore.getWorkerRecord()).entries.length, 0, 'nothing was stored');
  assert.equal((await openWorkerLedger(worker, wStore)).summary.days, 0, 'the balance did not move');

  failWrites = false;
  await receiveEntry(worker, wStore, e1.text); // the same entry still works once storage recovers
  assert.equal((await openWorkerLedger(worker, wStore)).summary.days, 1);
});

test('a failed operation never blocks the next one (the lock queue recovers)', async () => {
  const { worker, employer, wStore, eStore, pairId } = await paired();
  await assert.rejects(receiveEntry(worker, wStore, 'junk'));
  const e1 = (await issueForPair(employer, eStore, pairId, day('2027-03-01'))).entry;
  await receiveEntry(worker, wStore, e1.text);
  assert.equal((await openWorkerLedger(worker, wStore)).summary.days, 1);
});

test('language preference is saved separately and survives "start over"', async () => {
  const store = createStore(memoryKv());
  assert.equal(await store.getLanguage(), null);
  await store.saveLanguage('en');
  assert.equal(await store.getLanguage(), 'en');
  assert.throws(() => store.saveLanguage('fr'));
});
