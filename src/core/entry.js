import { DOMAIN, EntryType, LIMITS, VERSION } from './constants.js';
import { hash16, sign, signedBytes } from './crypto.js';
import { asDate, asHash, asInt, asSignature, parseJsonArray, requireVersion } from './validate.js';

/**
 * Entry layout: [version, agreementId, seq, type, date, amount, prevHash, signature]
 * agreementId is the hash of the signed agreement, so an entry can only ever belong to that one agreement.
 * Strict parse of a scanned entry. Does NOT verify the signature; the ledger does.
 */
export async function parseEntry(text) {
  const a = parseJsonArray(text, 8);
  requireVersion(a[0]);
  return {
    agreementId: asHash(a[1]),
    seq: asInt(a[2], 1, LIMITS.MAX_ENTRIES, 'seq'),
    type: asInt(a[3], EntryType.DAY, EntryType.MONEY, 'type'),
    date: asDate(a[4]),
    amount: asInt(a[5], 0, LIMITS.MAX_AMOUNT, 'amount'),
    prevHash: asHash(a[6]),
    sig: asSignature(a[7]),
    fields: a.slice(0, 7),
    text,
    hash: await hash16(a),
  };
}

export async function signEntry(privateKey, { agreementId, seq, type, date, amount, prevHash }) {
  const fields = [VERSION, agreementId, seq, type, date, amount, prevHash];
  const sig = await sign(privateKey, signedBytes(DOMAIN.ENTRY, fields));
  return JSON.stringify([...fields, sig]);
}
