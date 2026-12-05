import { EntryType } from '../core/constants.js';
import { ledgerRows } from '../app/view-model.js';
import { h } from './dom.js';
import { formatNumber, formatShortDate, formatSigned } from './format.js';
import { t } from './strings.js';

const TYPE_LABEL = { [EntryType.DAY]: () => t.typeDay, [EntryType.MONEY]: () => t.typeMoney };
export const typeLabel = (type) => TYPE_LABEL[type]?.() ?? '';

/**
 * The ledger, newest first: date and entry number, what happened, the amount, and the balance after it.
 * Every row comes from a verified entry. With `onPick` each row is a button (the employer re-shows its code).
 */
export function ledgerTable(state, { onPick } = {}) {
  const rows = ledgerRows(state).reverse();
  const body = rows.map((r) => {
    const cells = [
      h('span', { class: 'cell-date' }, h('b', null, formatShortDate(r.date)), h('small', { dir: 'ltr' }, `#${r.seq}`)),
      h('span', null, r.type === EntryType.DAY ? t.typeDay : t.paid),
      h('span', { class: `end num ${r.amount < 0 ? 'minus' : 'plus'}`, dir: 'ltr' }, formatSigned(r.amount)),
      h('span', { class: `end num bal${r.balance < 0 ? ' neg' : ''}`, dir: 'ltr' }, r.balance < 0 ? `−${formatNumber(-r.balance)}` : formatNumber(r.balance)),
    ];
    return h('li', null, onPick ? h('button', { type: 'button', class: 'trow', on: { click: () => onPick(r.entry) } }, ...cells) : h('div', { class: 'trow' }, ...cells));
  });
  return h(
    'section',
    { class: 'panel table ledger' },
    h('h2', { class: 'table-title' }, t.ledgerTitle),
    onPick && rows.length > 0 && h('p', { class: 'table-hint' }, t.tapEntryHint),
    rows.length === 0
      ? h('p', { class: 'empty' }, t.noEntriesYet)
      : h('div', null, h('div', { class: 'thead' }, h('span', null, t.colDate), h('span', null, t.colEntry), h('span', { class: 'end' }, t.colAmount), h('span', { class: 'end' }, t.balance)), h('ul', null, ...body)),
  );
}
