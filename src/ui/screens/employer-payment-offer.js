import { getPendingPayment, cancelPayment } from '../../app/payments.js';
import { h } from '../dom.js';
import { bigButton, bigNumber, frame, help, messageBox, qrView, withBusy } from '../components.js';
import { errorMessage, t } from '../strings.js';

/**
 * Payment step 1 of 3: the signed offer as a code. Nothing is recorded yet. The worker scans it, checks the amount and says
 * yes; the employer then scans the worker's receipt. Also the place to show the code again or cancel a payment the worker refused.
 */
export async function employerPaymentOfferScreen({ go, store, params }) {
  const identity = await store.getIdentity();
  const { pairId } = params;
  if (identity?.role !== 'employer' || !pairId) return go('employerHome');
  let found;
  try {
    found = await getPendingPayment(identity, store, pairId);
  } catch {
    return go('employerHome');
  }
  if (!found.pending) return go('employerWorker', { pairId });
  const msg = messageBox();
  const cancel = (e) =>
    withBusy(e.currentTarget, async () => {
      try {
        await cancelPayment(identity, store, pairId);
        await go('employerWorker', { pairId });
      } catch (err) {
        msg.show(errorMessage(err));
      }
    });
  return {
    el: frame({
      step: [1, 3],
      title: t.showPayment,
      subtitle: found.record.nickname,
      onBack: () => go('employerWorker', { pairId }),
      children: [
        qrView(found.pending.text),
        bigNumber({ label: t.moneyPaid, value: found.pending.entry.amount, unit: t.rupees }),
        help(t.showPaymentHelp),
        msg.el,
        h('p', { class: 'help' }, t.cancelPaymentHelp),
        bigButton({ label: t.cancelPayment, variant: 'outline-danger', onClick: cancel }),
      ],
      dock: bigButton({ label: t.nextScanReceipt, onClick: () => go('employerScanReceipt', { pairId }) }),
    }),
  };
}
