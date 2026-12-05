import { inspectAgreement } from '../../app/pairing.js';
import { frame, help } from '../components.js';
import { createScanView } from '../scan-view.js';
import { t } from '../strings.js';

export async function workerScanScreen({ go, store }) {
  const identity = await store.getIdentity();
  if (identity?.role !== 'worker') return go('role');
  const scan = createScanView({ onText: async (text) => go('workerConfirm', { agreement: await inspectAgreement(identity, text, store) }) });
  return {
    el: frame({ step: [2, 3], title: t.scanAnswer, onBack: () => go('workerShowRequest'), children: [scan.el, help(t.scanAnswerHelp)] }),
    destroy: scan.destroy,
  };
}
