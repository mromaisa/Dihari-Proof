import test from 'node:test';
import assert from 'node:assert/strict';
import { generateIdentity } from '../src/core/crypto.js';
import { ErrorCode } from '../src/core/errors.js';
import { createStore } from '../src/app/store.js';
import { confirmAgreement, inspectAgreement, inspectRequest, issueAgreement, workerRequestText } from '../src/app/pairing.js';
import { parseAmount } from '../src/app/numbers.js';
import { todayLocal } from '../src/app/clock.js';

const memoryKv = () => {
  const m = new Map();
  return { get: async (s, k) => m.get(`${s}/${k}`), put: async (s, k, v) => void m.set(`${s}/${k}`, v), clear: async () => m.clear(), raw: m };
};
const person = async (role, nickname) => ({ role, nickname, ...(await generateIdentity()) });
const rejectsWith = (p, code) => assert.rejects(p, (e) => e.code === code);

test('full pairing: worker request -> employer agreement -> worker confirms and stores', async () => {
  const worker = await person('worker', 'Ali Raza');
  const employer = await person('employer', 'Malik');
  const wStore = createStore(memoryKv());
  const eStore = createStore(memoryKv());

  const request = workerRequestText(worker);
  const seen = await inspectRequest(eStore, request);
  assert.equal(seen.nickname, 'Ali Raza');
  assert.equal(seen.existing, null);

  const record = await issueAgreement(employer, eStore, request, { rate: 900, date: '2027-03-01' });
  assert.equal((await eStore.getEmployerPairs()).length, 1);

  const preview = await inspectAgreement(worker, record.agreementText);
  assert.equal(preview.rate, 900);
  assert.equal(await wStore.getWorkerRecord(), null, 'nothing is saved until the worker confirms');

  const { state, acceptanceText } = await confirmAgreement(worker, wStore, record.agreementText);
  assert.equal(state.agreement.rate, 900);
  const stored = await wStore.getWorkerRecord();
  assert.equal(stored.agreementText, record.agreementText);
  assert.equal(stored.acceptanceText, acceptanceText, 'the worker keeps his own signed acceptance');
  assert.equal((await eStore.getEmployerPairs())[0].acceptanceText, null, 'the employer has not scanned it yet');
});

test('a second scan of the same worker reuses the agreement and cannot change the rate', async () => {
  const worker = await person('worker', 'Ali');
  const employer = await person('employer', 'M');
  const eStore = createStore(memoryKv());
  const request = workerRequestText(worker);
  const first = await issueAgreement(employer, eStore, request, { rate: 800, date: '2027-03-01' });
  assert.equal((await inspectRequest(eStore, request)).existing.pairId, first.pairId);
  await rejectsWith(issueAgreement(employer, eStore, request, { rate: 5000, date: '2027-03-02' }), ErrorCode.RULE_VIOLATION);
});

test("worker rejects an agreement made for someone else's key", async () => {
  const worker = await person('worker', 'Ali');
  const other = await person('worker', 'Bilal');
  const employer = await person('employer', 'M');
  const store = createStore(memoryKv());
  const rec = await issueAgreement(employer, createStore(memoryKv()), workerRequestText(other), { rate: 800, date: '2027-03-01' });
  await rejectsWith(inspectAgreement(worker, rec.agreementText), ErrorCode.WRONG_WORKER);
  await rejectsWith(confirmAgreement(worker, store, rec.agreementText), ErrorCode.WRONG_WORKER);
  assert.equal(await store.getWorkerRecord(), null);
});

test('worker rejects a forged or edited agreement (rate changed after signing)', async () => {
  const worker = await person('worker', 'Ali');
  const employer = await person('employer', 'M');
  const rec = await issueAgreement(employer, createStore(memoryKv()), workerRequestText(worker), { rate: 800, date: '2027-03-01' });
  const arr = JSON.parse(rec.agreementText);
  arr[6] = 80000; // the rate
  await rejectsWith(inspectAgreement(worker, JSON.stringify(arr)), ErrorCode.BAD_SIGNATURE);
});

test('role guards and overwrite protection', async () => {
  const worker = await person('worker', 'Ali');
  const employer = await person('employer', 'M');
  const store = createStore(memoryKv());
  const rec = await issueAgreement(employer, createStore(memoryKv()), workerRequestText(worker), { rate: 800, date: '2027-03-01' });
  await rejectsWith(issueAgreement(worker, store, workerRequestText(worker), { rate: 1, date: '2027-03-01' }), ErrorCode.RULE_VIOLATION);
  await rejectsWith(inspectAgreement(employer, rec.agreementText), ErrorCode.RULE_VIOLATION);
  await confirmAgreement(worker, store, rec.agreementText);
  await rejectsWith(confirmAgreement(worker, store, rec.agreementText), ErrorCode.RULE_VIOLATION);
});

test('hostile or malformed scans only ever produce DihariError', async () => {
  const worker = await person('worker', 'Ali');
  const store = createStore(memoryKv());
  for (const junk of ['', 'null', '[]', '{"a":1}', '[2,"W","<img onerror=x>","k"]', 'x'.repeat(5000), '[2,"A"]']) {
    await assert.rejects(inspectRequest(store, junk), (e) => e.name === 'DihariError');
    await assert.rejects(inspectAgreement(worker, junk), (e) => e.name === 'DihariError');
  }
});

test('store ignores tampered shapes in storage', async () => {
  const kv = memoryKv();
  const store = createStore(kv);
  kv.raw.set('identity/me', { role: 'admin', nickname: 'x', publicKeyB64: 'y', privateKey: {} });
  assert.equal(await store.getIdentity(), null);
  kv.raw.set('ledgers/worker', { agreementText: 5, entries: 'no' });
  assert.equal(await store.getWorkerRecord(), null);
  kv.raw.set('ledgers/pairs', [{ pairId: 1 }, 'x', null]);
  assert.deepEqual(await store.getEmployerPairs(), []);
  // an extractable private key is refused even if everything else looks right
  const id = await person('worker', 'Ali');
  kv.raw.set('identity/me', { role: 'worker', nickname: 'Ali', publicKeyB64: id.publicKeyB64, privateKey: { type: 'private', extractable: true } });
  assert.equal(await store.getIdentity(), null);
  await store.saveIdentity(id);
  assert.equal((await store.getIdentity()).publicKeyB64, id.publicKeyB64);
});

test('parseAmount accepts Latin and Urdu digits, rejects everything else', () => {
  assert.equal(parseAmount('900'), 900);
  assert.equal(parseAmount(' ۹۰۰ '), 900);
  assert.equal(parseAmount('٨٠٠'), 800);
  for (const bad of ['', '0', '-5', '1.5', '1e3', '12 3', 'abc', '١٢a', '1000001', '9999999999', null, undefined]) {
    assert.throws(() => parseAmount(bad), (e) => e.code === ErrorCode.MALFORMED, String(bad));
  }
});

test('todayLocal uses local calendar parts', () => {
  assert.equal(todayLocal(new Date(2027, 2, 1, 23, 59)), '2027-03-01');
  assert.equal(todayLocal(new Date(2027, 11, 9)), '2027-12-09');
});

import { ErrorCode as EC, DihariError } from '../src/core/errors.js';
import { GENERIC, errorMessage, errorTables, knownErrorCodes, tables, t } from '../src/ui/strings.js';
import { getLang, setLang } from '../src/ui/lang.js';

test('every error code has a message in BOTH languages, and unknown errors never leak details', () => {
  for (const code of Object.values(EC)) {
    assert.ok(knownErrorCodes.includes(code), `missing English message for ${code}`);
    assert.ok(errorTables.ur[code], `missing Urdu message for ${code}`);
  }
  for (const lang of ['ur', 'en']) {
    setLang(lang);
    assert.equal(errorMessage(new Error('secret stack detail')), GENERIC[lang]);
    assert.equal(errorMessage(null), GENERIC[lang]);
    assert.notEqual(errorMessage(new DihariError(EC.BAD_SIGNATURE)), GENERIC[lang]);
  }
  setLang('ur');
});

test('English and Urdu tables have exactly the same keys, and the same kind of value for each', () => {
  assert.deepEqual(Object.keys(tables.ur).sort(), Object.keys(tables.en).sort());
  for (const key of Object.keys(tables.en)) assert.equal(typeof tables.ur[key], typeof tables.en[key], key);
  for (const [lang, table] of Object.entries(tables)) {
    for (const [key, value] of Object.entries(table)) {
      if (typeof value === 'string') assert.ok(value.trim().length > 0, `${lang}.${key} is empty`);
      else assert.ok(String(value('Ali', 5)).includes('5') || String(value(3, 3)).length > 0, `${lang}.${key}`);
    }
  }
  assert.deepEqual(Object.keys(errorTables.ur).sort(), Object.keys(errorTables.en).sort());
  assert.notEqual(tables.en.moneyPaid, tables.ur.moneyPaid);
});

test('t follows the current language and switching changes direction state', () => {
  setLang('en');
  assert.equal(getLang(), 'en');
  assert.equal(t.worker, 'Worker');
  assert.equal(t.stepOf(2, 3), 'Step 2 of 3');
  setLang('ur');
  assert.equal(t.worker, 'مزدور');
  assert.match(t.stepOf(2, 3), /2.*3/);
  setLang('xx'); // unknown languages are ignored
  assert.equal(getLang(), 'ur');
});

test('the confirm title names the worker; the date is shown separately in full', () => {
  setLang('ur');
  assert.ok(t.confirmPresent('علی').includes('علی'));
  setLang('en');
  assert.equal(t.confirmPresent('Ali'), 'Mark Ali present?');
  setLang('ur');
});

test('advance and payment are merged: one money type, one button label', () => {
  assert.equal(tables.en.typeAdvance, undefined);
  assert.equal(tables.ur.typePayment, undefined);
  assert.ok(tables.en.typeMoney && tables.ur.typeMoney);
});
