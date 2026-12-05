// The two changes: (1) the employer writes their own name, which reaches the worker inside the signed agreement and
// builds the worker's employer history; (2) a payment is recorded only after the worker confirms receiving it,
// and attendance ("present") can only ever come from the employer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { generateIdentity, sign, signedBytes } from '../src/core/crypto.js';
import { DOMAIN, EntryType } from '../src/core/constants.js';
import { ErrorCode } from '../src/core/errors.js';
import { signEntry } from '../src/core/entry.js';
import { acceptEntry, openLedger } from '../src/core/ledger.js';
import { createStore } from '../src/app/store.js';
import { confirmAgreement, inspectAgreement, issueAgreement, recordAcceptance, workerRequestText } from '../src/app/pairing.js';
import { issueForPair, openEmployerPair, openWorkerLedger, receiveEntry, reviewEntry } from '../src/app/entries.js';
import { cancelPayment, confirmReceived, getPendingPayment, latestReceipt, recordReceipt, startPayment } from '../src/app/payments.js';
import { listPastEmployers, switchEmployer } from '../src/app/employers.js';
import { monthGrid } from '../src/app/view-model.js';
import { errorMessage } from '../src/ui/strings.js';
import { setLang } from '../src/ui/lang.js';
import { payBothPhones } from './helpers.js';

const memoryKv = () => {
  const m = new Map();
  return { get: async (s, k) => m.get(`${s}/${k}`), put: async (s, k, v) => void m.set(`${s}/${k}`, v), clear: async () => m.clear(), raw: m };
};
const person = async (role, nickname) => ({ role, nickname, ...(await generateIdentity()) });
const rejectsWith = (p, code) => assert.rejects(p, (e) => e.code === code, code);
const day = (date) => ({ type: EntryType.DAY, date });

async function paired({ rate = 800, employerName = 'Malik Tiles' } = {}) {
  const worker = await person('worker', 'Ali');
  const employer = await person('employer', employerName);
  const wStore = createStore(memoryKv());
  const eStore = createStore(memoryKv());
  const rec = await issueAgreement(employer, eStore, workerRequestText(worker), { rate, date: '2027-03-01' });
  const { acceptanceText } = await confirmAgreement(worker, wStore, rec.agreementText);
  await recordAcceptance(employer, eStore, rec.pairId, acceptanceText);
  return { worker, employer, wStore, eStore, pairId: rec.pairId, rec };
}
/** Employer marks a day and the worker scans it. */
async function presentDay(ctx, date) {
  const { entry } = await issueForPair(ctx.employer, ctx.eStore, ctx.pairId, day(date));
  await receiveEntry(ctx.worker, ctx.wStore, entry.text);
  return entry;
}

// ---------------------------------------------------------------------------------------------------------------------
// 1. The employer writes their own name
// ---------------------------------------------------------------------------------------------------------------------

test("the worker gets the employer's name from the scanned agreement; the worker types nothing", async () => {
  const worker = await person('worker', 'Ali');
  const employer = await person('employer', 'Rana Tiles');
  const rec = await issueAgreement(employer, createStore(memoryKv()), workerRequestText(worker), { rate: 800, date: '2027-03-01' });
  const preview = await inspectAgreement(worker, rec.agreementText);
  assert.equal(preview.employerName, 'Rana Tiles');
  const wStore = createStore(memoryKv());
  const { state } = await confirmAgreement(worker, wStore, rec.agreementText);
  assert.equal(state.agreement.employerName, 'Rana Tiles');
  assert.equal((await openWorkerLedger(worker, wStore)).agreement.employerName, 'Rana Tiles');
});

test("the name is signed: a worker (or anyone) who edits it breaks the agreement", async () => {
  const worker = await person('worker', 'Ali');
  const employer = await person('employer', 'Rana Tiles');
  const rec = await issueAgreement(employer, createStore(memoryKv()), workerRequestText(worker), { rate: 800, date: '2027-03-01' });
  const arr = JSON.parse(rec.agreementText);
  arr[5] = 'Big Boss';
  await rejectsWith(inspectAgreement(worker, JSON.stringify(arr)), ErrorCode.BAD_SIGNATURE);
});

test('an employer who has not written a name cannot make an agreement; bad names are refused', async () => {
  const worker = await person('worker', 'Ali');
  for (const bad of ['', '<img onerror=x>', 'x'.repeat(25)]) {
    const employer = await person('employer', bad);
    await assert.rejects(issueAgreement(employer, createStore(memoryKv()), workerRequestText(worker), { rate: 800, date: '2027-03-01' }), (e) => e.name === 'DihariError', JSON.stringify(bad));
  }
  const noName = await person('employer', '');
  setLang('en');
  await assert.rejects(issueAgreement(noName, createStore(memoryKv()), workerRequestText(worker), { rate: 800, date: '2027-03-01' }), (e) => errorMessage(e) === 'Write your name first.');
});

test('employer history: every employer is listed by the name they signed, newest first, and records still verify', async () => {
  const worker = await person('worker', 'Ali');
  const wStore = createStore(memoryKv()); // one worker phone, two employers one after the other
  const eStoreA = createStore(memoryKv());
  const employerA = await person('employer', 'Rana Tiles');
  const recA = await issueAgreement(employerA, eStoreA, workerRequestText(worker), { rate: 800, date: '2027-03-01' });
  const accA = (await confirmAgreement(worker, wStore, recA.agreementText)).acceptanceText;
  await recordAcceptance(employerA, eStoreA, recA.pairId, accA);
  const ctxA = { employer: employerA, worker, eStore: eStoreA, wStore, pairId: recA.pairId };
  await presentDay(ctxA, '2027-03-01');
  await switchEmployer(worker, wStore, { keep: true, endedOn: '2027-03-05' });

  const employerB = await person('employer', 'Khan Brothers');
  const eStoreB = createStore(memoryKv());
  const recB = await issueAgreement(employerB, eStoreB, workerRequestText(worker), { rate: 900, date: '2027-04-01' });
  await confirmAgreement(worker, wStore, recB.agreementText);
  await switchEmployer(worker, wStore, { keep: true, endedOn: '2027-04-10' });

  const past = await listPastEmployers(worker, wStore);
  assert.deepEqual(past.map((p) => p.name), ['Khan Brothers', 'Rana Tiles']);
  assert.ok(past.every((p) => p.state), 'both records re-verify');
  assert.equal(past[1].state.summary.days, 1);
});

// ---------------------------------------------------------------------------------------------------------------------
// 2. A payment is recorded only after the worker confirms receiving it
// ---------------------------------------------------------------------------------------------------------------------

test('full payment flow: offer -> worker says yes -> employer scans receipt -> both ledgers and the calendar agree', async () => {
  const ctx = await paired();
  await presentDay(ctx, '2027-03-01');
  const { offerText, receiptText } = await payBothPhones(ctx, { date: '2027-03-01', amount: 500 });
  const mine = await openWorkerLedger(ctx.worker, ctx.wStore);
  const theirs = (await openEmployerPair(ctx.employer, ctx.eStore, ctx.pairId)).state;
  assert.deepEqual(mine.summary, { days: 1, earned: 800, paid: 500, balance: 300 });
  assert.deepEqual(theirs.summary, mine.summary);
  assert.equal(mine.entries.at(-1).receiptText, receiptText);
  assert.ok(offerText.length < 500 && receiptText.length < 500, 'both codes stay small enough for a QR');
  assert.equal(monthGrid('2027-03', mine, '2027-03-05').cells[0].paid, true, 'the calendar shows the payment once it is confirmed');
  assert.equal((await getPendingPayment(ctx.employer, ctx.eStore, ctx.pairId)).pending, null);
});

test('scanning a payment does not record it: only "I received it" does, and "no" leaves everything unchanged', async () => {
  const ctx = await paired();
  await presentDay(ctx, '2027-03-01');
  const { text } = await startPayment(ctx.employer, ctx.eStore, ctx.pairId, { date: '2027-03-01', amount: 500 });
  // the review step (what the worker's screen runs after scanning) shows the amount and saves nothing
  const { entry } = await reviewEntry(ctx.worker, ctx.wStore, text);
  assert.equal(entry.amount, 500);
  assert.equal((await ctx.wStore.getWorkerRecord()).entries.length, 1);
  // the plain "save a scanned entry" path refuses a payment outright
  await rejectsWith(receiveEntry(ctx.worker, ctx.wStore, text), ErrorCode.NOT_RECEIVED);
  assert.equal((await ctx.wStore.getWorkerRecord()).entries.length, 1);
  assert.equal((await openWorkerLedger(ctx.worker, ctx.wStore)).summary.paid, 0);
});

test('the employer records nothing until the receipt arrives: the offer is not in the ledger, balance and calendar', async () => {
  const ctx = await paired();
  await presentDay(ctx, '2027-03-01');
  await startPayment(ctx.employer, ctx.eStore, ctx.pairId, { date: '2027-03-01', amount: 500 });
  const { state, pending } = await getPendingPayment(ctx.employer, ctx.eStore, ctx.pairId);
  assert.equal(state.summary.paid, 0);
  assert.equal(state.entries.length, 1);
  assert.equal(pending.entry.amount, 500);
  assert.equal(monthGrid('2027-03', state, '2027-03-05').cells[0].paid, false);
});

test('worker says no: employer cancels, nothing was saved anywhere, and the chain carries on with the same number', async () => {
  const ctx = await paired();
  await presentDay(ctx, '2027-03-01');
  await startPayment(ctx.employer, ctx.eStore, ctx.pairId, { date: '2027-03-01', amount: 500 });
  await cancelPayment(ctx.employer, ctx.eStore, ctx.pairId);
  assert.equal((await getPendingPayment(ctx.employer, ctx.eStore, ctx.pairId)).pending, null);
  const next = await presentDay(ctx, '2027-03-02'); // a normal day takes the sequence number the cancelled offer had
  assert.equal(next.seq, 2);
  assert.equal((await openWorkerLedger(ctx.worker, ctx.wStore)).summary.days, 2);
});

test('while a payment waits, nothing else can be signed and a second offer is refused', async () => {
  const ctx = await paired();
  await presentDay(ctx, '2027-03-01');
  await startPayment(ctx.employer, ctx.eStore, ctx.pairId, { date: '2027-03-01', amount: 100 });
  await rejectsWith(startPayment(ctx.employer, ctx.eStore, ctx.pairId, { date: '2027-03-01', amount: 200 }), ErrorCode.PAYMENT_PENDING);
  await rejectsWith(issueForPair(ctx.employer, ctx.eStore, ctx.pairId, day('2027-03-02')), ErrorCode.PAYMENT_PENDING);
});

test('a payment with no receipt, or the wrong receipt, is never recorded (employer side)', async () => {
  const ctx = await paired();
  await presentDay(ctx, '2027-03-01');
  await presentDay(ctx, '2027-03-02');
  const first = await payBothPhones(ctx, { date: '2027-03-02', amount: 300 });
  const { text } = await startPayment(ctx.employer, ctx.eStore, ctx.pairId, { date: '2027-03-02', amount: 400 });
  // a receipt for the EARLIER payment cannot confirm this one
  await rejectsWith(recordReceipt(ctx.employer, ctx.eStore, ctx.pairId, first.receiptText), ErrorCode.WRONG_PAIR);
  // the employer cannot make the worker's receipt themselves: a receipt signed with the employer's key is refused
  const real = await confirmReceived(ctx.worker, ctx.wStore, text);
  const arr = JSON.parse(real.receiptText);
  arr[3] = await sign(ctx.employer.privateKey, signedBytes(DOMAIN.RECEIPT, arr.slice(0, 3)));
  await rejectsWith(recordReceipt(ctx.employer, ctx.eStore, ctx.pairId, JSON.stringify(arr)), ErrorCode.BAD_SIGNATURE);
  await rejectsWith(recordReceipt(ctx.employer, ctx.eStore, ctx.pairId, 'junk'), ErrorCode.MALFORMED);
  assert.equal((await openEmployerPair(ctx.employer, ctx.eStore, ctx.pairId)).state.summary.paid, 300, 'still only the first payment');
  await recordReceipt(ctx.employer, ctx.eStore, ctx.pairId, real.receiptText); // the genuine receipt works
  assert.equal((await openEmployerPair(ctx.employer, ctx.eStore, ctx.pairId)).state.summary.paid, 700);
});

test('core: a payment cannot enter a ledger without a receipt, and a receipt cannot be attached to a day', async () => {
  const ctx = await paired();
  await presentDay(ctx, '2027-03-01');
  const { text } = await startPayment(ctx.employer, ctx.eStore, ctx.pairId, { date: '2027-03-01', amount: 100 });
  const before = await openWorkerLedger(ctx.worker, ctx.wStore);
  await rejectsWith(acceptEntry(before, text), ErrorCode.NOT_RECEIVED);
  await rejectsWith(acceptEntry(before, text, null), ErrorCode.NOT_RECEIVED);
  const { receiptText } = await confirmReceived(ctx.worker, ctx.wStore, text);
  await recordReceipt(ctx.employer, ctx.eStore, ctx.pairId, receiptText);
  const { entry: nextDay } = await issueForPair(ctx.employer, ctx.eStore, ctx.pairId, day('2027-03-02'));
  const after = await openWorkerLedger(ctx.worker, ctx.wStore);
  await rejectsWith(acceptEntry(after, nextDay.text, receiptText), ErrorCode.RULE_VIOLATION); // attendance is the employer's word alone
});

test('if the employer cancels AFTER the worker confirmed, the clash is flagged on the worker phone, never silently accepted', async () => {
  const ctx = await paired();
  await presentDay(ctx, '2027-03-01');
  const { text } = await startPayment(ctx.employer, ctx.eStore, ctx.pairId, { date: '2027-03-01', amount: 500 });
  await confirmReceived(ctx.worker, ctx.wStore, text); // the worker says yes and saves a signed receipt
  await cancelPayment(ctx.employer, ctx.eStore, ctx.pairId); // ...but the employer discards the offer
  const { entry } = await issueForPair(ctx.employer, ctx.eStore, ctx.pairId, day('2027-03-02')); // and signs something else as entry 2
  await rejectsWith(receiveEntry(ctx.worker, ctx.wStore, entry.text), ErrorCode.CONFLICT);
  // the worker still holds the employer's own signature on the payment, plus the matching receipt
  assert.equal((await openWorkerLedger(ctx.worker, ctx.wStore)).summary.paid, 500);
});

test('a stored worker ledger whose payment lost its receipt refuses to open (storage cannot be edited)', async () => {
  const ctx = await paired();
  await presentDay(ctx, '2027-03-01');
  await payBothPhones(ctx, { date: '2027-03-01', amount: 500 });
  const rec = await ctx.wStore.getWorkerRecord();
  await ctx.wStore.saveWorkerRecord({ ...rec, receipts: [] });
  await rejectsWith(openWorkerLedger(ctx.worker, ctx.wStore), ErrorCode.NOT_RECEIVED);
  const mine = await ctx.eStore.getEmployerPairs();
  await assert.rejects(openLedger(mine[0].agreementText, mine[0].entries, { acceptanceText: mine[0].acceptanceText, receipts: [] }), (e) => e.code === ErrorCode.NOT_RECEIVED);
});

test('after the worker confirms, scanning the same payment again is a duplicate, and the receipt can be shown again', async () => {
  const ctx = await paired();
  await presentDay(ctx, '2027-03-01');
  const { text } = await startPayment(ctx.employer, ctx.eStore, ctx.pairId, { date: '2027-03-01', amount: 200 });
  const first = await confirmReceived(ctx.worker, ctx.wStore, text);
  await rejectsWith(confirmReceived(ctx.worker, ctx.wStore, text), ErrorCode.DUPLICATE);
  assert.equal((await latestReceipt(ctx.worker, ctx.wStore)).receiptText, first.receiptText);
  // the employer missed the first scan: the same receipt still works later
  await recordReceipt(ctx.employer, ctx.eStore, ctx.pairId, first.receiptText);
  assert.equal((await openEmployerPair(ctx.employer, ctx.eStore, ctx.pairId)).state.summary.paid, 200);
});

test('five quick "yes" taps on one payment save it once', async () => {
  const ctx = await paired();
  await presentDay(ctx, '2027-03-01');
  const { text } = await startPayment(ctx.employer, ctx.eStore, ctx.pairId, { date: '2027-03-01', amount: 200 });
  const results = await Promise.allSettled(Array.from({ length: 5 }, () => confirmReceived(ctx.worker, ctx.wStore, text)));
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal((await openWorkerLedger(ctx.worker, ctx.wStore)).summary.paid, 200);
});

test('the balance rule still applies: an offer for more than is owed is refused before any code is shown', async () => {
  const ctx = await paired();
  await presentDay(ctx, '2027-03-01');
  await assert.rejects(startPayment(ctx.employer, ctx.eStore, ctx.pairId, { date: '2027-03-01', amount: 801 }), (e) => e.detail === 'exceeds balance');
  assert.equal((await ctx.eStore.getEmployerPairs())[0].pending, null);
});

// ---------------------------------------------------------------------------------------------------------------------
// 3. Present can only be done by the employer
// ---------------------------------------------------------------------------------------------------------------------

test('the worker cannot mark a day: the worker identity cannot issue, and a day signed by the worker key is rejected', async () => {
  const ctx = await paired();
  await rejectsWith(issueForPair(ctx.worker, ctx.eStore, ctx.pairId, day('2027-03-01')), ErrorCode.RULE_VIOLATION);
  const state = await openWorkerLedger(ctx.worker, ctx.wStore);
  const forged = await signEntry(ctx.worker.privateKey, { agreementId: state.agreement.hash, seq: 1, type: EntryType.DAY, date: '2027-03-01', amount: 800, prevHash: state.agreement.hash });
  await rejectsWith(acceptEntry(state, forged), ErrorCode.BAD_SIGNATURE); // the employer's phone refuses it the same way
  await rejectsWith(receiveEntry(ctx.worker, ctx.wStore, forged), ErrorCode.BAD_SIGNATURE);
  assert.equal((await openWorkerLedger(ctx.worker, ctx.wStore)).summary.days, 0);
});

test('a worker cannot create a payment either: a payment needs the employer signature AND the worker receipt', async () => {
  const ctx = await paired();
  await presentDay(ctx, '2027-03-01');
  const state = await openWorkerLedger(ctx.worker, ctx.wStore);
  const forged = await signEntry(ctx.worker.privateKey, { agreementId: state.agreement.hash, seq: 2, type: EntryType.MONEY, date: '2027-03-01', amount: 100, prevHash: state.entries[0].hash });
  await rejectsWith(confirmReceived(ctx.worker, ctx.wStore, forged), ErrorCode.BAD_SIGNATURE);
});

test('payment wording exists in both languages and errors are readable', () => {
  for (const lang of ['en', 'ur']) {
    setLang(lang);
    for (const code of [ErrorCode.NOT_RECEIVED, ErrorCode.PAYMENT_PENDING]) {
      const msg = errorMessage({ name: 'DihariError', code, detail: '' });
      assert.ok(msg && !/Something went wrong|کچھ گڑبڑ/.test(msg), `${lang} ${code}`);
    }
  }
  setLang('en');
});
