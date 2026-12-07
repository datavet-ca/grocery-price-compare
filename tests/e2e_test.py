"""End-to-end test of the app with Playwright (headless Chromium, mobile viewport).

    python -m http.server 8765 &          # from the repo root
    python tests/e2e_test.py http://localhost:8765/ [screenshots_dir] [--chrome /usr/bin/google-chrome]

Checks: demo data, OCR on all 7 sample images (one through the upload input), the review/edit/save
flow, filters, Excel/CSV export, import, language switch and persistence after reload.
Needs network access for Tesseract.js (CDN) on first run.
"""
import csv, json, os, sys, time
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
args = [a for a in sys.argv[1:] if not a.startswith("--")]
URL = args[0] if args else "http://localhost:8765/"
SHOTS = Path(args[1]) if len(args) > 1 else ROOT / "docs"
CHROME = sys.argv[sys.argv.index("--chrome") + 1] if "--chrome" in sys.argv else None
SHOTS.mkdir(parents=True, exist_ok=True)
TRUTH = {r["receipt_id"]: r for r in json.loads((ROOT / "data" / "demo.json").read_text(encoding="utf-8"))}
SAMPLES = sorted(TRUTH)
results = []


def check(name, cond, detail=""):
    results.append((name, bool(cond), detail))
    print(("PASS " if cond else "FAIL ") + name + (f"  ({detail})" if detail else ""))


def score(draft, truth):
    got = [(round(i["qty"], 3), round(i["total"], 2), i["type"]) for i in draft["items"]]
    exp = [(round(i["quantity"], 3), round(i["total"], 2), i["line_type"]) for i in truth["items"]]
    lines_ok = sum(1 for g in got if g in exp)
    taxes = {t["code"]: t["amount"] for t in truth["taxes"]}
    fields = {
        "store": draft["store"] == truth["store"]["name"],
        "date": draft["date"] == truth["date"],
        "subtotal": draft["subtotal"] == truth["subtotal"],
        "gst": draft["gst"] == taxes.get("GST"),
        "qst": draft["qst"] == taxes.get("QST"),
        "total": draft["total"] == truth["total"],
        "line_count": len(got) == len(exp),
    }
    return fields, lines_ok, len(exp)


with sync_playwright() as p:
    kw = {"args": ["--no-sandbox"]}
    if CHROME:
        kw["executable_path"] = CHROME
    browser = p.chromium.launch(**kw)
    ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True,
                              has_touch=True, accept_downloads=True, locale="fr-CA")
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("dialog", lambda d: d.accept())
    page.goto(URL)
    page.wait_for_selector("#view-scan:not([hidden])")
    page.wait_for_timeout(600)
    check("default language is French", page.inner_text(".bottom-nav") .find("Analyses") >= 0)
    page.screenshot(path=str(SHOTS / "01_main.png"))

    # ---------------- OCR on the 7 synthetic images
    ocr_report = []
    for i, rid in enumerate(SAMPLES):
        page.goto(URL + "#scan"); page.wait_for_selector("#view-scan:not([hidden])")
        t0 = time.time()
        if i == 0:   # through the real upload input
            page.set_input_files("#in-gallery", str(ROOT / "samples" / f"{rid}.png"))
        else:
            page.click(f'button.sample[data-sample="{rid}"]')
        page.wait_for_selector("#view-review:not([hidden])", timeout=180000)
        secs = time.time() - t0
        draft = page.evaluate("GPC.state.draft")
        fields, ok, n = score(draft, TRUTH[rid])
        ocr_report.append({"receipt": rid, "seconds": round(secs, 1), "lines_exact": f"{ok}/{n}", **fields})
        print("OCR", rid, f"{secs:.1f}s", f"lines {ok}/{n}", fields)
        if rid == "metro_levis_2026-09-19":
            page.wait_for_timeout(300)
            page.evaluate("var w=document.querySelector('#rv-items .line.warn'); if(w){window.scrollTo(0, w.getBoundingClientRect().top + window.scrollY - 330)}")
            page.wait_for_timeout(200)
            page.screenshot(path=str(SHOTS / "02_review.png"))
            page.screenshot(path=str(SHOTS / "02_review_full.png"), full_page=True)
    exact = sum(1 for r in ocr_report if all(r[k] for k in ("store", "date", "subtotal", "gst", "qst", "total", "line_count")) and r["lines_exact"].split("/")[0] == r["lines_exact"].split("/")[1])
    check("OCR read >= 3 sample receipts exactly", exact >= 3, f"{exact}/7 exact")
    (SHOTS / "ocr_accuracy.json").write_text(json.dumps(ocr_report, indent=1))

    # ---------------- review: edit + save (last draft is metro_quebec; redo metro_levis which has a GST misread)
    page.goto(URL + "#scan"); page.wait_for_selector("#view-scan:not([hidden])")
    page.click('button.sample[data-sample="metro_levis_2026-09-19"]')
    page.wait_for_selector("#view-review:not([hidden])", timeout=180000)
    page.fill("#rv-gst", "6,11")          # simulate a typical misread (0,11 -> 6,11)
    bad = page.inner_text("#rv-summary")
    page.fill("#rv-gst", "0,11")
    fixed = page.inner_text("#rv-summary")
    check("a wrong tax amount is flagged and clears when fixed", "total payé" in bad and "total payé" not in fixed,
          bad.replace("\n", " ")[:90] + " -> " + fixed.replace("\n", " ")[:60])
    n0 = page.locator("#rv-items .line").count()
    page.click("#rv-add")
    last = page.locator("#rv-items .line").last
    last.locator('input[data-f="name"]').fill("PEPSI 2L FP")
    last.locator('input[data-f="qty"]').fill("2")
    last.locator('input[data-f="unitPrice"]').fill("2,49")
    total_val = last.locator('input[data-f="total"]').input_value()
    check("qty x unit price auto-fills the total", total_val in ("4,98", "4.98"), total_val)
    auto = last.locator('select[data-f="productId"] option').first.inner_text()
    check("new line is auto-matched to the soda product", "Boisson gazeuse" in auto, auto)
    check("added line makes the receipt not add up", "warn" in page.get_attribute("#rv-summary", "class"))
    last.locator(".del-line").click()
    check("delete line", page.locator("#rv-items .line").count() == n0)
    first = page.locator("#rv-items .line").first
    first.locator('input[data-f="total"]').fill("9,99")
    check("arithmetic mismatch is highlighted", "warn" in first.get_attribute("class"))
    first.locator('input[data-f="total"]').fill("5,79")
    check("highlight clears after fixing", "warn" not in (first.get_attribute("class") or ""))
    page.click("#rv-save")
    page.wait_for_selector("#view-history:not([hidden])")
    check("saved receipt appears in history", page.locator(".receipt-card").count() == 1)
    saved = page.evaluate("GPC.state.receipts[0]")
    check("saved receipt kept the corrected values", saved["gst"] == 0.11 and saved["store"] == "Metro" and len(saved["items"]) == n0)
    page.click("#btn-clear"); page.wait_for_timeout(400)   # start the insights checks from the demo data only

    # ---------------- demo data + insights
    page.goto(URL + "#scan"); page.click("#btn-demo")
    page.wait_for_selector("#view-insights:not([hidden])")
    page.wait_for_timeout(700)
    n = page.evaluate("GPC.state.receipts.length")
    check("demo loads 7 receipts", n == 7, str(n))
    page.wait_for_selector("#toast", state="hidden", timeout=5000)
    page.screenshot(path=str(SHOTS / "03_insights.png"))
    page.screenshot(path=str(SHOTS / "03_insights_full.png"), full_page=True)
    page.evaluate("window.scrollTo(0, document.querySelector('#time-wrap').getBoundingClientRect().top + window.scrollY - 70)")
    page.wait_for_timeout(300)
    page.screenshot(path=str(SHOTS / "06_charts.png"))
    milk = page.locator(".cmp-card", has_text="Lait 2 L").first.inner_text()
    check("cheapest milk is Super C", "Le moins cher: Super C" in milk.replace("\u00a0", " ") or "moins cher : Super C" in milk.replace("\u00a0", " ") or "Super C" in milk.split("\n")[-1], milk.split("\n")[-1])

    # ---------------- filters: month + product in two steps
    page.click('[data-period="2026-09"]')
    page.fill("#f-search", "liqueur")
    page.wait_for_timeout(500)
    ans = page.inner_text("#answer")
    check("month + product filter answers the soda question", "Boisson gazeuse" in ans and "Maxi" in ans and "septembre" in ans, ans.replace("\n", " | ")[:160])
    page.fill("#f-search", "lait")
    page.wait_for_timeout(500)
    ans2 = page.inner_text("#answer")
    check("milk in September: 4 stores, Super C cheapest", "acheté 4 fois" in ans2 and "Le moins cher : Super C" in ans2.replace("\u00a0", " "), ans2.replace("\n", " | ")[:200])
    page.evaluate("window.scrollTo(0, document.querySelector('.filters').getBoundingClientRect().top + window.scrollY - 70)")
    page.wait_for_timeout(300)
    page.screenshot(path=str(SHOTS / "04_month_filter.png"))
    page.fill("#f-search", "")
    page.select_option("#f-product", "")
    page.click('[data-period="custom"]')
    page.fill("#f-from", "2026-10-01"); page.dispatch_event("#f-from", "change")
    page.fill("#f-to", "2026-10-31"); page.dispatch_event("#f-to", "change")
    page.wait_for_timeout(300)
    kpi = page.inner_text("#kpis")
    check("custom date range filters receipts", "\n3\n" in "\n" + kpi + "\n", kpi.replace("\n", " | "))

    # ---------------- export
    page.goto(URL + "#history"); page.wait_for_selector("#view-history:not([hidden])")
    with page.expect_download() as dl:
        page.click("#btn-xlsx")
    xlsx_path = "/tmp/gpc_export.xlsx"; dl.value.save_as(xlsx_path)
    with page.expect_download() as dl2:
        page.click("#btn-csv")
    csv_path = "/tmp/gpc_export.csv"; dl2.value.save_as(csv_path)
    rows = list(csv.DictReader(open(csv_path, encoding="utf-8-sig")))
    check("CSV export has every line", len(rows) == page.evaluate("GPC.state.receipts.reduce((a,r)=>a+r.items.length,0)"), f"{len(rows)} rows")
    try:
        import openpyxl
        wb = openpyxl.load_workbook(xlsx_path)
        check("Excel export has Items and Receipts sheets", {"Items", "Receipts"} <= set(wb.sheetnames), str(wb.sheetnames))
    except ImportError:
        check("Excel export downloaded", os.path.getsize(xlsx_path) > 1000)

    # ---------------- import (round trip)
    page.click("#btn-clear"); page.wait_for_timeout(400)
    check("delete all", page.evaluate("GPC.state.receipts.length") == 0)
    page.set_input_files("#in-import", xlsx_path); page.wait_for_timeout(1200)
    check("import Excel restores 7 receipts", page.evaluate("GPC.state.receipts.length") == 7)
    page.click("#btn-clear"); page.wait_for_timeout(400)
    page.set_input_files("#in-import", csv_path); page.wait_for_timeout(1200)
    check("import CSV restores 7 receipts", page.evaluate("GPC.state.receipts.length") == 7)
    tot = page.evaluate("GPC.state.receipts.reduce((a,r)=>a+(+r.total||0),0)")
    check("imported totals intact", abs(tot - 248.89) < 0.01, f"{tot:.2f}")

    # ---------------- language switch + persistence
    page.click('.lang-switch [data-lang="en"]')
    check("switch to English", "Insights" in page.inner_text(".bottom-nav"))
    page.click('.lang-switch [data-lang="es"]')
    check("switch to Spanish", "Análisis" in page.inner_text(".bottom-nav"))
    page.goto(URL + "#insights"); page.wait_for_timeout(800)
    check("language and data persist after reload", "Análisis" in page.inner_text(".bottom-nav") and page.evaluate("GPC.state.receipts.length") == 7)
    page.screenshot(path=str(SHOTS / "05_insights_es.png"))
    page.click('.lang-switch [data-lang="fr"]')

    check("no JavaScript errors", not errors, "; ".join(errors)[:300])
    browser.close()

failed = [r for r in results if not r[1]]
print(f"\n{len(results) - len(failed)}/{len(results)} checks passed")
sys.exit(1 if failed else 0)
