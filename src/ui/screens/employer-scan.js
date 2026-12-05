import { inspectRequest } from '../../app/pairing.js';
import { frame, help } from '../components.js';
import { createScanView } from '../scan-view.js';
import { t } from '../strings.js';

export async function employerScanScreen({ go, store }) {
  const identity = await store.getIdentity();
  if (identity?.role !== 'employer') return go('role');
  const scan = createScanView({
    onText: async (text) => {
      const seen = await inspectRequest(store, text);
      if (seen.existing) return go('employerAgreement', { record: seen.existing, reused: true });
      return go('employerRate', { requestText: text, nickname: seen.nickname });
    },
  });
  return {
    el: frame({ step: [1, 3], title: t.scanWorker, onBack: () => go('employerHome'), children: [scan.el, help(t.scanWorkerHelp)] }),
    destroy: scan.destroy,
  };
}
