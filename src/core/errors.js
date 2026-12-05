export const ErrorCode = Object.freeze({
  MALFORMED: 'MALFORMED',
  TOO_LARGE: 'TOO_LARGE',
  BAD_VERSION: 'BAD_VERSION',
  BAD_SIGNATURE: 'BAD_SIGNATURE',
  WRONG_PAIR: 'WRONG_PAIR',
  WRONG_WORKER: 'WRONG_WORKER',
  DUPLICATE: 'DUPLICATE',
  CONFLICT: 'CONFLICT', // same sequence number, different signed content
  SEQUENCE_GAP: 'SEQUENCE_GAP',
  CHAIN_BROKEN: 'CHAIN_BROKEN',
  NOT_ACCEPTED: 'NOT_ACCEPTED', // the worker's signed acceptance has not been recorded yet
  NOT_RECEIVED: 'NOT_RECEIVED', // a payment without the worker's signed receipt
  PAYMENT_PENDING: 'PAYMENT_PENDING', // employer side: a payment is waiting for the worker's receipt
  RULE_VIOLATION: 'RULE_VIOLATION',
  LIMIT_REACHED: 'LIMIT_REACHED',
  UNSUPPORTED: 'UNSUPPORTED',
  CAMERA_DENIED: 'CAMERA_DENIED',
  CAMERA_UNAVAILABLE: 'CAMERA_UNAVAILABLE',
  SCAN_CANCELLED: 'SCAN_CANCELLED',
  SCAN_TIMEOUT: 'SCAN_TIMEOUT',
});

/** The only error type core code throws for bad input. The UI maps `code` to an Urdu message. */
export class DihariError extends Error {
  constructor(code, detail = '') {
    super(detail ? `${code}: ${detail}` : code);
    this.name = 'DihariError';
    this.code = code;
    this.detail = detail; // short machine-readable reason, never shown raw to people
  }
}
