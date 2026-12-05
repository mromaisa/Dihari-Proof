export const VERSION = 2; // 2: the agreement carries the employer's name; payments need the worker's receipt

// One "money paid" type: advance and payment did the same arithmetic, so they are merged.
export const EntryType = Object.freeze({ DAY: 0, MONEY: 1 });

export const LIMITS = Object.freeze({
  MAX_PAYLOAD_CHARS: 1024, // anything bigger is rejected before parsing
  MAX_RATE: 1_000_000,
  MAX_AMOUNT: 10_000_000,
  MAX_ENTRIES: 5000,
  NICKNAME_MAX: 24,
});

// Domain separation: a signature made for one message kind can never validate as another.
export const DOMAIN = Object.freeze({
  AGREEMENT: 'dihari/agreement/v2',
  ENTRY: 'dihari/entry/v2',
  ACCEPT: 'dihari/accept/v2',
  RECEIPT: 'dihari/receipt/v2',
});

export const BYTES = Object.freeze({ PUBKEY: 65, SIG: 64, ID: 8, HASH: 16 });
