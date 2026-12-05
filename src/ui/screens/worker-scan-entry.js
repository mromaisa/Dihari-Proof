import { receiveEntry, reviewEntry } from '../../app/entries.js';
import { EntryType } from '../../core/constants.js';
import { frame, help } from '../components.js';
import { createScanView } from '../scan-view.js';
import { t } from '../strings.js';

export async function workerScanEntryScreen({ go, store }) {
  const identity = await store.getIdentity();
  if (identity?.role !== 'worker') return go('role');
  const scan = createScanView({
    onText: async (text) => {
      // A payment is never saved by scanning: the person must say "I received it" first.
      if ((await reviewEntry(identity, store, text)).entry.type === EntryType.MONEY) return go('workerPaymentConfirm', { text });
      const { entry } = await receiveEntry(identity, store, text);
      return go('workerEntrySaved', { seq: entry.seq });
    },
  });
  return {
    el: frame({ title: t.scanEntry, onBack: () => go('workerHome'), children: [scan.el, help(t.scanEntryHelp)] }),
    destroy: scan.destroy,
  };
}
