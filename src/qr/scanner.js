// Camera scanning: native BarcodeDetector when present, jsQR on downscaled frames otherwise.
// Always releases the camera, whether it succeeds, fails, times out or is cancelled.
import { DihariError, ErrorCode } from '../core/errors.js';
import { decodeFrame } from './decode.js';

const FRAME_WIDTH = 480; // downscale: cheap phones decode this fast enough and it is plenty for our QR sizes
const SCAN_INTERVAL_MS = 120;

async function openCamera() {
  if (!navigator.mediaDevices?.getUserMedia) throw new DihariError(ErrorCode.UNSUPPORTED, 'camera API');
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 640 } },
    });
  } catch (err) {
    const denied = err?.name === 'NotAllowedError' || err?.name === 'SecurityError';
    throw new DihariError(denied ? ErrorCode.CAMERA_DENIED : ErrorCode.CAMERA_UNAVAILABLE);
  }
}

async function makeReader(forceFallback) {
  if (!forceFallback && 'BarcodeDetector' in globalThis) {
    try {
      const formats = await BarcodeDetector.getSupportedFormats();
      if (formats.includes('qr_code')) {
        const detector = new BarcodeDetector({ formats: ['qr_code'] });
        return { name: 'native BarcodeDetector', read: async (video) => (await detector.detect(video))[0]?.rawValue ?? null };
      }
    } catch {
      /* fall through to jsQR */
    }
  }
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const read = async (video) => {
    if (!video.videoWidth) return null;
    canvas.width = FRAME_WIDTH;
    canvas.height = Math.round((video.videoHeight / video.videoWidth) * FRAME_WIDTH);
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    return decodeFrame(ctx.getImageData(0, 0, canvas.width, canvas.height));
  };
  return { name: 'jsQR fallback', read };
}

/**
 * Resolves with the first QR text seen. `video` is a <video> element the caller placed in the page.
 * Cancel with an AbortSignal; the camera is released in every case.
 * `forceFallback` skips BarcodeDetector so the jsQR path can be tested on a phone that has the native one.
 * `onReader({ name, readyAt })` fires once the camera is playing, so callers can time decoding alone
 * (without the time a person spends tapping Allow and aiming).
 */
export async function scanQr({ video, signal, timeoutMs = 60_000, forceFallback = false, onReader }) {
  const stream = await openCamera();
  try {
    const reader = await makeReader(forceFallback);
    video.muted = true;
    video.setAttribute('playsinline', '');
    video.srcObject = stream;
    await video.play();
    onReader?.({ name: reader.name, readyAt: performance.now() });
    const deadline = performance.now() + timeoutMs;
    for (;;) {
      if (signal?.aborted) throw new DihariError(ErrorCode.SCAN_CANCELLED);
      if (performance.now() > deadline) throw new DihariError(ErrorCode.SCAN_TIMEOUT);
      const text = await reader.read(video);
      if (text) return text;
      await new Promise((r) => setTimeout(r, SCAN_INTERVAL_MS));
    }
  } finally {
    for (const track of stream.getTracks()) track.stop();
    video.srcObject = null;
  }
}
