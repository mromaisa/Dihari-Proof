import { generateIdentity } from '../../core/crypto.js';
import { asNickname } from '../../core/validate.js';
import { h } from '../dom.js';
import { bigButton, frame, help, messageBox, withBusy } from '../components.js';
import { errorMessage, t } from '../strings.js';

/**
 * The employer writes their own name. It is signed into every agreement they make, so the worker's phone
 * receives it from the employer (the worker never types it). First visit creates the employer's key; later visits only rename.
 */
export async function employerNameScreen({ go, store }) {
  const identity = await store.getIdentity();
  if (identity && identity.role !== 'employer') return go('role');
  const msg = messageBox();
  const input = h('input', { class: 'field', type: 'text', dir: 'auto', maxlength: 24, autocomplete: 'off', enterkeyhint: 'done', 'aria-label': t.employerNameTitle, value: identity?.nickname ?? '' });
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
        const id = identity ?? (await generateIdentity());
        await store.saveIdentity({ role: 'employer', nickname, privateKey: id.privateKey, publicKeyB64: id.publicKeyB64 });
        await go('employerHome');
      } catch (err) {
        msg.show(errorMessage(err));
      }
    });
  };
  return {
    el: frame({
      title: t.employerNameTitle,
      onBack: () => go(identity ? 'employerHome' : 'role'),
      children: [input, help(t.employerNameHint), msg.el, bigButton({ label: t.next, onClick: submit })],
    }),
  };
}
