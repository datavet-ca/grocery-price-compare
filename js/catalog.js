/* Product catalog and name normalization.
   Ported from Receipt-o-Matic reference/synonyms.csv and categories.csv.
   Patterns are matched against the CLEANED printed name (upper case, no accents,
   no barcodes, no "(2)" prefix, no weighed-item suffix, no trailing FP/MRJ codes).
   match: "contains" = substring, "word" = whole word. Lower priority number wins,
   ties go to the longer pattern. Add your own products here. */
(function (g) {
  "use strict";

  var CATEGORIES = {
    dairy:     { fr: "Produits laitiers", en: "Dairy", es: "Lácteos" },
    produce:   { fr: "Fruits et légumes", en: "Produce", es: "Frutas y verduras" },
    meat:      { fr: "Viandes", en: "Meat", es: "Carnes" },
    bakery:    { fr: "Boulangerie", en: "Bakery", es: "Panadería" },
    pantry:    { fr: "Épicerie", en: "Pantry", es: "Despensa" },
    beverages: { fr: "Boissons", en: "Beverages", es: "Bebidas" },
    snacks:    { fr: "Collations", en: "Snacks", es: "Snacks" },
    household: { fr: "Entretien ménager", en: "Household", es: "Hogar" },
    fees:      { fr: "Consignes et frais", en: "Deposits & fees", es: "Depósitos y cargos" },
    discount:  { fr: "Rabais", en: "Discounts", es: "Descuentos" },
    other:     { fr: "Autres", en: "Other", es: "Otros" }
  };

  // id, labels, category, aliases (extra search words), rules [pattern, match, priority]
  var PRODUCTS = [
    { id: "milk_2l", l: { fr: "Lait 2 L", en: "Milk 2 L", es: "Leche 2 L" }, cat: "dairy",
      aliases: "lait milk leche", rules: [["QUEBON LAIT", "contains", 1], ["LACTANTIA LAIT", "contains", 1], ["NATREL", "word", 2], ["LAIT HOMO", "contains", 2], ["LAIT 2", "contains", 2]] },
    { id: "eggs_12", l: { fr: "Œufs gros (12)", en: "Eggs large (12)", es: "Huevos grandes (12)" }, cat: "dairy",
      aliases: "oeufs eggs huevos", rules: [["OEUF", "word", 2], ["OEUFS", "word", 2], ["EGGS", "word", 2]] },
    { id: "plantain", l: { fr: "Bananes plantain", en: "Plantain", es: "Plátano macho" }, cat: "produce",
      aliases: "plantain platano", rules: [["BANANE PLANTAIN", "contains", 1], ["BANANES PLANTAIN", "contains", 1], ["PLANTAIN", "word", 1]] },
    { id: "bananas", l: { fr: "Bananes", en: "Bananas", es: "Bananos" }, cat: "produce",
      aliases: "bananes bananas bananos guineo", rules: [["BANANE", "word", 2], ["BANANES", "word", 2], ["BANANA", "word", 2], ["BANANAS", "word", 2]] },
    { id: "tomatoes", l: { fr: "Tomates", en: "Tomatoes", es: "Tomates" }, cat: "produce",
      aliases: "tomates tomatoes", rules: [["TOM GRAPPE", "contains", 1], ["TOMATES", "word", 2], ["TOMATE", "word", 2], ["TOMATOES", "word", 2]] },
    { id: "avocado", l: { fr: "Avocat", en: "Avocado", es: "Aguacate" }, cat: "produce",
      aliases: "avocat avocado aguacate", rules: [["AVOCAT", "word", 2], ["HASS", "word", 2]] },
    { id: "cassava", l: { fr: "Manioc", en: "Cassava", es: "Yuca" }, cat: "produce",
      aliases: "manioc yuca cassava", rules: [["YUCCA", "word", 2], ["MANIOC", "word", 2]] },
    { id: "bread_italian", l: { fr: "Pain italien", en: "Italian bread", es: "Pan italiano" }, cat: "bakery",
      aliases: "pain bread pan", rules: [["PAIN ITAL", "contains", 1], ["PAIN ITALIEN", "contains", 1]] },
    { id: "bread_sliced", l: { fr: "Pain tranché blanc", en: "Sliced white bread", es: "Pan tajado blanco" }, cat: "bakery",
      aliases: "pain bread pan tranche", rules: [["PAIN TRANCHE", "contains", 1], ["PAIN BLANC", "contains", 2]] },
    { id: "chicken_thighs", l: { fr: "Cuisses de poulet", en: "Chicken thighs", es: "Muslos de pollo" }, cat: "meat",
      aliases: "poulet chicken pollo", rules: [["CUISSE POULET", "contains", 1], ["CUISSES POULET", "contains", 1], ["HAUT CUISSE", "contains", 1]] },
    { id: "chicken", l: { fr: "Poulet", en: "Chicken", es: "Pollo" }, cat: "meat",
      aliases: "poulet chicken pollo", rules: [["POULET", "word", 3]] },
    { id: "ground_beef", l: { fr: "Bœuf haché", en: "Ground beef", es: "Carne molida" }, cat: "meat",
      aliases: "boeuf beef carne", rules: [["BOEUF HACHE", "contains", 1], ["HACHE", "word", 2]] },
    { id: "cheddar_block", l: { fr: "Fromage cheddar en bloc 400 g", en: "Cheddar cheese block 400 g", es: "Queso cheddar en bloque 400 g" }, cat: "dairy",
      aliases: "fromage cheese queso", rules: [["FROM BLOC", "contains", 1], ["PTQUE FROM BLOC", "contains", 1], ["CHEDDAR", "word", 2]] },
    { id: "yogurt", l: { fr: "Yogourt 650 g", en: "Yogurt 650 g", es: "Yogur 650 g" }, cat: "dairy",
      aliases: "yogourt yogurt yogur", rules: [["YOGOURT", "word", 2], ["YOG", "word", 3], ["IOGO", "word", 2]] },
    { id: "butter", l: { fr: "Beurre", en: "Butter", es: "Mantequilla" }, cat: "dairy",
      aliases: "beurre butter mantequilla", rules: [["BEURRE", "word", 2]] },
    { id: "instant_coffee", l: { fr: "Café instantané 170 g", en: "Instant coffee 170 g", es: "Café instantáneo 170 g" }, cat: "beverages",
      aliases: "cafe coffee nescafe", rules: [["NESCAF", "word", 1], ["NESC", "word", 2], ["CAFE INST", "contains", 1]] },
    { id: "soda_2l", l: { fr: "Boisson gazeuse 2 L", en: "Soda 2 L", es: "Gaseosa 2 L" }, cat: "beverages",
      aliases: "boisson gazeuse liqueur soda pop cola pepsi coke gaseosa refresco", rules: [["PEPSI", "word", 1], ["COLA", "word", 2], ["COKE", "word", 2], ["B GAZ", "contains", 2], ["BOISSON GAZ", "contains", 2], ["LIQUEUR", "word", 2], ["7UP", "word", 2], ["GINGER ALE", "contains", 2]] },
    { id: "juice", l: { fr: "Jus", en: "Juice", es: "Jugo" }, cat: "beverages",
      aliases: "jus juice jugo", rules: [["JUS", "word", 2]] },
    { id: "water", l: { fr: "Eau", en: "Water", es: "Agua" }, cat: "beverages",
      aliases: "eau water agua", rules: [["EAU", "word", 3]] },
    { id: "chips", l: { fr: "Croustilles", en: "Potato chips", es: "Papas fritas (paquete)" }, cat: "snacks",
      aliases: "croustilles chips papas", rules: [["CROUSTILLES", "contains", 1], ["CROUST", "contains", 2], ["DORITO", "contains", 2]] },
    { id: "chocolate_bar", l: { fr: "Tablette de chocolat", en: "Chocolate bar", es: "Barra de chocolate" }, cat: "snacks",
      aliases: "chocolat chocolate", rules: [["HERSHEY", "word", 1], ["CHOC TAB", "contains", 2], ["KITKAT", "word", 2], ["SNICKERS", "word", 2]] },
    { id: "veg_oil", l: { fr: "Huile végétale 946 ml", en: "Vegetable oil 946 ml", es: "Aceite vegetal 946 ml" }, cat: "pantry",
      aliases: "huile oil aceite", rules: [["HUILE VEGETALE", "contains", 1], ["HUI VEG", "contains", 1], ["HUILE", "word", 2]] },
    { id: "white_rice", l: { fr: "Riz blanc 2 kg", en: "White rice 2 kg", es: "Arroz blanco 2 kg" }, cat: "pantry",
      aliases: "riz rice arroz", rules: [["RIZ BLANC", "contains", 1], ["RIZ", "word", 2]] },
    { id: "flour", l: { fr: "Farine", en: "Flour", es: "Harina" }, cat: "pantry",
      aliases: "farine flour harina", rules: [["FARINE", "word", 2]] },
    { id: "sugar", l: { fr: "Sucre", en: "Sugar", es: "Azúcar" }, cat: "pantry",
      aliases: "sucre sugar azucar", rules: [["SUCRE", "word", 2]] },
    { id: "pasta", l: { fr: "Pâtes", en: "Pasta", es: "Pasta" }, cat: "pantry",
      aliases: "pates pasta spaghetti", rules: [["SPAGHETTI", "word", 2], ["PATES", "word", 3], ["MACARONI", "word", 2]] },
    { id: "paper_towels", l: { fr: "Essuie-tout", en: "Paper towels", es: "Toallas de papel" }, cat: "household",
      aliases: "essuie tout paper towels", rules: [["ESSUIE TOUT", "contains", 1]] },
    { id: "deposit", l: { fr: "Consigne", en: "Container deposit", es: "Depósito de envase" }, cat: "fees", special: "deposit",
      aliases: "consigne depot deposit", rules: [["CONSIGNE", "word", 1], ["DEPOT", "word", 1], ["DEPOSIT", "word", 1]] },
    { id: "bag", l: { fr: "Sac", en: "Bag", es: "Bolsa" }, cat: "fees", special: "bag",
      aliases: "sac bag bolsa", rules: [["SAC REUTI", "contains", 1], ["SAC", "word", 2]] },
    { id: "discount", l: { fr: "Rabais", en: "Discount", es: "Descuento" }, cat: "discount", special: "discount",
      aliases: "rabais discount descuento", rules: [["RABAIS", "word", 1], ["ESCOMPTE", "word", 1], ["ECONOMIE", "word", 1], ["COUPON", "word", 1]] }
  ];

  var BY_ID = {};
  var RULES = [];
  PRODUCTS.forEach(function (p) {
    BY_ID[p.id] = p;
    p.rules.forEach(function (r) { RULES.push({ pattern: r[0], match: r[1], priority: r[2], product: p }); });
  });
  RULES.sort(function (a, b) { return a.priority - b.priority || b.pattern.length - a.pattern.length; });

  function stripAccents(s) {
    return String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  }
  function escapeRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }

  var RE_MULT = /^\s*\(?\d+\)?\s*[X×]\s+|^\s*\(\d+\)\s*/i;
  var RE_BARCODE = /\b\d{3}-\d{4}-\d\b|\b\d{8,14}\b/g;
  var RE_WEIGHT = /\s*\d+[.,]\d+\s*(KG|LB|G)\s*@?\s*\$?\s*\d*[.,]?\d*\s*\$?\s*\/?\s*(KG|LB|G)?\s*$/i;
  var RE_TRAIL = /(\s+(FP|FF|TF|MRJ|MR|NP))+\s*$/;

  function cleanName(raw) {
    var s = stripAccents(raw).toUpperCase().replace(/’/g, "'");
    s = s.replace(RE_MULT, "").replace(RE_BARCODE, " ").replace(RE_WEIGHT, "");
    s = s.replace(/[^A-Z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
    var prev = null;
    while (prev !== s) { prev = s; s = s.replace(RE_TRAIL, "").trim(); }
    return s;
  }

  function ruleMatches(rule, cleaned) {
    if (rule.match === "word") {
      return new RegExp("(^|[^A-Z0-9])" + escapeRe(rule.pattern) + "($|[^A-Z0-9])").test(cleaned);
    }
    return cleaned.indexOf(rule.pattern) !== -1;
  }

  function titleCase(s) {
    return s.toLowerCase().replace(/(^|\s)\S/g, function (c) { return c.toUpperCase(); });
  }

  /* Returns {id, label(lang), category, known} for a printed name. */
  function match(rawName) {
    var cleaned = cleanName(rawName);
    for (var i = 0; i < RULES.length; i++) {
      if (ruleMatches(RULES[i], cleaned)) return { id: RULES[i].product.id, known: true, cleaned: cleaned };
    }
    return { id: cleaned ? "x:" + cleaned : "x:?", known: false, cleaned: cleaned };
  }

  function label(id, lang) {
    var p = BY_ID[id];
    if (p) return p.l[lang] || p.l.en;
    return id && id.indexOf("x:") === 0 ? titleCase(id.slice(2)) : String(id || "");
  }

  function category(id) {
    var p = BY_ID[id];
    if (p) return p.cat;
    var c = id && id.indexOf("x:") === 0 ? id.slice(2) : "";
    if (/LAIT|FROM|YOG|BEURRE|CREME/.test(c)) return "dairy";
    if (/BANAN|TOMAT|POMME|ORANGE|LAITUE|CAROTTE|OIGNON|PATATE|AVOCAT|CORIANDRE|LEGUME|FRUIT/.test(c)) return "produce";
    if (/POULET|BOEUF|PORC|VIANDE|JAMBON|SAUCISSE|POISSON|SAUMON/.test(c)) return "meat";
    if (/PAIN|BAGEL|CROISSANT|MUFFIN/.test(c)) return "bakery";
    if (/JUS|EAU|CAFE|THE |BIERE|BOISSON|PEPSI|COLA/.test(c)) return "beverages";
    if (/CHOC|BONBON|CROUST|BISC|CHIPS/.test(c)) return "snacks";
    if (/SAVON|DETERG|PAPIER|ESSUIE|NETTOY|SAV /.test(c)) return "household";
    if (/RIZ|PATE|FARINE|SUCRE|HUILE|SEL |EPICE|SAUCE|CONSERVE/.test(c)) return "pantry";
    return "other";
  }

  function categoryLabel(cat, lang) {
    var c = CATEGORIES[cat] || CATEGORIES.other;
    return c[lang] || c.en;
  }

  function searchText(id) {
    var p = BY_ID[id];
    var parts = [id];
    if (p) { parts.push(p.l.fr, p.l.en, p.l.es, p.aliases); }
    else parts.push(label(id, "en"));
    return stripAccents(parts.join(" ")).toLowerCase();
  }

  g.Catalog = {
    PRODUCTS: PRODUCTS, CATEGORIES: CATEGORIES, byId: BY_ID,
    cleanName: cleanName, match: match, label: label, category: category,
    categoryLabel: categoryLabel, searchText: searchText, stripAccents: stripAccents
  };
})(typeof window !== "undefined" ? window : globalThis);
