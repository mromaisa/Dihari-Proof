import { choice, frame, help } from '../components.js';
import { t } from '../strings.js';

export async function roleScreen({ go }) {
  return {
    el: frame({
      title: t.whoAreYou,
      subtitle: t.tagline,
      children: [
        choice({ title: t.worker, text: t.roleWorkerHelp, onClick: () => go('workerName') }),
        choice({ title: t.employer, text: t.roleEmployerHelp, onClick: () => go('employerName') }),
        help(t.privacy),
      ],
    }),
  };
}
