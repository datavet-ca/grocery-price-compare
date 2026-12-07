/* Tiny IndexedDB wrapper. All data stays in this browser, on this device. */
(function (g) {
  "use strict";
  var DB_NAME = "grocery-price-compare", STORE = "receipts", VERSION = 1, dbp = null;
  function open() {
    if (dbp) return dbp;
    dbp = new Promise(function (resolve, reject) {
      var req = indexedDB.open(DB_NAME, VERSION);
      req.onupgradeneeded = function () {
        var db = req.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: "id" });
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
    return dbp;
  }
  function tx(mode, fn) {
    return open().then(function (db) {
      return new Promise(function (resolve, reject) {
        var t = db.transaction(STORE, mode), st = t.objectStore(STORE), out;
        out = fn(st);
        t.oncomplete = function () { resolve(out && out.result !== undefined ? out.result : out); };
        t.onerror = function () { reject(t.error); };
        t.onabort = function () { reject(t.error); };
      });
    });
  }
  g.DB = {
    all: function () { return tx("readonly", function (st) { return st.getAll(); }); },
    put: function (r) { return tx("readwrite", function (st) { st.put(r); }); },
    putMany: function (rs) { return tx("readwrite", function (st) { rs.forEach(function (r) { st.put(r); }); }); },
    remove: function (id) { return tx("readwrite", function (st) { st.delete(id); }); },
    clear: function () { return tx("readwrite", function (st) { st.clear(); }); },
    persist: function () {
      if (navigator.storage && navigator.storage.persist) return navigator.storage.persist().catch(function () { return false; });
      return Promise.resolve(false);
    }
  };
})(window);
