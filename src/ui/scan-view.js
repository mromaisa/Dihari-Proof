// Camera + status + retry. `onText` may throw (wrong QR, forged QR): the error is shown in Urdu
// and the person can try again. Destroying the view always releases the camera.
import { ErrorCode } from '../core/errors.js';
import { scanQr } from '../qr/scanner.js';
import { h } from './dom.js';
import { messageBox } from './components.js';
import { errorMessage, t } from './strings.js';

export function createScanView({ onText }) {
  const video = h('video', { class: 'cam', playsinline: true, muted: true });
  const msg = messageBox();
  const retry = h('button', { type: 'button', class: 'btn secondary', hidden: true, on: { click: () => start() } }, t.retry);
  const hint = h('p', { class: 'help', role: 'status' }, t.cameraStarting);
  let controller = null;
  let destroyed = false;

  async function start() {
    controller?.abort();
    controller = new AbortController();
    const mine = controller;
    msg.clear();
    retry.hidden = true;
    hint.hidden = false;
    hint.textContent = t.cameraStarting;
    try {
      const text = await scanQr({
        video,
        signal: mine.signal,
        timeoutMs: 60_000,
        onReader: () => { hint.textContent = t.scanning; },
      });
      if (destroyed || mine.signal.aborted) return;
      hint.hidden = true;
      await onText(text);
    } catch (err) {
      if (destroyed || err?.code === ErrorCode.SCAN_CANCELLED) return;
      hint.hidden = true;
      msg.show(errorMessage(err));
      retry.hidden = false;
    }
  }

  queueMicrotask(start);
  return {
    el: h('div', { class: 'scan' }, video, hint, msg.el, retry),
    destroy() {
      destroyed = true;
      controller?.abort();
    },
  };
}
