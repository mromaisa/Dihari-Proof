import { openWorkerLedger } from '../../app/entries.js';
import { h } from '../dom.js';
import { balancePanel, bigButton, chip, frame } from '../components.js';
import { typeLabel } from '../entry-list.js';
import { formatNumber, formatShortDate } from '../format.js';
import { t } from '../strings.js';

export async function workerEntrySavedScreen({ go, store, params }) {
  const identity = await store.getIdentity();
  if (identity?.role !== 'worker') return go('role');
  let state;
  try {
    state = await openWorkerLedger(identity, store);
  } catch {
    return go('workerHome');
  }
  const entry = state.entries.find((e) => e.seq === params.seq);
  if (!entry) return go('workerHome');
  return {
    el: frame({
      title: t.entrySaved,
      children: [
        h('div', { class: 'chips' }, chip(`#${entry.seq}`), chip(typeLabel(entry.type), 'ok'), chip(formatShortDate(entry.date)), chip(`${formatNumber(entry.amount)} ${t.rupees}`)),
        balancePanel({ summary: state.summary, owedLabel: t.owedToYou }),
      ],
      dock: bigButton({ label: t.done, onClick: () => go('workerHome') }),
    }),
  };
}
