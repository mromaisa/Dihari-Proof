import { recordAcceptance } from '../../app/pairing.js';
import { frame, help } from '../components.js';
import { createScanView } from '../scan-view.js';
import { t } from '../strings.js';

/** Step 3 of 3: the worker's signed acceptance. Until this succeeds no day or payment can be recorded. */
export async function employerScanConfirmationScreen({ go, store, params }) {
  const identity = await store.getIdentity();
  const { pairId } = params;
  if (identity?.role !== 'employer' || !pairId) return go('employerHome');
  const scan = createScanView({
    onText: async (text) => {
      await recordAcceptance(identity, store, pairId, text);
      return go('employerWorker', { pairId });
    },
  });
  return {
    el: frame({ step: [3, 3], title: t.scanConfirmation, onBack: () => go('employerWorker', { pairId }), children: [scan.el, help(t.scanConfirmationHelp)] }),
    destroy: scan.destroy,
  };
}
