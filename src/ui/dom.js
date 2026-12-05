// The only place elements are built. Text always goes through text nodes, never HTML parsing,
// and inline event-handler attributes can't be created, so no string can become markup or script.
const SVG_NS = 'http://www.w3.org/2000/svg';
const SAFE_ATTR = /^(class|id|type|dir|lang|role|inputmode|autocomplete|maxlength|placeholder|value|disabled|for|hidden|tabindex|playsinline|muted|autofocus|enterkeyhint|aria-[a-z]+|data-[a-z-]+)$/;

function apply(el, props) {
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === false || v == null) continue;
    if (k === 'on') {
      for (const [evt, fn] of Object.entries(v)) el.addEventListener(evt, fn);
    } else if (SAFE_ATTR.test(k)) {
      el.setAttribute(k, v === true ? '' : String(v));
    } else {
      throw new Error(`attribute not allowed: ${k}`);
    }
  }
}

function append(el, children) {
  for (const c of children.flat()) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}

export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  apply(el, props);
  append(el, children);
  return el;
}

/** SVG icon from fixed path data written in this repo (never from user input). */
export function svg(paths) {
  const el = document.createElementNS(SVG_NS, 'svg');
  el.setAttribute('viewBox', '0 0 24 24');
  el.setAttribute('aria-hidden', 'true');
  el.setAttribute('class', 'icon');
  for (const d of paths) {
    const p = document.createElementNS(SVG_NS, 'path');
    p.setAttribute('d', d);
    el.append(p);
  }
  return el;
}
