import { bigButton, frame, help, messageBox, withBusy } from '../components.js';
import { errorMessage, t } from '../strings.js';

export async function resetScreen({ go, store }) {
  const msg = messageBox();
  const erase = (e) =>
    withBusy(e.currentTarget, async () => {
      try {
        await store.clearAll();
        await go('role');
      } catch (err) {
        msg.show(errorMessage(err));
      }
    });
  return {
    el: frame({
      title: t.startOverTitle,
      children: [help(t.startOverHelp), msg.el, bigButton({ label: t.keep, onClick: () => go('boot') }), bigButton({ label: t.yesErase, variant: 'danger', onClick: erase })],
    }),
  };
}
