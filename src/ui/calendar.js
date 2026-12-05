import { monthGrid, monthRange, shiftMonth } from '../app/view-model.js';
import { h } from './dom.js';
import { formatDay, formatMonth, weekdayNames } from './format.js';
import { icons } from './icons.js';
import { t } from './strings.js';

/**
 * Attendance as a wall calendar: a filled square is a day marked present, a dot is a payment, a ring is today.
 * Days before the agreement and in the future are left blank, so an empty box always means "not marked".
 */
export function calendar(state, today, { past = false } = {}) {
  // For a finished employment `today` is the last day on record, and nothing is marked as today.
  const range = monthRange(state, today);
  let ym = today.slice(0, 7);
  if (ym < range.first) ym = range.first;
  if (ym > range.last) ym = range.last;
  const root = h('section', { class: 'panel cal' });

  const navButton = (cls, label, by) =>
    h('button', { type: 'button', class: `cal-nav ${cls}`, 'aria-label': label, on: { click: () => { ym = shiftMonth(ym, by); draw(); } } }, icons.back());

  function draw() {
    const grid = monthGrid(ym, state, today);
    if (past) for (const c of grid.cells) c.today = false;
    const prev = navButton('cal-prev', t.prevMonth, -1);
    const next = navButton('cal-next', t.nextMonth, 1);
    prev.disabled = ym <= range.first;
    next.disabled = ym >= range.last;
    const label = (c) => (c.status === 'present' ? t.legendPresent : c.status === 'absent' ? t.notMarked : '');
    root.replaceChildren(
      h('div', { class: 'cal-head' }, prev, h('h2', { class: 'cal-title' }, formatMonth(ym)), next),
      h('p', { class: 'cal-count' }, t.presentInMonth(grid.presentCount)),
      h('div', { class: 'cal-week', 'aria-hidden': 'true' }, ...weekdayNames().map((d) => h('span', null, d))),
      h(
        'ul',
        { class: 'cal-grid' },
        ...Array.from({ length: grid.lead }, () => h('li', { 'aria-hidden': 'true' })),
        ...grid.cells.map((c) =>
          h('li', { class: `cell ${c.status}${c.paid ? ' paid' : ''}${c.today ? ' today' : ''}`, 'aria-label': `${formatDay(c.date)} ${label(c)}${c.paid ? `, ${t.legendPaid}` : ''}`.trim() }, String(c.day)),
        ),
      ),
      h('p', { class: 'legend' },
        h('span', null, h('i', { class: 'key present' }), t.legendPresent),
        h('span', null, h('i', { class: 'key paid' }), t.legendPaid),
        !past && h('span', null, h('i', { class: 'key today' }), t.legendToday),
      ),
    );
  }
  draw();
  return root;
}
