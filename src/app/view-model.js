// Everything the dashboards show, derived from a verified ledger state. Pure functions, no DOM, so it is all testable.
// Dates are plain YYYY-MM-DD strings and are only ever compared as strings or built with UTC, so a phone's
// time zone or daylight saving can never move a day.
import { EntryType } from '../core/constants.js';

const pad = (n) => String(n).padStart(2, '0');
const utc = (iso) => {
  const [y, m, d] = iso.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
};
const DAY_MS = 86_400_000;

export const daysBetween = (fromIso, toIso) => Math.round((utc(toIso) - utc(fromIso)) / DAY_MS);

/** 'owed': employer owes the worker. 'ahead': the worker was paid more than earned so far. 'clear': nothing owed. */
export const balanceKind = (balance) => (balance > 0 ? 'owed' : balance < 0 ? 'ahead' : 'clear');

/** Oldest first, each row carrying the balance after it. Callers reverse for display. */
export function ledgerRows(state) {
  let balance = 0;
  return state.entries.map((e) => {
    const isDay = e.type === EntryType.DAY;
    balance += isDay ? e.amount : -e.amount;
    return { seq: e.seq, type: e.type, date: e.date, amount: isDay ? e.amount : -e.amount, balance, entry: e };
  });
}

export const hasDay = (state, date) => state.entries.some((e) => e.type === EntryType.DAY && e.date === date);

/** First and last month (YYYY-MM) worth showing: the agreement month up to this month or the last entry, whichever is later. */
export function monthRange(state, today) {
  const last = state.entries.at(-1)?.date ?? today;
  const end = last > today ? last : today;
  return { first: state.agreement.date.slice(0, 7), last: end.slice(0, 7) };
}

export function shiftMonth(ym, by) {
  const [y, m] = ym.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1 + by, 1));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}`;
}

/**
 * One month, Monday first. `lead` is the number of empty cells before day 1.
 * Cell status: present (a day entry exists), absent (inside the agreement and not later than today, no entry),
 * outside (before the agreement or in the future). A day with a payment is flagged `paid`.
 */
export function monthGrid(ym, state, today) {
  const [y, m] = ym.split('-').map(Number);
  const count = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const lead = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7;
  const present = new Set();
  const paid = new Set();
  for (const e of state.entries) (e.type === EntryType.DAY ? present : paid).add(e.date);
  const cells = [];
  for (let day = 1; day <= count; day++) {
    const date = `${y}-${pad(m)}-${pad(day)}`;
    const status = present.has(date) ? 'present' : date >= state.agreement.date && date <= today ? 'absent' : 'outside';
    cells.push({ date, day, status, paid: paid.has(date), today: date === today });
  }
  return { lead, cells, presentCount: cells.filter((c) => c.status === 'present').length };
}

/**
 * Is the date about to be signed believable? 'before': earlier than the agreement or the last entry (the ledger would
 * refuse it). 'gap': more than 31 days after the last entry, which usually means the phone's clock is wrong.
 * A wrongly future-dated entry cannot be undone, so this is checked on screen before signing.
 */
export function dateProblem(state, date) {
  const last = state.entries.at(-1)?.date;
  if (date < state.agreement.date || (last && date < last)) return 'before';
  if (daysBetween(last ?? state.agreement.date, date) > 31) return 'gap';
  return null;
}

/** Totals for the employer's home screen. Only workers who confirmed the agreement count as "present today". */
export function rosterTotals(rows) {
  let owed = 0;
  let present = 0;
  let active = 0;
  for (const r of rows) {
    if (!r.state) continue;
    if (r.state.accepted) active += 1;
    if (r.today === 'present') present += 1;
    if (r.state.summary.balance > 0) owed += r.state.summary.balance;
  }
  return { workers: rows.length, active, present, owed };
}

export const todayStatus = (state, today) => (!state.accepted ? 'waiting' : hasDay(state, today) ? 'present' : 'notMarked');
