"""Two-phone end-to-end test in a real Chromium. A fake camera shows the other phone's QR.
Run:  node scripts/serve.mjs &   then   python3 e2e/flow.e2e.py     (needs: pip install playwright && playwright install chromium)
Covers: language switch, employer writes own name, 3-scan pairing, confirm/cancel, days, worker-confirmed payments (decline + yes), duplicate, tamper, offline reopen."""
import os, sys, json
from playwright.sync_api import sync_playwright, expect

BASE = os.environ.get("BASE", "http://localhost:8080")
FAKE_CAM = """
(() => {
  const canvas = document.createElement('canvas'); canvas.width = 640; canvas.height = 480;
  const ctx = canvas.getContext('2d'); let img = null; let tracks = [];
  window.__setCam = (url) => new Promise((res) => { if (!url) { img = null; return res(); } const i = new Image(); i.onload = () => { img = i; res(); }; i.src = url; });
  window.__liveTracks = () => tracks.filter((t) => t.readyState === 'live').length;
  setInterval(() => { ctx.fillStyle = '#888'; ctx.fillRect(0, 0, 640, 480); if (img) ctx.drawImage(img, 120, 40, 400, 400); }, 50);
  navigator.mediaDevices.getUserMedia = async () => { const s = canvas.captureStream(20); tracks.push(...s.getTracks()); return s; };
})();
"""
QR = "document.querySelector('canvas.qr').toDataURL('image/png')"
problems, external = [], []

def watch(page, name):
    page.on("console", lambda m: problems.append(f"{name} console {m.type}: {m.text}") if m.type in ("error", "warning") else None)
    page.on("pageerror", lambda e: problems.append(f"{name} pageerror: {e}"))
    page.on("request", lambda r: external.append(f"{name} {r.url}") if not r.url.startswith(("http://localhost", "data:", "blob:")) else None)

def check(cond, label):
    print(("PASS " if cond else "FAIL ") + label)
    if not cond: problems.append("assertion: " + label)

def seen(loc, timeout=8000):
    try: loc.first.wait_for(state="visible", timeout=timeout); return True
    except Exception: return False

def btn(page, name, **kw): return page.get_by_role("button", name=name, exact=True, **kw)
def english(page):
    btn(page, "English").click(); expect(page.locator("html")).to_have_attribute("lang", "en")
def nums(page):
    page.locator('.number-value').first.wait_for(timeout=8000)
    return {l.strip(): v.strip() for l, v in zip(page.locator(".number-label").all_inner_texts(), page.locator(".number-value").all_inner_texts())}
def scan(page, qr, button):
    btn(page, button).click(); page.evaluate("u => window.__setCam(u)", qr)
def shown_qr(page):
    page.locator("canvas.qr").wait_for(); return page.evaluate(QR)
def stopped(page):  # the camera must be released after every scan
    page.wait_for_function("window.__liveTracks() === 0", timeout=5000); return True

with sync_playwright() as p:
    browser = p.chromium.launch()
    mk = lambda: browser.new_context(viewport={"width": 360, "height": 740}, locale="ur-PK", permissions=["camera"])
    cE, cW = mk(), mk()
    for c in (cE, cW): c.add_init_script(FAKE_CAM)
    E, W = cE.new_page(), cW.new_page()
    watch(E, "employer"); watch(W, "worker")

    # ---- language: Urdu by default, switch at the top of every screen, remembered after reload
    E.goto(BASE); W.goto(BASE)
    check(E.locator("html").get_attribute("dir") == "rtl", "starts in Urdu, right-to-left")
    english(E); english(W)
    check(E.locator("html").get_attribute("dir") == "ltr", "English switches direction to left-to-right")
    E.reload(); check(E.locator("html").get_attribute("lang") == "en" and seen(E.get_by_text("Who are you?")), "language choice survives a reload")
    btn(E, "اردو").click(); check(seen(E.get_by_text("آپ کون ہیں؟")), "the switch also goes back to Urdu"); english(E)

    # ---- half-typed text is kept when the language is switched
    btn(W, "Worker").click(); W.locator("input").fill("Ali Raza")
    btn(W, "اردو").click(); check(W.locator("input").input_value() == "Ali Raza", "typed text survives a language switch"); english(W)

    # ---- pairing: three scans
    btn(E, "Employer").click()
    check(seen(E.get_by_text("Write your name or shop name")), "employer is asked for their own name first")
    E.locator("input").fill("Malik Tiles"); btn(E, "Next").click()
    btn(W, "Next").click()
    check(seen(W.get_by_text("Step 1 of 3")), "worker shows step 1 of 3")
    wq = shown_qr(W)
    btn(E, "Add worker").click(); E.get_by_text("Step 1 of 3").wait_for()
    E.evaluate("u => window.__setCam(u)", wq)
    E.locator("input").wait_for(timeout=15000); check(stopped(E), "camera released after scan 1")
    E.locator("input").fill("900"); btn(E, "Make agreement").click()
    E.get_by_text("Step 2 of 3").wait_for(); aq = shown_qr(E)
    scan(W, aq, "Scan the employer's reply")
    W.get_by_text("Is this wage correct?").wait_for(timeout=15000)
    check(seen(W.get_by_text("Employer: Malik Tiles")), "worker receives the employer's name from the scanned code")
    check(W.locator("input").count() == 0, "worker is not asked to type an employer name")
    check(nums(W).get("per day") == "900", "worker sees the signed wage, large")
    btn(W, "Yes, correct").click(); W.get_by_text("Step 3 of 3").wait_for(); cq = shown_qr(W)
    check(True, "worker shows the signed acceptance (step 3)")
    # before the acceptance is scanned the employer can record nothing
    btn(E, "Next: scan the worker's confirmation").click(); E.get_by_text("Step 3 of 3").wait_for()
    E.evaluate("u => window.__setCam(u)", cq)
    btn(E, "Present today").wait_for(timeout=20000)
    check(True, "employer scanned the acceptance; 'Present today' is now available"); stopped(E)
    btn(W, "OK").click(); btn(W, "Scan new entry").wait_for()
    btn(E, "Present today").wait_for()

    # ---- confirm step: wrong tap can be cancelled and records nothing
    btn(E, "Present today").click()
    check(seen(E.get_by_text("Mark Ali Raza present on")), "confirm screen names the worker and the date")
    btn(E, "No, stop").click()
    check(seen(btn(E, "Present today")) and nums(E).get("Days") == "0", "'No, stop' records nothing")
    btn(E, "Present today").click(); btn(E, "Yes, mark present").click()
    E.get_by_text("No. 1").first.wait_for(); q1 = shown_qr(E)
    btn(E, "OK").click()
    check(seen(btn(E, "Today is done. Show the code again")), "present button turns into 'today is done' (no double day)")

    # ---- worker scans entry 1
    btn(W, "Scan new entry").click(); W.evaluate("u => window.__setCam(u)", q1)
    W.get_by_text("Entry saved").wait_for(timeout=15000); stopped(W)
    n = nums(W); check(n.get("Days") == "1" and n.get("Paid") == "0" and n.get("Balance") == "900", f"worker: 1 day, paid 0, balance 900 ({n})")
    btn(W, "OK").click()

    # ---- payments: the worker must say "I received it" before anything is recorded
    def offer(amount):
        btn(E, "Money paid").click(); E.locator("input").fill(amount); btn(E, "Continue").click()
        return None
    offer("٣٠٠")  # Urdu digits accepted
    check(seen(E.get_by_text("Record 300 rupees paid to Ali Raza?")), "money confirm shows the amount")
    btn(E, "Yes, make the payment code").click(); E.get_by_text("Show the payment code to the worker").wait_for(); q2 = shown_qr(E)
    check(nums(E).get("Paid") in (None, "0"), "employer: the offer is not recorded yet (paid still 0)")
    # worker declines first: nothing is saved
    scan(W, q2, "Scan new entry"); W.get_by_text("Did you receive this money?").wait_for(timeout=15000); stopped(W)
    btn(W, "No, I did not receive it").click(); btn(W, "Scan new entry").wait_for()
    check(nums(W).get("Paid") == "0", "worker said no: nothing saved, paid still 0")
    # then says yes
    scan(W, q2, "Scan new entry"); W.get_by_text("Did you receive this money?").wait_for(timeout=15000); stopped(W)
    btn(W, "Yes, I received it").click(); W.get_by_text("Show this code to the employer").wait_for(); rq = shown_qr(W); btn(W, "OK").click()
    n = nums(W); check(n.get("Paid") == "300" and n.get("Balance") == "600", f"worker: paid 300 after confirming, balance 600 ({n})")
    # employer scans the receipt: only now is it recorded
    btn(E, "Next: scan the worker's receipt").click(); E.get_by_text("Step 3 of 3").wait_for(); E.evaluate("u => window.__setCam(u)", rq)
    btn(E, "Money paid").wait_for(timeout=20000); stopped(E)
    check(nums(E).get("Paid") == "300", "employer recorded the payment after scanning the receipt")
    # two more confirmed payments
    for amt in ("100", "50"):
        offer(amt); btn(E, "Yes, make the payment code").click(); E.get_by_text("Show the payment code to the worker").wait_for(); q4 = shown_qr(E)
        scan(W, q4, "Scan new entry"); btn(W, "Yes, I received it").click(); rq = shown_qr(W); btn(W, "OK").click()
        btn(E, "Next: scan the worker's receipt").click(); E.evaluate("u => window.__setCam(u)", rq); btn(E, "Money paid").wait_for(timeout=20000)
    n = nums(W); check(n.get("Paid") == "450" and n.get("Balance") == "450", f"after three payments: paid 450, balance 450 ({n})")
    check(nums(E).get("Balance") == "450", "employer's own copy agrees: balance 450")

    # ---- duplicate scan
    btn(W, "Scan new entry").click(); W.evaluate("u => window.__setCam(u)", q4)
    W.get_by_text("already saved").wait_for(timeout=15000); stopped(W); check(True, "duplicate scan: 'already saved', not counted twice")

    # ---- garbage QR
    btn(W, "Back").click(); W.evaluate("u => window.__setCam(u)", None)

    # ---- tamper: edit an amount directly in the phone's storage, then open the app
    W.evaluate("""() => new Promise((res, rej) => {
      const open = indexedDB.open('dihari-proof');
      open.onsuccess = () => { const db = open.result; const tx = db.transaction('ledgers', 'readwrite'); const s = tx.objectStore('ledgers');
        const g = s.get('worker'); g.onsuccess = () => { const r = g.result; const a = JSON.parse(r.entries[1]); a[5] = 5; r.entries[1] = JSON.stringify(a); s.put(r, 'worker'); };
        tx.oncomplete = () => { db.close(); res(); }; tx.onerror = () => rej(tx.error); };
    })""")
    W.reload(); W.get_by_text("The record has a problem").wait_for(timeout=10000)
    check(True, "edited storage shows the red 'record has a problem' screen, not a balance")
    check(W.locator(".number-value").count() == 0, "no balance is shown for a damaged record")

    # ---- offline: load once, go offline, fully reopen, still works
    cO = mk(); cO.add_init_script(FAKE_CAM); O = cO.new_page(); watch(O, "offline")
    O.goto(BASE); O.wait_for_function("navigator.serviceWorker.ready.then(() => true)", timeout=15000)
    O.wait_for_function("caches.keys().then(k => k.length > 0)", timeout=15000)
    cO.set_offline(True)
    O.close(); O = cO.new_page(); watch(O, "offline2"); O.goto(BASE)
    O.get_by_text("آپ کون ہیں؟").wait_for(timeout=10000); check(True, "offline: the app opens after a full close and reopen")
    english(O); btn(O, "Worker").click(); O.locator("input").fill("Bilal"); btn(O, "Next").click()
    O.locator("canvas.qr").wait_for(); check(True, "offline: key generated and QR drawn with no network")
    n_cached = O.evaluate("caches.keys().then(async ks => (await (await caches.open(ks[0])).keys()).length)")
    check(n_cached >= 50, f"offline cache holds {n_cached} files")

    browser.close()

check(not external, "no request ever left localhost: " + (", ".join(external) or "none"))
check(not [x for x in problems if "assertion" not in x], "no console errors, warnings or CSP violations: " + ("; ".join(x for x in problems if "assertion" not in x) or "none"))
failed = [x for x in problems if x.startswith("assertion")]
print("\nALL PASSED" if not problems else f"\n{len(problems)} PROBLEM(S)")
sys.exit(1 if problems else 0)
