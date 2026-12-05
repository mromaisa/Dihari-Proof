import { latestReceipt } from '../../app/payments.js';
import { bigButton, frame, help, qrView } from '../components.js';
import { t } from '../strings.js';

/** The worker's signed receipt, shown for the employer to scan. Also reachable from the worker's home until the next entry. */
export async function workerShowReceiptScreen({ go, store }) {
  const identity = await store.getIdentity();
  if (identity?.role !== 'worker') return go('role');
  let found;
  try {
    found = await latestReceipt(identity, store);
  } catch {
    return go('boot');
  }
  if (!found) return go('workerHome');
  return {
    el: frame({
      title: t.showReceipt,
      children: [qrView(found.receiptText), help(t.showReceiptHelp)],
      dock: bigButton({ label: t.done, onClick: () => go('workerHome') }),
    }),
  };
}
