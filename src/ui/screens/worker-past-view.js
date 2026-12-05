import { deletePastEmployer, openPastEmployer } from '../../app/employers.js';
import { h } from '../dom.js';
import { balancePanel, bigButton, chip, frame, messageBox, withBusy } from '../components.js';
import { calendar } from '../calendar.js';
import { ledgerTable } from '../entry-list.js';
import { formatDay } from '../format.js';
import { errorMessage, t } from '../strings.js';

/** A kept employer: the same dashboard, read only, with its own delete button (confirmed in place). */
export async function workerPastViewScreen({ go, store, params }) {
  const identity = await store.getIdentity();
  if (identity?.role !== 'worker' || !params.id) return go('workerPast');
  let found;
  try {
    found = await openPastEmployer(identity, store, params.id);
  } catch {
    return go('workerPast');
  }
  const msg = messageBox();
  const zone = h('div', { class: 'info panel' });
  const ask = () =>
    zone.replaceChildren(
      h('p', { class: 'msg error' }, t.confirmDeleteHelp),
      bigButton({ label: t.noGoBack, onClick: reset }),
      bigButton({
        label: t.yesDelete,
        variant: 'outline-danger',
        onClick: (e) =>
          withBusy(e.currentTarget, async () => {
            try {
              await deletePastEmployer(identity, store, found.id);
              await go('workerPast');
            } catch (err) {
              msg.show(errorMessage(err));
            }
          }),
      }),
    );
  function reset() {
    zone.replaceChildren(bigButton({ label: t.deleteRecord, variant: 'outline-danger', onClick: ask }));
  }
  reset();

  const { state } = found;
  const title = found.name || t.unnamedEmployer;
  if (!state) {
    return { el: frame({ title, onBack: () => go('workerPast'), children: [h('p', { class: 'msg error' }, t.recordDamagedHelp), msg.el, zone] }) };
  }
  const last = state.entries.at(-1)?.date ?? found.endedOn;
  return {
    el: frame({
      title,
      subtitle: t.periodLine(formatDay(state.agreement.date), formatDay(last)),
      onBack: () => go('workerPast'),
      wide: true,
      children: [
        h('div', { class: 'chips' }, chip(t.readOnly), chip(t.recordOk, 'ok')),
        h(
          'div',
          { class: 'dash' },
          h('div', { class: 'side' }, balancePanel({ summary: state.summary, owedLabel: t.owedToYou }), calendar(state, last, { past: true })),
          h('div', { class: 'main' }, ledgerTable(state), msg.el, zone),
        ),
      ],
    }),
  };
}
