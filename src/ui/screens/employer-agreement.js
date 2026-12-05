import { bigButton, frame, help, qrView } from '../components.js';
import { t } from '../strings.js';

/** Step 2 of 3 while the worker's confirmation is still missing; a plain "show again" screen afterwards. */
export async function employerAgreementScreen({ go, store, params }) {
  const identity = await store.getIdentity();
  const { record, reused, quiet, backTo } = params;
  if (identity?.role !== 'employer' || !record) return go('employerHome');
  const pending = !record.acceptanceText;
  const leave = () => (backTo ? go(backTo, { pairId: record.pairId }) : go('employerHome'));
  return {
    el: frame({
      step: pending ? [2, 3] : undefined,
      title: t.showWorker,
      children: [reused && !quiet && help(t.alreadyPaired), qrView(record.agreementText), help(`${record.nickname}: ${t.showWorkerHelp}`)],
      dock: pending
        ? bigButton({ label: t.nextScanConfirmation, onClick: () => go('employerScanConfirmation', { pairId: record.pairId }) })
        : bigButton({ label: t.done, onClick: leave }),
    }),
  };
}
