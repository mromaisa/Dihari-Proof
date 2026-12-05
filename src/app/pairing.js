// The three-scan pairing protocol as plain async functions: no DOM, so it is fully testable in Node.
//   scan 1: worker request   -> employer  (inspectRequest, issueAgreement)
//   scan 2: agreement        -> worker    (inspectAgreement, confirmAgreement)
//   scan 3: signed acceptance -> employer (recordAcceptance)
// Every read-check-write step runs under the ledger lock.
import { createAcceptance, createAgreement, createPairRequest, parsePairRequest, verifyAcceptance, verifyAgreement } from '../core/agreement.js';
import { LIMITS } from '../core/constants.js';
import { DihariError, ErrorCode } from '../core/errors.js';
import { openLedger } from '../core/ledger.js';
import { asInt } from '../core/validate.js';
import { withLedgerLock } from './lock.js';

/** Worker: text for the first QR. */
export const workerRequestText = (identity) => createPairRequest(identity, identity.nickname);

/** Employer: validate scan 1. If this worker is already paired, the existing agreement is offered again. */
export async function inspectRequest(store, requestText) {
  const { nickname, workerKey } = parsePairRequest(requestText);
  const existing = (await store.getEmployerPairs()).find((p) => p.workerKey === workerKey) ?? null;
  return { nickname, workerKey, existing };
}

/** Employer: set the rate, sign, self-verify, then save. Refuses to pair the same worker twice. */
export function issueAgreement(identity, store, requestText, { rate, date }) {
  return withLedgerLock(async () => {
    if (identity.role !== 'employer') throw new DihariError(ErrorCode.RULE_VIOLATION, 'role');
    if (!identity.nickname) throw new DihariError(ErrorCode.RULE_VIOLATION, 'employer name missing'); // the employer writes their own name first
    const { workerKey } = parsePairRequest(requestText);
    if ((await store.getEmployerPairs()).some((p) => p.workerKey === workerKey)) {
      throw new DihariError(ErrorCode.RULE_VIOLATION, 'worker already paired');
    }
    const { text, nickname } = await createAgreement(identity, requestText, { rate: asInt(rate, 1, LIMITS.MAX_RATE, 'rate'), date });
    const state = await openLedger(text);
    const record = { pairId: state.agreement.pairId, nickname, workerKey, agreementText: text, acceptanceText: null, entries: [], receipts: [], pending: null };
    await store.saveEmployerPair(record);
    return record;
  });
}

/**
 * Worker: validate scan 2 without saving, so the person can check the rate first.
 * `restores` is true when this is an employer the worker kept records for: confirming brings those records back.
 */
export async function inspectAgreement(identity, agreementText, store = null) {
  if (identity.role !== 'worker') throw new DihariError(ErrorCode.RULE_VIOLATION, 'role');
  const a = await verifyAgreement(agreementText, { expectedWorkerKey: identity.publicKeyB64 });
  const restores = store ? (await store.getWorkerArchive()).some((r) => r.agreementText === agreementText) : false;
  return { rate: a.rate, date: a.date, pairId: a.pairId, employerName: a.employerName, agreementText, restores };
}

/**
 * Worker: the person confirmed the rate (and saw the employer's name, which the employer signed) on screen. Sign the
 * acceptance and save both, never overwriting an existing agreement. Returns the acceptance text, which becomes the third QR.
 */
export function confirmAgreement(identity, store, agreementText) {
  return withLedgerLock(async () => {
    if (identity.role !== 'worker') throw new DihariError(ErrorCode.RULE_VIOLATION, 'role');
    if (await store.getWorkerRecord()) throw new DihariError(ErrorCode.RULE_VIOLATION, 'already paired');
    // Coming back to an employer whose records were kept: restore them instead of starting an empty record.
    const archive = await store.getWorkerArchive();
    const old = archive.find((r) => r.agreementText === agreementText);
    if (old) {
      const state = await openLedger(agreementText, old.entries, { expectedWorkerKey: identity.publicKeyB64, acceptanceText: old.acceptanceText, receipts: old.receipts });
      await store.saveWorkerRecord({ agreementText, acceptanceText: old.acceptanceText, entries: old.entries, receipts: old.receipts });
      await store.saveWorkerArchive(archive.filter((r) => r !== old));
      return { state, acceptanceText: old.acceptanceText, restored: true };
    }

    const state = await openLedger(agreementText, [], { expectedWorkerKey: identity.publicKeyB64 });
    const acceptanceText = await createAcceptance(identity, state.agreement);
    await store.saveWorkerRecord({ agreementText, acceptanceText, entries: [], receipts: [] });
    return { state, acceptanceText, restored: false };
  });
}

/** Worker: the acceptance QR again (until the employer has recorded it and sent the first entry). */
export async function getAcceptanceForWorker(identity, store) {
  if (identity.role !== 'worker') throw new DihariError(ErrorCode.RULE_VIOLATION, 'role');
  const record = await store.getWorkerRecord();
  if (!record) throw new DihariError(ErrorCode.RULE_VIOLATION, 'not paired');
  return { acceptanceText: record.acceptanceText, hasEntries: record.entries.length > 0 };
}

/** Employer: scan 3. Verifies the worker's signature over this exact agreement, then records it. Idempotent. */
export function recordAcceptance(identity, store, pairId, acceptanceText) {
  return withLedgerLock(async () => {
    if (identity.role !== 'employer') throw new DihariError(ErrorCode.RULE_VIOLATION, 'role');
    const record = (await store.getEmployerPairs()).find((p) => p.pairId === pairId);
    if (!record) throw new DihariError(ErrorCode.WRONG_PAIR);
    const { agreement } = await openLedger(record.agreementText);
    await verifyAcceptance(acceptanceText, agreement);
    if (record.acceptanceText) return record; // already recorded; keep the first signature
    const updated = { ...record, acceptanceText };
    await store.saveEmployerPair(updated);
    return updated;
  });
}
