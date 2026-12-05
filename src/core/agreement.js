import { DOMAIN, LIMITS, VERSION } from './constants.js';
import { hash16, importPublicKey, randomId, sign, signedBytes, verifySignature } from './crypto.js';
import { DihariError, ErrorCode } from './errors.js';
import { asDate, asHash, asId, asInt, asNickname, asPublicKey, asSignature, parseJsonArray, requireVersion } from './validate.js';

/** Scan 1: worker shows this. */
export function createPairRequest(identity, nickname) {
  const text = JSON.stringify([VERSION, 'W', nickname, identity.publicKeyB64]);
  parsePairRequest(text); // refuse to emit anything we would refuse to read
  return text;
}

export function parsePairRequest(text) {
  const a = parseJsonArray(text, 4);
  requireVersion(a[0]);
  if (a[1] !== 'W') throw new DihariError(ErrorCode.MALFORMED, 'kind');
  return { nickname: asNickname(a[2]), workerKey: asPublicKey(a[3]) };
}

/** Scan 2: employer sets the rate and signs. Returns text for the QR. */
export async function createAgreement(employer, requestText, { rate, date }) {
  const req = parsePairRequest(requestText);
  const employerName = asNickname(employer.nickname); // the employer writes their own name; it is signed with the rate
  asInt(rate, 1, LIMITS.MAX_RATE, 'rate');
  asDate(date);
  if (req.workerKey === employer.publicKeyB64) throw new DihariError(ErrorCode.RULE_VIOLATION, 'self-pairing');
  const fields = [VERSION, 'A', randomId(), req.workerKey, employer.publicKeyB64, employerName, rate, date];
  const sig = await sign(employer.privateKey, signedBytes(DOMAIN.AGREEMENT, fields));
  const text = JSON.stringify([...fields, sig]);
  await verifyAgreement(text); // self-check before showing it
  return { text, nickname: req.nickname };
}

/** Worker passes `expectedWorkerKey` so an agreement meant for someone else is rejected. */
export async function verifyAgreement(text, { expectedWorkerKey } = {}) {
  const a = parseJsonArray(text, 9);
  requireVersion(a[0]);
  if (a[1] !== 'A') throw new DihariError(ErrorCode.MALFORMED, 'kind');
  const agreement = {
    pairId: asId(a[2]),
    workerKey: asPublicKey(a[3]),
    employerKey: asPublicKey(a[4]),
    employerName: asNickname(a[5]),
    rate: asInt(a[6], 1, LIMITS.MAX_RATE, 'rate'),
    date: asDate(a[7]),
  };
  const sig = asSignature(a[8]);
  if (agreement.workerKey === agreement.employerKey) throw new DihariError(ErrorCode.RULE_VIOLATION, 'self-pairing');
  if (expectedWorkerKey !== undefined && expectedWorkerKey !== agreement.workerKey) {
    throw new DihariError(ErrorCode.WRONG_WORKER);
  }
  const employerCryptoKey = await importPublicKey(agreement.employerKey);
  const ok = await verifySignature(employerCryptoKey, sig, signedBytes(DOMAIN.AGREEMENT, a.slice(0, 8)));
  if (!ok) throw new DihariError(ErrorCode.BAD_SIGNATURE);
  const workerCryptoKey = await importPublicKey(agreement.workerKey);
  return { ...agreement, employerCryptoKey, workerCryptoKey, hash: await hash16(a) };
}

/**
 * Scan 3: the worker signs "I accepted the agreement with this id". Layout: [version, "C", agreementId, signature].
 * Signed with the worker's key and a different domain tag, so it can never be mistaken for any other message.
 */
export async function createAcceptance(worker, agreement) {
  if (worker.publicKeyB64 !== agreement.workerKey) throw new DihariError(ErrorCode.WRONG_WORKER);
  const fields = [VERSION, 'C', agreement.hash];
  const sig = await sign(worker.privateKey, signedBytes(DOMAIN.ACCEPT, fields));
  const text = JSON.stringify([...fields, sig]);
  await verifyAcceptance(text, agreement); // self-check before showing it
  return text;
}

/** Throws unless `text` is the worker's valid signed acceptance of exactly this agreement. */
export async function verifyAcceptance(text, agreement) {
  const a = parseJsonArray(text, 4);
  requireVersion(a[0]);
  if (a[1] !== 'C') throw new DihariError(ErrorCode.MALFORMED, 'kind');
  const agreementId = asHash(a[2]);
  const sig = asSignature(a[3]);
  if (agreementId !== agreement.hash) throw new DihariError(ErrorCode.WRONG_PAIR, 'acceptance for another agreement');
  const workerCryptoKey = await importPublicKey(agreement.workerKey);
  if (!(await verifySignature(workerCryptoKey, sig, signedBytes(DOMAIN.ACCEPT, a.slice(0, 3))))) {
    throw new DihariError(ErrorCode.BAD_SIGNATURE);
  }
  return true;
}
