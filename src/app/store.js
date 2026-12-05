// App-level persistence. Depends only on a { get, put, clear } interface (IndexedDB in the browser,
// a Map in tests). Nothing read back is trusted: shapes are checked here and every signed string is
// re-verified by core when a ledger is opened.
// Each phone's ledger is ONE record, and an IndexedDB put is atomic: a failed write changes nothing.
const ROLES = new Set(['worker', 'employer']);
const LANGS = new Set(['ur', 'en']);
const isStr = (v) => typeof v === 'string';
const isStrArray = (v) => Array.isArray(v) && v.every(isStr);
const isStrOrNull = (v) => v === null || isStr(v);

function validIdentity(v) {
  return (
    v && typeof v === 'object' && ROLES.has(v.role) && isStr(v.nickname) && isStr(v.publicKeyB64) &&
    v.privateKey?.type === 'private' && v.privateKey.extractable === false
  );
}

const validWorkerRecord = (v) =>
  v && typeof v === 'object' && isStr(v.agreementText) && isStr(v.acceptanceText) && isStrArray(v.entries) && (v.receipts === undefined || isStrArray(v.receipts));
const validArchived = (v) => validWorkerRecord(v) && isStr(v.endedOn);
const validPairRecord = (v) =>
  v && typeof v === 'object' && isStr(v.agreementText) && isStrOrNull(v.acceptanceText) && isStrArray(v.entries) &&
  (v.receipts === undefined || isStrArray(v.receipts)) && (v.pending === undefined || isStrOrNull(v.pending)) &&
  isStr(v.pairId) && isStr(v.nickname) && isStr(v.workerKey);

export function createStore(kv) {
  return {
    async getIdentity() {
      const v = await kv.get('identity', 'me');
      return validIdentity(v) ? v : null;
    },
    saveIdentity({ role, nickname, privateKey, publicKeyB64 }) { // an employer's nickname is their own name, signed into every agreement
      return kv.put('identity', 'me', { role, nickname, privateKey, publicKeyB64 });
    },

    /**
     * Worker: the CURRENT employer: one agreement (which carries the employer's own signed name), the worker's own signed
     * acceptance of it, the entries received under it, and the worker's signed receipts for the payments among them.
     */
    async getWorkerRecord() {
      const v = await kv.get('ledgers', 'worker');
      return validWorkerRecord(v) ? { agreementText: v.agreementText, acceptanceText: v.acceptanceText, entries: [...v.entries], receipts: [...(v.receipts ?? [])] } : null;
    },
    saveWorkerRecord({ agreementText, acceptanceText, entries, receipts = [] }) {
      return kv.put('ledgers', 'worker', { agreementText, acceptanceText, entries: [...entries], receipts: [...receipts] });
    },
    /** Leaves no current employer. One put, so it is atomic. The identity (name and key) is untouched. */
    clearWorkerRecord() {
      return kv.put('ledgers', 'worker', null);
    },

    /** Worker: records of earlier employers, kept on the worker's choice. Re-verified whenever they are opened. */
    async getWorkerArchive() {
      const v = await kv.get('ledgers', 'archive');
      if (!Array.isArray(v)) return [];
      return v.filter(validArchived).map((r) => ({
        agreementText: r.agreementText, acceptanceText: r.acceptanceText, entries: [...r.entries], receipts: [...(r.receipts ?? [])], endedOn: r.endedOn,
      }));
    },
    saveWorkerArchive(list) {
      return kv.put('ledgers', 'archive', list);
    },

    /** Employer: one record per worker. Callers hold the ledger lock around read-modify-write. */
    async getEmployerPairs() {
      const v = await kv.get('ledgers', 'pairs');
      if (!Array.isArray(v)) return [];
      return v.filter(validPairRecord).map((r) => ({
        pairId: r.pairId, nickname: r.nickname, workerKey: r.workerKey,
        agreementText: r.agreementText, acceptanceText: r.acceptanceText, entries: [...r.entries],
        receipts: [...(r.receipts ?? [])], pending: r.pending ?? null, // pending: a signed payment offer waiting for the worker's receipt
      }));
    },
    async saveEmployerPair(record) {
      const pairs = await this.getEmployerPairs();
      const i = pairs.findIndex((p) => p.pairId === record.pairId);
      if (i >= 0) pairs[i] = record;
      else pairs.push(record);
      await kv.put('ledgers', 'pairs', pairs);
    },

    /** Language is a convenience, not a secret: it survives "start over". */
    async getLanguage() {
      const v = await kv.get('settings', 'lang');
      return LANGS.has(v) ? v : null;
    },
    saveLanguage(lang) {
      if (!LANGS.has(lang)) throw new Error('bad language');
      return kv.put('settings', 'lang', lang);
    },

    clearAll: () => kv.clear(),
  };
}
