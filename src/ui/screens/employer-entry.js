import { openEmployerPair } from '../../app/entries.js';
import { bigButton, bigNumber, chip, frame, help, qrView } from '../components.js';
import { typeLabel } from '../entry-list.js';
import { formatShortDate } from '../format.js';
import { h } from '../dom.js';
import { t } from '../strings.js';

export async function employerEntryScreen({ go, store, params }) {
  const identity = await store.getIdentity();
  if (identity?.role !== 'employer' || !params.pairId) return go('employerHome');
  let pair;
  try {
    pair = await openEmployerPair(identity, store, params.pairId);
  } catch {
    return go('employerHome');
  }
  const entry = pair.state.entries.find((e) => e.seq === params.seq);
  if (!entry) return go('employerWorker', { pairId: params.pairId });
  return {
    el: frame({
      title: t.showEntry,
      subtitle: pair.record.nickname,
      children: [
        h('div', { class: 'chips' }, chip(`#${entry.seq}`), chip(typeLabel(entry.type), 'ok'), chip(formatShortDate(entry.date))),
        qrView(entry.text),
        bigNumber({ label: typeLabel(entry.type), value: entry.amount, unit: t.rupees }),
        help(t.showEntryHelp),
      ],
      dock: bigButton({ label: t.done, onClick: () => go('employerWorker', { pairId: params.pairId }) }),
    }),
  };
}
