import { DihariError, ErrorCode } from '../core/errors.js';
import { LIMITS } from '../core/constants.js';

const ARABIC_INDIC = /[\u0660-\u0669]/g; // ٠-٩
const EXT_ARABIC_INDIC = /[\u06F0-\u06F9]/g; // ۰-۹ (Urdu/Persian keyboards)

/** Accepts Latin, Arabic-Indic and Urdu digits. Digits only, no signs, decimals or separators. */
export function parseAmount(raw, max = LIMITS.MAX_RATE) {
  const text = String(raw ?? '')
    .trim()
    .replace(ARABIC_INDIC, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(EXT_ARABIC_INDIC, (d) => String(d.charCodeAt(0) - 0x06f0));
  if (!/^\d{1,9}$/.test(text)) throw new DihariError(ErrorCode.MALFORMED, 'amount');
  const n = Number(text);
  if (n < 1 || n > max) throw new DihariError(ErrorCode.MALFORMED, 'amount range');
  return n;
}
