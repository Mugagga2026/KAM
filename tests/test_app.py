"""Tests for KAM in headless Chromium (Playwright).

The browser's private file system (OPFS) stands in for the data folder, so the real reading and writing code runs.
Run:  python3 build.py && python3 tests/test_app.py [--shots]
"""
import functools
import http.server
import os
import sys
import threading
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIST = os.path.join(ROOT, "dist")
SHOTS = os.path.join(ROOT, "tests", "screenshots")
TABS = ["home", "members", "receipts", "interest", "loans", "projects", "meetings", "expenses", "plans", "yearend", "updates", "history", "appdev", "about", "settings"]
failures = []


def check(cond, msg):
    print(("ok   " if cond else "FAIL ") + msg)
    if not cond:
        failures.append(msg)


def serve():
    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a):
            pass
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=DIST))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv


POPULATE = """async (files) => {
  const root = await navigator.storage.getDirectory();
  try { await root.removeEntry('data', { recursive: true }); } catch {}
  const v = await root.getDirectoryHandle('data', { create: true });
  for (const [path, text] of Object.entries(files)) {
    const parts = path.split('/'); let d = v;
    for (const p of parts.slice(0, -1)) d = await d.getDirectoryHandle(p, { create: true });
    const h = await d.getFileHandle(parts.at(-1), { create: true }); const w = await h.createWritable(); await w.write(text); await w.close();
  }
}"""
COUNT = """async (folder) => { let d = await (await navigator.storage.getDirectory()).getDirectoryHandle('data'); for (const p of folder.split('/')) d = await d.getDirectoryHandle(p);
  let n = 0; for await (const _ of d.entries()) n++; return n; }"""
PICKER = "window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('data', { create: true });"


def poll(pg, want, folder="transactions/2026"):
    """The note count in a folder, waiting up to 5 s for it to reach `want`."""
    n = None
    for _ in range(50):
        n = pg.evaluate(COUNT, folder)
        if n == want:
            break
        pg.wait_for_timeout(100)
    return n


def main():
    import subprocess
    subprocess.run([sys.executable, os.path.join(ROOT, "tools", "build_sample_data.py")], check=True, stdout=subprocess.DEVNULL)   # the demo folder fresh
    shots = "--shots" in sys.argv
    os.makedirs(SHOTS, exist_ok=True)
    srv = serve()
    url = f"http://127.0.0.1:{srv.server_address[1]}/KAM.html"
    with sync_playwright() as p:
        b = p.chromium.launch()
        for width, tag in ((1280, "wide"), (400, "phone")):
            ctx = b.new_context(viewport={"width": width, "height": 900}, accept_downloads=True)
            pg = ctx.new_page()
            errors = []
            pg.on("pageerror", lambda e: errors.append(str(e)))
            pg.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
            pg.goto(url + "#demo")
            pg.wait_for_selector("#tabs button", timeout=15000)
            for t in TABS:
                pg.click(f'#tabs [data-tab="{t}"]')
                pg.wait_for_timeout(120)
                txt = pg.inner_text("#main")
                check(len(txt) > 40 and "NaN" not in txt and "undefined" not in txt, f"[{tag}] {t}: renders, no NaN/undefined")
                if shots:
                    pg.screenshot(path=os.path.join(SHOTS, f"{tag}-{t}.png"), full_page=True)
            if tag == "phone":
                box = pg.locator("#tabs").bounding_box(); check(box["width"] > 350 and box["y"] < 200, "[phone] the menu is a row along the top")
            check(not errors, f"[{tag}] no script errors {errors[:3]}")
            ctx.close()

        # demo checks
        ctx = b.new_context(viewport={"width": 1280, "height": 900}, accept_downloads=True)
        pg = ctx.new_page()
        pg.goto(url + "#demo"); pg.wait_for_selector("#tabs button")
        # a name with HTML in it is shown as text on every page, never run
        pg.evaluate("""() => { window.__xss = 0; const bad = '<img src=x onerror=window.__xss=1><b id=xssb>x</b>';
          db.members.forEach((m, i) => { if (i < 3) m.name = bad; }); db.settings.sacco_name = bad; }""")
        for t in TABS:
            if t in ("appdev", "settings"):
                continue
            pg.evaluate(f"go('{t}')"); pg.wait_for_timeout(150)
            check(pg.locator("#main img[src='x'], #main #xssb").count() == 0, f"HTML in a member name is not run on {t}")
        check(pg.evaluate("window.__xss") == 0, "no script from a member name ran")
        pg.goto(url + "#demo"); pg.wait_for_selector("#tabs button")
        box = pg.locator("#tabs").bounding_box(); check(box["height"] > 600 and box["width"] < 220, "the menu is a column on the left")
        check(pg.locator("#tabs svg.ni").count() >= 14, "every menu item has an icon")
        check(pg.evaluate("document.querySelector('link[rel=icon]').href.startsWith('data:image/svg+xml')") and pg.locator("header .brand svg").count() == 1, "the logo is the favicon and sits in the header")
        fav = pg.evaluate("document.querySelector('link[rel=icon]').getAttribute('href')")
        check("#" not in fav, "favicon data URI has no raw # (it would cut the icon off)")
        check(pg.evaluate("""h => new Promise(r => { const i = new Image(); i.onload = () => r(i.naturalWidth > 0); i.onerror = () => r(false); i.src = h; })""", fav), "favicon image loads in the browser")
        check(pg.evaluate("(() => { const n = document.getElementById('tabs'); return getComputedStyle(n).overflowY !== 'auto' && n.scrollHeight <= n.clientHeight + 1; })()"), "the menu has no scrollbar of its own")
        pg.set_viewport_size({"width": 1280, "height": 560}); pg.mouse.wheel(0, 5000); pg.wait_for_timeout(200)
        last = pg.locator("#navToggle").bounding_box(); check(last["y"] + last["height"] <= 560, "in a short window the last menu item can be reached by scrolling the page")
        pg.set_viewport_size({"width": 1280, "height": 900}); pg.mouse.wheel(0, -5000)
        pg.click("#navToggle"); check(pg.locator("#frame.mini").count() == 1 and pg.locator("#tabs").bounding_box()["width"] < 70, "Narrow menu shrinks it to icons")
        pg.reload(); pg.wait_for_selector("#tabs button"); check(pg.locator("#frame.mini").count() == 1, "the narrow menu is remembered")
        pg.click("#navToggle"); check(pg.locator("#frame.mini").count() == 0, "Wide menu brings the names back")
        check("<h3>Data</h3>" not in pg.inner_html("#followup"), "home: no data problems in Follow up on the demo data")
        pg.click('#tabs [data-tab="interest"]'); check("✓ Interest shares add up" in pg.inner_text("#main"), "interest check passes on demo data"); pg.click('#tabs [data-tab="home"]')
        check(pg.locator("svg.chart").count() == 3, "home: 3 charts (year, quarter, interest by month)")
        hh = pg.evaluate("[...document.querySelectorAll('.grid2 svg.chart')].map(e => Math.round(e.getBoundingClientRect().height))")
        check(len(hh) == 2 and len(set(hh)) == 1, f"home: the year and quarter charts are the same height {hh}")
        pg.click('#tabs [data-tab="members"]'); check(pg.locator("svg.chart").count() == 2, "members: 2 charts (contributions, savings vs targets)")
        hs = pg.evaluate("[...document.querySelectorAll('svg.chart')].map(e => Math.round(e.getBoundingClientRect().height))")
        check(len(set(hs)) == 1, f"members: the two charts are the same height {hs}")
        pg.click('#tabs [data-tab="loans"]'); pg.click("[data-loan]"); check("Repayment plan" in pg.inner_text("#main"), "loan page shows the repayment plan")
        pg.click("[data-apply]"); check("In words" in pg.inner_text("#main") and "nine hundred thousand" in pg.inner_text("#main"), "loan application with the amount in words")
        pg.click('#tabs [data-tab="projects"]'); check(pg.locator("svg.gantt").count() == 1, "project tracker timeline")
        pg.click('#tabs [data-tab="about"]'); t = pg.inner_text("#main")
        check("Waiting to be built" in t and "Sheet by sheet" in t, "About shows the waiting list and the workbook analysis")
        pg.click('#tabs [data-tab="yearend"]'); pg.fill(".cc[data-d='50000']", "2"); check("100,000" in pg.inner_text("#cc50000"), "cash count adds up a banknote")
        # 1.4 – pills, folding, names first, help, present, PDF, amounts
        pg.click('#tabs [data-tab="members"]'); pg.click("#mpills [data-sel='K002']")
        check(pg.locator("#memberView").count() == 1 and pg.locator("#mpills [aria-pressed='true']").count() == 1, "members: one pill shows that member on the same page")
        pg.click("#mpills [data-sel='K003']"); check(pg.locator(".cmp .card").count() == 2 and pg.locator("svg.chart").count() == 2, "members: two pills compare side by side")
        labels = pg.evaluate("[...document.querySelectorAll('svg.chart text.ax')].map(t => t.textContent)"); check("Brian" in labels and "K002" not in labels, "charts show short names, not codes")
        pg.click("#mpills [data-sel='']"); check(pg.locator("#memberView").count() == 0 and "Committee" in pg.inner_text("#main"), "All members brings the overview back")
        pg.click('#tabs [data-tab="receipts"]'); check(pg.locator("tr.mhead").count() >= 9 and pg.locator("#rcTotals").count() == 1, "receipts: every member folded to one line, totals at the bottom")
        rows0 = pg.locator(".rctable tbody.rcblock tr").count(); pg.click("#rcToggle"); rows1 = pg.locator(".rctable tbody.rcblock tr").count()
        check(rows1 > rows0 * 5, f"Expand all opens every member ({rows0} → {rows1} rows)")
        pg.click("#rcToggle"); pg.locator("tr.mhead").first.click(); check(pg.locator(".rctable tbody.rcblock tr").count() == rows0 + 8, "clicking a member's line opens only that member")
        pg.click("#mpills [data-sel='K001']"); check(pg.locator("#rcTotals").count() == 0 and pg.locator("tr.mhead").count() == 1, "receipts: one pill shows only that member, no group totals")
        pg.click("#mpills [data-sel='K002']"); check("Selected members – total" in pg.inner_text("#main"), "receipts: two pills add a selected-members total")
        pg.click("#mpills [data-sel='']")
        pg.click('#tabs [data-tab="home"]'); check(pg.locator("#main table th").first.inner_text() in ("Objective", "Project / activity", "Member"), "tables start with the name, not the code")
        check(pg.locator("#main .code").count() > 10, "codes are shown as pills")
        check("All amounts in UGX" in pg.inner_text("#main") and "UGX 24" not in pg.inner_text(".kpis"), "amounts as plain numbers with one 'All amounts in UGX' line")
        pg.click("#helpPill"); check(pg.locator("#helpCard").is_visible() and "Help – Home" in pg.inner_text("#helpCard"), "the ? opens help for the page")
        pg.fill("#hlpQ", "backup"); check("Make a backup" in pg.inner_text("#helpCard"), "help search finds other pages' help")
        pg.keyboard.press("Escape"); check(not pg.locator("#helpCard").is_visible(), "Esc closes help")
        tabs = pg.evaluate("TABS.map(t => t[0])"); nohelp = pg.evaluate("TABS.map(t => t[0]).filter(t => !HELP[t])"); check(not nohelp, f"every page in the menu has help {nohelp}")
        bad = []
        for t, sel in pg.evaluate("Object.entries(HELP).flatMap(([t, x]) => x.items.filter(i => i.show).map(i => [t, i.show]))"):
            pg.evaluate(f"go({t!r})"); pg.wait_for_timeout(30)
            if not pg.evaluate(f"!!document.querySelector({sel!r})"): bad.append(f"{t}:{sel}")
        check(not bad, f"every help Show me points at something {bad}")
        pg.evaluate("go('home')"); pg.click("#presentBtn"); check(pg.locator("#present").is_visible() and pg.evaluate("pres.slides.length") >= 7, "▶ Present opens the slides")
        pg.keyboard.press("ArrowRight"); check("2 /" in pg.inner_text(".presbar"), "arrow keys move the slides"); pg.keyboard.press("Escape"); check(not pg.locator("#present").is_visible(), "Esc stops presenting")
        pg.wait_for_function("!document.fullscreenElement")   # leaving full screen takes a moment; clicks before that miss
        pg.evaluate("window.print = () => { window.__printed = (window.__printed || 0) + 1; }; 0")
        pg.click('#tabs [data-tab="updates"]'); pg.click("#pdfUpdate"); pg.wait_for_timeout(250)
        check(pg.evaluate("window.__printed") == 1 and pg.locator("#printArea svg.chart").count() == 2, "Save as PDF prints the update with its charts")
        pg.evaluate("document.body.classList.remove('printarea')")
        pg.click('#tabs [data-tab="history"]'); check("Fund statement 2026-09" in pg.inner_text("#main") and pg.locator("tr.flag").count() == 1, "History lists changes and flags one in a closed month")
        pg.click('#tabs [data-tab="about"]'); check("How KAM is built" in pg.inner_text("#main") and pg.locator("#whatsNew").count() == 1 and pg.locator(".wn [data-test]").count() >= 2, "About has How KAM is built and What's new with each version's steps")
        # 1.8 – Edit where the figures are: Receipts, Loans (list and loan), Expenses, Fund & interest
        def edit_opens(sel, what):
            pg.locator(sel).first.click(); pg.wait_for_timeout(150)
            ok = pg.evaluate("document.getElementById('dlg').open"); check(ok, what)
            pg.evaluate("document.getElementById('dlg').close()")
        pg.evaluate("go('receipts')"); pg.wait_for_timeout(150)
        want = pg.evaluate("db.tx.filter(t => t.kind !== 'expense' && t.year === view.year).length")
        pg.click("#rcPayments summary"); pg.wait_for_timeout(200); check(want > 0 and pg.locator("#rcPayments [data-edit]").count() == want, f"Receipts lists every payment of the year with Edit ({want})")
        edit_opens("#rcPayments [data-edit]", "Receipts: Edit opens the payment")
        pg.evaluate("go('receipts')"); pg.wait_for_timeout(150); check(pg.evaluate("document.getElementById('rcPayments').open"), "Receipts keeps the payments list open after an edit")
        pg.evaluate("go('loans')"); pg.wait_for_timeout(150)
        check(pg.locator("#main tbody [data-edit]").count() == pg.evaluate("db.loans.length"), "Loans: every loan row has Edit")
        edit_opens("#main tbody [data-edit]", "Loans: Edit opens the loan")
        pg.evaluate("go('loans', { loan: db.loans.find(l => db.tx.some(t => t.loan === l.code)).code })"); pg.wait_for_timeout(150)
        check(pg.locator("#main [data-edit]").count() >= 2, "a loan's page has Edit on the loan and on its payments")
        pg.evaluate("go('loans', { loan: '' })")
        pg.evaluate("go('expenses')"); pg.wait_for_timeout(150)
        check(pg.locator("#main [data-edit]").count() >= pg.evaluate("db.funding.length + db.tx.filter(t => t.kind === 'expense').length"), "Expenses: every funding source and expense has Edit")
        pg.evaluate("go('interest')"); pg.wait_for_timeout(150)
        check(pg.locator("#main [data-edit]").count() == pg.evaluate("db.fund.length"), "Fund & interest: every fund statement has Edit")
        pg.evaluate("go('home')")
        # 1.9 – personal statements by email and WhatsApp
        pg.evaluate("go('updates')"); pg.wait_for_timeout(150)
        n = pg.evaluate("activeMembers(db).length")
        check(pg.locator("#stmts").count() == 1 and pg.locator("#main a[href^='mailto:']").count() >= n and pg.locator("#main a[href^='https://wa.me/']").count() >= n, f"Updates: a statement email and WhatsApp link for each of the {n} members")
        pg.evaluate("db.settings.mail_account = ' kam.demo@gmail.com '; render()"); pg.wait_for_timeout(100)
        href = pg.evaluate("statementParts(activeMembers(db)[0]).mailHref")
        check(href.startswith("https://mail.google.com/mail/?view=cm") and "authuser=kam.demo%40gmail.com" in href and "to=" in href, "with a Gmail account set, the email opens a Gmail compose window")
        body = pg.evaluate("decodeURIComponent(statementParts(activeMembers(db)[0]).mailHref.split('&body=')[1])")
        check("Balance brought forward" in body and "Total saved" in body and "Fund value" in body and "Dear " in body, "the statement text has the brought-forward balance, total saved and fund value")
        wa = pg.evaluate("decodeURIComponent(statementParts(activeMembers(db)[0]).waHref.split('?text=')[1])")
        check("Total saved" in wa and "Fund value" in wa and pg.evaluate("statementParts(activeMembers(db)[0]).waHref.startsWith('https://wa.me/256700000')"), "the WhatsApp text is short and goes to the member's number")
        others = pg.evaluate("activeMembers(db).slice(1).some(m => statementParts(activeMembers(db)[0]).text.includes(m.name))")
        check(not others, "a statement never names another member")
        pg.evaluate("db.settings.mail_account = ''; go('home')")
        # 1.10 – Update KAM: check GitHub, save the new version over the admin's own file (GitHub is stood in for by a route)
        import re
        cur = open(os.path.join(DIST, "KAM.html"), encoding="utf-8").read()
        newer = re.sub(r'(const APP = \{"version": ")[^"]+', r'\g<1>9.9', cur, count=1)
        served = {"text": newer}
        up = ctx.new_page()
        up.route("https://raw.githubusercontent.com/**", lambda r: r.fulfill(status=200, body=served["text"], content_type="text/plain; charset=utf-8", headers={"access-control-allow-origin": "*"}))
        up.goto("file://" + os.path.join(DIST, "KAM.html") + "#demo"); up.wait_for_selector("#tabs button")
        up.evaluate("go('settings')"); up.wait_for_timeout(150)
        check(up.locator("#updateCard").count() == 1 and up.locator("#updateCheck").count() == 1 and up.locator("#reloadApp").count() == 0, "a KAM opened as a file offers Update KAM")
        up.evaluate("""window.__w = null; window.__pick = 'ok'; window.showOpenFilePicker = async () => [{ name: 'KAM.Html',
          getFile: async () => new File([window.__pick === 'ok' ? '<!DOCTYPE html>const APP = {"version": "1.0", "date": "2020-01-01"' : 'hello'], 'KAM.Html'),
          createWritable: async () => ({ write: async t => { window.__w = t; }, close: async () => {} }) }]; 0""")
        up.click("#updateCheck"); up.wait_for_selector("#updateInstall")
        check("9.9" in up.inner_text("#updateOut"), "Update KAM finds a newer version")
        up.evaluate("window.__pick = 'other'"); up.click("#updateInstall"); up.wait_for_timeout(200)
        check(up.evaluate("window.__w") is None and "not a KAM app file" in up.inner_text("#updateOut"), "Update KAM refuses to overwrite a file that is not KAM")
        up.click("#updateCheck"); up.wait_for_selector("#updateInstall"); up.evaluate("window.__pick = 'ok'"); up.click("#updateInstall"); up.wait_for_timeout(200)
        check(up.evaluate("window.__w") == newer and "Saved KAM 9.9" in up.inner_text("#updateOut"), "Update KAM saves the new version over the chosen KAM file")
        served["text"] = cur; up.click("#updateCheck"); up.wait_for_timeout(300)
        check("newest version" in up.inner_text("#updateOut"), "Update KAM says so when there is nothing newer")
        served["text"] = "<html>not kam</html>"; up.click("#updateCheck"); up.wait_for_timeout(300)
        check("does not look like KAM" in up.inner_text("#updateOut"), "Update KAM refuses a download that is not KAM")
        up.close()
        pg.evaluate("go('settings')"); pg.wait_for_timeout(150)
        check(pg.locator("#reloadApp").count() == 1 and pg.locator("#updateCheck").count() == 0, "opened from a web address, KAM offers Reload instead of Update")
        pg.evaluate("go('home')")
        # 1.5 – the top bar as in Horizons, test mode
        check(pg.inner_text("#appVersion").startswith("v1.") and "·" in pg.inner_text("#appVersion"), "the version and date sit under the logo")
        check("Demo data" in pg.inner_text("#folderChip") and pg.locator("#leaveDemo").count() == 1 and pg.locator("#demoBand").count() == 0, "the demo shows in the folder chip, no yellow band")
        hb = pg.locator("header .brand").bounding_box(); fb = pg.locator("#folderChip").bounding_box(); check(fb["x"] > hb["x"] + 600, "the data folder sits on the right of the top bar")
        pg.click('#tabs [data-tab="settings"]'); check(pg.locator("#testModeCard [data-test]").count() >= 2, "Settings › Test mode lists the versions")
        pg.click(f"#testModeCard [data-test='{pg.evaluate('APP.version')}']"); pg.wait_for_selector("#testPanel")
        check("step 1 of" in pg.inner_text("#testPanel"), "the test panel guides one step at a time")
        pg.click("#tOk"); check("step 2 of" in pg.inner_text("#testPanel") and pg.evaluate("testState(APP.version, 0)") == "ok", "✓ Works ticks the step and moves on")
        pg.click("#tNo"); check(view_tab := pg.evaluate("view.tab") == "appdev", "✗ Doesn't opens AppDev")
        check(pg.input_value("#devTitle").startswith("Test ") and "while testing" in pg.input_value("#devText") and pg.input_value("#devKind") == "Problem", "the comment has the version and the step filled in")
        pg.click("#tStop" if pg.locator("#tStop").count() else "#tClose2"); check(pg.locator("#testPanel").count() == 0, "the test panel closes")   # the last step leads to the thank-you screen, which has its own close button
        check("Send to the developer" in pg.inner_text("#main") and "Geir" not in pg.inner_text("#main"), "AppDev says Send to the developer")
        bad = []
        for v, steps in pg.evaluate("APP.tries").items():
            if len(steps) < 2: bad.append(f"{v}: only {len(steps)} steps")
            for x in steps:
                pg.evaluate(f"go({x['tab']!r})"); pg.wait_for_timeout(30)
                if not pg.evaluate(f"!!document.querySelector({x['show']!r})"): bad.append(f"{v}: {x['show']}")
        check(not bad and len(pg.evaluate("APP.tries[APP.version] || []")) >= 2, f"every version's Try steps point at something {bad}")
        pg.click('#tabs [data-tab="home"]'); check(pg.locator("#followup").count() == 1 and "Follow up" in pg.inner_text("#followup"), "home: Follow up list")
        check(pg.locator('#tabs [data-tab="home"] .pill').count() == 1, "home tab shows the follow-up count")
        pg.locator("#followup [data-act]").first.click(); check(pg.inner_text("#main") != "", "a follow-up 'fix' link opens something")
        # AppDev: comment, send link, switch off
        pg.click('#tabs [data-tab="appdev"]'); t = pg.inner_text("#main")
        check("The data model" in t and "How KAM is built" in t, "AppDev shows the data model and the app structure")
        pg.fill("#devTitle", "Test idea"); pg.fill("#devText", "Some text"); pg.click("#devNew"); pg.wait_for_selector(".banner.ok")
        check("2 not sent" in pg.inner_text("#main"), "AppDev: a new comment is saved, 2 not sent")
        pg.click('#tabs [data-tab="settings"]'); pg.click("#appdevToggle"); pg.wait_for_selector(".banner.ok")
        check(pg.locator('#tabs [data-tab="appdev"]').count() == 0, "AppDev can be switched off in Settings")
        pg.click("#appdevToggle"); pg.wait_for_selector('#tabs [data-tab="appdev"]')
        # the tour: every step points at something on its page
        pg.click('#tabs [data-tab="about"]'); pg.click("[data-tour]"); pg.wait_for_selector("#tourPanel")
        n = pg.evaluate("tourSteps().length"); missing = []
        for i in range(n):
            ok = pg.evaluate(f"(() => {{ tour.i = {i}; showTourStep(); const s = tourSteps()[{i}]; const tab = document.querySelector('#tabs [data-tab=\"' + s.tab + '\"]'); return !!(tab && document.querySelector(s.sel) && document.querySelector('.tourhl')); }})()")
            if not ok: missing.append(i + 1)
        check(not missing, f"tour: all {n} steps point at something on their page {missing}")
        names = pg.evaluate("TABS.map(t => t[0])"); bad = pg.evaluate("TOUR.filter(s => !TABS.some(t => t[0] === s.tab)).length")
        check(bad == 0, "tour: every step names a page in the menu")
        nox = pg.evaluate("TOUR.filter(s => !s.xl).map(s => s.title)")
        check(pg.evaluate("TOUR[0].ch") == "Coming from the spreadsheet" and len(nox) <= 4, f"tour: starts from the spreadsheet and most steps name the sheet they replace (without: {nox})")
        pg.evaluate("tour.i = 1; showTourStep()"); check("In the workbook:" in pg.inner_text("#tourPanel"), "tour panel shows the workbook line")
        pg.click("#tClose"); check(pg.locator("#tourPanel").count() == 0, "tour closes")
        badtab = pg.evaluate("SHEETS.filter(x => !TABS.some(t => t[0] === x.tab)).map(x => x.sheet)")
        check(not badtab, f"every workbook sheet points at a page in the menu {badtab}")
        analysis = pg.evaluate("APP.analysis"); import re as _re
        sheetnames = [m.split(" (")[0] for m in _re.findall(r"^\| ([^|]+?) \|", analysis.split("## Sheet by sheet")[1].split("##")[0], _re.M) if m not in ("Sheet", "---")]
        mapped = pg.evaluate("SHEETS.map(x => x.sheet).join(' | ')")
        miss = [n for n in sheetnames if not all(part.strip() in mapped for part in n.split(","))]
        check(not miss, f"every sheet in the workbook analysis is in the sheet map {miss}")
        pg.keyboard.press("F1"); pg.click("#hlpSheets"); check(pg.locator("#helpCard [data-sheettab]").count() == pg.evaluate("SHEETS.length"), "Help › Where did my sheet go? lists every sheet")
        pg.click("#helpCard [data-sheettab='loans']"); check(pg.evaluate("view.tab") == "loans" and pg.locator("#helpCard").is_hidden(), "a sheet's page link opens that page")
        pg.keyboard.press("F1"); pg.fill("#hlpQ", "STT"); check("Workbook: STT" in pg.inner_text("#helpCard"), "help search finds a sheet by name"); pg.keyboard.press("Escape")
        pg.evaluate("go('about')"); check(pg.locator("#sheetMap tbody tr").count() == pg.evaluate("SHEETS.length"), "About shows From the spreadsheet to KAM")

        # a real folder (OPFS): read, record a payment, monthly round, handover zip
        files = {}
        base = os.path.join(DIST, "KAM demo data")
        for d, _, fs in os.walk(base):
            for f in fs:
                files[os.path.relpath(os.path.join(d, f), base).replace(os.sep, "/")] = open(os.path.join(d, f), encoding="utf-8").read()
        pg = ctx.new_page(); pg.add_init_script(PICKER); pg.goto(url)
        pg.evaluate(POPULATE, files)
        pg.click("#wPick"); pg.wait_for_selector("#tabs button", timeout=15000)
        before = pg.evaluate(COUNT, "transactions/2026")
        pg.click('#tabs [data-tab="receipts"]'); pg.click("[data-pay]")
        pg.select_option("#f_member", index=1); pg.fill("#f_amount", "130000"); pg.fill("#f_date", "2026-11-01"); pg.click("#edSave")
        pg.wait_for_selector("text=Email receipt", timeout=8000)
        check("Email receipt" in pg.inner_text("#main") and "WhatsApp receipt" in pg.inner_text("#main"), "after a payment the admin can send a receipt")
        after = poll(pg, before + 1); check(after == before + 1, f"recording a payment writes one note ({before} → {after})")
        pg.click("[data-round]"); pg.fill("#roundMonth", "2026-11"); pg.dispatch_event("#roundMonth", "change"); pg.wait_for_timeout(100)
        ins = pg.locator(".rin[data-k='savings']"); ins.nth(1).fill("50000"); ins.nth(2).fill("60000"); pg.click("#roundSave"); pg.wait_for_selector(".banner.ok")
        check(poll(pg, before + 3) == before + 3, "the monthly round writes one note per amount")
        # history logs every write; delete goes to the archive; restore
        check(pg.evaluate(COUNT, "history/" + __import__("datetime").date.today().strftime("%Y")) >= 1, "History is written to the data folder")
        pg.click('#tabs [data-tab="history"]'); check("Created" in pg.inner_text("#main") and "Savings" in pg.inner_text("#main"), "History shows the new payments")
        pg.evaluate("go('members', { sel: ['K002'] })"); pg.locator("#memberView [data-edit*='transactions/2026/2026-11-01']").first.click()
        pg.once("dialog", lambda d: d.accept()); pg.click("#edDelete"); pg.wait_for_selector(".banner.ok")
        check(poll(pg, 1, "archive/deleted/transactions/2026") == 1, "a deleted payment moves to the archive")
        pg.click('#tabs [data-tab="settings"]'); check("Deleted notes (1)" in pg.inner_text("#main"), "Settings lists the deleted note")
        pg.click("[data-restore]"); pg.wait_for_selector(".banner.ok"); check(poll(pg, 0, "archive/deleted/transactions/2026") == 0, "Restore puts it back")
        # close a month, then a change there asks first
        pg.click('#tabs [data-tab="receipts"]')
        if pg.locator("#closeMonth[data-close]").get_attribute("data-close"):
            pg.click("#closeMonth"); pg.click("#doClose"); pg.wait_for_function("!document.getElementById('dlg').open")
        mk = pg.evaluate("[...closedMonths()].sort().at(-1)")
        asked = []
        pg.once("dialog", lambda d: (asked.append(d.message), d.dismiss()))
        pg.evaluate(f"openEditor('transaction', null, {{ date: '{mk}-05', member: mLink('K001'), kind: 'savings', amount: 1000 }})"); pg.click("#edSave"); pg.wait_for_timeout(200)
        check(asked and "closed" in asked[0], "a payment in a closed month asks first")
        pg.evaluate("document.getElementById('dlg').close()")
        # 1.9 – marking the personal statements as sent writes one record
        pg.click('#tabs [data-tab="updates"]'); nu = pg.evaluate("db.updates.length"); pg.click("#stmtSent"); pg.wait_for_selector(".banner.ok, #status.ok", timeout=5000) if False else pg.wait_for_timeout(500)
        check(pg.evaluate("db.updates.length") == nu + 1 and "Personal statements" in pg.evaluate("db.updates.at(-1).title || db.updates[0].title"), "Mark statements as sent records one note")
        # 1.11 – upload a UAP statement (a made-up PDF), see the totals by month and the deposit differences, update the fund statements
        import subprocess
        subprocess.run(["node", os.path.join(ROOT, "tests", "uap_fixture.mjs"), "/tmp/uap-test.pdf", "plain"], check=True)
        open("/tmp/not-a-pdf.pdf", "w").write("this is not a pdf")
        pg.click('#tabs [data-tab="interest"]'); check(pg.locator("#uapCard").count() == 1 and pg.locator("#uapFile").count() == 1, "Fund & interest has the UAP statement card")
        pg.set_input_files("#uapFile", "/tmp/not-a-pdf.pdf"); pg.wait_for_selector("#uapMsg.bad", timeout=5000)
        check("not a PDF" in pg.inner_text("#uapMsg"), "a file that is not a PDF is refused in plain words")
        pg.set_input_files("#uapFile", "/tmp/uap-test.pdf"); pg.wait_for_selector(".uapTable", timeout=8000)
        tbl_text = pg.inner_text(".uapTable")
        check("2026-09" in tbl_text and "2026-10" in tbl_text and "2,500,000" in tbl_text and "52,000" in tbl_text, "the uploaded statement is added up by month")
        check(pg.locator(".uapTable .diff.bad").count() >= 1, "differences between the statement deposits and the recorded savings are shown")
        pg.locator("details[data-uapd='2026-09'] summary").click(); check(pg.locator("details[data-uapd='2026-09'] [data-uapkind]").count() == 3, "opening a month lists the three lines read")
        pg.select_option("[data-uapkind] >> nth=2", "ignore"); pg.wait_for_timeout(100)
        check(pg.locator(".uapTable tbody tr").first.locator("td").nth(4).inner_text().strip() in ("0", "–", ""), "a line can be counted differently (interest line ignored → September interest 0)")
        pg.select_option("[data-uapkind] >> nth=2", "interest"); pg.wait_for_timeout(100)
        seen = []
        def accept(d): seen.append(d.message); d.accept()
        pg.on("dialog", accept); nfund = pg.evaluate("db.fund.length")
        pg.click("#uapApply"); pg.wait_for_timeout(900); pg.remove_listener("dialog", accept)
        f9 = pg.evaluate("db.fund.find(f => f.month === '2026-09' && !f.opening)"); f10 = pg.evaluate("db.fund.find(f => f.month === '2026-10' && !f.opening)")
        check(f9 and f9["deposits"] == 2500000 and f9["interest"] == 52000 and f9["withdrawals"] == 0, "Update fund statements writes September from the statement")
        check(f10 and f10["deposits"] == 800000 and f10["interest"] == 48000 and f10["withdrawals"] == 500000, "Update fund statements writes October from the statement")
        check(pg.evaluate("[...alloc.byMonth.get('2026-09').values()].reduce((a, b) => a + b, 0)") == 52000, "the statement's interest is the interest shared among the members")
        check(pg.locator(".uapTable .diff.bad").count() >= 1 and "same" in pg.inner_text(".uapTable"), "after updating, the interest matches and the table says so")
        # 1.12 – actual figures hidden until View; every Email / WhatsApp press is recorded
        pg.click('#tabs [data-tab="home"]'); pg.wait_for_selector("#revealAll_home")
        check(pg.locator("table:has(th:has-text('Months paid')) tbody tr").first.inner_text().count("••••••") >= 5, "Home: member actuals are hidden by default")
        pg.locator("[data-reveal^='home:']").first.click(); pg.wait_for_timeout(100)
        row0 = pg.locator("table:has(th:has-text('Months paid')) tbody tr").first.inner_text(); row1 = pg.locator("table:has(th:has-text('Months paid')) tbody tr").nth(1).inner_text()
        check("••••••" not in row0 and "••••••" in row1, "View shows one member's figures and leaves the others hidden")
        pg.click("#revealAll_home"); check("••••••" not in pg.locator("table:has(th:has-text('Months paid'))").inner_text(), "Show all actuals shows the whole table")
        pg.click("#revealAll_home"); check("••••••" in pg.locator("table:has(th:has-text('Months paid'))").inner_text(), "Hide all actuals covers the table again")
        pg.click('#tabs [data-tab="members"]'); pg.click("#mpills [data-sel='']"); check(pg.locator("#revealAll_stt").count() == 1 and "••••••" in pg.inner_text("#main"), "Members › Statements: actuals are hidden by default")
        pg.locator("[data-reveal^='stt:']").first.click(); check(pg.locator("[data-reveal^='stt:']").first.inner_text() == "Hide", "View turns into Hide")
        pg.click('#tabs [data-tab="updates"]'); check(pg.locator("#stmtHistory").count() == 1, "Updates has the Statement history")
        pg.evaluate("document.addEventListener('click', e => { if (e.target.closest('[data-stmtlog]')) e.preventDefault(); }, true)")
        n0 = pg.evaluate("db.updates.filter(u => u.kind === 'statement').length")
        pg.locator("[data-stmtlog][data-ch='Email']").first.click(); pg.wait_for_timeout(600)
        pg.locator("[data-stmtlog][data-ch='WhatsApp']").nth(1).click(); pg.wait_for_timeout(600)
        logs = pg.evaluate("db.updates.filter(u => u.kind === 'statement').map(u => [u.member, u.channel, u.month])")
        check(len(logs) == n0 + 2 and {l[1] for l in logs[-2:]} == {"Email", "WhatsApp"} and all(len(l[2]) == 7 for l in logs), "each Email / WhatsApp press records the member, the channel and the month")
        hist = pg.inner_text("#main"); check("Statement history" in hist and pg.locator("#stmtHistory ~ .tablewrap").first.locator("tbody tr").count() == n0 + 2, "the history table lists the recorded statements")
        check(pg.locator("span.ok:has-text('✓')").count() >= 2, "a sent statement shows a tick with the date")
        check(pg.evaluate("db.updates.filter(u => u.kind !== 'statement').length") == pg.locator("h2:has-text('Sent') ~ .tablewrap tbody tr").count(), "statement records do not clutter the Sent list")
        # 1.13 – plans and projects: the year, milestones, action items, who is responsible, follow-up
        pg.click('#tabs [data-tab="plans"]'); pg.wait_for_selector("#planGantt svg.gantt")
        check("Plans 2026" in pg.inner_text("h1") and pg.locator(".workcard").count() >= 3, "Plans shows the year's plans as cards with a year timeline")
        check(pg.locator("#responsibilities").count() == 1 and "Who is responsible for what" in pg.inner_text("#main"), "Plans lists who is responsible for what")
        nm = pg.evaluate("db.milestones.length")
        pg.locator("[data-addto='milestone']:not([data-ref=''])").first.click(); pg.wait_for_selector("#f_title")
        check(pg.evaluate("document.getElementById('f_plan').value.startsWith('[[')"), "+ Milestone on a plan opens with that plan filled in")
        pg.fill("#f_title", "Test milestone"); pg.fill("#f_due", "2026-12-30"); pg.click("#edSave"); pg.wait_for_timeout(700)
        check(pg.evaluate("db.milestones.length") == nm + 1 and "Test milestone" in pg.inner_text("#main"), "a new milestone is saved and shown on the plan")
        pg.locator("tr:has-text('Test milestone') [data-mdone]").click(); pg.wait_for_timeout(600)
        check(pg.evaluate("!!db.milestones.find(m => m.title === 'Test milestone').done"), "Mark done records the milestone as done today")
        pg.locator("tr:has-text('Test milestone') [data-mdone]").click(); pg.wait_for_timeout(600)
        check(pg.evaluate("!db.milestones.find(m => m.title === 'Test milestone').done"), "Reopen makes it open again")
        nt = pg.evaluate("db.tasks.length")
        pg.locator("[data-addto='task']:not([data-ref=''])").first.click(); pg.wait_for_selector("#f_title"); pg.fill("#f_title", "Test action item"); pg.fill("#f_end", "2026-12-31"); pg.click("#edSave"); pg.wait_for_timeout(700)
        check(pg.evaluate("db.tasks.length") == nt + 1, "a new action item is saved")
        pg.locator("tr:has-text('Test action item') [data-tdone]").click(); pg.wait_for_timeout(600)
        check(pg.evaluate("(t => t.status === 'done' && Number(t.progress) === 100)(db.tasks.find(t => t.title === 'Test action item'))"), "Mark done sets an action item to done and 100%")
        pg.locator("[data-wstatus]").first.select_option("on hold"); pg.wait_for_timeout(700)
        check(pg.evaluate("db.plans.some(p => p.status === 'on hold')"), "the status list on a plan changes its status")
        pg.evaluate("view.year = 2030; render()"); check("No plans for 2030" in pg.inner_text("#main"), "another year shows only that year's plans"); pg.evaluate("view.year = 2026; render()")
        pg.click('#tabs [data-tab="projects"]'); pg.wait_for_selector("#projGantt svg.gantt")
        check("Projects 2026" in pg.inner_text("h1") and pg.locator(".workcard").count() >= 4 and pg.locator("svg.gantt").count() == 1, "Projects shows the year's projects with one year timeline")
        pg.click('#tabs [data-tab="home"]'); check("was due" in pg.inner_text("#followup"), "overdue milestones and action items appear in Follow up")
        # amounts setting, Excel export, backup
        pg.click('#tabs [data-tab="settings"]'); pg.select_option("#amountMode", "USh"); pg.wait_for_selector(".banner.ok")
        pg.click('#tabs [data-tab="home"]'); check("USh " in pg.inner_text(".kpis"), "amounts can be shown with USh")
        pg.click('#tabs [data-tab="settings"]')
        with pg.expect_download() as dl:
            pg.click("#exportXlsx")
        import openpyxl
        dl.value.save_as("/tmp/kam-export-test.xlsx"); wbx = openpyxl.load_workbook("/tmp/kam-export-test.xlsx")
        check({"Members", "Payments", "Fund", "Loans", "Interest shares", "Receipts 2026", "Projects"} <= set(wbx.sheetnames), f"Excel export has the sheets {wbx.sheetnames[:6]}")
        check(wbx["Payments"].max_row > 150 and isinstance(wbx["Payments"]["E2"].value, (int, float)), "Excel: every payment, amounts as numbers")
        with pg.expect_download() as dl:
            pg.click("#backupBtn")
        check(dl.value.suggested_filename.startswith("KAM-backup-"), "Download backup gives a backup zip")
        try: pg.wait_for_function("db.settings.last_backup === new Date().toISOString().slice(0, 10)", timeout=5000)
        except Exception: pass
        check(pg.evaluate("db.settings.last_backup") == __import__("datetime").date.today().isoformat(), "the backup date is remembered")
        with pg.expect_download() as dl:
            pg.click("#handover")
        path = dl.value.path()
        import zipfile
        z = zipfile.ZipFile(path)
        names = z.namelist()
        check("KAM.html" in names and "Handover summary.txt" in names and any(n.startswith("KAM-data/members/") for n in names), f"handover zip holds app, summary and data ({len(names)} files)")
        check(z.read("KAM.html").decode()[:15] == "<!DOCTYPE html>", "the app in the zip is a whole HTML page")
        # an older data folder: the update button, and What's new after a new version
        old = dict(files); old["kam-settings.md"] = old["kam-settings.md"].replace("structure_version: 5\n", "").replace("amount_display: numbers\n", "").replace("mail_account:\n", "")
        pg = ctx.new_page(); pg.add_init_script(PICKER); pg.add_init_script("try { localStorage.setItem('kam-seen-version', '1.3'); } catch {}"); pg.goto(url)
        pg.evaluate(POPULATE, old); pg.evaluate("localStorage.setItem('kam-seen-version', '1.3')"); pg.reload(); pg.wait_for_selector("#tabs button")
        check(pg.locator("#testLine").count() == 1 and "new thing" in pg.inner_text("#testLine"), "after an update a line offers to test what's new")
        pg.click("#testStart"); check(pg.locator("#testPanel").count() == 1, "Test them opens the panel"); pg.click("#tStop")
        check("KAM-data" not in pg.inner_text("#folderChip") and "notes" in pg.inner_text("#folderChip") and "read" in pg.inner_text("#folderChip") and pg.locator("#refreshBtn").is_visible(), "the folder chip shows the folder, notes and when it was read, with ⟳")
        pg.click("#refreshBtn"); pg.wait_for_selector("text=Read the data folder again")
        check(pg.locator("#structBanner").count() == 1, "an older data folder is offered an update")
        pg.click("#structUpdate"); pg.wait_for_selector("#structBanner", state="detached", timeout=8000)
        check(pg.evaluate("db.settings.structure_version") == "5" and pg.evaluate("'mail_account' in db.settings") and pg.evaluate("db.settings.amount_display") == "numbers" and pg.locator("#structBanner").count() == 0, "the update adds the settings, nothing else changes")
        b.close()
    srv.shutdown()
    print("ALL PASSED" if not failures else f"{len(failures)} FAILED")
    sys.exit(1 if failures else 0)


if __name__ == "__main__":
    main()
