import jsQR from '../vendor/jsqr.mjs';

/** Decode one frame of RGBA pixels. Returns the text, or null if no QR is readable. */
export function decodeFrame({ data, width, height }) {
  const hit = jsQR(data, width, height, { inversionAttempts: 'dontInvert' });
  return hit ? hit.data : null;
}
