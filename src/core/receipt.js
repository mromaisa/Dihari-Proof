// The worker's signed "I received this payment". Layout: [version, "R", entryHash, signature].
// It is bound to the hash of one exact employer-signed payment entry (which already contains the agreement, the
// sequence number, the date, the amount and the previous hash), so it cannot be moved to another payment.
// Signed with the worker's key and its own domain tag. A payment enters a ledger only together with this receipt.
import { DOMAIN, VERSION } from './constants.js';
import { sign, signedBytes, verifySignature } from './crypto.js';
import { DihariError, ErrorCode } from './errors.js';
import { asHash, asSignature, parseJsonArray, requireVersion } from './validate.js';

/** `worker` is the worker's identity; `entry` a parsed, already-checked payment entry. */
export async function createReceipt(worker, agreement, entry) {
  if (worker.publicKeyB64 !== agreement.workerKey) throw new DihariError(ErrorCode.WRONG_WORKER);
  const fields = [VERSION, 'R', entry.hash];
  const text = JSON.stringify([...fields, await sign(worker.privateKey, signedBytes(DOMAIN.RECEIPT, fields))]);
  await verifyReceipt(text, agreement, entry.hash); // self-check before showing it
  return text;
}

/** Throws unless `text` is this agreement's worker's valid receipt for exactly the entry with hash `entryHash`. */
export async function verifyReceipt(text, agreement, entryHash) {
  const a = parseJsonArray(text, 4);
  requireVersion(a[0]);
  if (a[1] !== 'R') throw new DihariError(ErrorCode.MALFORMED, 'kind');
  const receiptFor = asHash(a[2]);
  const sig = asSignature(a[3]);
  if (receiptFor !== entryHash) throw new DihariError(ErrorCode.WRONG_PAIR, 'receipt for another payment');
  if (!(await verifySignature(agreement.workerCryptoKey, sig, signedBytes(DOMAIN.RECEIPT, a.slice(0, 3))))) {
    throw new DihariError(ErrorCode.BAD_SIGNATURE);
  }
  return true;
}

/** The entry hash a receipt claims to be for (shape only, no signature check), so stored receipts can be matched to entries. */
export function receiptTarget(text) {
  const a = parseJsonArray(text, 4);
  requireVersion(a[0]);
  if (a[1] !== 'R') throw new DihariError(ErrorCode.MALFORMED, 'kind');
  return asHash(a[2]);
}
