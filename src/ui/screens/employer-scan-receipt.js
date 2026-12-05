import { recordReceipt } from '../../app/payments.js';
import { frame, help } from '../components.js';
import { createScanView } from '../scan-view.js';
import { t } from '../strings.js';

/** Payment step 3 of 3: the worker's signed receipt. Only a valid receipt for exactly the waiting payment records it. */
export async function employerScanReceiptScreen({ go, store, params }) {
  const identity = await store.getIdentity();
  const { pairId } = params;
  if (identity?.role !== 'employer' || !pairId) return go('employerHome');
  const scan = createScanView({
    onText: async (text) => {
      await recordReceipt(identity, store, pairId, text);
      return go('employerWorker', { pairId });
    },
  });
  return {
    el: frame({ step: [3, 3], title: t.scanReceipt, onBack: () => go('employerPaymentOffer', { pairId }), children: [scan.el, help(t.scanReceiptHelp)] }),
    destroy: scan.destroy,
  };
}
