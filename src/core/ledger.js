// Pure, immutable ledger logic. Persisted state is ONLY the raw signed strings;
// everything else is re-derived and re-verified on load, so edits to storage are detected.
import { verifyAcceptance, verifyAgreement } from './agreement.js';
import { DOMAIN, EntryType, LIMITS } from './constants.js';
import { signedBytes, verifySignature } from './crypto.js';
import { parseEntry, signEntry } from './entry.js';
import { DihariError, ErrorCode } from './errors.js';
import { createReceipt, receiptTarget, verifyReceipt } from './receipt.js';

const fail = (code, detail) => new DihariError(code, detail);

function summarize(rate, entries) {
  let days = 0;
  let paid = 0;
  for (const e of entries) {
    if (e.type === EntryType.DAY) days += 1;
    else paid += e.amount;
  }
  const earned = days * rate;
  return { days, earned, paid, balance: earned - paid };
}

/**
 * Opens a ledger from signed strings only. `acceptanceText` is the worker's signed acceptance; a ledger
 * holding any entry without a valid acceptance is refused, so no entry exists outside a two-party agreement.
 * `receipts` are the worker's signed receipts: every payment in the ledger must have one, so a ledger holding a
 * payment the worker never confirmed refuses to open. Days need no receipt (only the employer marks attendance).
 */
export async function openLedger(agreementText, entryTexts = [], options = {}) {
  const { acceptanceText = null, receipts = [], ...agreementOptions } = options;
  const agreement = await verifyAgreement(agreementText, agreementOptions);
  const accepted = acceptanceText ? await verifyAcceptance(acceptanceText, agreement) : false;
  if (entryTexts.length > 0 && !accepted) throw fail(ErrorCode.NOT_ACCEPTED);
  let state = Object.freeze({ agreementText, acceptanceText, accepted, agreement, entries: [], summary: summarize(agreement.rate, []) });
  const byTarget = new Map();
  for (const r of receipts) byTarget.set(receiptTarget(r), r);
  for (const text of entryTexts) {
    const { hash, type } = await parseEntry(text);
    state = await acceptEntry(state, text, type === EntryType.MONEY ? (byTarget.get(hash) ?? null) : null);
  }
  return state;
}

/** The signed strings to persist: entries in order, and the worker's receipts for the payments among them. */
export const entryTextsOf = (state) => state.entries.map((e) => e.text);
export const receiptTextsOf = (state) => state.entries.filter((e) => e.receiptText).map((e) => e.receiptText);

/**
 * Every check except the receipt: shape, agreement, signature, sequence, chain, business rules.
 * The employer runs it to be sure an offer is valid before showing it; the worker runs it to show the amount
 * for approval. Returns the parsed entry.
 */
export async function checkEntry(state, text) {
  const { agreement, entries } = state;
  const e = await parseEntry(text);

  if (!state.accepted) throw fail(ErrorCode.NOT_ACCEPTED);
  if (e.agreementId !== agreement.hash) throw fail(ErrorCode.WRONG_PAIR);

  // Signature first: facts about the chain (gaps, duplicates) are only reported for authentic messages.
  const sigOk = await verifySignature(agreement.employerCryptoKey, e.sig, signedBytes(DOMAIN.ENTRY, e.fields));
  if (!sigOk) throw fail(ErrorCode.BAD_SIGNATURE);

  const expectedSeq = entries.length + 1;
  if (e.seq < expectedSeq) {
    // Validly signed, but we already hold that sequence number.
    throw entries[e.seq - 1].text === text ? fail(ErrorCode.DUPLICATE) : fail(ErrorCode.CONFLICT);
  }
  if (e.seq > expectedSeq) throw fail(ErrorCode.SEQUENCE_GAP, String(expectedSeq)); // detail = the number to scan next
  if (entries.length >= LIMITS.MAX_ENTRIES) throw fail(ErrorCode.LIMIT_REACHED);

  const prev = entries.at(-1);
  if (e.prevHash !== (prev ? prev.hash : agreement.hash)) throw fail(ErrorCode.CHAIN_BROKEN);

  if (e.date < agreement.date) throw fail(ErrorCode.RULE_VIOLATION, 'before agreement'); // a phone clock set back
  if (prev && e.date < prev.date) throw fail(ErrorCode.RULE_VIOLATION, 'date order');
  if (e.type === EntryType.DAY) {
    if (e.amount !== agreement.rate) throw fail(ErrorCode.RULE_VIOLATION, 'day amount != agreed rate');
    if (entries.some((x) => x.type === EntryType.DAY && x.date === e.date)) {
      throw fail(ErrorCode.RULE_VIOLATION, 'day already recorded');
    }
  } else {
    if (e.amount < 1) throw fail(ErrorCode.RULE_VIOLATION, 'amount');
    // Money paid can never exceed what is owed so far (days worked x rate, minus money already paid).
    // Checked here, in the one function both phones run, so a modified employer app cannot sign an overpayment
    // the worker's phone would accept, and a stored ledger containing one refuses to open.
    if (e.amount > state.summary.balance) throw fail(ErrorCode.RULE_VIOLATION, 'exceeds balance');
  }

  return e;
}

/**
 * Adds an entry to the ledger. A payment is added only with the worker's valid signed receipt for exactly that entry;
 * without it nothing is recorded, so nothing can reach the calendar or the balance unconfirmed.
 */
export async function acceptEntry(state, text, receiptText = null) {
  const e = await checkEntry(state, text);
  let stored = e;
  if (e.type === EntryType.MONEY) {
    if (!receiptText) throw fail(ErrorCode.NOT_RECEIVED);
    await verifyReceipt(receiptText, state.agreement, e.hash);
    stored = { ...e, receiptText };
  } else if (receiptText) {
    throw fail(ErrorCode.RULE_VIOLATION, 'receipt for a day'); // attendance is the employer's word alone
  }
  const next = [...state.entries, stored];
  return Object.freeze({ ...state, entries: next, summary: summarize(state.agreement.rate, next) });
}

/**
 * Employer side, step 1 of a payment: sign the next entry as an OFFER. It is checked against the same rules the
 * worker will run, but it is not added to any ledger. It becomes part of the record only when the worker's receipt comes back.
 */
export async function offerPayment(employer, state, { date, amount }) {
  if (employer.publicKeyB64 !== state.agreement.employerKey) throw fail(ErrorCode.RULE_VIOLATION, 'not the employer key');
  if (!state.accepted) throw fail(ErrorCode.NOT_ACCEPTED);
  const prev = state.entries.at(-1);
  const text = await signEntry(employer.privateKey, {
    agreementId: state.agreement.hash,
    seq: state.entries.length + 1,
    type: EntryType.MONEY,
    date,
    amount,
    prevHash: prev ? prev.hash : state.agreement.hash,
  });
  const entry = await checkEntry(state, text);
  return { text, entry };
}

/** Worker side, step 2 of a payment: the person said "I received it". Check the entry, then sign the receipt. */
export async function receiptFor(worker, state, text) {
  const entry = await checkEntry(state, text);
  if (entry.type !== EntryType.MONEY) throw fail(ErrorCode.RULE_VIOLATION, 'receipt for a day');
  return { entry, receiptText: await createReceipt(worker, state.agreement, entry) };
}

/** Employer side: sign the next DAY entry (present). Payments go through `offerPayment` and need the worker's receipt. */
export async function issueEntry(employer, state, { type, date, amount }) {
  if (employer.publicKeyB64 !== state.agreement.employerKey) throw fail(ErrorCode.RULE_VIOLATION, 'not the employer key');
  if (!state.accepted) throw fail(ErrorCode.NOT_ACCEPTED);
  const prev = state.entries.at(-1);
  const text = await signEntry(employer.privateKey, {
    agreementId: state.agreement.hash,
    seq: state.entries.length + 1,
    type,
    date,
    amount,
    prevHash: prev ? prev.hash : state.agreement.hash,
  });
  return { text, state: await acceptEntry(state, text) };
}
