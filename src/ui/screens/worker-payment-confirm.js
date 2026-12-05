import { reviewEntry } from '../../app/entries.js';
import { confirmReceived } from '../../app/payments.js';
import { h } from '../dom.js';
import { bigButton, bigNumber, frame, help, messageBox, withBusy } from '../components.js';
import { formatLongDate } from '../format.js';
import { errorMessage, t } from '../strings.js';

/**
 * The worker's yes/no on a payment the employer says they made. The payment is NOT saved by scanning:
 * only "Yes, I received it" signs the receipt and saves it. "No" leaves everything exactly as it was.
 */
export async function workerPaymentConfirmScreen({ go, store, params }) {
  const identity = await store.getIdentity();
  if (identity?.role !== 'worker' || !params.text) return go('workerHome');
  let entry;
  let employerName;
  try {
    const reviewed = await reviewEntry(identity, store, params.text); // every check except the receipt, nothing saved
    entry = reviewed.entry;
    employerName = reviewed.state.agreement.employerName;
  } catch (err) {
    return { el: frame({ title: t.didYouReceive, onBack: () => go('workerHome'), children: [h('p', { class: 'msg error', role: 'alert' }, errorMessage(err))] }) };
  }
  const msg = messageBox();
  const yes = (e) =>
    withBusy(e.currentTarget, async () => {
      msg.clear();
      try {
        await confirmReceived(identity, store, params.text);
        await go('workerShowReceipt');
      } catch (err) {
        msg.show(errorMessage(err));
      }
    });
  return {
    el: frame({
      title: t.didYouReceive,
      subtitle: t.receivedFrom(employerName),
      children: [
        bigNumber({ label: t.moneyPaid, value: entry.amount, unit: t.rupees }),
        h('p', { class: 'date-line' }, formatLongDate(entry.date)),
        help(t.receivedHelp),
        msg.el,
        bigButton({ label: t.yesReceived, onClick: yes }),
        bigButton({ label: t.noNotReceived, variant: 'secondary', onClick: () => go('workerHome') }),
        help(t.notReceivedHelp),
      ],
    }),
  };
}
