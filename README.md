# Dihari Proof

A tamper-evident wage record kept on the worker's phone. No internet needed after the first load, no account, no server.
Softcom '27 Hackathon, Jugaad 2.0 track.

## What it does

The employer's phone signs every day worked and every payment. The worker's phone scans each one, checks it,
and keeps it. Edit, delete, reorder or forge an entry and the check fails and the app shows a red screen instead of a balance.
Days, paid and balance are always computed from the verified entries, never stored.

## How it works (the workflow)

Pair once, three scans:

0. The employer writes their own name once (the app asks on first use; "Change my name" is on their home screen). The worker never types an employer name.
1. Worker shows a code (name + public key). Employer scans it and types the daily wage.
2. Employer's phone signs an agreement that contains the employer's name and the wage. Worker scans it, sees who the employer is and the wage in large numbers and taps yes.
3. Worker's phone signs "I accepted this agreement". Employer scans it. The employer cannot record anything until this scan succeeds.

Every day, two steps: the employer taps "Present today" and confirms; the worker taps "Scan new entry".
**Present is the employer's alone**: only the employer's key can sign a day, and the worker's phone has no way to make one
(a day signed by the worker key, or a receipt attached to a day, is refused).

**Money paid needs the worker's confirmation before it is recorded.** Three steps, so neither phone can record a payment alone:

1. Employer taps "Money paid" (or "Pay one day's wage" for exactly one day's wage), confirms, and shows the payment code.
   This is only an *offer*: it is not in the ledger, the balance or the calendar, and the employer cannot sign anything else while it waits.
2. Worker scans it, sees the amount, and taps "Yes, I received it" (or "No", which saves nothing). Yes signs a receipt for that exact payment and shows it as a code.
3. Employer scans the receipt. Only now is the payment recorded on both phones and marked on the calendar.

If the worker says no, the employer cancels the offer. If the employer cancels *after* the worker already said yes, the worker's phone
flags the clash (CONFLICT) instead of accepting the employer's next entry, and the worker still holds the employer's signed payment plus their own receipt.
A missed day scan is recovered from the employer's list; the worker's error names the exact entry number to scan next.

## Changing employer and employer history

A worker keeps one name and key and can work for several employers over time. Each employer is listed by the name **the employer
signed into the agreement**, so it cannot be mistyped or altered by the worker. "Change employer" asks what happens to the
current records: **keep** them (they move to "Past employers", read only, re-verified every time they are opened, with the
balance still owed) or **delete** them (a second confirmation first; the screen warns when money is still owed). Going back to a
kept employer restores the old records. "Start over" still erases everything.

## Keys

Each phone makes a P-256 key pair. The private key is non-extractable: it stays on the phone and can only sign.
The public key travels inside the QR codes and only verifies. QR codes are signed, not secret: anyone who photographs one can read it, nobody can forge a new one.

## Run and test

    npm run check     # builds sw.js, runs the security audit and all tests (Node 20+, zero dependencies)
    npm run serve     # http://localhost:8080  (localhost counts as secure: crypto and camera work)
    npm run dist      # builds the deploy-only folder dist/
    npm run e2e       # real-browser, two-phone test; needs: pip install playwright && playwright install chromium

## Deploy (static hosting, HTTPS)

Run `npm run dist`, then upload the **contents of `dist/`** (Netlify: Deploys tab, drag the folder onto the drop box).
`dist/` holds only what the phone needs; tests and scripts are not shipped. Netlify applies `_headers`; GitHub Pages cannot
set headers, so the same Content-Security-Policy is also in the HTML. Deploy after every change: phones update their offline
copy only when `sw.js` changes, and `npm run build` regenerates it (a test fails if it is stale). After an update that changes the
database or the message format, use "Start over" on each phone and pair again. **This version changed the format (version 2: employer name in the
agreement, receipts for payments), so records made by the previous version cannot be opened and both phones must start over.**

## Layout

    src/core/     pure logic, no DOM: crypto, strict validation, agreement + acceptance, entries, receipts, ledger
    src/app/      orchestration: pairing, entries, payments (offer / receipt handshake), employers, store, the ledger lock, router
    src/storage/  IndexedDB wrapper (private key, raw signed strings, language)
    src/qr/       QR drawing, decoding, camera scanner (native BarcodeDetector or jsQR fallback)
    src/ui/       screens (one file each), components, bilingual strings, language state
    src/vendor/   third-party code, pinned by SHA-256
    scripts/      audit.mjs (security lint), build.mjs (sw.js + dist/), serve.mjs (local server)
    test/ e2e/    node:test suites (107 tests) and the real-browser test

Rule: `core` never touches the DOM or storage; screens never do crypto or parsing. Dependencies point one way: ui -> app -> core.

## Signed messages

Everything signed is a fixed-order JSON array, prefixed by a domain tag so a signature for one message type can never validate as another.

    Pair request  [1, "W", nickname, workerPublicKey]                                       (unsigned)
    Agreement     [2, "A", pairId, workerKey, employerKey, employerName, rate, startDate, signature]   employer signs
    Acceptance    [2, "C", agreementId, signature]                                           worker signs
    Entry         [2, agreementId, seq, type, date, amount, prevHash, signature]             employer signs
    Receipt       [2, "R", entryHash, signature]                                             worker signs (payments only)

`agreementId` = SHA-256(agreement array, signature included), 16 bytes. Entry 1's `prevHash` is the agreementId, so entry 1 chains to the
agreement by the same rule every later entry chains to its predecessor, and no entry can be moved to another agreement.
Phones store the exact signed strings, never re-serialised objects; every ledger is re-verified from those strings each time it is opened.

Entry check order (deliberate): shape -> belongs to this agreement and the acceptance exists -> signature -> sequence (duplicate / fork / gap) ->
chain link -> business rules (day = agreed rate, one day per date, no backdating, money > 0, money <= balance) -> for a payment, the worker's
receipt (signed over that entry's hash, so it cannot be moved to another payment) -> save. A stored ledger holding a payment without a valid
receipt refuses to open, so deleting receipts from storage is detected like any other edit.
Signature comes before sequence so an unsigned forgery cannot make the app say "you missed entry 7".

## Atomic commit

Every read-check-write runs under one lock (Web Locks API, so two tabs are covered too; an in-page queue elsewhere).
Five overlapping scans of one entry save it once; three quick taps sign one day. Each phone's ledger is a single IndexedDB
record, so a failed write changes nothing and the head does not advance. Tests cover all three.

## Security model (what replaces "SQL injection / API hiding" in a server-less app)

| Threat | Control |
|---|---|
| Hostile QR payload | Size cap, strict JSON-array parse, per-field validation, canonical base64url, one error type; fuzz-tested |
| XSS | No innerHTML (audit-enforced), strict CSP, Trusted Types with a single named policy, nickname allow-list |
| Key theft | Non-extractable private key; no key material in code or repo |
| Forgery / edit / delete / reorder | ECDSA signatures + hash chain + sequence numbers, re-verified on every load |
| Cross-message replay | Domain-separated signatures; entries bound to the agreement hash |
| Employer double-signing | CONFLICT error: same sequence number, different signed content |
| Worker never agreed | Signed acceptance required before any entry exists |
| Employer claims a payment the worker never received | A payment enters a ledger only with the worker's signed receipt; the offer alone changes nothing |
| Worker marks themselves present | Only the employer's key can sign a day; a worker-signed day fails signature verification |
| Worker edits the employer's name | The name is inside the employer-signed agreement; any edit fails verification |
| Secrets in git | None exist; `.gitignore` blocks `.env`, keys, certs; audit scans for key patterns |
| Data exfiltration | `connect-src 'self'`; no fetch/XHR/WebSocket in app code (audit-enforced); service worker never calls the network |
| Tampered offline files | Cache is built at install from the deployed files; vendored libraries pinned by SHA-256 |
| SQL injection | Not applicable: no SQL, no server. Inputs are never interpreted as code |

## Honest limits

- The date comes from the employer's phone clock; a wrong clock is not detectable (the app does refuse a date earlier than the last entry).
- The employer can refuse to sign. This is a tamper-evident record, not legal proof, and does not solve a bad-faith employer.
- Attendance can only be recorded for today, so a forgotten day cannot be added later.
- A worker phone has one *current* employer at a time; earlier employers are kept read-only in "Past employers".
- A payment the worker confirmed but the employer never scanned exists only on the worker's phone until the employer scans the receipt (it can be shown again from the worker's home screen). The employer cannot sign anything else for that worker in the meantime.
- If a previous employer never pays, the app can prove what is owed (signed, tamper-evident, still verifiable from "Past employers") but cannot make anyone pay. Enforcement needs a third party.
- A lost phone loses the worker's copy; the employer's log can re-show entries, but re-pairing with a new key is not built.
- Wording (English and Urdu) has not been reviewed by a native reader. Real two-phone camera results are the owner's to confirm.

## Credits

| Library | Use | License | Source |
|---|---|---|---|
| qrcode-generator 2.0.4 | draws QR codes | MIT | https://github.com/kazuhikoarase/qrcode-generator |
| jsQR 1.4.0 | reads QR codes when the browser has no BarcodeDetector | Apache-2.0 | https://github.com/cozmo/jsQR |

Both are vendored in `src/vendor/` with their licenses and pinned by SHA-256 (`CHECKSUMS.json`, checked by the tests).
All other code, including crypto use, pairing, ledger, validation and UI, is written for this project.
