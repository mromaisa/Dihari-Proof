import { getAcceptanceForWorker } from '../../app/pairing.js';
import { bigButton, frame, help, qrView } from '../components.js';
import { t } from '../strings.js';

/** Step 3 of 3: the worker's signed acceptance, shown for the employer to scan. Also reachable from the worker's home. */
export async function workerShowConfirmationScreen({ go, store }) {
  const identity = await store.getIdentity();
  if (identity?.role !== 'worker') return go('role');
  let acceptanceText;
  try {
    ({ acceptanceText } = await getAcceptanceForWorker(identity, store));
  } catch {
    return go('boot');
  }
  return {
    el: frame({
      step: [3, 3],
      title: t.showConfirmation,
      children: [qrView(acceptanceText), help(t.showConfirmationHelp)],
      dock: bigButton({ label: t.done, onClick: () => go('workerHome') }),
    }),
  };
}
