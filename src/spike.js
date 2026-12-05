// Block 0: prove each risky browser feature works on the target phone before building on it.
import { generateIdentity, sign, signedBytes, verifySignature } from './core/crypto.js';
import { DOMAIN } from './core/constants.js';
import { getKV, putKV, requestPersistence } from './storage/db.js';
import { drawQr } from './qr/draw.js';
import { decodeFrame } from './qr/decode.js';
import { scanQr } from './qr/scanner.js';

const out = document.getElementById('out');

function row(name, status, detail) {
  const li = document.createElement('li');
  li.className = status.toLowerCase();
  li.textContent = `${status}: ${name}${detail ? ` (${detail})` : ''}`; // textContent only
  out.append(li);
}

async function check(name, fn) {
  try {
    const result = await fn();
    if (result?.warn) row(name, 'WARN', result.warn);
    else row(name, 'PASS', result);
  } catch (err) {
    row(name, 'FAIL', err?.message ?? String(err));
  }
}

await check('HTTPS / secure context', () => {
  if (!isSecureContext) throw new Error('not a secure context: camera and crypto will fail');
});

await check('ECDSA P-256 sign + verify, tamper rejected', async () => {
  const id = await generateIdentity();
  const msg = signedBytes(DOMAIN.ENTRY, [1, 'x', 1, 0, '2027-03-01', 800, 'y']);
  const t0 = performance.now();
  const sig = await sign(id.privateKey, msg);
  const okGood = await verifySignature(id.publicKey, sig, msg);
  const okBad = await verifySignature(id.publicKey, sig, signedBytes(DOMAIN.ENTRY, [1, 'x', 1, 0, '2027-03-01', 900, 'y']));
  if (!okGood || okBad) throw new Error('signature logic wrong');
  return `${Math.round(performance.now() - t0)} ms`;
});

await check('private key is non-extractable', async () => {
  const { privateKey } = await generateIdentity();
  try {
    await crypto.subtle.exportKey('pkcs8', privateKey);
  } catch {
    return 'export refused, as intended';
  }
  throw new Error('private key was exportable');
});

await check('IndexedDB stores a CryptoKey and it still signs after reload', async () => {
  const id = await generateIdentity();
  await putKV('identity', 'spike', { privateKey: id.privateKey, publicKeyB64: id.publicKeyB64 });
  const back = await getKV('identity', 'spike');
  const msg = signedBytes(DOMAIN.ENTRY, ['spike']);
  const sig = await sign(back.privateKey, msg);
  if (!(await verifySignature(id.publicKey, sig, msg))) throw new Error('restored key does not match');
});

await check('persistent storage', async () => ((await requestPersistence()) ? 'granted' : { warn: 'not granted: data may be evicted when storage is low' }));

await check('native BarcodeDetector (optional; jsQR fallback is built in)', async () => {
  if (!('BarcodeDetector' in globalThis)) return { warn: 'absent: the jsQR fallback will be used' };
  const formats = await BarcodeDetector.getSupportedFormats();
  return formats.includes('qr_code') ? 'qr_code supported' : { warn: 'no qr_code: the jsQR fallback will be used' };
});

await check('QR draw -> decode round trip on this device', () => {
  const canvas = document.getElementById('qr');
  const payload = JSON.stringify([1, 'A', 'x'.repeat(11), 'y'.repeat(87), 'z'.repeat(87), 800, '2027-03-01', 's'.repeat(86)]);
  const modules = drawQr(canvas, payload, 4);
  const ctx = canvas.getContext('2d');
  const decoded = decodeFrame(ctx.getImageData(0, 0, canvas.width, canvas.height));
  if (decoded !== payload) throw new Error('decoded text differs');
  return `${modules}x${modules} modules, ${payload.length} chars`;
});

await check('camera API present', () => {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('getUserMedia missing');
});

await check('service worker support', () => {
  if (!('serviceWorker' in navigator)) throw new Error('missing: offline mode impossible');
});

await check('device info (record in brief)', () => `mem ${navigator.deviceMemory ?? '?'} GB, cores ${navigator.hardwareConcurrency ?? '?'}, ${navigator.userAgent}`);

// Live scan: point this phone at the QR drawn above (shown on a second screen) or any QR code.
const video = document.getElementById('video');
const scanBtn = document.getElementById('scan');
scanBtn.addEventListener('click', async () => {
  scanBtn.disabled = true;
  try {
    const t0 = performance.now();
    let reader = null;
    const text = await scanQr({
      video,
      timeoutMs: 30_000,
      forceFallback: document.getElementById('force').checked,
      onReader: (r) => { reader = r; },
    });
    const total = Math.round(performance.now() - t0);
    const decode = reader ? Math.round(performance.now() - reader.readyAt) : '?';
    row(`live camera scan via ${reader?.name ?? '?'}`, 'PASS', `${text.length} chars; ${decode} ms from camera ready, ${total} ms in total`);
  } catch (err) {
    row('live camera scan', 'FAIL', err?.code ?? err?.message ?? String(err));
  } finally {
    scanBtn.disabled = false;
  }
});
