import { openLedger } from '../../core/ledger.js';
import { todayLocal } from '../../app/clock.js';
import { rosterTotals, todayStatus } from '../../app/view-model.js';
import { h } from '../dom.js';
import { bigButton, chip, frame, help, statStrip } from '../components.js';
import { formatNumber } from '../format.js';
import { t } from '../strings.js';

/** Employer dashboard: what is owed in total, who is present today, and one row per worker. */
export async function employerHomeScreen({ go, store }) {
  const identity = await store.getIdentity();
  if (identity?.role !== 'employer') return go('role');
  if (!identity.nickname) return go('employerName'); // the employer must write their own name before making any agreement
  const today = todayLocal();
  const rows = [];
  for (const record of await store.getEmployerPairs()) {
    let state = null;
    try {
      state = await openLedger(record.agreementText, record.entries, { acceptanceText: record.acceptanceText, receipts: record.receipts });
    } catch {
      /* shown as damaged below */
    }
    rows.push({ record, state, today: state ? todayStatus(state, today) : 'bad' });
  }
  const totals = rosterTotals(rows);

  const open = (record) => () => go('employerWorker', { pairId: record.pairId });
  const todayCell = (r) => {
    // A payment waiting for the worker's receipt blocks every other entry for that worker, so the row points to it.
    if (r.record.pending && r.state) return h('button', { type: 'button', class: 'btn secondary small', on: { click: open(r.record) } }, t.paymentWaitingShort);
    if (r.today === 'present') return chip(t.typeDay, 'ok');
    if (r.today === 'waiting') return chip(t.waitingShort, 'warn');
    if (r.today === 'bad') return chip(t.recordDamaged, 'bad');
    return h('button', { type: 'button', class: 'btn secondary small', on: { click: () => go('employerConfirm', { pairId: r.record.pairId, kind: 'day', from: 'employerHome' }) } }, t.markPresentShort);
  };
  const line = (r) =>
    h(
      'li',
      { class: r.today === 'bad' ? 'row-bad' : '' },
      h(
        'div',
        { class: 'trow' },
        h('button', { type: 'button', class: 'name-link', on: { click: open(r.record) } }, h('bdi', null, r.record.nickname)),
        h('span', null, todayCell(r)),
        h('span', { class: 'end num bal', dir: 'ltr' }, r.state ? formatNumber(r.state.summary.balance) : '–'),
      ),
    );

  const summary = h(
    'section',
    { class: 'panel balance' },
    h('p', { class: 'balance-label' }, t.statTotalOwed),
    h('p', { class: 'balance-figure' }, h('span', { class: 'num', dir: 'ltr' }, formatNumber(totals.owed)), h('span', { class: 'unit' }, t.rupees)),
    statStrip([
      [t.statWorkers, totals.workers],
      [t.statPresentToday, t.presentOf(totals.present, totals.active)],
    ]),
  );
  const roster =
    rows.length === 0
      ? h('p', { class: 'panel info help' }, t.noWorkers)
      : h(
          'section',
          { class: 'panel table roster' },
          h('h2', { class: 'table-title' }, t.myWorkers),
          h('div', { class: 'thead' }, h('span', null, t.worker), h('span', null, t.colToday), h('span', { class: 'end' }, t.balance)),
          h('ul', null, ...rows.map(line)),
        );
  return {
    el: frame({
      title: t.myWorkers,
      subtitle: identity.nickname,
      wide: true,
      children: [h('div', { class: 'dash' }, h('div', { class: 'side' }, summary, rows.length > 0 && help(t.showAgainHelp)), h('div', { class: 'main' }, roster))],
      footer: [bigButton({ label: t.changeMyName, variant: 'link', onClick: () => go('employerName') }), bigButton({ label: t.startOver, variant: 'link', onClick: () => go('reset') })],
      dock: bigButton({ label: t.addWorker, onClick: () => go('employerScan') }),
    }),
  };
}
