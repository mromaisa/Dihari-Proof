import { LIMITS } from '../../core/constants.js';
import { openEmployerPair } from '../../app/entries.js';
import { parseAmount } from '../../app/numbers.js';
import { h } from '../dom.js';
import { bigButton, frame, messageBox } from '../components.js';
import { errorMessage, t } from '../strings.js';
import { DihariError, ErrorCode } from '../../core/errors.js';

/** Money paid: type the amount, then a confirm screen. Nothing is signed here. */
export async function employerAmountScreen({ go, store, params }) {
  const identity = await store.getIdentity();
  const { pairId } = params;
  if (identity?.role !== 'employer' || !pairId) return go('employerHome');
  const msg = messageBox();
  const input = h('input', { id: 'amount', class: 'field big', type: 'text', inputmode: 'numeric', dir: 'ltr', maxlength: 9, autocomplete: 'off', 'aria-label': t.amountLabel });
  const submit = async (typed) => {
    msg.clear();
    try {
      const amount = typed ?? parseAmount(input.value, LIMITS.MAX_AMOUNT);
      // Same rule the ledger enforces when signing; checked here so the mistake is caught before the confirm screen.
      const { state } = await openEmployerPair(identity, store, pairId);
      if (amount > state.summary.balance) throw new DihariError(ErrorCode.RULE_VIOLATION, 'exceeds balance');
      go('employerConfirm', { pairId, kind: 'money', amount });
    } catch (err) {
      msg.show(errorMessage(err));
    }
  };
  // "Pay one day's wage" is offered when at least one day's wage is owed; the balance rule still applies on the next screen.
  let dayWage = null;
  try {
    const { state } = await openEmployerPair(identity, store, pairId);
    if (state.summary.balance >= state.agreement.rate) dayWage = state.agreement.rate;
  } catch {
    /* the confirm screen reports a damaged record */
  }
  return {
    el: frame({
      title: t.moneyPaid,
      onBack: () => go('employerWorker', { pairId }),
      children: [
        dayWage !== null && bigButton({ label: t.payDayWage(dayWage), onClick: () => submit(dayWage) }),
        h('label', { class: 'label', for: 'amount' }, t.amountLabel),
        input,
        msg.el,
        bigButton({ label: t.continueLabel, variant: dayWage !== null ? 'secondary' : 'primary', onClick: () => submit() }),
      ],
    }),
  };
}
