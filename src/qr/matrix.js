// Pure QR encoding: text in, RGBA pixel buffer out. No DOM, so it is testable in Node.
import { qrcode } from '../vendor/qrcode.mjs';

const encoder = new TextEncoder();
qrcode.stringToBytes = (s) => Array.from(encoder.encode(s)); // UTF-8 so Urdu nicknames survive

const QUIET_ZONE = 4; // modules of white border required by the QR spec
const MAX_MODULES = 105; // QR version 24: anything larger is too dense for a cheap camera

/**
 * @returns {{ data: Uint8ClampedArray, width: number, height: number, modules: number }}
 * Error correction 'L' keeps the code small; screens (unlike print) do not scratch or fade.
 */
export function qrImage(text, scale = 6) {
  const qr = qrcode(0, 'L');
  try {
    qr.addData(text, 'Byte');
    qr.make();
  } catch {
    throw new RangeError('payload too large for a QR'); // the library throws bare strings
  }
  const modules = qr.getModuleCount();
  if (modules > MAX_MODULES) throw new RangeError('payload too large for a reliable QR');
  const px = (modules + 2 * QUIET_ZONE) * scale;
  const data = new Uint8ClampedArray(px * px * 4).fill(255); // white, opaque
  for (let r = 0; r < modules; r++) {
    for (let c = 0; c < modules; c++) {
      if (!qr.isDark(r, c)) continue;
      for (let y = 0; y < scale; y++) {
        for (let x = 0; x < scale; x++) {
          const i = (((r + QUIET_ZONE) * scale + y) * px + (c + QUIET_ZONE) * scale + x) * 4;
          data[i] = data[i + 1] = data[i + 2] = 0;
        }
      }
    }
  }
  return { data, width: px, height: px, modules };
}
