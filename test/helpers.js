// Shared test helpers for the core ledger tests.
import { generateIdentity } from '../src/core/crypto.js';
import { EntryType } from '../src/core/constants.js';
import { acceptEntry, issueEntry, offerPayment, receiptFor } from '../src/core/ledger.js';

/** An employer identity with the name they write for themselves (signed into every agreement). */
export const namedEmployer = async (nickname = 'Malik Tiles') => ({ ...(await generateIdentity()), nickname });

/**
 * Record a payment the way the real flow does: the employer signs an offer, the worker signs a receipt for exactly
 * that offer, and only then is it added. Returns the same shape as issueEntry, plus the receipt.
 */
export async function pay(employer, worker, state, { date, amount }) {
  const { text } = await offerPayment(employer, state, { date, amount });
  const { receiptText } = await receiptFor(worker, state, text);
  return { text, receiptText, state: await acceptEntry(state, text, receiptText) };
}

/** Days go through issueEntry; payments through pay(). `ctx` holds { employer, worker }. */
export function issue(ctx, state, item) {
  return item.type === EntryType.MONEY ? pay(ctx.employer, ctx.worker, state, item) : issueEntry(ctx.employer, state, item);
}

// ---- app-level (two phones, two stores) -------------------------------------------------------------------------------
import { startPayment, confirmReceived, recordReceipt } from '../src/app/payments.js';

/** One complete payment across both phones: employer offers, worker confirms, employer records the receipt. */
export async function payBothPhones({ employer, worker, eStore, wStore, pairId }, { date, amount }) {
  const { text } = await startPayment(employer, eStore, pairId, { date, amount });
  const { receiptText } = await confirmReceived(worker, wStore, text);
  const { entry } = await recordReceipt(employer, eStore, pairId, receiptText);
  return { offerText: text, receiptText, entry };
}
