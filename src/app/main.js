// Router and boot. Each screen is its own module; this file only decides which one is shown.
import { createStore } from './store.js';
import { kv } from '../storage/db.js';
import { h } from '../ui/dom.js';
import { t } from '../ui/strings.js';
import { roleScreen } from '../ui/screens/role.js';
import { workerNameScreen } from '../ui/screens/worker-name.js';
import { workerShowRequestScreen } from '../ui/screens/worker-show-request.js';
import { workerScanScreen } from '../ui/screens/worker-scan.js';
import { workerConfirmScreen } from '../ui/screens/worker-confirm.js';
import { workerHomeScreen } from '../ui/screens/worker-home.js';
import { employerHomeScreen } from '../ui/screens/employer-home.js';
import { employerScanScreen } from '../ui/screens/employer-scan.js';
import { employerRateScreen } from '../ui/screens/employer-rate.js';
import { employerAgreementScreen } from '../ui/screens/employer-agreement.js';
import { employerWorkerScreen } from '../ui/screens/employer-worker.js';
import { employerAmountScreen } from '../ui/screens/employer-amount.js';
import { employerEntryScreen } from '../ui/screens/employer-entry.js';
import { workerScanEntryScreen } from '../ui/screens/worker-scan-entry.js';
import { workerEntrySavedScreen } from '../ui/screens/worker-entry-saved.js';
import { workerShowConfirmationScreen } from '../ui/screens/worker-show-confirmation.js';
import { employerScanConfirmationScreen } from '../ui/screens/employer-scan-confirmation.js';
import { employerConfirmScreen } from '../ui/screens/employer-confirm.js';
import { employerNameScreen } from '../ui/screens/employer-name.js';
import { employerPaymentOfferScreen } from '../ui/screens/employer-payment-offer.js';
import { employerScanReceiptScreen } from '../ui/screens/employer-scan-receipt.js';
import { workerPaymentConfirmScreen } from '../ui/screens/worker-payment-confirm.js';
import { workerShowReceiptScreen } from '../ui/screens/worker-show-receipt.js';
import { workerSwitchScreen } from '../ui/screens/worker-switch.js';
import { workerPastScreen } from '../ui/screens/worker-past.js';
import { workerPastViewScreen } from '../ui/screens/worker-past-view.js';
import { resetScreen } from '../ui/screens/reset.js';
import { getLang, onLangChange, setLang } from '../ui/lang.js';
import { registerOffline } from './offline.js';

const root = document.getElementById('app');
const store = createStore(kv);

const screens = {
  role: roleScreen,
  workerName: workerNameScreen,
  workerShowRequest: workerShowRequestScreen,
  workerScan: workerScanScreen,
  workerConfirm: workerConfirmScreen,
  workerShowConfirmation: workerShowConfirmationScreen,
  workerHome: workerHomeScreen,
  employerHome: employerHomeScreen,
  employerScan: employerScanScreen,
  employerRate: employerRateScreen,
  employerAgreement: employerAgreementScreen,
  employerWorker: employerWorkerScreen,
  employerScanConfirmation: employerScanConfirmationScreen,
  employerConfirm: employerConfirmScreen,
  employerAmount: employerAmountScreen,
  employerEntry: employerEntryScreen,
  workerScanEntry: workerScanEntryScreen,
  workerEntrySaved: workerEntrySavedScreen,
  employerName: employerNameScreen,
  employerPaymentOffer: employerPaymentOfferScreen,
  employerScanReceipt: employerScanReceiptScreen,
  workerPaymentConfirm: workerPaymentConfirmScreen,
  workerShowReceipt: workerShowReceiptScreen,
  workerSwitch: workerSwitchScreen,
  workerPast: workerPastScreen,
  workerPastView: workerPastViewScreen,
  reset: resetScreen,
};

let current = null;
let navId = 0;
let last = { name: 'boot', params: {} }; // what is on screen, so a language switch can redraw it

async function go(name, params = {}) {
  if (name === 'boot') return boot();
  const make = screens[name];
  if (!make) throw new Error('unknown screen');
  last = { name, params };
  const mine = ++navId;
  current?.destroy?.(); // releases the camera before anything else happens
  current = null;
  const view = await make({ go, store, params });
  if (mine !== navId || !view?.el) return view; // a newer navigation (or a redirect) won
  current = view;
  root.replaceChildren(view.el);
  window.scrollTo(0, 0);
  return view;
}

async function boot() {
  const identity = await store.getIdentity();
  if (!identity) return go('role');
  if (identity.role === 'employer') return go('employerHome');
  return go((await store.getWorkerRecord()) ? 'workerHome' : 'workerShowRequest');
}

function fatal(text) {
  root.replaceChildren(h('main', { class: 'app' }, h('div', { class: 'body' }, h('h1', { class: 'title' }, t.appName), h('p', { class: 'msg error', role: 'alert' }, text))));
}

/** Language switch: save the choice, redraw the same screen, keep anything half-typed. */
async function redraw() {
  const typed = [...root.querySelectorAll('input')].map((i) => i.value);
  document.title = t.appName;
  await go(last.name, last.params);
  root.querySelectorAll('input').forEach((input, i) => {
    if (typed[i] !== undefined) input.value = typed[i];
  });
}

async function start() {
  try {
    setLang((await store.getLanguage()) ?? getLang()); // sets lang and direction on the page
    document.title = t.appName;
    onLangChange((lang) => {
      store.saveLanguage(lang).catch(() => {}); // a failed save only means the choice is not remembered
      redraw().catch(() => fatal(t.oldBrowser));
    });
    await boot();
    registerOffline();
  } catch {
    fatal(t.oldBrowser);
  }
}

if (!globalThis.isSecureContext || !globalThis.crypto?.subtle || !globalThis.indexedDB) {
  fatal(t.oldBrowser);
} else {
  start();
}
