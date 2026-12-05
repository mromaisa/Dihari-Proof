// Realistic edge cases, written with the CORRECT expected result for each one.
// Hostile cases never go through issueEntry (which would refuse them on the employer side): they are signed by hand
// with the employer's real key, exactly as a modified employer app could do, and fed to the worker's acceptEntry.
import test from 'node:test';
import assert from 'node:assert/strict';
import { generateIdentity } from '../src/core/crypto.js';
import { EntryType } from '../src/core/constants.js';
import { createAcceptance, createAgreement, createPairRequest } from '../src/core/agreement.js';
import { parseEntry, signEntry } from '../src/core/entry.js';
import { acceptEntry, issueEntry, openLedger } from '../src/core/ledger.js';
import { issue, namedEmployer } from './helpers.js';

const RATE = 800;
const START = '2027-03-01';

async function setup(rate = RATE) {
  const worker = await generateIdentity();
  const employer = await namedEmployer();
  const { text: agreementText } = await createAgreement(employer, createPairRequest(worker, 'Ali Raza'), { rate, date: START });
  const bare = await openLedger(agreementText);
  const acceptanceText = await createAcceptance(worker, bare.agreement);
  const empState = await openLedger(agreementText, [], { acceptanceText });
  const workerState = await openLedger(agreementText, [], { expectedWorkerKey: worker.publicKeyB64, acceptanceText });
  return { worker, employer, agreementText, acceptanceText, empState, workerState, rate };
}

const DAY = (date, rate = RATE) => ({ type: EntryType.DAY, date, amount: rate });
const PAY = (date, amount) => ({ type: EntryType.MONEY, date, amount });

/** Issue a list of entries through the normal, checked employer path. */
async function issueAll(ctx, items) {
  let s = ctx.empState;
  const texts = [];
  for (const it of items) {
    const r = await issue(ctx, s, it);
    s = r.state;
    texts.push(r.text);
  }
  return { state: s, texts };
}

/** Sign the next entry with the employer's real key, skipping every employer-side rule check. */
async function forge(ctx, state, { type, date, amount }) {
  const prev = state.entries.at(-1);
  return signEntry(ctx.employer.privateKey, {
    agreementId: state.agreement.hash,
    seq: state.entries.length + 1,
    type,
    date,
    amount,
    prevHash: prev ? prev.hash : state.agreement.hash,
  });
}

const rule = (detail) => (e) => e.code === 'RULE_VIOLATION' && (detail === undefined || e.detail === detail);

// ---------------------------------------------------------------------------------------------------------------------
// 1. Paying more than the agreed wage / more than is owed
// ---------------------------------------------------------------------------------------------------------------------

test('paying exactly what is owed is accepted and settles the balance to zero', async () => {
  const ctx = await setup();
  const { state } = await issueAll(ctx, [DAY('2027-03-01'), DAY('2027-03-02'), PAY('2027-03-02', 1600)]);
  assert.deepEqual(state.summary, { days: 2, earned: 1600, paid: 1600, balance: 0 });
});

test('paying one rupee more than is owed is refused', async () => {
  const ctx = await setup();
  const { state } = await issueAll(ctx, [DAY('2027-03-01'), DAY('2027-03-02')]);
  await assert.rejects(issue(ctx, state, PAY('2027-03-02', 1601)), rule('exceeds balance'));
});

test('one day worked at 800: a payment of 5000 is refused, 800 is accepted', async () => {
  const ctx = await setup();
  const { state } = await issueAll(ctx, [DAY('2027-03-01')]);
  await assert.rejects(issue(ctx, state, PAY('2027-03-01', 5000)), rule('exceeds balance'));
  const ok = await issue(ctx, state, PAY('2027-03-01', 800));
  assert.equal(ok.state.summary.balance, 0);
});

test('a payment before any day is worked is refused (balance is zero)', async () => {
  const ctx = await setup();
  await assert.rejects(issue(ctx, ctx.empState, PAY('2027-03-01', 1)), rule('exceeds balance'));
});

test('two part-payments that together exceed the earned total: the second is refused, the first stays', async () => {
  const ctx = await setup();
  const { state } = await issueAll(ctx, [DAY('2027-03-01'), DAY('2027-03-02'), DAY('2027-03-03'), PAY('2027-03-03', 1500)]); // earned 2400
  await assert.rejects(issue(ctx, state, PAY('2027-03-03', 901)), rule('exceeds balance')); // only 900 left
  assert.equal(state.summary.paid, 1500);
  assert.equal(state.summary.balance, 900);
  const ok = await issue(ctx, state, PAY('2027-03-03', 900));
  assert.equal(ok.state.summary.balance, 0);
});

test('after settling to zero, any further payment is refused until another day is worked', async () => {
  const ctx = await setup();
  const { state } = await issueAll(ctx, [DAY('2027-03-01'), PAY('2027-03-01', 800)]);
  await assert.rejects(issue(ctx, state, PAY('2027-03-01', 1)), rule('exceeds balance'));
  const next = await issue(ctx, state, DAY('2027-03-02'));
  const ok = await issue(ctx, next.state, PAY('2027-03-02', 800));
  assert.equal(ok.state.summary.balance, 0);
});

test('a refused overpayment does not advance the chain: the next valid entry reuses the same sequence number', async () => {
  const ctx = await setup();
  const { state } = await issueAll(ctx, [DAY('2027-03-01')]);
  await assert.rejects(issue(ctx, state, PAY('2027-03-01', 9999)));
  const ok = await issue(ctx, state, PAY('2027-03-01', 300));
  assert.equal(ok.state.entries.at(-1).seq, 2);
});

test('the worker phone also refuses an overpayment signed by a modified employer app, and saves nothing', async () => {
  const ctx = await setup();
  const { texts } = await issueAll(ctx, [DAY('2027-03-01')]);
  let w = await acceptEntry(ctx.workerState, texts[0]);
  const forged = await forge(ctx, w, PAY('2027-03-01', 5000)); // genuinely signed by the employer key
  await assert.rejects(acceptEntry(w, forged), rule('exceeds balance'));
  assert.equal(w.entries.length, 1);
  assert.equal(w.summary.balance, 800);
});

test('a stored ledger that already contains an overpayment refuses to open (storage cannot be seeded with one)', async () => {
  const ctx = await setup();
  const { texts } = await issueAll(ctx, [DAY('2027-03-01')]);
  const s1 = await acceptEntry(ctx.workerState, texts[0]);
  const forged = await forge(ctx, s1, PAY('2027-03-01', 5000));
  await assert.rejects(openLedger(ctx.agreementText, [texts[0], forged], { acceptanceText: ctx.acceptanceText }), rule('exceeds balance'));
});

test('a payment later becomes valid once more days are worked (balance grows)', async () => {
  const ctx = await setup();
  const { state } = await issueAll(ctx, [DAY('2027-03-01')]);
  await assert.rejects(issue(ctx, state, PAY('2027-03-02', 1500)), rule('exceeds balance'));
  const more = await issue(ctx, state, DAY('2027-03-02'));
  const ok = await issue(ctx, more.state, PAY('2027-03-02', 1500));
  assert.equal(ok.state.summary.balance, 100);
});

test('two payments on the same day are fine while the total stays within what is owed', async () => {
  const ctx = await setup();
  const { state } = await issueAll(ctx, [DAY('2027-03-01'), DAY('2027-03-02'), PAY('2027-03-02', 700), PAY('2027-03-02', 900)]);
  assert.deepEqual(state.summary, { days: 2, earned: 1600, paid: 1600, balance: 0 });
});

test('invariant: over 300 random employer actions the balance is never negative and both phones always agree', async () => {
  const ctx = await setup(1000);
  let emp = ctx.empState;
  let wrk = ctx.workerState;
  let dayNo = 0;
  let seed = 12345;
  const rnd = (n) => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed % n;
  };
  const dateOf = (n) => new Date(Date.UTC(2027, 2, 1 + n)).toISOString().slice(0, 10);
  let refused = 0;
  for (let i = 0; i < 300; i++) {
    const date = dateOf(dayNo);
    const attempt = rnd(3) === 0 ? DAY(date, 1000) : PAY(date, 1 + rnd(2500));
    try {
      const r = await issue(ctx, emp, attempt);
      emp = r.state;
      wrk = await acceptEntry(wrk, r.text, r.receiptText ?? null); // payments carry the worker's receipt
      if (attempt.type === EntryType.DAY) dayNo += 1;
    } catch (e) {
      assert.equal(e.code, 'RULE_VIOLATION');
      refused += 1;
      if (attempt.type === EntryType.DAY) dayNo += 1; // same date again would be a duplicate day; move on
    }
    assert.ok(emp.summary.balance >= 0, `balance ${emp.summary.balance} at step ${i}`);
    assert.deepEqual(wrk.summary, emp.summary);
  }
  assert.ok(refused > 0, 'the random run should have hit at least one refusal');
});

// ---------------------------------------------------------------------------------------------------------------------
// 2. Day entries
// ---------------------------------------------------------------------------------------------------------------------

test('a day signed for more than the agreed rate is refused by the worker (extra pay cannot be smuggled in as a day)', async () => {
  const ctx = await setup();
  await assert.rejects(acceptEntry(ctx.workerState, await forge(ctx, ctx.workerState, DAY('2027-03-01', RATE + 1))), rule('day amount != agreed rate'));
});

test('a day signed for less than the agreed rate is refused by the worker (wage cannot be cut either)', async () => {
  const ctx = await setup();
  await assert.rejects(acceptEntry(ctx.workerState, await forge(ctx, ctx.workerState, DAY('2027-03-01', RATE - 1))), rule('day amount != agreed rate'));
});

test('a day with amount 0 is refused', async () => {
  const ctx = await setup();
  await assert.rejects(acceptEntry(ctx.workerState, await forge(ctx, ctx.workerState, DAY('2027-03-01', 0))), rule('day amount != agreed rate'));
});

test('the same date cannot be marked present twice, even by a modified employer app', async () => {
  const ctx = await setup();
  const { texts } = await issueAll(ctx, [DAY('2027-03-05')]);
  const w = await acceptEntry(ctx.workerState, texts[0]);
  await assert.rejects(acceptEntry(w, await forge(ctx, w, DAY('2027-03-05'))), rule('day already recorded'));
});

test('a day on the agreement date is accepted; a day one day earlier is refused', async () => {
  const ctx = await setup();
  const ok = await issue(ctx, ctx.empState, DAY(START));
  assert.equal(ok.state.summary.days, 1);
  await assert.rejects(issue(ctx, ctx.empState, DAY('2027-02-28')), rule('before agreement'));
});

test('a payment dated before the agreement is refused', async () => {
  const ctx = await setup();
  const { state } = await issueAll(ctx, [DAY(START)]);
  await assert.rejects(acceptEntry(state, await forge(ctx, state, PAY('2027-02-28', 100))), rule('before agreement'));
});

test('dates cannot go backwards: a payment on 10 March blocks a day dated 9 March', async () => {
  const ctx = await setup();
  const { state } = await issueAll(ctx, [DAY('2027-03-01'), PAY('2027-03-10', 500)]);
  await assert.rejects(issue(ctx, state, DAY('2027-03-09')), rule('date order'));
});

// ---------------------------------------------------------------------------------------------------------------------
// 3. Malformed numbers and dates (strict parsing)
// ---------------------------------------------------------------------------------------------------------------------

const H = 'AAAAAAAAAAAAAAAAAAAAAA'; // a well-formed 16-byte hash
const SIG = 'A'.repeat(86); // a well-formed 64-byte signature shape (not a valid signature; parseEntry does not verify)
const entryText = (over = {}) => {
  const a = [2, H, 1, EntryType.MONEY, '2027-03-02', 500, H, SIG];
  for (const [i, v] of Object.entries(over)) a[i] = v;
  return JSON.stringify(a);
};

test('entry parser: bad amounts are all MALFORMED', async () => {
  for (const amount of [-1, 0.5, 1e21, '500', null, true, NaN, 10_000_001, 2 ** 53]) {
    const text = entryText({ 5: amount });
    if (amount === 0) continue; // 0 parses (the ledger refuses it for money and days)
    await assert.rejects(parseEntry(text), (e) => e.code === 'MALFORMED' || e.code === 'TOO_LARGE', `amount ${String(amount)}`);
  }
});

test('entry parser: bad types, sequence numbers and dates are MALFORMED', async () => {
  for (const [i, v] of [[3, 2], [3, '1'], [3, -1], [3, null], [2, 0], [2, -4], [2, 5001], [2, 1.5], [4, '2027-02-29'], [4, '2027-13-01'], [4, '2027-00-10'], [4, '2019-12-31'], [4, '2101-01-01'], [4, '27-03-02'], [4, '2027-3-2'], [4, 20270302]]) {
    await assert.rejects(parseEntry(entryText({ [i]: v })), (e) => e.code === 'MALFORMED', `field ${i} = ${String(v)}`);
  }
});

test('leap day: 29 Feb 2028 is a real date, 29 Feb 2027 is not', async () => {
  await parseEntry(entryText({ 4: '2028-02-29' }));
  await assert.rejects(parseEntry(entryText({ 4: '2027-02-29' })), (e) => e.code === 'MALFORMED');
});

test('agreement rate limits: 1 and 1,000,000 are valid; 0, negative, fractional and too large are refused', async () => {
  for (const rate of [1, 1_000_000]) await setup(rate);
  for (const rate of [0, -800, 800.5, 1_000_001, NaN, '800']) {
    const worker = await generateIdentity();
    const employer = await namedEmployer();
    await assert.rejects(createAgreement(employer, createPairRequest(worker, 'Ali'), { rate, date: START }), (e) => e.code === 'MALFORMED', String(rate));
  }
});

test('a payment of 0 is refused even when money is owed', async () => {
  const ctx = await setup();
  const { state } = await issueAll(ctx, [DAY(START)]);
  await assert.rejects(issue(ctx, state, PAY(START, 0)), rule('amount'));
});
