// Daily entries as plain async functions (no DOM). The employer signs and logs; the worker verifies and stores.
// Attendance ("present") is the employer's alone: only the employer's key can sign a day, and the worker's phone has no way to make one.
// Payments are a two-phone handshake and live in payments.js.
// Nothing is saved unless the same checks the other phone will run have already passed, and every
// read-check-write runs under the ledger lock so two overlapping scans or taps cannot both succeed.
import { EntryType } from '../core/constants.js';
import { DihariError, ErrorCode } from '../core/errors.js';
import { acceptEntry, checkEntry, entryTextsOf, issueEntry, openLedger, receiptTextsOf } from '../core/ledger.js';
import { withLedgerLock } from './lock.js';

/** Employer: load one worker's ledger, re-verified from the stored signed strings. */
export async function openEmployerPair(identity, store, pairId) {
  if (identity.role !== 'employer') throw new DihariError(ErrorCode.RULE_VIOLATION, 'role');
  const record = (await store.getEmployerPairs()).find((p) => p.pairId === pairId);
  if (!record) throw new DihariError(ErrorCode.WRONG_PAIR);
  return { record, state: await openLedger(record.agreementText, record.entries, { acceptanceText: record.acceptanceText, receipts: record.receipts }) };
}

/**
 * Employer: sign and record a DAY (present). A day is always worth exactly the agreed rate and needs the worker's
 * acceptance. Payments are refused here: they are recorded only after the worker's receipt (see payments.js).
 * While a payment offer is waiting for its receipt no other entry may be signed, because it would take the same sequence number.
 */
export function issueForPair(identity, store, pairId, { type, date }) {
  return withLedgerLock(async () => {
    if (type !== EntryType.DAY) throw new DihariError(ErrorCode.NOT_RECEIVED, 'payments need the worker receipt');
    const { record, state } = await openEmployerPair(identity, store, pairId);
    if (record.pending) throw new DihariError(ErrorCode.PAYMENT_PENDING);
    const issued = await issueEntry(identity, state, { type, date, amount: state.agreement.rate });
    await store.saveEmployerPair({ ...record, entries: entryTextsOf(issued.state), receipts: receiptTextsOf(issued.state) }); // store first, show second
    return { state: issued.state, entry: issued.state.entries.at(-1), record };
  });
}

/** Worker: open the stored ledger (re-verifying everything), or throw if it was tampered with. */
export async function openWorkerLedger(identity, store) {
  if (identity.role !== 'worker') throw new DihariError(ErrorCode.RULE_VIOLATION, 'role');
  const record = await store.getWorkerRecord();
  if (!record) throw new DihariError(ErrorCode.RULE_VIOLATION, 'not paired');
  return openLedger(record.agreementText, record.entries, { expectedWorkerKey: identity.publicKeyB64, acceptanceText: record.acceptanceText, receipts: record.receipts });
}

/** Worker: run every check on a scanned entry WITHOUT saving it, so the person can look at it first. */
export async function reviewEntry(identity, store, text) {
  const state = await openWorkerLedger(identity, store);
  return { entry: await checkEntry(state, text), state };
}

/** Worker: verify a scanned DAY against the stored chain and save it. A payment is refused here (it needs the person's yes). */
export function receiveEntry(identity, store, text) {
  return withLedgerLock(async () => {
    const state = await openWorkerLedger(identity, store);
    const next = await acceptEntry(state, text);
    await store.saveWorkerRecord({ agreementText: next.agreementText, acceptanceText: next.acceptanceText, entries: entryTextsOf(next), receipts: receiptTextsOf(next) });
    return { state: next, entry: next.entries.at(-1) };
  });
}
