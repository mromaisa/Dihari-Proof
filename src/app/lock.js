// One lock around every "read ledger -> check -> write ledger" step, so two overlapping scans or taps
// can never both pass the check before either has written. In a browser this is the Web Locks API, which
// also covers two open tabs. Elsewhere (tests, very old browsers) a promise queue gives the same guarantee
// inside one page.
const NAME = 'dihari-ledger';
let tail = Promise.resolve();

function queued(fn) {
  const run = tail.then(fn, fn);
  tail = run.catch(() => {}); // a failed step must not block the queue
  return run;
}

export function withLedgerLock(fn) {
  const locks = globalThis.navigator?.locks;
  // Web Locks across tabs, plus the in-page queue so ordering is identical either way.
  return queued(() => (locks?.request ? locks.request(NAME, fn) : fn()));
}
