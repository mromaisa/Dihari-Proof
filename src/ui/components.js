import { balanceKind } from '../app/view-model.js';
import { drawQr } from '../qr/draw.js';
import { h } from './dom.js';
import { formatNumber } from './format.js';
import { icons } from './icons.js';
import { otherLang, setLang } from './lang.js';
import { t } from './strings.js';

/** Language button, at the top of every screen. Re-drawing is done by the router when the language changes. */
function languageButton() {
  return h('button', { type: 'button', class: 'lang', lang: otherLang(), on: { click: () => setLang(otherLang()) } }, t.switchLang);
}

/** The pairing flow is a real sequence, so it gets a step bar. */
function stepBar([n, total]) {
  return h(
    'div',
    { class: 'step', role: 'status' },
    h('p', { class: 'step-text' }, t.stepOf(n, total)),
    h('div', { class: 'step-bar', 'aria-hidden': 'true' }, ...Array.from({ length: total }, (_, i) => h('span', { class: i < n ? 'on' : '' }))),
  );
}

/**
 * Page frame: top bar (back or app name, language), optional step bar, heading, content, and an optional dock of
 * actions that stays at the bottom of the screen. The dock takes up its own space, so it never covers content.
 */
export function frame({ title, subtitle, step, onBack, children = [], dock, footer, wide = false }) {
  return h(
    'main',
    { class: `app${wide ? ' wide' : ''}` },
    h(
      'div',
      { class: 'bar' },
      onBack ? h('button', { type: 'button', class: 'back', on: { click: onBack } }, icons.back(), h('span', null, t.back)) : h('span', { class: 'wordmark' }, t.appName),
      languageButton(),
    ),
    h(
      'div',
      { class: 'body' },
      step && stepBar(step),
      title && h('header', { class: 'head' }, h('h1', { class: 'title' }, title), subtitle && h('p', { class: 'subtitle' }, subtitle)),
      ...children,
      footer && h('footer', { class: 'foot' }, footer),
    ),
    dock && h('div', { class: 'dock' }, ...[dock].flat()),
  );
}

export function bigButton({ label, onClick, variant = 'primary' }) {
  return h('button', { type: 'button', class: `btn ${variant}`, on: { click: onClick } }, h('span', null, label));
}

/** A large labelled option: a bold title and one line of explanation. */
export function choice({ title, text, onClick, tone = '' }) {
  return h('button', { type: 'button', class: `choice ${tone}`.trim(), on: { click: onClick } }, h('b', null, title), h('span', null, text));
}

export const help = (text) => h('p', { class: 'help' }, text);

export const chip = (text, kind = '') => h('span', { class: `chip ${kind}`.trim() }, text);

/** Error and status line. role=alert so screen readers announce it. */
export function messageBox() {
  const el = h('p', { class: 'msg', role: 'alert', hidden: true });
  return {
    el,
    show(text, kind = 'error') {
      el.textContent = text;
      el.className = `msg ${kind}`;
      el.hidden = false;
    },
    clear() {
      el.textContent = '';
      el.hidden = true;
    },
  };
}

/** One large figure with its label (confirm screens). */
export function bigNumber({ label, value, unit }) {
  return h(
    'div',
    { class: 'figure' },
    h('span', { class: 'figure-label' }, label),
    h('span', { class: 'num number-value', dir: 'ltr' }, String(value)),
    unit && h('span', { class: 'unit' }, unit),
  );
}

export function statStrip(items) {
  return h(
    'dl',
    { class: `strip${items.length === 2 ? ' two' : ''}` },
    ...items.map(([label, value, unit]) =>
      h('div', { class: 'stat' }, h('dt', null, label), h('dd', null, h('span', { class: 'num', dir: 'ltr' }, String(value)), unit && h('small', null, unit))),
    ),
  );
}

/**
 * The main figure of a ledger: what is owed, with days, earned and paid underneath.
 * If the worker was paid more than earned so far, the figure says so instead of showing a negative number.
 */
export function balancePanel({ summary, owedLabel }) {
  const kind = balanceKind(summary.balance);
  const label = kind === 'ahead' ? t.paidAhead : kind === 'clear' ? t.allSettled : owedLabel;
  return h(
    'section',
    { class: `panel balance ${kind}` },
    h('p', { class: 'balance-label' }, label),
    h('p', { class: 'balance-figure' }, h('span', { class: 'num', dir: 'ltr' }, formatNumber(Math.abs(summary.balance))), h('span', { class: 'unit' }, t.rupees)),
    statStrip([
      [t.daysPresent, summary.days],
      [t.earned, formatNumber(summary.earned)],
      [t.paid, formatNumber(summary.paid)],
    ]),
  );
}

export function qrView(text) {
  const canvas = h('canvas', { class: 'qr', role: 'img', 'aria-label': 'QR' });
  drawQr(canvas, text, 6);
  return h('div', { class: 'qr-box' }, canvas);
}

/** Runs an async action with the button disabled, so a double tap can't fire it twice. */
export async function withBusy(button, fn) {
  button.disabled = true;
  try {
    return await fn();
  } finally {
    button.disabled = false;
  }
}
