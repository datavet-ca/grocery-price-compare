# Grocery Price Compare · Comparateur d'épicerie

**Snap a grocery receipt, check what was read, and see which store sells each product for less.**
A free web app that runs entirely on your phone: no account, no server, no AI, no API keys.

**▶ Live app: https://datavet-ca.github.io/grocery-price-compare/**

Built for Québec grocery receipts (IGA, Maxi, Metro, Super C, Walmart, Costco, Provigo): French
abbreviations, decimal commas, TPS/TVQ (GST/QST), container deposits (*consigne*), member discounts
(*rabais*), weighed produce (`1,120 kg @ 1,74 $/kg`) and multipliers (`(2) LAIT`).

| Scan | Review & fix | Month + product filter | Charts |
|---|---|---|---|
| ![Main screen](docs/01_main.png) | ![Review table](docs/02_review.png) | ![Month filter](docs/04_month_filter.png) | ![Charts](docs/06_charts.png) |

*Screenshots use the synthetic demo data (iPhone-size viewport).*

## What it does

1. **Capture**: take a photo of a receipt or pick an image. Tesseract.js reads it **in the browser**
   (French + English), with a progress bar.
2. **Parse**: Québec-specific rules detect the store, date, line items, quantities, weighed items,
   discounts, deposits, bags, subtotal, TPS/TVQ and total. French product abbreviations are matched to
   a product catalog (`QUEBON LAIT HOMO`, `NAT LACTANTIA LAIT 2L` → *Lait 2 L*).
3. **Review**: an editable list of lines before saving. Lines where *quantity × unit price ≠ total* or
   that the OCR read with low confidence are highlighted, and the receipt is checked against the printed
   subtotal and total. Fix any value, change the product, add or delete lines. Typing a quantity or unit
   price recalculates the line total.
4. **History**: saved in the browser's IndexedDB on the device. Export to **Excel** (SheetJS) or **CSV**,
   and import the same files to restore a backup or move to a new phone.
5. **Insights**:
   - the same product across stores, the cheapest store, and the difference in $ and %;
   - price over time per product (Chart.js);
   - spending by store and by month;
   - filters by month or custom date range and by product (search accepts French, English and Spanish
     words: *liqueur*, *soda*, *gaseosa*…). "How much was soda in March and where was it cheapest?"
     takes two taps: the month chip, then the product.
6. **Demo**: "Try with demo data" loads 7 synthetic receipts; the 7 synthetic receipt images are included
   to try the OCR.
7. **Languages**: French (default), English, Spanish.

## Privacy

Your receipts never leave your phone. They are stored in the browser's IndexedDB, and there is no
backend, analytics or tracking. The only network requests are the static files of this site and, the first time
you scan, the Tesseract.js worker, engine and French/English language data from the jsDelivr CDN.
Clearing the browser's site data deletes the history, so export an Excel copy now and then.

## OCR accuracy on the sample receipts

Measured with `tests/e2e_test.py` (headless Chromium, mobile viewport), comparing what the app reads
with the known values of the 7 synthetic receipts:

| Receipt | Store | Date | Subtotal | GST | QST | Total | Lines exact |
|---|---|---|---|---|---|---|---|
| IGA 2026-09-05 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | 7/7 |
| IGA 2026-10-03 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | 7/7 |
| Maxi 2026-10-10 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | 7/7 |
| Maxi 2026-09-12 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | 7/7 |
| Metro 2026-09-19 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | 8/8 |
| Metro 2026-10-17 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | 7/7 |
| Super C 2026-09-26 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | 6/6 |

These are **clean, computer-generated images**. Real phone photos (curved, faded thermal paper, shadows)
will have more errors; that is what the review screen is for.

## Run it locally

It is a static site. Any web server works:

```bash
python -m http.server 8765
# open http://localhost:8765/
```

### Tests

```bash
node tests/parser.test.js                      # parser + catalog unit tests
pip install playwright openpyxl && python -m playwright install chromium
python tests/e2e_test.py http://localhost:8765/   # end-to-end, mobile viewport
```

The end-to-end test covers the demo data, OCR on all 7 sample images (one through the upload input),
the edit/save flow, the arithmetic warnings, month/product/date-range filters, Excel and CSV export,
import, the language switch and persistence after a reload.

## Tech

- Plain HTML, CSS and JavaScript (no build step), hosted on GitHub Pages
- [Tesseract.js](https://github.com/naptha/tesseract.js) 5 (OCR in a Web Worker, WebAssembly)
- IndexedDB for storage
- [Chart.js](https://www.chartjs.org/) 4 for charts
- [SheetJS](https://sheetjs.com/) for Excel/CSV export and import
- Parsing rules ported from [Receipt-o-Matic](https://github.com/datavet-ca/Receipt-o-Matic)

```
index.html            app shell (views: scan, review, history, insights, about)
css/app.css           mobile-first styles
js/parser.js          receipt text → items, taxes, totals (+ arithmetic checks)
js/catalog.js         product catalog, synonyms and categories (edit to add products)
js/i18n.js            French / English / Spanish strings
js/db.js              IndexedDB wrapper
js/app.js             UI, OCR, review, history, export/import, insights
data/demo.json        7 synthetic receipts
samples/*.png         matching synthetic receipt images
vendor/               Chart.js, SheetJS, Tesseract.js loader
tests/                parser unit tests (Node) and end-to-end test (Playwright)
```

## Limitations

- OCR quality depends on the photo. Flat, well-lit, straight photos work best; expect to fix a few
  values on real receipts.
- The parser targets the common Québec receipt layout. Unusual layouts may need more manual edits.
- Product matching uses a keyword catalog (`js/catalog.js`); products not in the catalog keep their
  printed name and are only compared when the printed names match.
- Package sizes are not converted (500 g vs 1 kg); compare like with like. Weighed items are compared
  per kg (lb is converted).
- Separate discount lines are not allocated to specific products.
- Data lives in one browser on one device. Use Excel export/import for backups; private/incognito tabs
  do not keep data.
- The first scan needs an internet connection to download the OCR engine and language data (about 10 MB
  that the browser caches afterwards).

## Résumé (français)

Application web gratuite pour photographier vos reçus d'épicerie, vérifier la lecture et comparer le prix
d'un même produit entre IGA, Maxi, Metro, Super C et d'autres. La lecture (OCR) se fait dans le navigateur
et les données restent sur votre téléphone. Aucun compte, aucun serveur. Export et import Excel/CSV.
**Ouvrir l'application : https://datavet-ca.github.io/grocery-price-compare/**

## Resumen (español)

App web gratuita para tomar foto a tus recibos de mercado, revisar lo leído y comparar el precio de un
mismo producto entre IGA, Maxi, Metro, Super C y otras tiendas. La lectura (OCR) ocurre en el navegador y
los datos se quedan en tu teléfono. Sin cuenta ni servidor. Exporta e importa en Excel/CSV.
**Abrir la app: https://datavet-ca.github.io/grocery-price-compare/**

## Credits and licence

Built by DataVet ([Sebastian Garcia](https://github.com/datavet-ca)), based on the Receipt-o-Matic
project by Sebastian Garcia and Luisa Vargas. MIT licence, see [LICENSE](LICENSE).
Bundled libraries keep their own licences: Chart.js (MIT), SheetJS Community Edition (Apache-2.0),
Tesseract.js (Apache-2.0).
