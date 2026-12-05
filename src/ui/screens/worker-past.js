import { listPastEmployers } from '../../app/employers.js';
import { h } from '../dom.js';
import { chip, frame, help } from '../components.js';
import { formatDay, formatNumber } from '../format.js';
import { t } from '../strings.js';

/** Employers the worker chose to keep records for, newest first. */
export async function workerPastScreen({ go, store }) {
  const identity = await store.getIdentity();
  if (identity?.role !== 'worker') return go('role');
  const list = await listPastEmployers(identity, store);
  const line = (r) => {
    const last = r.state?.entries.at(-1)?.date ?? r.endedOn;
    return h(
      'li',
      null,
      h(
        'button',
        { type: 'button', class: 'trow', on: { click: () => go('workerPastView', { id: r.id }) } },
        h('span', { class: 'cell-date' }, h('b', null, r.name ? h('bdi', null, r.name) : t.unnamedEmployer), h('small', null, r.state ? t.periodLine(formatDay(r.state.agreement.date), formatDay(last)) : t.recordDamaged)),
        h('span', { class: 'end num', dir: 'ltr' }, r.state ? r.state.summary.days : '–'),
        r.state ? h('span', { class: 'end num bal', dir: 'ltr' }, formatNumber(r.state.summary.balance)) : chip(t.recordDamaged, 'bad'),
      ),
    );
  };
  return {
    el: frame({
      title: t.pastEmployers,
      subtitle: t.pastEmployersHelp,
      onBack: () => go('boot'),
      children: [
        list.length === 0
          ? h('p', { class: 'panel info help' }, t.noPastEmployers)
          : h('section', { class: 'panel table past' }, h('div', { class: 'thead' }, h('span', null, t.employer), h('span', { class: 'end' }, t.days), h('span', { class: 'end' }, t.balance)), h('ul', null, ...list.map(line))),
        help(t.privacy),
      ],
    }),
  };
}
