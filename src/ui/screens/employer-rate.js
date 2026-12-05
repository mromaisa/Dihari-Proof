import { todayLocal } from '../../app/clock.js';
import { parseAmount } from '../../app/numbers.js';
import { issueAgreement } from '../../app/pairing.js';
import { h } from '../dom.js';
import { bigButton, frame, help, messageBox, withBusy } from '../components.js';
import { errorMessage, t } from '../strings.js';

export async function employerRateScreen({ go, store, params }) {
  const identity = await store.getIdentity();
  const { requestText, nickname } = params;
  if (identity?.role !== 'employer' || !requestText) return go('employerHome');
  const msg = messageBox();
  const input = h('input', { id: 'rate', class: 'field big', type: 'text', inputmode: 'numeric', dir: 'ltr', maxlength: 9, autocomplete: 'off', 'aria-label': t.dailyRate });
  const submit = (e) =>
    withBusy(e.currentTarget, async () => {
      msg.clear();
      try {
        const rate = parseAmount(input.value);
        const record = await issueAgreement(identity, store, requestText, { rate, date: todayLocal() });
        await go('employerAgreement', { record });
      } catch (err) {
        msg.show(errorMessage(err));
      }
    });
  return {
    el: frame({
      step: [1, 3],
      title: `${t.workerName}: ${nickname}`,
      onBack: () => go('employerScan'),
      children: [h('label', { class: 'label', for: 'rate' }, t.dailyRate), input, help(t.rateHelp), msg.el, bigButton({ label: t.makeAgreement, onClick: submit })],
    }),
  };
}
