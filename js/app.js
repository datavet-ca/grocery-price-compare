/* Grocery Price Compare: main app. 100% client-side. */
(function () {
  "use strict";
  var P = window.ReceiptParser, C = window.Catalog, T = window.I18N.T;
  var SAMPLES = ["iga_levis_2026-09-05", "maxi_quebec_2026-09-12", "metro_levis_2026-09-19", "superc_quebec_2026-09-26",
                 "iga_levis_2026-10-03", "maxi_levis_2026-10-10", "metro_quebec_2026-10-17"];
  var STORES = ["IGA", "Maxi", "Metro", "Super C", "Walmart", "Costco", "Provigo", "Adonis", "Loblaws"];
  var STORE_COLORS = { "IGA": "#C8102E", "Maxi": "#E8A400", "Metro": "#1F4E9E", "Super C": "#2E8B57",
                       "Walmart": "#0071CE", "Costco": "#5A6F82", "Provigo": "#E2562B", "Adonis": "#7A4E9E", "Loblaws": "#333333" };
  var FALLBACK = ["#7B2035", "#1E4D3B", "#00838F", "#8D6E63", "#546E7A", "#C2185B"];

  var state = {
    lang: localStorage.getItem("gpc.lang") || "fr",
    receipts: [], draft: null, draftImage: null, worker: null, charts: [],
    filter: { period: "all", from: "", to: "", product: "", search: "" }
  };

  // ------------------------------------------------------------------ helpers
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function t(key, vars) {
    var s = (T[state.lang] && T[state.lang][key]) || T.en[key] || key;
    if (vars) Object.keys(vars).forEach(function (k) { s = s.split("{" + k + "}").join(vars[k]); });
    return s;
  }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function locale() { return window.I18N.LOCALES[state.lang] || "fr-CA"; }
  function money(v) {
    if (v == null || v === "" || isNaN(v)) return "–";
    return new Intl.NumberFormat(locale(), { style: "currency", currency: "CAD", currencyDisplay: "narrowSymbol" }).format(v);
  }
  function pct(v) { return new Intl.NumberFormat(locale(), { style: "percent", maximumFractionDigits: 0 }).format(v); }
  function decSep() { return state.lang === "en" ? "." : ","; }
  function fmtNum(v, digits) {
    if (v == null || v === "" || isNaN(v)) return "";
    var s = digits != null ? Number(v).toFixed(digits) : String(Math.round(v * 1000) / 1000);
    return s.replace(".", decSep());
  }
  function parseNum(s) { if (s == null || String(s).trim() === "") return null; return P.parseAmount(s); }
  function monthLabel(ym) {
    var p = ym.split("-");
    return new Intl.DateTimeFormat(locale(), { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(+p[0], +p[1] - 1, 1)));
  }
  function dateLabel(iso) {
    if (!iso) return t("unknownDate");
    var p = iso.split("-");
    return new Intl.DateTimeFormat(locale(), { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])));
  }
  function storeColor(s, i) { return STORE_COLORS[s] || FALLBACK[(i || 0) % FALLBACK.length]; }
  function uid() { return "r-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 7); }
  function toast(msg) {
    var el = $("#toast"); el.textContent = msg; el.hidden = false;
    clearTimeout(toast._t); toast._t = setTimeout(function () { el.hidden = true; }, 2600);
  }
  function productOf(it) {
    if (it.productId) return it.productId === "x" ? "x:" + C.cleanName(it.name) : it.productId;
    return C.match(it.name).id;
  }
  function itemsOf(r) { return (r.items || []).filter(function (it) { return (it.type || "item") === "item"; }); }

  // ------------------------------------------------------------------ i18n
  function applyI18n() {
    document.documentElement.lang = state.lang;
    $all("[data-i18n]").forEach(function (el) { el.textContent = t(el.getAttribute("data-i18n")); });
    $all("[data-i18n-ph]").forEach(function (el) { el.setAttribute("placeholder", t(el.getAttribute("data-i18n-ph"))); });
    $all(".lang-switch button").forEach(function (b) { b.setAttribute("aria-pressed", b.dataset.lang === state.lang ? "true" : "false"); });
    document.title = t("appName") + " · DataVet";
  }
  function setLang(l) {
    state.lang = l; localStorage.setItem("gpc.lang", l); applyI18n(); route();
  }

  // ------------------------------------------------------------------ routing
  var VIEWS = ["scan", "review", "history", "insights", "about"];
  function route() {
    var v = (location.hash || "#scan").slice(1);
    if (VIEWS.indexOf(v) === -1) v = "scan";
    if (v === "review" && !state.draft) v = "scan";
    VIEWS.forEach(function (name) { $("#view-" + name).hidden = name !== v; });
    $all(".bottom-nav a").forEach(function (a) { a.classList.toggle("active", a.getAttribute("href") === "#" + v); });
    if (v === "review") renderReview();
    if (v === "history") renderHistory();
    if (v === "insights") renderInsights();
    if (v === "scan") renderScan();
    window.scrollTo(0, 0);
  }
  function go(v) { if (location.hash === "#" + v) route(); else location.hash = v; }

  // ------------------------------------------------------------------ data
  function load() { return DB.all().then(function (rs) { state.receipts = rs || []; }); }

  function fromSkillJson(j) {
    var taxes = {};
    (j.taxes || []).forEach(function (x) { taxes[x.code] = x.amount; });
    return {
      id: "demo-" + j.receipt_id, store: j.store.name, location: j.store.location || "", date: j.date, time: j.time || "",
      subtotal: j.subtotal, gst: taxes.GST != null ? taxes.GST : null, qst: taxes.QST != null ? taxes.QST : null,
      hst: taxes.HST != null ? taxes.HST : null, total: j.total, payment: j.payment_method || "", source: "demo",
      createdAt: new Date().toISOString(),
      items: j.items.map(function (it) {
        return { name: it.raw_name, productId: null, qty: it.quantity, unit: it.unit === "kg" ? "kg" : (it.unit === "lb" ? "lb" : "each"),
                 unitPrice: it.unit_price, discount: it.discount || 0, total: it.total, type: it.line_type || "item",
                 taxCode: it.tax_code || null, conf: it.confidence, flags: it.flags || [] };
      })
    };
  }
  function loadDemo() {
    return fetch("data/demo.json").then(function (r) { return r.json(); }).then(function (arr) {
      return DB.putMany(arr.map(fromSkillJson));
    }).then(load).then(function () { toast(t("demoLoaded")); go("insights"); });
  }

  // ------------------------------------------------------------------ scan view + OCR
  function renderScan() {
    var grid = $("#sample-grid");
    if (!grid.childElementCount) {
      SAMPLES.forEach(function (s) {
        var b = document.createElement("button");
        b.className = "sample"; b.type = "button"; b.dataset.sample = s;
        var parts = s.split("_"), d = parts[2].slice(5).split("-");
        b.innerHTML = '<img loading="lazy" alt="" src="samples/' + s + '.png"><span>' + esc(parts[0].replace("superc", "Super C").toUpperCase()) + "</span><small>" + esc(d[1] + "/" + d[0]) + "</small>";
        b.addEventListener("click", function () { runOcrFromUrl("samples/" + s + ".png"); });
        grid.appendChild(b);
      });
    }
  }
  function setProgress(msg, frac) {
    var box = $("#ocr-progress");
    box.hidden = false;
    $("#ocr-status").textContent = msg;
    $("#ocr-bar").style.width = Math.round((frac || 0) * 100) + "%";
  }
  function hideProgress() { $("#ocr-progress").hidden = true; }
  function setBusy(b) { $all("#view-scan button, #view-scan label.btn").forEach(function (el) { el.classList.toggle("disabled", b); if (el.tagName === "BUTTON") el.disabled = b; }); }

  function getWorker() {
    if (state.worker) return state.worker;
    state.worker = Tesseract.createWorker(["fra", "eng"], 1, {
      logger: function (m) {
        if (!m || !m.status) return;
        if (m.status === "recognizing text") setProgress(t("ocrReading"), 0.25 + 0.75 * (m.progress || 0));
        else if (/language|traineddata/.test(m.status)) setProgress(t("ocrLang"), 0.05 + 0.15 * (m.progress || 0));
        else setProgress(t("ocrLoading"), 0.03);
      }
    }).then(function (w) {
      return w.setParameters({ tessedit_pageseg_mode: "6", preserve_interword_spaces: "1" }).then(function () { return w; });
    });
    state.worker.catch(function () { state.worker = null; });
    return state.worker;
  }

  function loadImage(src) {
    return new Promise(function (resolve, reject) {
      var img = new Image();
      img.onload = function () { resolve(img); };
      img.onerror = reject;
      img.src = src;
    });
  }
  function preprocess(img) {
    var w = img.naturalWidth, h = img.naturalHeight;
    var target = Math.min(2000, Math.max(1000, w));
    var scale = target / w;
    if (h * scale > 6000) scale = 6000 / h;
    var c = document.createElement("canvas");
    c.width = Math.round(w * scale); c.height = Math.round(h * scale);
    var ctx = c.getContext("2d");
    ctx.drawImage(img, 0, 0, c.width, c.height);
    var d = ctx.getImageData(0, 0, c.width, c.height), px = d.data;
    for (var i = 0; i < px.length; i += 4) {                         // grayscale + mild contrast
      var y = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
      y = Math.max(0, Math.min(255, (y - 128) * 1.25 + 128));
      px[i] = px[i + 1] = px[i + 2] = y;
    }
    ctx.putImageData(d, 0, 0);
    return c;
  }
  function runOcrFromUrl(url) {
    setBusy(true);
    setProgress(t("preparing"), 0.01);
    var imgEl;
    return loadImage(url).then(function (img) {
      imgEl = img;
      var canvas = preprocess(img);
      return getWorker().then(function (w) { return w.recognize(canvas); });
    }).then(function (res) {
      var data = res.data || {};
      var rows = (data.lines && data.lines.length)
        ? data.lines.map(function (l) { return { text: l.text, conf: l.confidence }; })
        : (data.text || "").split("\n").map(function (s) { return { text: s, conf: null }; });
      var parsed = P.parse(rows);
      setProgress(t("ocrDone"), 1);
      state.lastOcrText = data.text || "";
      openDraft({
        id: uid(), store: parsed.store, location: parsed.location, date: parsed.date, time: parsed.time,
        subtotal: parsed.subtotal, gst: parsed.gst, qst: parsed.qst, hst: parsed.hst, total: parsed.total,
        payment: parsed.payment, source: "ocr", notes: parsed.notes,
        items: parsed.items.map(function (it) { it.productId = null; return it; })
      }, imgEl.src, true);
    }).catch(function (e) {
      console.error(e); toast(t("ocrError")); hideProgress();
    }).then(function () { setBusy(false); setTimeout(hideProgress, 800); });
  }
  function onFile(ev) {
    var f = ev.target.files && ev.target.files[0];
    if (!f) return;
    var url = URL.createObjectURL(f);
    ev.target.value = "";
    runOcrFromUrl(url);
  }

  // ------------------------------------------------------------------ review
  function openDraft(r, imageUrl, isNew) {
    state.draft = JSON.parse(JSON.stringify(r));
    state.draft._isNew = !!isNew;
    state.draftImage = imageUrl || null;
    go("review");
  }
  function newManual() {
    openDraft({ id: uid(), store: "", location: "", date: new Date().toISOString().slice(0, 10), time: "",
                subtotal: null, gst: null, qst: null, hst: null, total: null, payment: "", source: "manual", notes: [],
                items: [{ name: "", productId: null, qty: 1, unit: "each", unitPrice: null, discount: 0, total: null, type: "item", taxCode: null, conf: null, flags: [] }] },
              null, true);
  }

  var PRODUCT_OPTIONS = null;
  function productOptionsHtml(it) {
    var auto = C.match(it.name || "");
    var opts = '<option value="">' + esc(t("autoProduct") + ": " + (auto.known ? C.label(auto.id, state.lang) : C.label(auto.id, state.lang) || "?")) + "</option>";
    var list = C.PRODUCTS.filter(function (p) { return !p.special; })
      .map(function (p) { return { id: p.id, l: p.l[state.lang] || p.l.en }; })
      .sort(function (a, b) { return a.l.localeCompare(b.l, locale()); });
    list.forEach(function (p) { opts += '<option value="' + p.id + '"' + (it.productId === p.id ? " selected" : "") + ">" + esc(p.l) + "</option>"; });
    opts += '<option value="x"' + (it.productId === "x" ? " selected" : "") + ">" + esc(t("otherProduct")) + "</option>";
    return opts;
  }

  function renderReview() {
    var r = state.draft; if (!r) return;
    $("#rv-store").value = r.store || "";
    $("#rv-location").value = r.location || "";
    $("#rv-date").value = r.date || "";
    ["subtotal", "gst", "qst", "hst", "total"].forEach(function (k) { $("#rv-" + k).value = fmtNum(r[k], 2); });
    $("#rv-hst-wrap").hidden = !(r.hst);
    var img = $("#rv-image"), tog = $("#rv-image-toggle");
    if (state.draftImage) { img.src = state.draftImage; tog.hidden = false; img.hidden = true; tog.textContent = t("showImage"); }
    else { img.hidden = true; tog.hidden = true; }
    $("#rv-date-note").hidden = !(r.notes && r.notes.indexOf("date_ambiguous") !== -1);
    renderItems();
  }

  function itemRowHtml(it, i) {
    var types = [["item", "tItem"], ["discount", "tDiscount"], ["deposit", "tDeposit"], ["bag", "tBag"]];
    var units = [["each", "uEach"], ["kg", "uKg"], ["lb", "uLb"]];
    var qd = it.unit === "each" ? null : 3;
    return '<div class="line" data-i="' + i + '">' +
      '<div class="line-top">' +
        '<input class="f-name" data-f="name" aria-label="' + esc(t("name")) + '" value="' + esc(it.name) + '">' +
        '<button type="button" class="icon-btn del-line" aria-label="' + esc(t("deleteLine")) + '" title="' + esc(t("deleteLine")) + '">✕</button>' +
      "</div>" +
      '<div class="line-grid">' +
        '<label><span>' + esc(t("qty")) + '</span><input data-f="qty" inputmode="decimal" value="' + esc(fmtNum(it.qty, qd)) + '"></label>' +
        '<label><span>' + esc(t("unit")) + '</span><select data-f="unit">' + units.map(function (u) { return '<option value="' + u[0] + '"' + (it.unit === u[0] ? " selected" : "") + ">" + esc(t(u[1])) + "</option>"; }).join("") + "</select></label>" +
        '<label><span>' + esc(t("unitPrice")) + '</span><input data-f="unitPrice" inputmode="decimal" value="' + esc(fmtNum(it.unitPrice, 2)) + '"></label>' +
        '<label><span>' + esc(t("total")) + '</span><input data-f="total" inputmode="decimal" value="' + esc(fmtNum(it.total, 2)) + '"></label>' +
      "</div>" +
      '<div class="line-grid two">' +
        '<label><span>' + esc(t("type")) + '</span><select data-f="type">' + types.map(function (x) { return '<option value="' + x[0] + '"' + ((it.type || "item") === x[0] ? " selected" : "") + ">" + esc(t(x[1])) + "</option>"; }).join("") + "</select></label>" +
        '<label' + ((it.type || "item") !== "item" ? " hidden" : "") + ' class="prod-wrap"><span>' + esc(t("product")) + '</span><select data-f="productId">' + productOptionsHtml(it) + "</select></label>" +
      "</div>" +
      '<div class="line-issues"></div>' +
      "</div>";
  }

  function renderItems() {
    var r = state.draft;
    $("#rv-items").innerHTML = r.items.map(itemRowHtml).join("");
    r.items.forEach(function (_, i) { updateLineState(i); });
    updateSummary();
  }

  function updateLineState(i) {
    var it = state.draft.items[i];
    var row = $('#rv-items .line[data-i="' + i + '"]'); if (!row) return;
    var iss = P.lineIssues(it);
    row.classList.toggle("warn", iss.length > 0);
    $(".line-issues", row).innerHTML = iss.map(function (k) { return '<span class="chip warn">' + esc(t("iss_" + k)) + "</span>"; }).join("");
  }

  function updateSummary() {
    var r = state.draft;
    var nLine = r.items.filter(function (it) { return P.lineIssues(it).length; }).length;
    var rIss = P.receiptIssues(r);
    var sum = r.items.reduce(function (a, it) { return a + (+it.total || 0); }, 0);
    $("#rv-sum").textContent = money(P.r2(sum));
    var msgs = rIss.map(function (x) { return t("iss_" + x.k, { sum: money(x.sum) }); });
    var n = nLine + rIss.length;
    var box = $("#rv-summary");
    box.className = "banner " + (n ? "warn" : "ok");
    box.innerHTML = "<strong>" + esc(n ? t("issues", { n: n }) : t("noIssues")) + "</strong>" + (msgs.length ? "<ul>" + msgs.map(function (m) { return "<li>" + esc(m) + "</li>"; }).join("") + "</ul>" : "");
  }

  function onItemInput(ev) {
    var el = ev.target, f = el.dataset.f; if (!f) return;
    var row = el.closest(".line"); var i = +row.dataset.i; var it = state.draft.items[i];
    if (f === "name") {
      it.name = el.value;
      var sel = $('select[data-f="productId"]', row);
      if (sel) { var auto = C.match(it.name); sel.options[0].textContent = t("autoProduct") + ": " + C.label(auto.id, state.lang); }
    } else if (f === "qty" || f === "unitPrice") {
      it[f] = parseNum(el.value);
      if ((it.type || "item") === "item" && it.qty != null && it.unitPrice != null) {
        it.total = P.r2(it.qty * it.unitPrice - (+it.discount || 0));
        $('input[data-f="total"]', row).value = fmtNum(it.total, 2);
      }
    } else if (f === "total") {
      it.total = parseNum(el.value);
    } else if (f === "unit") {
      it.unit = el.value;
    } else if (f === "productId") {
      it.productId = el.value || null;
    } else if (f === "type") {
      it.type = el.value;
      if (it.type === "discount" && it.total > 0) { it.total = -it.total; it.unitPrice = it.total; it.qty = 1; }
      renderItems(); return;
    }
    it.conf = (f === "name" || f === "qty" || f === "unitPrice" || f === "total") ? 1 : it.conf; // a human checked it
    updateLineState(i); updateSummary();
  }

  function saveDraft() {
    var r = state.draft;
    r.store = $("#rv-store").value.trim();
    r.location = $("#rv-location").value.trim();
    r.date = $("#rv-date").value;
    r.items = r.items.filter(function (it) { return (it.name || "").trim() || it.total; });
    r.items.forEach(function (it) {
      if (it.productId === "x") it.productId = "x:" + C.cleanName(it.name);
    });
    var rec = JSON.parse(JSON.stringify(r)); delete rec._isNew;
    rec.updatedAt = new Date().toISOString();
    if (!rec.createdAt) rec.createdAt = rec.updatedAt;
    return DB.put(rec).then(load).then(function () {
      state.draft = null; toast(t("saved")); go("history");
    });
  }

  // ------------------------------------------------------------------ history
  function renderHistory() {
    var list = $("#history-list");
    var rs = state.receipts.slice().sort(function (a, b) { return (b.date || "").localeCompare(a.date || ""); });
    $("#history-count").textContent = rs.length + " " + t("receipts");
    if (!rs.length) { list.innerHTML = '<p class="empty">' + esc(t("historyEmpty")) + "</p>"; return; }
    list.innerHTML = rs.map(function (r) {
      return '<div class="receipt-card" data-id="' + esc(r.id) + '">' +
        '<span class="pill" style="background:' + storeColor(r.store) + '">' + esc(r.store || t("untitledStore")) + "</span>" +
        '<div class="rc-main"><div class="rc-date">' + esc(dateLabel(r.date)) + (r.location ? " · " + esc(r.location) : "") +
        (r.source === "demo" ? ' <span class="chip">' + esc(t("demo")) + "</span>" : "") + "</div>" +
        '<div class="rc-sub">' + (r.items || []).length + " " + esc(t("lines")) + "</div></div>" +
        '<div class="rc-total">' + esc(money(r.total)) + "</div>" +
        '<div class="rc-actions"><button type="button" class="btn small ghost" data-act="edit">' + esc(t("edit")) + '</button>' +
        '<button type="button" class="btn small ghost danger" data-act="del">' + esc(t("del")) + "</button></div></div>";
    }).join("");
  }
  function onHistoryClick(ev) {
    var b = ev.target.closest("button[data-act]"); if (!b) return;
    var id = b.closest(".receipt-card").dataset.id;
    var r = state.receipts.filter(function (x) { return x.id === id; })[0]; if (!r) return;
    if (b.dataset.act === "edit") openDraft(r, null, false);
    if (b.dataset.act === "del" && confirm(t("confirmDelete"))) DB.remove(id).then(load).then(renderHistory);
  }

  // ------------------------------------------------------------------ export / import
  var COLS = ["receipt_id", "date", "store", "location", "line_no", "item_name", "product_id", "product", "category",
              "quantity", "unit", "unit_price", "discount", "line_total", "line_type", "tax_code",
              "receipt_subtotal", "receipt_gst", "receipt_qst", "receipt_hst", "receipt_total", "payment", "source"];
  function flatRows() {
    var rows = [];
    state.receipts.slice().sort(function (a, b) { return (a.date || "").localeCompare(b.date || ""); }).forEach(function (r) {
      (r.items || []).forEach(function (it, i) {
        var pid = productOf(it);
        rows.push({ receipt_id: r.id, date: r.date, store: r.store, location: r.location || "", line_no: i + 1,
          item_name: it.name, product_id: it.productId || "", product: C.label(pid, state.lang), category: C.categoryLabel(C.category(pid), state.lang),
          quantity: it.qty, unit: it.unit, unit_price: it.unitPrice, discount: it.discount || 0, line_total: it.total,
          line_type: it.type || "item", tax_code: it.taxCode || "", receipt_subtotal: r.subtotal, receipt_gst: r.gst,
          receipt_qst: r.qst, receipt_hst: r.hst, receipt_total: r.total, payment: r.payment || "", source: r.source || "" });
      });
    });
    return rows;
  }
  function stamp() { return new Date().toISOString().slice(0, 10); }
  function exportXlsx() {
    var wb = XLSX.utils.book_new();
    var receipts = state.receipts.map(function (r) {
      return { receipt_id: r.id, date: r.date, store: r.store, location: r.location || "", items: (r.items || []).length,
               subtotal: r.subtotal, gst: r.gst, qst: r.qst, hst: r.hst, total: r.total, payment: r.payment || "", source: r.source || "" };
    });
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(flatRows(), { header: COLS }), "Items");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(receipts), "Receipts");
    XLSX.writeFile(wb, "grocery-receipts-" + stamp() + ".xlsx");
  }
  function exportCsv() {
    var rows = flatRows();
    var q = function (v) { v = v == null ? "" : String(v); return /[",\n;]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    var csv = "\ufeff" + COLS.join(",") + "\n" + rows.map(function (r) { return COLS.map(function (c) { return q(r[c]); }).join(","); }).join("\n") + "\n";
    var blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    var a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "grocery-receipts-" + stamp() + ".csv";
    document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  function num0(v) { if (v === "" || v == null) return null; var n = typeof v === "number" ? v : P.parseAmount(v); return n == null || isNaN(n) ? null : n; }
  function importFile(ev) {
    var f = ev.target.files && ev.target.files[0]; if (!f) return;
    ev.target.value = "";
    f.arrayBuffer().then(function (buf) {
      var isCsv = /\.csv$/i.test(f.name);
      var wb = isCsv ? XLSX.read(new TextDecoder("utf-8").decode(buf).replace(/^\ufeff/, ""), { type: "string", raw: true })
                     : XLSX.read(buf, { type: "array" });
      var sh = wb.Sheets.Items || wb.Sheets[wb.SheetNames[0]];
      var rows = XLSX.utils.sheet_to_json(sh, { defval: "", raw: true });
      if (!rows.length || !("receipt_id" in rows[0]) || !("item_name" in rows[0])) throw new Error("format");
      var map = {};
      rows.forEach(function (row) {
        var id = String(row.receipt_id);
        var date = row.date;
        if (typeof date === "number") date = new Date(Math.round((date - 25569) * 864e5)).toISOString().slice(0, 10);
        if (!map[id]) map[id] = { id: id, store: String(row.store || ""), location: String(row.location || ""), date: String(date || ""), time: "",
          subtotal: num0(row.receipt_subtotal), gst: num0(row.receipt_gst), qst: num0(row.receipt_qst), hst: num0(row.receipt_hst),
          total: num0(row.receipt_total), payment: String(row.payment || ""), source: row.source === "demo" ? "demo" : "import",
          createdAt: new Date().toISOString(), items: [] };
        map[id].items.push({ name: String(row.item_name || ""), productId: row.product_id ? String(row.product_id) : null,
          qty: num0(row.quantity), unit: String(row.unit || "each"), unitPrice: num0(row.unit_price), discount: num0(row.discount) || 0,
          total: num0(row.line_total), type: String(row.line_type || "item"), taxCode: row.tax_code ? String(row.tax_code) : null, conf: null, flags: [] });
      });
      var list = Object.keys(map).map(function (k) { return map[k]; });
      return DB.putMany(list).then(load).then(function () { toast(t("imported", { n: list.length })); renderHistory(); });
    }).catch(function (e) { console.error(e); toast(t("importError")); });
  }

  // ------------------------------------------------------------------ insights
  function monthsPresent() {
    var s = {};
    state.receipts.forEach(function (r) { if (r.date) s[r.date.slice(0, 7)] = 1; });
    return Object.keys(s).sort();
  }
  function periodRange() {
    var f = state.filter;
    if (f.period === "all") return { from: "", to: "" };
    if (f.period === "custom") return { from: f.from, to: f.to };
    var p = f.period.split("-"), last = new Date(Date.UTC(+p[0], +p[1], 0)).getUTCDate();
    return { from: f.period + "-01", to: f.period + "-" + ("0" + last).slice(-2) };
  }
  function periodLabel() {
    var f = state.filter;
    if (f.period === "all") return t("allTime");
    if (f.period === "custom") return (f.from ? dateLabel(f.from) : "…") + " – " + (f.to ? dateLabel(f.to) : "…");
    return monthLabel(f.period);
  }
  function filteredReceipts() {
    var pr = periodRange();
    return state.receipts.filter(function (r) {
      if (pr.from && (!r.date || r.date < pr.from)) return false;
      if (pr.to && (!r.date || r.date > pr.to)) return false;
      return true;
    });
  }
  function observations(rs) {
    var out = [];
    rs.forEach(function (r) {
      itemsOf(r).forEach(function (it) {
        var q = +it.qty, tot = +it.total;
        if (!(q > 0) || !(tot > 0)) return;
        var unit = it.unit === "kg" || it.unit === "lb" ? it.unit : "each";
        var price = tot / q;
        if (unit === "lb") { price = price / 0.45359237; unit = "kg"; }
        out.push({ pid: productOf(it), unit: unit, store: r.store || "?", date: r.date || "", price: price, total: tot });
      });
    });
    return out;
  }
  function groupCompare(obs) {
    var g = {};
    obs.forEach(function (o) {
      var key = o.pid + "|" + o.unit;
      g[key] = g[key] || { pid: o.pid, unit: o.unit, stores: {}, n: 0 };
      var s = g[key].stores[o.store] = g[key].stores[o.store] || { sum: 0, n: 0 };
      s.sum += o.price; s.n += 1; g[key].n += 1;
    });
    return Object.keys(g).map(function (k) {
      var x = g[k];
      x.list = Object.keys(x.stores).map(function (s) { return { store: s, avg: x.stores[s].sum / x.stores[s].n, n: x.stores[s].n }; })
        .sort(function (a, b) { return a.avg - b.avg; });
      return x;
    }).sort(function (a, b) { return b.list.length - a.list.length || b.n - a.n || C.label(a.pid, state.lang).localeCompare(C.label(b.pid, state.lang)); });
  }

  function renderFilters() {
    var months = monthsPresent();
    var chips = [["all", t("allTime")]].concat(months.map(function (m) { return [m, monthLabel(m)]; })).concat([["custom", t("custom")]]);
    $("#period-chips").innerHTML = chips.map(function (c) {
      return '<button type="button" class="chip-btn' + (state.filter.period === c[0] ? " on" : "") + '" data-period="' + c[0] + '">' + esc(c[1]) + "</button>";
    }).join("");
    $("#custom-range").hidden = state.filter.period !== "custom";
    $("#f-from").value = state.filter.from; $("#f-to").value = state.filter.to;

    // product select: products present in the data, filtered by search text
    var all = observations(state.receipts);
    var seen = {}; all.forEach(function (o) { seen[o.pid] = (seen[o.pid] || 0) + 1; });
    var q = C.stripAccents(state.filter.search || "").toLowerCase().trim();
    var ids = Object.keys(seen).filter(function (id) { return !q || C.searchText(id).indexOf(q) !== -1; })
      .sort(function (a, b) { return C.label(a, state.lang).localeCompare(C.label(b, state.lang), locale()); });
    var sel = $("#f-product");
    sel.innerHTML = '<option value="">' + esc(t("allProducts")) + "</option>" + ids.map(function (id) {
      return '<option value="' + esc(id) + '"' + (state.filter.product === id ? " selected" : "") + ">" + esc(C.label(id, state.lang)) + "</option>";
    }).join("");
  }

  function destroyCharts() { state.charts.forEach(function (c) { c.destroy(); }); state.charts = []; }

  function renderInsights() {
    destroyCharts();
    var has = state.receipts.length > 0;
    $("#insights-empty").hidden = has;
    $("#insights-body").hidden = !has;
    if (!has) return;
    renderFilters();
    var rs = filteredReceipts();
    var obsAll = observations(rs);
    var pf = state.filter.product;
    var obs = pf ? obsAll.filter(function (o) { return o.pid === pf; }) : obsAll;

    // KPIs (period)
    var spent = rs.reduce(function (a, r) { return a + (+r.total || 0); }, 0);
    $("#kpis").innerHTML = [[money(spent), t("spent")], [String(rs.length), t("nReceipts")], [money(rs.length ? spent / rs.length : 0), t("avgBasket")]]
      .map(function (k) { return '<div class="kpi"><div class="v">' + esc(k[0]) + '</div><div class="l">' + esc(k[1]) + "</div></div>"; }).join("");

    // Answer card for a selected product
    var ans = $("#answer");
    if (pf) {
      ans.hidden = false;
      var label = C.label(pf, state.lang);
      if (!obs.length) ans.innerHTML = "<h3>" + esc(t("answerTitle")) + "</h3><p>" + esc(t("answerNone")) + "</p>";
      else {
        var grp = groupCompare(obs)[0];
        var best = grp.list[0], worst = grp.list[grp.list.length - 1];
        var unitS = grp.unit === "kg" ? t("perKg") : "";
        var lines = obs.slice().sort(function (a, b) { return a.date.localeCompare(b.date); }).map(function (o) {
          return "<li><span>" + esc(dateLabel(o.date)) + '</span> <span class="pill sm" style="background:' + storeColor(o.store) + '">' + esc(o.store) + "</span> <strong>" + esc(money(o.price)) + unitS + "</strong></li>";
        }).join("");
        var diff = grp.list.length > 1 ? " " + esc(t("diffVs", { amt: money(worst.avg - best.avg), pct: pct((worst.avg - best.avg) / worst.avg), store: worst.store })) : "";
        ans.innerHTML = "<h3>" + esc(t("answerTitle")) + "</h3><p>" + esc(t("answerText", { product: label, period: periodLabel(), n: obs.length })) + "</p>" +
          '<ul class="obs">' + lines + "</ul>" +
          '<p class="best-line">🏷️ ' + esc(t("answerCheapest", { store: best.store, price: money(best.avg) + unitS })) + diff + "</p>";
      }
    } else ans.hidden = true;

    // Comparison cards
    var groups = groupCompare(obs);
    $("#compare-list").innerHTML = groups.map(function (g) {
      var best = g.list[0], worst = g.list[g.list.length - 1], unitS = g.unit === "kg" ? t("perKg") : "";
      var max = worst.avg || 1;
      var rows = g.list.map(function (s, i) {
        return '<div class="bar-row"><span class="pill sm" style="background:' + storeColor(s.store) + '">' + esc(s.store) + '</span>' +
          '<div class="bar"><div style="width:' + Math.max(8, Math.round(100 * s.avg / max)) + "%;background:" + storeColor(s.store) + '"></div></div>' +
          '<span class="bar-v' + (i === 0 && g.list.length > 1 ? " best" : "") + '">' + esc(money(s.avg)) + unitS + "</span></div>";
      }).join("");
      var foot = g.list.length > 1
        ? '<div class="cmp-foot"><span class="badge">' + esc(t("cheapest")) + (state.lang === "fr" ? " : " : ": ") + esc(best.store) + "</span> " + esc(t("diffVs", { amt: money(worst.avg - best.avg), pct: pct((worst.avg - best.avg) / worst.avg), store: worst.store })) + "</div>"
        : '<div class="cmp-foot muted">' + esc(t("onlyOneStore")) + "</div>";
      return '<div class="cmp-card"><div class="cmp-head"><strong>' + esc(C.label(g.pid, state.lang)) + '</strong><span class="muted">' + esc(C.categoryLabel(C.category(g.pid), state.lang)) + "</span></div>" + rows + foot + "</div>";
    }).join("") || '<p class="empty">' + esc(t("answerNone")) + "</p>";

    // Price over time chart: selected product, or the most compared product
    var target = pf ? groups[0] : groups.filter(function (g) { return g.list.length > 1; })[0] || groups[0];
    $("#time-wrap").hidden = !target;
    if (target) {
      $("#time-product").textContent = C.label(target.pid, state.lang) + (target.unit === "kg" ? " (" + t("perKg").replace("/", "") + ")" : "");
      var tObs = obsAll.filter(function (o) { return o.pid === target.pid && o.unit === target.unit; });
      var dates = Array.from(new Set(tObs.map(function (o) { return o.date; }))).sort();
      var stores = Array.from(new Set(tObs.map(function (o) { return o.store; })));
      state.charts.push(new Chart($("#chart-time"), {
        type: "line",
        data: { labels: dates.map(dateLabel), datasets: stores.map(function (s, i) {
          return { label: s, borderColor: storeColor(s, i), backgroundColor: storeColor(s, i), spanGaps: true, tension: 0.2, pointRadius: 4,
                   data: dates.map(function (d) { var m = tObs.filter(function (o) { return o.date === d && o.store === s; }); return m.length ? P.r2(m[0].price) : null; }) };
        }) },
        options: chartOpts(true)
      }));
    }

    // Spending by store / by month (period)
    var byStore = {}; rs.forEach(function (r) { byStore[r.store || "?"] = (byStore[r.store || "?"] || 0) + (+r.total || 0); });
    var sk = Object.keys(byStore).sort(function (a, b) { return byStore[b] - byStore[a]; });
    state.charts.push(new Chart($("#chart-store"), {
      type: "bar",
      data: { labels: sk, datasets: [{ data: sk.map(function (k) { return P.r2(byStore[k]); }), backgroundColor: sk.map(function (s, i) { return storeColor(s, i); }), borderRadius: 6 }] },
      options: Object.assign(chartOpts(false), { indexAxis: "y" })
    }));
    var byMonth = {}; rs.forEach(function (r) { if (r.date) { var m = r.date.slice(0, 7); byMonth[m] = (byMonth[m] || 0) + (+r.total || 0); } });
    var mk = Object.keys(byMonth).sort();
    state.charts.push(new Chart($("#chart-month"), {
      type: "bar",
      data: { labels: mk.map(monthLabel), datasets: [{ data: mk.map(function (k) { return P.r2(byMonth[k]); }), backgroundColor: "#1E4D3B", borderRadius: 6 }] },
      options: chartOpts(false)
    }));
  }
  function chartOpts(legend) {
    return {
      responsive: true, maintainAspectRatio: false, animation: false,
      plugins: { legend: { display: legend, position: "bottom", labels: { boxWidth: 12, font: { size: 12 } } },
                 tooltip: { callbacks: { label: function (c) { return (c.dataset.label ? c.dataset.label + ": " : "") + money(c.parsed.x != null && c.chart.options.indexAxis === "y" ? c.parsed.x : c.parsed.y); } } } },
      scales: { x: { grid: { display: false }, ticks: { font: { size: 11 } } }, y: { grid: { color: "#EEF0EC" }, ticks: { font: { size: 11 } } } }
    };
  }

  // ------------------------------------------------------------------ wiring
  function init() {
    applyI18n();
    $all(".lang-switch button").forEach(function (b) { b.addEventListener("click", function () { setLang(b.dataset.lang); }); });
    $("#in-camera").addEventListener("change", onFile);
    $("#in-gallery").addEventListener("change", onFile);
    $("#btn-demo").addEventListener("click", loadDemo);
    $("#btn-manual").addEventListener("click", newManual);
    $("#rv-items").addEventListener("input", onItemInput);
    $("#rv-items").addEventListener("change", function (ev) { if (ev.target.tagName === "SELECT") onItemInput(ev); });
    $("#rv-items").addEventListener("click", function (ev) {
      var b = ev.target.closest(".del-line"); if (!b) return;
      state.draft.items.splice(+b.closest(".line").dataset.i, 1); renderItems();
    });
    $("#rv-add").addEventListener("click", function () {
      state.draft.items.push({ name: "", productId: null, qty: 1, unit: "each", unitPrice: null, discount: 0, total: null, type: "item", taxCode: null, conf: null, flags: [] });
      renderItems();
      var rows = $all("#rv-items .f-name"); rows[rows.length - 1].focus();
    });
    ["subtotal", "gst", "qst", "hst", "total"].forEach(function (k) {
      $("#rv-" + k).addEventListener("input", function (e) { state.draft[k] = parseNum(e.target.value); updateSummary(); });
    });
    ["store", "location", "date"].forEach(function (k) {
      $("#rv-" + k).addEventListener("input", function (e) { state.draft[k] = e.target.value; updateSummary(); });
    });
    $("#rv-image-toggle").addEventListener("click", function () {
      var img = $("#rv-image"); img.hidden = !img.hidden; this.textContent = t(img.hidden ? "showImage" : "hideImage");
    });
    $("#rv-save").addEventListener("click", saveDraft);
    $("#rv-cancel").addEventListener("click", function () { state.draft = null; go("scan"); });
    $("#store-list").innerHTML = STORES.map(function (s) { return '<option value="' + s + '">'; }).join("");
    $("#history-list").addEventListener("click", onHistoryClick);
    $("#btn-xlsx").addEventListener("click", exportXlsx);
    $("#btn-csv").addEventListener("click", exportCsv);
    $("#in-import").addEventListener("change", importFile);
    $("#btn-clear").addEventListener("click", function () { if (confirm(t("confirmDeleteAll"))) DB.clear().then(load).then(renderHistory); });
    $("#period-chips").addEventListener("click", function (ev) {
      var b = ev.target.closest("[data-period]"); if (!b) return;
      state.filter.period = b.dataset.period; renderInsights();
    });
    $("#f-from").addEventListener("change", function (e) { state.filter.from = e.target.value; renderInsights(); });
    $("#f-to").addEventListener("change", function (e) { state.filter.to = e.target.value; renderInsights(); });
    $("#f-product").addEventListener("change", function (e) { state.filter.product = e.target.value; renderInsights(); });
    $("#f-search").addEventListener("input", function (e) {
      state.filter.search = e.target.value;
      var q = C.stripAccents(state.filter.search).toLowerCase().trim();
      if (q) {
        var cur = state.filter.product && C.searchText(state.filter.product).indexOf(q) !== -1;
        if (!cur) {
          var all = observations(state.receipts).map(function (o) { return o.pid; });
          var hits = Array.from(new Set(all)).filter(function (id) { return C.searchText(id).indexOf(q) !== -1; })
            .sort(function (a, b) { return C.label(a, state.lang).localeCompare(C.label(b, state.lang), locale()); });
          state.filter.product = hits.length ? hits[0] : state.filter.product;
        }
      }
      renderInsights();
      var si = $("#f-search"); si.focus();
    });
    window.addEventListener("hashchange", route);
    DB.persist();
    load().then(route);
  }
  document.addEventListener("DOMContentLoaded", init);
  window.GPC = { state: state, loadDemo: loadDemo };
})();
