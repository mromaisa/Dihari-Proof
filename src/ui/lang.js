// Current language, kept in one place. Screens read text through `t` (strings.js), which looks here on every access,
// so re-drawing a screen after setLang() is all it takes to switch language.
export const LANGS = Object.freeze(['ur', 'en']);
const DIR = Object.freeze({ ur: 'rtl', en: 'ltr' });

let current = 'ur'; // Urdu is the default: it is the language of the intended users
const listeners = new Set();

export const getLang = () => current;
export const getDir = () => DIR[current];
export const otherLang = () => (current === 'ur' ? 'en' : 'ur');

/** Applies the language to the page (direction matters: Urdu is right-to-left) and tells listeners. */
export function setLang(next) {
  if (!LANGS.includes(next)) return;
  current = next;
  const root = globalThis.document?.documentElement;
  if (root) {
    root.setAttribute('lang', next);
    root.setAttribute('dir', DIR[next]);
  }
  for (const fn of listeners) fn(next);
}

export function onLangChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
