import { todayLocal } from '../../app/clock.js';
import { switchEmployer } from '../../app/employers.js';
import { openWorkerLedger } from '../../app/entries.js';
import { h } from '../dom.js';
import { bigButton, choice, frame, help, messageBox, withBusy } from '../components.js';
import { formatNumber } from '../format.js';
import { errorMessage, t } from '../strings.js';

/**
 * Changing employer never touches the worker's name or key. The worker chooses what happens to the old records:
 * keep them (moved to "Past employers") or delete them (a second, separate confirmation first).
 */
export async function workerSwitchScreen({ go, store, params }) {
  const identity = await store.getIdentity();
  if (identity?.role !== 'worker') return go('role');
  if (!(await store.getWorkerRecord())) return go('boot');
  let owed = 0;
  try {
    owed = Math.max(0, (await openWorkerLedger(identity, store)).summary.balance);
  } catch {
    /* a damaged record can still be switched away from */
  }
  const msg = messageBox();
  const run = (keep) => (e) =>
    withBusy(e.currentTarget, async () => {
      try {
        await switchEmployer(identity, store, { keep, endedOn: todayLocal() });
        await go('boot'); // no current employer now: the worker's code for the new employer is shown
      } catch (err) {
        msg.show(errorMessage(err));
      }
    });

  if (params.confirmDelete) {
    return {
      el: frame({
        title: t.confirmDeleteTitle,
        children: [
          h('p', { class: 'msg error' }, t.confirmDeleteHelp),
          owed > 0 && h('p', { class: 'msg warn' }, t.switchOwed(formatNumber(owed))),
          msg.el,
          bigButton({ label: t.noGoBack, onClick: () => go('workerSwitch') }),
          bigButton({ label: t.yesDeleteSwitch, variant: 'outline-danger', onClick: run(false) }),
        ],
      }),
    };
  }
  return {
    el: frame({
      title: t.changeEmployer,
      onBack: () => go('workerHome'),
      children: [
        help(t.switchHelp),
        owed > 0 && h('p', { class: 'msg warn' }, t.switchOwed(formatNumber(owed))),
        msg.el,
        choice({ title: t.switchKeep, text: t.switchKeepHelp, tone: 'main', onClick: run(true) }),
        choice({ title: t.switchDelete, text: t.switchDeleteHelp, tone: 'risky', onClick: () => go('workerSwitch', { confirmDelete: true }) }),
      ],
    }),
  };
}
