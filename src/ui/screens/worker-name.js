import { generateIdentity } from '../../core/crypto.js';
import { asNickname } from '../../core/validate.js';
import { h } from '../dom.js';
import { bigButton, frame, help, messageBox, withBusy } from '../components.js';
import { errorMessage, t } from '../strings.js';

export async function workerNameScreen({ go, store }) {
  const msg = messageBox();
  const input = h('input', { class: 'field', type: 'text', dir: 'auto', maxlength: 24, autocomplete: 'off', enterkeyhint: 'next', 'aria-label': t.yourName });
  const submit = async (e) => {
    msg.clear();
    let nickname;
    try {
      nickname = asNickname(input.value.trim().replace(/\s+/g, ' '));
    } catch {
      msg.show(t.nameBad);
      return;
    }
    await withBusy(e.currentTarget, async () => {
      try {
        const id = await generateIdentity();
        await store.saveIdentity({ role: 'worker', nickname, privateKey: id.privateKey, publicKeyB64: id.publicKeyB64 });
        await go('workerShowRequest');
      } catch (err) {
        msg.show(errorMessage(err));
      }
    });
  };
  return {
    el: frame({
      title: t.yourName,
      onBack: () => go('role'),
      children: [input, help(t.nameHint), msg.el, bigButton({ label: t.next, onClick: submit })],
    }),
  };
}
