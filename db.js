var FuelDB = (function () {
  var DB_NAME = "fuelToHeal";
  var DB_VERSION = 2;
  var dbPromise = null;

  function openDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise(function (resolve, reject) {
      var request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = function () {
        var db = request.result;
        if (!db.objectStoreNames.contains("settings")) {
          db.createObjectStore("settings", { keyPath: "key" });
        }
        if (!db.objectStoreNames.contains("weekOverrides")) {
          db.createObjectStore("weekOverrides", { keyPath: "weekStart" });
        }
        if (!db.objectStoreNames.contains("dayRecords")) {
          db.createObjectStore("dayRecords", { keyPath: "date" });
        }
      };
      request.onsuccess = function () { resolve(request.result); };
      request.onerror = function () { reject(request.error); };
    });
    return dbPromise;
  }

  function getSetting(key) {
    return openDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction("settings", "readonly");
        var req = tx.objectStore("settings").get(key);
        req.onsuccess = function () { resolve(req.result ? req.result.value : undefined); };
        req.onerror = function () { reject(req.error); };
      });
    });
  }

  function setSetting(key, value) {
    return openDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction("settings", "readwrite");
        tx.objectStore("settings").put({ key: key, value: value });
        tx.oncomplete = function () { resolve(); };
        tx.onerror = function () { reject(tx.error); };
      });
    });
  }

  function getWeekOverride(weekStart) {
    return openDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction("weekOverrides", "readonly");
        var req = tx.objectStore("weekOverrides").get(weekStart);
        req.onsuccess = function () { resolve(req.result ? req.result.days : {}); };
        req.onerror = function () { reject(req.error); };
      });
    });
  }

  // Merges `fields` into the stored override for one day of one week,
  // so repeated "just this week" edits to different fields accumulate
  // instead of replacing each other.
  function setWeekOverride(weekStart, dayKey, fields) {
    return openDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction("weekOverrides", "readwrite");
        var store = tx.objectStore("weekOverrides");
        var getReq = store.get(weekStart);
        getReq.onsuccess = function () {
          var doc = getReq.result || { weekStart: weekStart, days: {} };
          doc.days[dayKey] = Object.assign({}, doc.days[dayKey] || {}, fields);
          store.put(doc);
        };
        tx.oncomplete = function () { resolve(); };
        tx.onerror = function () { reject(tx.error); };
      });
    });
  }

  function getDayRecord(date) {
    return openDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction("dayRecords", "readonly");
        var req = tx.objectStore("dayRecords").get(date);
        req.onsuccess = function () { resolve(req.result); };
        req.onerror = function () { reject(req.error); };
      });
    });
  }

  // Replaces only the `checkin` part of that date's record, leaving any
  // other parts (plan, mealCheck, body — added in later days) untouched.
  function saveCheckin(date, checkinData) {
    return openDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction("dayRecords", "readwrite");
        var store = tx.objectStore("dayRecords");
        var getReq = store.get(date);
        getReq.onsuccess = function () {
          var record = getReq.result || { date: date };
          record.checkin = checkinData;
          store.put(record);
        };
        tx.oncomplete = function () { resolve(); };
        tx.onerror = function () { reject(tx.error); };
      });
    });
  }

  // Replaces only the `plan` part of that date's record, leaving the
  // checkin and any later parts (mealCheck, body) untouched.
  function savePlan(date, planData) {
    return openDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction("dayRecords", "readwrite");
        var store = tx.objectStore("dayRecords");
        var getReq = store.get(date);
        getReq.onsuccess = function () {
          var record = getReq.result || { date: date };
          record.plan = planData;
          store.put(record);
        };
        tx.oncomplete = function () { resolve(); };
        tx.onerror = function () { reject(tx.error); };
      });
    });
  }

  // The saved plans of up to `days` calendar days before `date` (D15
  // rotation), each as { date, plan }. A missing day, or a record with no
  // plan, is just left out — the caller treats that the same as no history.
  function getRecentDayRecords(date, days) {
    return openDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        var d = new Date(date + "T00:00:00Z");
        d.setUTCDate(d.getUTCDate() - days);
        var startDate = d.toISOString().slice(0, 10);
        var range = IDBKeyRange.bound(startDate, date, false, true); // [start, date)
        var tx = db.transaction("dayRecords", "readonly");
        var req = tx.objectStore("dayRecords").getAll(range);
        req.onsuccess = function () {
          var records = req.result || [];
          resolve(records.filter(function (r) { return r.plan; }).map(function (r) { return { date: r.date, plan: r.plan }; }));
        };
        req.onerror = function () { reject(req.error); };
      });
    });
  }

  return {
    getSetting: getSetting,
    setSetting: setSetting,
    getWeekOverride: getWeekOverride,
    setWeekOverride: setWeekOverride,
    getDayRecord: getDayRecord,
    saveCheckin: saveCheckin,
    savePlan: savePlan,
    getRecentDayRecords: getRecentDayRecords
  };
})();
