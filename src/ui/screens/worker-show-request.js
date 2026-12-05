import { workerRequestText } from '../../app/pairing.js';
import { bigButton, frame, help, qrView } from '../components.js';
import { t } from '../strings.js';

export async function workerShowRequestScreen({ go, store }) {
  const identity = await store.getIdentity();
  if (identity?.role !== 'worker') return go('role');
  const hasPast = (await store.getWorkerArchive()).length > 0;
  return {
    el: frame({
      step: [1, 3],
      title: t.showEmployer,
      subtitle: identity.nickname,
      children: [qrView(workerRequestText(identity)), help(t.showEmployerHelp)],
      footer: [help(t.privacy), hasPast && bigButton({ label: t.pastEmployers, variant: 'link', onClick: () => go('workerPast') })],
      dock: bigButton({ label: t.scanAnswer, onClick: () => go('workerScan') }),
    }),
  };
}
