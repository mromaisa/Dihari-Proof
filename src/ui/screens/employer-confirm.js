import { EntryType } from '../../core/constants.js';
import { todayLocal } from '../../app/clock.js';
import { issueForPair, openEmployerPair } from '../../app/entries.js';
import { startPayment } from '../../app/payments.js';
import { dateProblem } from '../../app/view-model.js';
import { bigButton, bigNumber, frame, help, messageBox, withBusy } from '../components.js';
import { formatLongDate } from '../format.js';
import { errorMessage, t } from '../strings.js';
import { h } from '../dom.js';

/**
 * The only place an entry is signed. A wrong tap on "present" or a typo in an amount is stopped here:
 * "No" records nothing. The date shown, in full with the weekday, is the date that gets signed. A date that looks wrong
 * (before the last record, or over a month after it) is flagged first, because a signed entry can never be removed.
 */
export async function employerConfirmScreen({ go, store, params }) {
  const identity = await store.getIdentity();
  const { pairId, kind, amount, from } = params;
  if (identity?.role !== 'employer' || !pairId || (kind !== 'day' && kind !== 'money')) return go('employerHome');
  let pair;
  try {
    pair = await openEmployerPair(identity, store, pairId);
  } catch {
    return go('employerHome');
  }
  const name = pair.record.nickname;
  const date = todayLocal();
  const isDay = kind === 'day';
  const problem = dateProblem(pair.state, date);
  const msg = messageBox();
  const stop = () => (from === 'employerHome' ? go('employerHome') : go('employerWorker', { pairId }));
  const yes = (e) =>
    withBusy(e.currentTarget, async () => {
      try {
        if (isDay) {
          const { entry } = await issueForPair(identity, store, pairId, { type: EntryType.DAY, date });
          await go('employerEntry', { pairId, seq: entry.seq });
        } else {
          await startPayment(identity, store, pairId, { date, amount }); // an offer only: recorded after the worker's receipt
          await go('employerPaymentOffer', { pairId });
        }
      } catch (err) {
        msg.show(errorMessage(err));
      }
    });
  const confirmButton = bigButton({ label: isDay ? t.yesMark : t.yesPay, onClick: yes });
  confirmButton.disabled = problem === 'before';
  return {
    el: frame({
      title: isDay ? t.confirmPresent(name) : t.confirmMoney(name, amount),
      children: [
        !isDay && bigNumber({ label: t.moneyPaid, value: amount, unit: t.rupees }),
        h('p', { class: 'date-line' }, formatLongDate(date)),
        problem === 'before' && h('p', { class: 'msg error', role: 'alert' }, t.clockBefore),
        problem === 'gap' && h('p', { class: 'msg warn', role: 'alert' }, t.clockGap),
        msg.el,
        help(isDay ? t.cannotUndo : t.moneyNeedsWorker),
        confirmButton,
        bigButton({ label: t.noStop, variant: 'secondary', onClick: stop }),
      ],
    }),
  };
}
