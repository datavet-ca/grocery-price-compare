// Unit tests for the receipt parser and product catalog.  Run: node tests/parser.test.js
const assert = require("node:assert/strict");
require("../js/catalog.js");
require("../js/parser.js");
const P = globalThis.ReceiptParser, C = globalThis.Catalog;
let n = 0;
function test(name, fn) { fn(); n++; console.log("PASS", name); }

const TEXT = `MAXI
QUÉBEC (QC)
(2)QUEBON LAIT HOMO 9,94
SELECTION OEUF G 4,29
BANANES MRJ
0,980 kg @ 1,52 $/kg 1,49
PEPSI B.GAZ.BTL. 2L FP 2,99
CONSIGNE 1 0,10
RABAIS MEMBRE -1,00
SOUS-TOTAL 17,81
TPS 5 % 0,15
TVQ 9,975 % 0,30
TOTAL 18,26
VOUS AVEZ ÉCONOMISÉ 1,00
CRÉDIT 18,26
12/09/2026 11:05`;

test("store, location, date, time, totals", () => {
  const r = P.parse(TEXT);
  assert.equal(r.store, "Maxi"); assert.equal(r.location, "Québec");
  assert.equal(r.date, "2026-09-12"); assert.equal(r.time, "11:05");
  assert.equal(r.subtotal, 17.81); assert.equal(r.gst, 0.15); assert.equal(r.qst, 0.30); assert.equal(r.total, 18.26);
  assert.deepEqual(P.receiptIssues(r), []);
});
test("line types: multiplier, weighed, deposit, discount, tax flag", () => {
  const it = P.parse(TEXT).items;
  assert.deepEqual(it.map(i => i.type), ["item", "item", "item", "item", "deposit", "discount"]);
  assert.equal(it[0].qty, 2); assert.equal(it[0].unitPrice, 4.97);
  assert.equal(it[2].unit, "kg"); assert.equal(it[2].qty, 0.98); assert.equal(it[2].unitPrice, 1.52);
  assert.equal(it[3].taxCode, "FP"); assert.equal(it[5].total, -1);
});
test("French amounts", () => {
  assert.equal(P.parseAmount("5,49"), 5.49); assert.equal(P.parseAmount("1,00-"), -1);
  assert.equal(P.parseAmount("1 234,56"), 1234.56); assert.equal(P.parseAmount("$3.25"), 3.25);
});
test("weighed item on one line and '2 @ price' multi-buy", () => {
  const r = P.parse("IGA\nBANANES 1,065 kg @ 1,74 $/kg 1,85\nLAIT 2L\n2 @ 4,97 9,94\nTOTAL 11,79\n05/10/2026");
  assert.equal(r.items[0].qty, 1.065); assert.equal(r.items[0].total, 1.85);
  assert.equal(r.items[1].name, "LAIT 2L"); assert.equal(r.items[1].qty, 2);
});
test("arithmetic check flags a wrong line", () => {
  assert.deepEqual(P.lineIssues({ name: "X", qty: 2, unitPrice: 4.97, total: 4.97, type: "item" }), ["math"]);
  assert.deepEqual(P.lineIssues({ name: "X", qty: 1, unitPrice: 2, total: 2, type: "item", conf: 0.5 }), ["low_conf"]);
});
test("catalog normalizes French abbreviations", () => {
  assert.equal(C.match("(2)QUEBON LAIT HOMO").id, "milk_2l");
  assert.equal(C.match("NAT LACTANTIA LAIT 2L").id, "milk_2l");
  assert.equal(C.match("BANANE PLANTAIN").id, "plantain");
  assert.equal(C.match("BANANES MRJ 0,980 kg @ 1,52 $/kg").id, "bananas");
  assert.equal(C.match("PEPSI B.GAZ.BTL. 2L FP").id, "soda_2l");
  assert.equal(C.match("Dépôt 10010").id, "deposit");
  assert.ok(C.searchText("soda_2l").includes("liqueur"));
});
console.log(`\n${n} parser tests passed`);
