import { todayLocal } from '../../app/clock.js';
import { getAcceptanceForWorker } from '../../app/pairing.js';
import { openWorkerLedger } from '../../app/entries.js';
import { EntryType } from '../../core/constants.js';
import { h } from '../dom.js';
import { balancePanel, bigButton, chip, frame } from '../components.js';
import { calendar } from '../calendar.js';
import { ledgerTable } from '../entry-list.js';
import { formatDay } from '../format.js';
import { t } from '../strings.js';

/** Worker dashboard: what the employer owes, attendance calendar, ledger, and the employer details. */
export async function workerHomeScreen({ go, store }) {
  const identity = await store.getIdentity();
  if (identity?.role !== 'worker') return go('role');
  const current = await store.getWorkerRecord();
  if (!current) return go('workerShowRequest');
  const footer = bigButton({ label: t.startOver, variant: 'link', onClick: () => go('reset') });

  // Everything shown is re-derived and re-verified from the signed strings, so edited storage cannot display.
  let state;
  try {
    state = await openWorkerLedger(identity, store);
  } catch {
    return {
      el: frame({
        title: t.recordDamaged,
        children: [
          h('p', { class: 'msg error' }, t.recordDamagedHelp),
          bigButton({ label: t.changeEmployer, variant: 'secondary', onClick: () => go('workerSwitch') }),
        ],
        footer,
      }),
    };
  }
  // Until the first entry arrives, the employer may not have scanned the confirmation yet.
  const { hasEntries } = await getAcceptanceForWorker(identity, store);
  const pastCount = (await store.getWorkerArchive()).length;
  const employerPanel = h(
    'section',
    { class: 'panel info' },
    h('h2', null, h('bdi', null, state.agreement.employerName)),
    h('p', { class: 'help' }, `${t.dailyWageLine(state.agreement.rate)}. ${t.sinceLine(formatDay(state.agreement.date))}`),
    bigButton({ label: t.changeEmployer, variant: 'secondary', onClick: () => go('workerSwitch') }),
    pastCount > 0 && bigButton({ label: `${t.pastEmployers} (${pastCount})`, variant: 'link', onClick: () => go('workerPast') }),
  );
  return {
    el: frame({
      title: identity.nickname,
      subtitle: t.employerLine(state.agreement.employerName),
      wide: true,
      children: [
        h('div', { class: 'chips' }, chip(t.recordOk, 'ok')),
        h(
          'div',
          { class: 'dash' },
          h('div', { class: 'side' }, balancePanel({ summary: state.summary, owedLabel: t.owedToYou }), calendar(state, todayLocal())),
          h('div', { class: 'main' }, ledgerTable(state), employerPanel),
        ),
        !hasEntries && bigButton({ label: t.showMyConfirmation, variant: 'secondary', onClick: () => go('workerShowConfirmation') }),
        // The employer records a payment only after scanning this receipt, so it can be shown again until the next entry arrives.
        state.entries.at(-1)?.type === EntryType.MONEY && bigButton({ label: t.showReceiptAgain, variant: 'secondary', onClick: () => go('workerShowReceipt') }),
      ],
      footer,
      dock: bigButton({ label: t.scanEntry, onClick: () => go('workerScanEntry') }),
    }),
  };
}
