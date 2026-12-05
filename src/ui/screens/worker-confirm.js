import { confirmAgreement } from '../../app/pairing.js';
import { h } from '../dom.js';
import { bigButton, bigNumber, frame, help, messageBox, withBusy } from '../components.js';
import { errorMessage, t } from '../strings.js';

/** The worker sees WHO the employer says they are (signed by the employer) and the wage in large numbers, and says yes or no. */
export async function workerConfirmScreen({ go, store, params }) {
  const identity = await store.getIdentity();
  const { agreement } = params;
  if (identity?.role !== 'worker' || !agreement) return go('role');
  const msg = messageBox();
  const yes = (e) =>
    withBusy(e.currentTarget, async () => {
      msg.clear();
      try {
        await confirmAgreement(identity, store, agreement.agreementText);
        await go('workerShowConfirmation');
      } catch (err) {
        msg.show(errorMessage(err));
      }
    });
  return {
    el: frame({
      step: [2, 3],
      title: t.rateAgreed,
      subtitle: t.employerLine(agreement.employerName),
      children: [
        bigNumber({ label: t.perDay, value: agreement.rate, unit: t.rupees }),
        help(t.isRateRight),
        agreement.restores && h('p', { class: 'msg ok' }, t.restoresHelp),
        msg.el,
        bigButton({ label: t.yesRight, onClick: yes }),
        bigButton({ label: t.noWrong, variant: 'secondary', onClick: () => go('workerShowRequest') }),
        help(t.wrongRateHelp),
      ],
    }),
  };
}
