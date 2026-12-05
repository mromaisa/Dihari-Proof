import { qrImage } from './matrix.js';

/** Draw a QR onto a canvas. Always black on white, never themed: contrast is what cameras need. */
export function drawQr(canvas, text, scale = 6) {
  const { data, width, height, modules } = qrImage(text, scale);
  canvas.width = width;
  canvas.height = height;
  canvas.getContext('2d').putImageData(new ImageData(data, width, height), 0, 0);
  return modules;
}
