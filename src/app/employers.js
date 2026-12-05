// The worker's employer history: every employer is listed by the name THEY signed into the agreement. Changing employer never touches the worker's name or key; the only question is
// what happens to the records of the employer being left: keep them (read-only, still verifiable) or erase them.
// Every read-modify-write runs under the ledger lock.
import { DihariError, ErrorCode } from '../core/errors.js';
import { openLedger } from '../core/ledger.js';
import { withLedgerLock } from './lock.js';

const needWorker = (identity) => {
  if (identity.role !== 'worker') throw new DihariError(ErrorCode.RULE_VIOLATION, 'role');
};

/**
 * Leave the current employer. `keep: true` moves the records to the archive first and only then clears the current slot,
 * so a crash between the two steps can duplicate a record but never lose one (the archive is keyed by agreement text).
 */
export function switchEmployer(identity, store, { keep, endedOn }) {
  return withLedgerLock(async () => {
    needWorker(identity);
    const record = await store.getWorkerRecord();
    if (!record) throw new DihariError(ErrorCode.RULE_VIOLATION, 'not paired');
    if (keep) {
      const archive = (await store.getWorkerArchive()).filter((r) => r.agreementText !== record.agreementText);
      await store.saveWorkerArchive([...archive, { ...record, endedOn }]);
    }
    await store.clearWorkerRecord();
    return { kept: Boolean(keep) };
  });
}

/** Kept employers, newest first. A record that fails verification is listed as damaged, never summed into anything. */
export async function listPastEmployers(identity, store) {
  needWorker(identity);
  const current = await store.getWorkerRecord();
  const out = [];
  for (const r of (await store.getWorkerArchive()).reverse()) {
    if (current && current.agreementText === r.agreementText) continue; // half-finished move: the current record wins
    let state = null;
    try {
      state = await openLedger(r.agreementText, r.entries, { expectedWorkerKey: identity.publicKeyB64, acceptanceText: r.acceptanceText, receipts: r.receipts });
    } catch {
      /* shown as damaged */
    }
    // The name is the one the employer signed into the agreement; a damaged record has no trustworthy name.
    out.push({ id: r.agreementText, name: state?.agreement.employerName ?? '', endedOn: r.endedOn, state });
  }
  return out;
}

export async function openPastEmployer(identity, store, id) {
  const found = (await listPastEmployers(identity, store)).find((r) => r.id === id);
  if (!found) throw new DihariError(ErrorCode.WRONG_PAIR);
  return found;
}

export function deletePastEmployer(identity, store, id) {
  return withLedgerLock(async () => {
    needWorker(identity);
    const archive = await store.getWorkerArchive();
    await store.saveWorkerArchive(archive.filter((r) => r.agreementText !== id));
  });
}
