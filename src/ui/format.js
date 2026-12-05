// Dates and numbers for display. Locale is chosen from the app language; digits stay Latin in both, the way
// amounts are typed. Dates are formatted in UTC from their YYYY-MM-DD text, so no time zone can shift them.
import { getLang } from './lang.js';

const locale = () => (getLang() === 'ur' ? 'ur-PK-u-nu-latn' : 'en-GB');
const asDate = (iso) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
};
const fmt = (iso, options) => new Intl.DateTimeFormat(locale(), { timeZone: 'UTC', ...options }).format(asDate(iso));

export const formatShortDate = (iso) => fmt(iso, { weekday: 'short', day: 'numeric', month: 'short' });
export const formatLongDate = (iso) => fmt(iso, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
export const formatDay = (iso) => fmt(iso, { day: 'numeric', month: 'short', year: 'numeric' });
export const formatMonth = (ym) => fmt(`${ym}-01`, { month: 'long', year: 'numeric' });
/** Weekday names Monday..Sunday, short form. */
export const weekdayNames = () => [5, 6, 7, 8, 9, 10, 11].map((d) => fmt(`2026-01-${String(d).padStart(2, '0')}`, { weekday: 'short' }));

const numbers = () => new Intl.NumberFormat('en-PK');
export const formatNumber = (n) => numbers().format(n);
/** Signed amount for the ledger: "+900" or "−300" (a real minus sign, which does not wrap away from its number). */
export const formatSigned = (n) => `${n < 0 ? '−' : '+'}${formatNumber(Math.abs(n))}`;
