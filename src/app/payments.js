// A payment is recorded only when BOTH phones have spoken, in this order:
//   1. employer: "I paid N rupees"  -> signs an offer, keeps it as `pending`, shows it as a code. Nothing is in any ledger yet.
//   2. worker:   scans it, sees the amount, taps "I received it" -> signs a receipt, saves entry + receipt, shows the receipt code.
//   3. employer: scans the receipt -> records entry + receipt; the payment now counts and appears on the calendar.
// If the worker says no, nothing is saved anywhere. The employer cannot sign anything else while an offer is pending.
// Every read-check-write step runs under the ledger lock.
import { DihariError, ErrorCode } from '../core/errors.js';
import { acceptEntry, entryTextsOf, offerPayment, receiptFor, receiptTextsOf } from '../core/ledger.js';
import { parseEntry } from '../core/entry.js';
import { openEmployerPair, openWorkerLedger } from './entries.js';
import { withLedgerLock } from './lock.js';

const need = (identity, role) => {
  if (identity.role !== role) throw new DihariError(ErrorCode.RULE_VIOLATION, 'role');
};

/** Employer, step 1: sign the offer and keep it as pending. One offer at a time. */
export function startPayment(identity, store, pairId, { date, amount }) {
  return withLedgerLock(async () => {
    need(identity, 'employer');
    const { record, state } = await openEmployerPair(identity, store, pairId);
    if (record.pending) throw new DihariError(ErrorCode.PAYMENT_PENDING);
    const { text, entry } = await offerPayment(identity, state, { date, amount });
    await store.saveEmployerPair({ ...record, pending: text }); // store first, show second
    return { text, entry };
  });
}

/** Employer: the waiting offer, if it is still valid for the chain as it now stands (null otherwise). */
export async function getPendingPayment(identity, store, pairId) {
  need(identity, 'employer');
  const { record, state } = await openEmployerPair(identity, store, pairId);
  if (!record.pending) return { record, state, pending: null };
  try {
    const entry = await parseEntry(record.pending);
    return { record, state, pending: entry.seq === state.entries.length + 1 ? { text: record.pending, entry } : null };
  } catch {
    return { record, state, pending: null };
  }
}

/** Employer: drop the waiting offer. Safe before the worker has said yes; after that the receipt would no longer fit. */
export function cancelPayment(identity, store, pairId) {
  return withLedgerLock(async () => {
    need(identity, 'employer');
    const { record } = await openEmployerPair(identity, store, pairId);
    await store.saveEmployerPair({ ...record, pending: null });
  });
}

/** Employer, step 3: the worker's receipt for the waiting offer. Verifies it, then records payment + receipt together. */
export function recordReceipt(identity, store, pairId, receiptText) {
  return withLedgerLock(async () => {
    need(identity, 'employer');
    const { record, state } = await openEmployerPair(identity, store, pairId);
    if (!record.pending) throw new DihariError(ErrorCode.RULE_VIOLATION, 'no payment waiting');
    const next = await acceptEntry(state, record.pending, receiptText); // checks the worker's signature on exactly this payment
    await store.saveEmployerPair({ ...record, entries: entryTextsOf(next), receipts: receiptTextsOf(next), pending: null });
    return { state: next, entry: next.entries.at(-1) };
  });
}

/**
 * Worker, step 2: the person said "I received it". Re-checks the scanned offer against the stored chain, signs the receipt,
 * saves entry + receipt in one write, and returns the receipt text (the code the employer scans).
 */
export function confirmReceived(identity, store, offerText) {
  return withLedgerLock(async () => {
    need(identity, 'worker');
    const state = await openWorkerLedger(identity, store);
    const { receiptText } = await receiptFor(identity, state, offerText);
    const next = await acceptEntry(state, offerText, receiptText);
    await store.saveWorkerRecord({ agreementText: next.agreementText, acceptanceText: next.acceptanceText, entries: entryTextsOf(next), receipts: receiptTextsOf(next) });
    return { state: next, entry: next.entries.at(-1), receiptText };
  });
}

/** Worker: the receipt of the latest entry when that entry is a payment, so the code can be shown again if the employer missed it. */
export async function latestReceipt(identity, store) {
  need(identity, 'worker');
  const state = await openWorkerLedger(identity, store);
  const last = state.entries.at(-1);
  return last?.receiptText ? { receiptText: last.receiptText, entry: last } : null;
}
