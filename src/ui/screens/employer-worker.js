import { EntryType } from '../../core/constants.js';
import { todayLocal } from '../../app/clock.js';
import { openEmployerPair } from '../../app/entries.js';
import { getPendingPayment } from '../../app/payments.js';
import { todayStatus } from '../../app/view-model.js';
import { h } from '../dom.js';
import { balancePanel, bigButton, chip, frame } from '../components.js';
import { calendar } from '../calendar.js';
import { ledgerTable } from '../entry-list.js';
import { t } from '../strings.js';

/** One worker. Until the worker's confirmation is scanned the only actions are "scan it" and "show the agreement". */
export async function employerWorkerScreen({ go, store, params }) {
  const identity = await store.getIdentity();
  if (identity?.role !== 'employer' || !params.pairId) return go('employerHome');
  const back = () => go('employerHome');
  let pair;
  try {
    pair = await openEmployerPair(identity, store, params.pairId);
  } catch {
    return { el: frame({ title: t.recordDamaged, onBack: back, children: [h('p', { class: 'msg error' }, t.recordDamagedHelp)] }) };
  }
  const { record, state } = pair;
  const showAgreement = (variant) =>
    bigButton({ label: t.showAgreement, variant, onClick: () => go('employerAgreement', { record, reused: true, quiet: true, backTo: 'employerWorker' }) });

  if (!state.accepted) {
    return {
      el: frame({
        title: record.nickname,
        subtitle: t.dailyWageLine(state.agreement.rate),
        onBack: back,
        children: [h('p', { class: 'msg warn' }, t.waitingConfirmation), showAgreement('secondary')],
        dock: bigButton({ label: t.scanConfirmation, onClick: () => go('employerScanConfirmation', { pairId: record.pairId }) }),
      }),
    };
  }

  // A payment offer waiting for the worker's receipt: nothing else can be signed until it is recorded or cancelled.
  const { pending } = await getPendingPayment(identity, store, record.pairId);
  const show = (entry) => go('employerEntry', { pairId: record.pairId, seq: entry.seq });
  // "Today" is read when the screen opens; the confirm screen reads the clock again when it opens.
  const today = todayLocal();
  const todayEntry = state.entries.find((e) => e.type === EntryType.DAY && e.date === today);
  const marked = todayStatus(state, today) === 'present';
  return {
    el: frame({
      title: record.nickname,
      subtitle: t.dailyWageLine(state.agreement.rate),
      onBack: back,
      wide: true,
      children: [
        h('div', { class: 'chips' }, marked ? chip(t.markedPresent, 'ok') : chip(t.notMarked), pending && chip(t.paymentWaitingShort, 'warn')),
        pending && h('p', { class: 'msg warn' }, t.paymentWaiting(pending.entry.amount)),
        h(
          'div',
          { class: 'dash' },
          h('div', { class: 'side' }, balancePanel({ summary: state.summary, owedLabel: t.owedToWorker }), calendar(state, today)),
          h('div', { class: 'main' }, ledgerTable(state, { onPick: show })),
        ),
      ],
      footer: showAgreement('link'),
      dock: pending
        ? [
            bigButton({ label: t.scanReceipt, onClick: () => go('employerScanReceipt', { pairId: record.pairId }) }),
            bigButton({ label: t.showPaymentAgain, variant: 'secondary', onClick: () => go('employerPaymentOffer', { pairId: record.pairId }) }),
          ]
        : [
            marked
              ? bigButton({ label: t.showTodayCode, variant: 'secondary', onClick: () => show(todayEntry) })
              : bigButton({ label: t.presentToday, onClick: () => go('employerConfirm', { pairId: record.pairId, kind: 'day' }) }),
            bigButton({ label: t.moneyPaid, variant: marked ? 'primary' : 'secondary', onClick: () => go('employerAmount', { pairId: record.pairId }) }),
          ],
    }),
  };
}
