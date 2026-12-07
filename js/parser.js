/* Receipt text parser for Québec grocery receipts.
   Ported from Receipt-o-Matic scripts/ocr_fallback.py and reference/french_abbreviations.md.
   Input: OCR lines [{text, conf}] (conf 0-100) or a plain string.
   Output: a draft receipt {store, location, date, time, subtotal, gst, qst, hst, total, payment, items[], notes[]}.
   It is a heuristic parser: the review screen exists to fix what it gets wrong. */
(function (g) {
  "use strict";
  var strip = function (s) { return String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, ""); };

  var STORES = [
    [/\bIGA\b/, "IGA"], [/\bMAXI\b/, "Maxi"], [/\bMETRO\b/, "Metro"], [/SUPER\s*C\b/, "Super C"],
    [/WAL[\s-]?MART/, "Walmart"], [/COSTCO/, "Costco"], [/PROVIGO/, "Provigo"], [/\bADONIS\b/, "Adonis"],
    [/LOBLAWS/, "Loblaws"], [/\bL[\s']?INTERMARCHE/, "Intermarché"], [/\bAVRIL\b/, "Avril"]
  ];
  var AMT = "(-?\\s?\\$?\\s?\\d{1,4}(?:[ .]\\d{3})*[.,]\\d{2}\\s?-?)\\s*\\$?\\s*([A-Z]{1,2})?\\s*$";
  var RE_AMOUNT_END = new RegExp(AMT, "i");
  var RE_WEIGHT = /(\d+[.,]\d{1,3})\s*(kg|lb|g)\s*[@a]\s*\$?\s*(\d+[.,]\d{2})\s*\$?\s*\/\s*(kg|lb|g)/i;
  var RE_QTY_AT = /^\s*(\d{1,3})\s*[@xX×]\s*\$?\s*(\d+[.,]\d{2})/;
  var RE_MULT_PAREN = /^\((\d+)\)\s*/;
  var RE_MULT_X = /^(\d+)\s*[xX×]\s+/;
  var RE_SUBTOTAL = /S[O0]US[\s\-_.]*T[O0]TAL|SUB[\s\-]*T[O0]TAL/;
  var RE_TOTAL = /^\s*T[O0]TAL\b/;
  var RE_GST = /\bTPS\b|\bGST\b/;
  var RE_QST = /\bTVQ\b|\bQST\b/;
  var RE_HST = /\bTVH\b|\bHST\b/;
  var RE_DATE = /\b(\d{1,4})[\/.-](\d{1,2})[\/.-](\d{2,4})\b/;
  var RE_TIME = /\b(\d{1,2}):(\d{2})(?::\d{2})?\b/;
  var RE_PAYMENT = /DEBIT|CREDIT|COMPTANT|ARGENT|CASH|VISA|MASTERCARD|INTERAC|AMEX/;
  var RE_DISCOUNT = /RABAIS|ECONOMIE|ESCOMPTE|DISCOUNT|COUPON|PRIX MEMBRE|REDUCTION/;
  var RE_DEPOSIT = /CONSIGNE|DEPOT|DEPOSIT|\bDEP\b/;
  var RE_BAG = /\bSAC\b|\bSACS\b|\bBAG\b/;
  var RE_NOISE = /MERCI|THANK|EXEMPLE|FICTIVE|SYNTH|BIENVENUE|VOUS AVEZ|ECONOMIES TOTALES|TOTAL SAVINGS|POINTS|AU ?REVOIR|MONNAIE|CHANGE|NO TPS|NO TVQ|GST\/HST|TPS\/TVH|#TPS|#TVQ|CAISSE|CAISSIER|TRANS|AUTOR|APPROUV|TELEPHONE|TEL\b|WWW\.|HTTP/;

  function parseAmount(s) {
    s = String(s).replace(/[\s\u00a0$]/g, "");
    var neg = /^-|-$/.test(s);
    s = s.replace(/^-|-$/g, "");
    if (s.indexOf(",") !== -1 && s.indexOf(".") !== -1) {
      s = s.lastIndexOf(",") > s.lastIndexOf(".") ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
    } else {
      s = s.replace(",", ".");
    }
    var v = parseFloat(s);
    if (isNaN(v)) return null;
    return neg ? -v : v;
  }
  function num(s) { return parseFloat(String(s).replace(",", ".")); }
  function r2(x) { return Math.round((x + Number.EPSILON) * 100) / 100; }
  function r3(x) { return Math.round((x + Number.EPSILON) * 1000) / 1000; }

  function taxCode(code) {
    if (!code) return null;
    code = code.toUpperCase();
    if (code === "FP" || code === "TF" || code === "GP") return "FP";
    if (code === "F" || code === "G") return "F";
    if (code === "P" || code === "Q") return "P";
    return null;
  }

  function detectStore(lines) {
    var zones = [lines.slice(0, 8).join("\n"), lines.join("\n")];
    for (var z = 0; z < zones.length; z++) {
      var up = strip(zones[z]).toUpperCase();
      for (var i = 0; i < STORES.length; i++) if (STORES[i][0].test(up)) return STORES[i][1];
    }
    return "";
  }

  function detectLocation(lines) {
    for (var i = 0; i < Math.min(lines.length, 10); i++) {
      var m = lines[i].trim().match(/^([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ .'\-]+?)[\s,]*\(?(QC|QUEBEC|QUÉBEC|ON)\)?\s*$/i);
      if (m) {
        var name = m[1].trim();
        var up = strip(name).toUpperCase();
        if (!STORES.some(function (s) { return s[0].test(up); })) {
          return name.toLowerCase().replace(/(^|[\s\-])\S/g, function (c) { return c.toUpperCase(); });
        }
      }
    }
    return "";
  }

  function detectDate(text) {
    var m = text.match(RE_DATE);
    if (!m) return { date: "", ambiguous: false };
    var a = m[1], b = parseInt(m[2], 10), c = m[3];
    var y, mo, d;
    if (a.length === 4) { y = +a; mo = b; d = +c; }                 // YYYY-MM-DD
    else {
      d = +a; mo = b; y = +c;                                       // DD/MM/YYYY (Québec)
      if (y < 100) y += 2000;
      if (mo > 12 && d <= 12) { var t = d; d = mo; mo = t; }        // MM/DD/YYYY fallback
    }
    var ambiguous = a.length !== 4 && d <= 12 && mo <= 12 && d !== mo;
    var dt = new Date(Date.UTC(y, mo - 1, d));
    if (isNaN(dt) || dt.getUTCMonth() !== mo - 1 || y < 2000 || y > 2100) return { date: "", ambiguous: false };
    return { date: dt.toISOString().slice(0, 10), ambiguous: ambiguous };
  }

  function classify(up, amount) {
    if (RE_DEPOSIT.test(up)) return "deposit";
    if (RE_BAG.test(up)) return "bag";
    if (amount < 0 || RE_DISCOUNT.test(up)) return "discount";
    return "item";
  }

  function makeItem(name, qty, unit, unitPrice, total, tax, conf, flags) {
    return { name: name, qty: qty, unit: unit, unitPrice: r2(unitPrice), discount: 0, total: r2(total),
             type: "item", taxCode: tax, conf: conf, flags: flags || [] };
  }

  function parse(input) {
    var rows = typeof input === "string"
      ? input.split(/\r?\n/).map(function (t) { return { text: t, conf: null }; })
      : input.slice();
    rows = rows.map(function (r) { return { text: String(r.text || "").replace(/\s+$/, ""), conf: r.conf }; })
               .filter(function (r) { return r.text.trim(); });
    var texts = rows.map(function (r) { return r.text; });
    var full = texts.join("\n");
    var res = { store: detectStore(texts), location: detectLocation(texts), date: "", time: "",
                subtotal: null, gst: null, qst: null, hst: null, total: null, payment: "", items: [], notes: [] };
    var d = detectDate(full);
    res.date = d.date;
    if (d.ambiguous) res.notes.push("date_ambiguous");
    var mt = full.match(RE_TIME);
    if (mt && +mt[1] < 24) res.time = ("0" + mt[1]).slice(-2) + ":" + mt[2];

    var inTotals = false, pending = null;
    function confOf(r) { return r.conf == null ? null : Math.max(0, Math.min(1, r.conf / 100)); }

    for (var i = 0; i < rows.length; i++) {
      var s = rows[i].text.trim();
      var up = strip(s).toUpperCase();
      var conf = confOf(rows[i]);
      var am = s.match(RE_AMOUNT_END);
      var amount = am ? parseAmount(am[1]) : null;

      if (RE_SUBTOTAL.test(up)) { inTotals = true; pending = null; if (amount != null) res.subtotal = amount; continue; }
      if (RE_GST.test(up) && amount != null) { res.gst = amount; inTotals = true; continue; }
      if (RE_QST.test(up) && amount != null) { res.qst = amount; inTotals = true; continue; }
      if (RE_HST.test(up) && amount != null) { res.hst = amount; inTotals = true; continue; }
      if (RE_TOTAL.test(up)) { if (amount != null && res.total == null) res.total = amount; inTotals = true; continue; }
      if (RE_PAYMENT.test(up)) {
        var pm = up.match(RE_PAYMENT)[0];
        res.payment = pm.charAt(0) + pm.slice(1).toLowerCase();
        inTotals = true; continue;
      }
      if (inTotals || RE_NOISE.test(up)) continue;
      if (RE_DATE.test(s) && !am) continue;
      if (/\((QC|QU[EÉ]BEC)\)/i.test(s)) continue;
      if (!am && STORES.some(function (st) { return st[0].test(up); })) continue;

      // weighed item: "BANANES 1,120 kg @ 1,74 $/kg 1,95" or name on previous line
      var mw = s.match(RE_WEIGHT);
      if (mw && amount != null) {
        var before = s.slice(0, mw.index).trim();
        var nm = before || (pending ? pending.text : "");
        var qty = num(mw[1]), per = num(mw[3]);
        var c2 = pending && !before ? minConf(pending.conf, conf) : conf;
        var it = makeItem((nm ? nm + "  " : "") + mw[0].trim(), qty, mw[2].toLowerCase() === "lb" ? "lb" : "kg",
                          per, amount, taxCode(am[2]), c2, []);
        if (!nm) it.flags.push("name_missing");
        res.items.push(it); pending = null; continue;
      }
      // "2 @ 4,97   9,94" on the line after the name
      var mq = s.match(RE_QTY_AT);
      if (mq && pending && amount != null) {
        var q = +mq[1];
        res.items.push(makeItem(pending.text, q, "each", num(mq[2]), amount, taxCode(am[2]), minConf(pending.conf, conf), []));
        pending = null; continue;
      }
      if (!am) {
        if (s.length >= 3 && /[A-Za-zÀ-ÿ]{2}/.test(s)) pending = { text: s, conf: conf };
        continue;
      }
      var name = s.slice(0, am.index).trim().replace(/[ .:]+$/, "");
      if (!name || !/[A-Za-zÀ-ÿ]/.test(name)) {
        if (pending && amount != null) { name = pending.text; conf = minConf(pending.conf, conf); }
        else continue;
      }
      var tc = taxCode(am[2]);
      var mf = name.match(/\s(FP|TF|F|P)$/);
      if (mf) tc = taxCode(mf[1]);
      var qn = 1, flags = [];
      var mm = name.match(RE_MULT_PAREN) || name.match(RE_MULT_X);
      if (mm) { qn = +mm[1] || 1; flags.push("qty_from_prefix"); }
      var type = classify(strip(name).toUpperCase(), amount);
      var item = makeItem(name, qn, "each", qn ? amount / qn : amount, amount, tc, conf, flags);
      item.type = type;
      if (type === "discount" && amount > 0) { item.unitPrice = -amount; item.total = -amount; }
      res.items.push(item);
      pending = null;
    }
    if (!res.store) res.notes.push("store_not_found");
    if (!res.date) res.notes.push("date_not_found");
    return res;
  }

  function minConf(a, b) {
    if (a == null) return b; if (b == null) return a; return Math.min(a, b);
  }

  /* Arithmetic and confidence checks used by the review screen. */
  var LOW_CONF = 0.75, TOL = 0.02;
  function lineIssues(it) {
    var out = [];
    var q = +it.qty, up = +it.unitPrice, t = +it.total, disc = +(it.discount || 0);
    if (!(it.name || "").trim()) out.push("name_missing");
    if (it.type === "item" || !it.type) {
      if (isNaN(q) || q <= 0) out.push("qty_invalid");
      else if (Math.abs(q * up - disc - t) > TOL) out.push("math");
    }
    if (it.type === "discount" && t > 0) out.push("discount_sign");
    if (it.conf != null && it.conf < LOW_CONF) out.push("low_conf");
    return out;
  }
  function receiptIssues(r) {
    var out = [];
    var sum = r.items.reduce(function (a, it) { return a + (+it.total || 0); }, 0);
    var taxes = (+r.gst || 0) + (+r.qst || 0) + (+r.hst || 0);
    if (r.subtotal != null && r.subtotal !== "" && Math.abs(sum - r.subtotal) > TOL) out.push({ k: "subtotal", sum: r2(sum) });
    var base = (r.subtotal != null && r.subtotal !== "") ? +r.subtotal : sum;
    if (r.total != null && r.total !== "" && Math.abs(base + taxes - r.total) > TOL) out.push({ k: "total", sum: r2(base + taxes) });
    if (!r.store) out.push({ k: "store" });
    if (!r.date) out.push({ k: "date" });
    return out;
  }

  g.ReceiptParser = { parse: parse, parseAmount: parseAmount, lineIssues: lineIssues, receiptIssues: receiptIssues,
                      detectDate: detectDate, r2: r2, r3: r3, LOW_CONF: LOW_CONF };
})(typeof window !== "undefined" ? window : globalThis);
