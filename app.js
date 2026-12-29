function showVersion(text) {
  var els = document.querySelectorAll(".app-version-display");
  for (var i = 0; i < els.length; i++) {
    els[i].textContent = text;
  }
}

function askServiceWorkerForVersion(worker) {
  if (!worker) return;
  worker.postMessage({ type: "GET_VERSION" });
}

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.addEventListener("message", function (event) {
    if (event.data && event.data.type === "VERSION") {
      showVersion("v" + event.data.version);
    }
  });

  var refreshing = false;
  navigator.serviceWorker.addEventListener("controllerchange", function () {
    if (refreshing) return;
    refreshing = true;
    window.location.reload();
  });

  window.addEventListener("load", function () {
    navigator.serviceWorker
      .register("./service-worker.js")
      .then(function (registration) {
        if (navigator.serviceWorker.controller) {
          askServiceWorkerForVersion(navigator.serviceWorker.controller);
        }
        navigator.serviceWorker.ready.then(function (readyRegistration) {
          askServiceWorkerForVersion(readyRegistration.active);
        });
      })
      .catch(function () {
        showVersion("offline build");
      });
  });

  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "visible") {
      navigator.serviceWorker.getRegistration().then(function (registration) {
        if (registration) {
          registration.update();
        }
      });
    }
  });
} else {
  showVersion("");
}

// ---- Screen switching ----

function showScreen(name) {
  var screens = document.querySelectorAll(".screen");
  for (var i = 0; i < screens.length; i++) {
    screens[i].hidden = screens[i].id !== "screen-" + name;
  }
  var navButtons = document.querySelectorAll(".nav-btn");
  for (var j = 0; j < navButtons.length; j++) {
    navButtons[j].classList.toggle("active", navButtons[j].dataset.screen === name);
  }
}

document.addEventListener("DOMContentLoaded", function () {
  var navButtons = document.querySelectorAll(".nav-btn");
  for (var i = 0; i < navButtons.length; i++) {
    navButtons[i].addEventListener("click", function () {
      var name = this.dataset.screen;
      showScreen(name);
      if (name === "checkin") renderCheckinScreen();
      if (name === "home") renderHomeStatus();
    });
  }

  initSettingsScreen();
  initWeekScreen();
  renderCheckinScreen();
  renderHomeStatus();
});

// ---- Settings screen ----

var DEFAULT_TRAINING_TIME = "18:30";
var cachedDefaultTrainingTime = DEFAULT_TRAINING_TIME;

function refreshDefaultTrainingTimeCache() {
  return FuelDB.getSetting("defaultTrainingTime").then(function (value) {
    cachedDefaultTrainingTime = value || DEFAULT_TRAINING_TIME;
  });
}

function initSettingsScreen() {
  var timeInput = document.getElementById("settings-default-time");
  var regionSelect = document.getElementById("settings-region");
  var dislikedList = document.getElementById("settings-disliked-list");

  FuelDB.getSetting("defaultTrainingTime").then(function (value) {
    timeInput.value = value || DEFAULT_TRAINING_TIME;
  });
  timeInput.addEventListener("change", function () {
    cachedDefaultTrainingTime = timeInput.value;
    FuelDB.setSetting("defaultTrainingTime", timeInput.value);
  });

  FuelDB.getSetting("region").then(function (value) {
    regionSelect.value = value || "ca";
  });
  regionSelect.addEventListener("change", function () {
    FuelDB.setSetting("region", regionSelect.value);
  });

  Promise.all([
    fetch("./data/foods.json").then(function (r) { return r.json(); }),
    FuelDB.getSetting("dislikedFoods")
  ]).then(function (results) {
    var foods = results[0];
    var disliked = results[1] || [];
    dislikedList.innerHTML = "";
    foods.forEach(function (food) {
      var li = document.createElement("li");
      var label = document.createElement("label");
      var checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.value = food.id;
      checkbox.checked = disliked.indexOf(food.id) !== -1;
      checkbox.addEventListener("change", function () {
        var checked = dislikedList.querySelectorAll("input:checked");
        var ids = [];
        for (var i = 0; i < checked.length; i++) {
          ids.push(checked[i].value);
        }
        FuelDB.setSetting("dislikedFoods", ids);
      });
      label.appendChild(checkbox);
      label.appendChild(document.createTextNode(" " + food.name));
      li.appendChild(label);
      dislikedList.appendChild(li);
    });
  });

  renderUsualWeek();
}

function renderUsualWeek() {
  var container = document.getElementById("settings-usual-week");
  if (!container) return;
  loadWeekTemplate().then(function (template) {
    container.innerHTML = "";
    WEEK_DAYS.forEach(function (dayKey) {
      var day = template[dayKey];
      var li = document.createElement("li");
      li.textContent = WEEK_DAY_LABELS[dayKey] + ": " +
        (day.workDay ? "office day" : "home or off") + ", run " + day.run +
        ", strength " + day.strength + ", starts " + day.start +
        ", " + (day.eveningOrder === "dinner-first" ? "dinner first" : "snack first");
      container.appendChild(li);
    });
  });
}

// ---- Week screen ----

var WEEK_DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
var WEEK_DAY_LABELS = {
  mon: "Monday", tue: "Tuesday", wed: "Wednesday", thu: "Thursday",
  fri: "Friday", sat: "Saturday", sun: "Sunday"
};
var RUN_OPTIONS = ["none", "easy", "hard", "long"];
var STRENGTH_OPTIONS = ["heavy", "light", "stretch"];

function isTrainingDay(day) {
  return day.run !== "none" || day.strength === "heavy";
}

// Always the phone's own local date/time — never toISOString(), which is UTC
// and would put a 11:30pm/12:30am check-in on the wrong day in most timezones.
function getLocalDateISO(date) {
  var yyyy = date.getFullYear();
  var mm = String(date.getMonth() + 1).padStart(2, "0");
  var dd = String(date.getDate()).padStart(2, "0");
  return yyyy + "-" + mm + "-" + dd;
}

function getWeekStartISOFor(date) {
  var dayNum = date.getDay(); // 0 = Sunday .. 6 = Saturday
  var diffToMonday = dayNum === 0 ? -6 : 1 - dayNum;
  var monday = new Date(date.getFullYear(), date.getMonth(), date.getDate() + diffToMonday);
  return getLocalDateISO(monday);
}

function getCurrentWeekStartISO() {
  return getWeekStartISOFor(new Date());
}

// Tomorrow's own date decides which week's "just this week" changes apply
// to it — on a Sunday that's naturally next week's Monday-based week, with
// no special case needed (R12 reads this, never an actual saved check-in).
function computeTomorrowEffectiveDay() {
  var now = new Date();
  var tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  var tomorrowDayKey = WEEK_DAYS[(tomorrow.getDay() + 6) % 7];
  var tomorrowWeekStart = getWeekStartISOFor(tomorrow);
  return Promise.all([
    loadWeekTemplate(),
    FuelDB.getWeekOverride(tomorrowWeekStart)
  ]).then(function (results) {
    var template = results[0];
    var overrides = results[1];
    return Object.assign({}, template[tomorrowDayKey], overrides[tomorrowDayKey] || {});
  });
}

function getTodayDayKey() {
  var dayNum = new Date().getDay(); // 0 = Sunday .. 6 = Saturday
  return WEEK_DAYS[(dayNum + 6) % 7];
}

function formatTime12h(hhmm) {
  var parts = hhmm.split(":");
  var h = parseInt(parts[0], 10);
  var suffix = h >= 12 ? "PM" : "AM";
  var h12 = h % 12;
  if (h12 === 0) h12 = 12;
  return h12 + ":" + parts[1] + " " + suffix;
}

function loadWeekTemplate() {
  return FuelDB.getSetting("weekTemplate").then(function (template) {
    if (template) return template;
    return fetch("./data/week.json")
      .then(function (r) { return r.json(); })
      .then(function (fresh) {
        return FuelDB.setSetting("weekTemplate", fresh).then(function () { return fresh; });
      });
  });
}

var MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function formatDayDate(weekStartISO, dayIndex) {
  var parts = weekStartISO.split("-").map(Number);
  var d = new Date(parts[0], parts[1] - 1, parts[2] + dayIndex);
  return MONTH_NAMES[d.getMonth()] + " " + d.getDate();
}

function initWeekScreen() {
  var container = document.getElementById("week-days");
  var weekStart = getCurrentWeekStartISO();

  Promise.all([
    loadWeekTemplate(),
    FuelDB.getWeekOverride(weekStart),
    refreshDefaultTrainingTimeCache()
  ]).then(function (results) {
    var template = results[0];
    var overrides = results[1];
    container.innerHTML = "";
    WEEK_DAYS.forEach(function (dayKey, index) {
      container.appendChild(buildDayRow(dayKey, template, overrides[dayKey], weekStart, index));
    });
  });
}

function buildDayRow(dayKey, template, override, weekStart, dayIndex) {
  var effective = Object.assign({}, template[dayKey], override || {});
  var hasOverride = !!(override && Object.keys(override).length > 0);
  var row = document.createElement("div");
  row.className = "week-day";

  var heading = document.createElement("h2");
  var dateSpan = document.createElement("span");
  dateSpan.className = "day-date";
  dateSpan.textContent = formatDayDate(weekStart, dayIndex);
  var badge = document.createElement("span");
  badge.className = "override-badge";
  badge.textContent = "This week only";
  badge.hidden = !hasOverride;
  heading.textContent = WEEK_DAY_LABELS[dayKey] + " ";
  heading.appendChild(dateSpan);
  heading.appendChild(document.createTextNode(" "));
  heading.appendChild(badge);
  row.appendChild(heading);

  var workDayLabel = document.createElement("label");
  var workDayInput = document.createElement("input");
  workDayInput.type = "checkbox";
  workDayInput.checked = !!effective.workDay;
  workDayLabel.appendChild(workDayInput);
  workDayLabel.appendChild(document.createTextNode(" Office day"));
  row.appendChild(workDayLabel);

  var runLabel = document.createElement("label");
  runLabel.textContent = "Run";
  var runSelect = document.createElement("select");
  RUN_OPTIONS.forEach(function (opt) {
    var o = document.createElement("option");
    o.value = opt;
    o.textContent = opt.charAt(0).toUpperCase() + opt.slice(1);
    if (opt === effective.run) o.selected = true;
    runSelect.appendChild(o);
  });
  runLabel.appendChild(runSelect);
  row.appendChild(runLabel);

  var strengthLabel = document.createElement("label");
  strengthLabel.textContent = "Strength";
  var strengthSelect = document.createElement("select");
  STRENGTH_OPTIONS.forEach(function (opt) {
    var o = document.createElement("option");
    o.value = opt;
    o.textContent = opt.charAt(0).toUpperCase() + opt.slice(1);
    if (opt === effective.strength) o.selected = true;
    strengthSelect.appendChild(o);
  });
  strengthLabel.appendChild(strengthSelect);
  row.appendChild(strengthLabel);

  var startLabel = document.createElement("label");
  startLabel.textContent = "Start time";
  var startInput = document.createElement("input");
  startInput.type = "time";
  startInput.value = effective.start;
  startLabel.appendChild(startInput);
  row.appendChild(startLabel);

  var eveningLabel = document.createElement("label");
  eveningLabel.textContent = "Evening order";
  var eveningSelect = document.createElement("select");
  [["snack-first", "Snack first"], ["dinner-first", "Dinner first"]].forEach(function (pair) {
    var o = document.createElement("option");
    o.value = pair[0];
    o.textContent = pair[1];
    if (pair[0] === effective.eveningOrder) o.selected = true;
    eveningSelect.appendChild(o);
  });
  eveningLabel.appendChild(eveningSelect);
  row.appendChild(eveningLabel);

  var prompt = document.createElement("div");
  prompt.className = "scope-prompt";
  prompt.hidden = true;
  var promptText = document.createElement("p");
  promptText.textContent = "Just this week, or change your template?";
  var weekBtn = document.createElement("button");
  weekBtn.type = "button";
  weekBtn.textContent = "Just this week";
  var templateBtn = document.createElement("button");
  templateBtn.type = "button";
  templateBtn.textContent = "Change my template";
  var cancelBtn = document.createElement("button");
  cancelBtn.type = "button";
  cancelBtn.className = "cancel-btn";
  cancelBtn.textContent = "Cancel";
  prompt.appendChild(promptText);
  prompt.appendChild(weekBtn);
  prompt.appendChild(templateBtn);
  prompt.appendChild(cancelBtn);
  row.appendChild(prompt);

  var wasTraining = isTrainingDay(effective);
  var touched = {};

  function currentFieldValues() {
    return {
      workDay: workDayInput.checked,
      run: runSelect.value,
      strength: strengthSelect.value,
      start: startInput.value,
      eveningOrder: eveningSelect.value
    };
  }

  function touchedPartial() {
    var values = currentFieldValues();
    var partial = {};
    Object.keys(touched).forEach(function (field) {
      partial[field] = values[field];
    });
    return partial;
  }

  function setBadge(show) {
    hasOverride = show;
    badge.hidden = !show;
  }

  function applyEffective(newEffective) {
    effective = newEffective;
    wasTraining = isTrainingDay(effective);
    workDayInput.checked = !!effective.workDay;
    runSelect.value = effective.run;
    strengthSelect.value = effective.strength;
    startInput.value = effective.start;
    eveningSelect.value = effective.eveningOrder;
  }

  function onFieldChanged(fieldName) {
    touched[fieldName] = true;
    var candidate = currentFieldValues();
    var nowTraining = isTrainingDay(candidate);
    if (!wasTraining && nowTraining && fieldName !== "start") {
      startInput.value = cachedDefaultTrainingTime;
      touched.start = true;
    }
    prompt.hidden = false;
  }

  workDayInput.addEventListener("change", function () { onFieldChanged("workDay"); });
  runSelect.addEventListener("change", function () { onFieldChanged("run"); });
  strengthSelect.addEventListener("change", function () { onFieldChanged("strength"); });
  startInput.addEventListener("change", function () { onFieldChanged("start"); });
  eveningSelect.addEventListener("change", function () { onFieldChanged("eveningOrder"); });

  weekBtn.addEventListener("click", function () {
    var partial = touchedPartial();
    FuelDB.setWeekOverride(weekStart, dayKey, partial).then(function () {
      return FuelDB.getWeekOverride(weekStart);
    }).then(function (overridesNow) {
      var ov = overridesNow[dayKey] || {};
      applyEffective(Object.assign({}, template[dayKey], ov));
      setBadge(Object.keys(ov).length > 0);
      touched = {};
      prompt.hidden = true;
    });
  });

  templateBtn.addEventListener("click", function () {
    var partial = touchedPartial();
    FuelDB.getSetting("weekTemplate").then(function (currentTemplate) {
      currentTemplate[dayKey] = Object.assign({}, currentTemplate[dayKey], partial);
      template[dayKey] = currentTemplate[dayKey];
      return FuelDB.setSetting("weekTemplate", currentTemplate);
    }).then(function () {
      return FuelDB.getWeekOverride(weekStart);
    }).then(function (overridesNow) {
      var existing = overridesNow[dayKey];
      var overlap = {};
      var anyOverlap = false;
      Object.keys(partial).forEach(function (field) {
        if (existing && Object.prototype.hasOwnProperty.call(existing, field)) {
          overlap[field] = partial[field];
          anyOverlap = true;
        }
      });
      return anyOverlap ? FuelDB.setWeekOverride(weekStart, dayKey, overlap) : Promise.resolve();
    }).then(function () {
      return FuelDB.getWeekOverride(weekStart);
    }).then(function (overridesFinal) {
      var ov = overridesFinal[dayKey] || {};
      applyEffective(Object.assign({}, template[dayKey], ov));
      setBadge(Object.keys(ov).length > 0);
      touched = {};
      prompt.hidden = true;
      renderUsualWeek();
    });
  });

  cancelBtn.addEventListener("click", function () {
    applyEffective(effective);
    touched = {};
    prompt.hidden = true;
  });

  return row;
}

// ---- Check-in screen ----

var FEELING_OPTIONS = [
  ["light-headed", "Light-headed"],
  ["low-energy", "Low energy"],
  ["sore-muscles", "Sore muscles"],
  ["slept-badly", "Slept badly"],
  ["stomach-unsettled", "Stomach unsettled"],
  ["feeling-good", "Feeling good"]
];
var RUN_LENGTH_OPTIONS = [
  ["under-30", "Under 30 min"],
  ["30-60", "30–60 min"],
  ["60-75", "60–75 min"],
  ["over-75", "Over 75 min"]
];
var DEFAULT_RUN_LENGTH = "30-60";

// A row of tap buttons standing in for a <select> (single-select) or a
// group of checkboxes (multi-select) — every check-in input is a tap.
function createToggleGroup(options, multi) {
  var container = document.createElement("div");
  container.className = "toggle-group";
  var selected = multi ? [] : null;
  var buttons = options.map(function (pair) {
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "toggle-btn";
    btn.textContent = pair[1];
    btn.dataset.value = pair[0];
    btn.addEventListener("click", function () {
      if (multi) {
        var idx = selected.indexOf(pair[0]);
        if (idx === -1) {
          selected.push(pair[0]);
          btn.classList.add("selected");
        } else {
          selected.splice(idx, 1);
          btn.classList.remove("selected");
        }
      } else {
        selected = pair[0];
        buttons.forEach(function (b) { b.classList.remove("selected"); });
        btn.classList.add("selected");
      }
      container.dispatchEvent(new Event("toggle-change"));
    });
    container.appendChild(btn);
    return btn;
  });
  return {
    el: container,
    get: function () { return multi ? selected.slice() : selected; },
    set: function (value) {
      selected = multi ? (value || []).slice() : value;
      buttons.forEach(function (b) {
        var isSelected = multi ? selected.indexOf(b.dataset.value) !== -1 : selected === b.dataset.value;
        b.classList.toggle("selected", isSelected);
      });
    }
  };
}

var SLOT_LABELS = {
  breakfast: "Breakfast",
  snack: "Snack",
  lunch: "Lunch",
  "pre-training": "Pre-training snack",
  "top-up": "Top-up",
  dinner: "Dinner",
  recovery: "Recovery"
};

// ---- Plan data and building (Day 8) ----

function loadPlanData(dateISO) {
  return Promise.all([
    fetch("./data/foods.json").then(function (r) { return r.json(); }),
    fetch("./data/meals.json").then(function (r) { return r.json(); }),
    fetch("./data/rules.json").then(function (r) { return r.json(); }),
    FuelDB.getSetting("dislikedFoods"),
    FuelDB.getSetting("region"),
    computeTomorrowEffectiveDay(),
    FuelDB.getRecentDayRecords(dateISO, 6)
  ]).then(function (results) {
    return {
      foods: results[0],
      meals: results[1],
      rules: results[2],
      dislikedFoods: results[3] || [],
      region: results[4] || "ca",
      tomorrowEffectiveDay: results[5],
      recentPlans: results[6]
    };
  });
}

function buildAndSavePlanForToday(todayISO, checkin) {
  return loadPlanData(todayISO).then(function (data) {
    var plan = FuelEngine.buildPlan(todayISO, checkin, null, null, data);
    return FuelDB.savePlan(todayISO, plan).then(function () { return plan; });
  });
}

var ruleMetaCache = null;
function getRuleMetaMap() {
  if (ruleMetaCache) return Promise.resolve(ruleMetaCache);
  return fetch("./data/rules.json").then(function (r) { return r.json(); }).then(function (rules) {
    ruleMetaCache = {};
    rules.forEach(function (r) {
      ruleMetaCache[r.id] = { why: r.why, showWhenSkipped: r.showWhenSkipped !== false };
    });
    return ruleMetaCache;
  });
}

// ---- Home: the day's plan ----

var SKIP_TAG_LABELS = {
  "fermented": "fermented food",
  "iron-strong": "iron-rich food",
  "iron-blocker": "iron-blocking food",
  "vitamin-c": "a vitamin C food",
  "protein": "protein",
  "carb": "a carb",
  "fast-carb": "a quick carb",
  "fluid": "a drink",
  "salty": "something salty",
  "gut-gentle": "a gentle option"
};
var SKIP_REASON_LABELS = {
  "avoided by R10": "stomach unsettled"
};

function friendlySkipLabel(entry) {
  var reason = SKIP_REASON_LABELS[entry.reason] || entry.reason;
  if (entry.ruleId === "R8") return "extra food, fluid and salt (" + reason + ")";
  var label = SKIP_TAG_LABELS[entry.tag] || entry.tag;
  return label + " (" + reason + ")";
}

function renderPlanSlots(plan, ruleMeta) {
  var el = document.getElementById("home-timeline");
  if (!el) return;
  el.innerHTML = "";
  if (!plan || !plan.slots || !plan.slots.length) return;

  // Merge the R5 add-on into the same time-ordered list as the slots,
  // rather than always tacking it on after the last meal.
  var rows = plan.slots.map(function (s) { return { time: s.time, slot: s }; });
  if (plan.r5AddOn) rows.push({ time: plan.r5AddOn.time, addOn: plan.r5AddOn });
  rows.sort(function (a, b) { return a.time < b.time ? -1 : a.time > b.time ? 1 : 0; });

  var ul = document.createElement("ul");
  ul.className = "checklist plain-list plan-list";
  rows.forEach(function (row) {
    var li = document.createElement("li");

    if (row.addOn) {
      li.className = "plan-r5-addon";
      var addOnWhy = ruleMeta && ruleMeta.R5 && ruleMeta.R5.why;
      var addOnHeading = document.createElement("p");
      addOnHeading.className = "plan-slot-heading";
      addOnHeading.textContent = formatTime12h(row.addOn.time) + " — " + row.addOn.items.map(function (i) { return i.name; }).join(" + ");
      li.appendChild(addOnHeading);
      var addOnPortion = document.createElement("p");
      addOnPortion.className = "plan-slot-portion";
      addOnPortion.textContent = row.addOn.portion;
      li.appendChild(addOnPortion);
      if (addOnWhy) {
        var addOnWhyP = document.createElement("p");
        addOnWhyP.className = "plan-slot-why";
        addOnWhyP.textContent = "Why: " + addOnWhy;
        li.appendChild(addOnWhyP);
      }
      ul.appendChild(li);
      return;
    }

    var s = row.slot;
    var heading = document.createElement("p");
    heading.className = "plan-slot-heading";
    var headingText = formatTime12h(s.time) + " — " + (SLOT_LABELS[s.slot] || s.slot);
    if (s.tookOver) headingText += " (took over " + (SLOT_LABELS[s.tookOver] || s.tookOver) + ")";
    heading.textContent = headingText;
    li.appendChild(heading);

    var itemsP = document.createElement("p");
    itemsP.textContent = (s.items || []).map(function (i) { return i.name; }).join(" + ");
    li.appendChild(itemsP);

    var portionP = document.createElement("p");
    portionP.className = "plan-slot-portion";
    portionP.textContent = s.fallbackNote || s.portion || "";
    li.appendChild(portionP);

    if (!s.fallbackNote && s.whyRuleId) {
      var whyP = document.createElement("p");
      whyP.className = "plan-slot-why";
      var whyText = ruleMeta && ruleMeta[s.whyRuleId] && ruleMeta[s.whyRuleId].why;
      whyP.textContent = "Why: " + (whyText || s.whyRuleId);
      li.appendChild(whyP);
    }

    if (s.pairingTip) {
      var tipP = document.createElement("p");
      tipP.className = "plan-slot-tip";
      tipP.textContent = "Tip: " + s.pairingTip;
      li.appendChild(tipP);
    }

    if (s.seasonNote) {
      var seasonP = document.createElement("p");
      seasonP.className = "plan-slot-tip";
      seasonP.textContent = s.seasonNote;
      li.appendChild(seasonP);
    }

    if (s.isIronMeal) {
      var coffeeP = document.createElement("p");
      coffeeP.className = "plan-slot-tip";
      coffeeP.textContent = "Tip: Coffee or tea fits best at least 1 hour before this meal, not with it or in the hour after.";
      li.appendChild(coffeeP);
    }

    ul.appendChild(li);
  });
  el.appendChild(ul);
}

function renderSkippedLine(plan, ruleMeta) {
  var el = document.getElementById("home-skipped");
  if (!el) return;
  el.innerHTML = "";
  if (!plan || !plan.skipped || !plan.skipped.length) return;
  var shown = plan.skipped.filter(function (entry) {
    var meta = ruleMeta && ruleMeta[entry.ruleId];
    return !(meta && meta.showWhenSkipped === false);
  });
  // Each rule appears at most once, even if its request was dropped at
  // more than one slot.
  var seenRules = {};
  var deduped = shown.filter(function (entry) {
    if (seenRules[entry.ruleId]) return false;
    seenRules[entry.ruleId] = true;
    return true;
  });
  if (!deduped.length) return;
  var p = document.createElement("p");
  p.className = "skipped-line";
  p.textContent = "Skipped today: " + deduped.map(friendlySkipLabel).join("; ");
  el.appendChild(p);
}

function renderHomeStatus() {
  var el = document.getElementById("home-checkin-status");
  if (!el) return;
  var todayISO = getLocalDateISO(new Date());
  FuelDB.getDayRecord(todayISO).then(function (record) {
    el.innerHTML = "";
    if (record && record.checkin) {
      var p = document.createElement("p");
      p.textContent = "Checked in at " + formatTime12h(record.checkin.savedAt);
      var editBtn = document.createElement("button");
      editBtn.type = "button";
      editBtn.className = "primary-btn";
      editBtn.textContent = "Edit";
      editBtn.addEventListener("click", function () {
        showScreen("checkin");
        renderCheckinScreen();
      });
      el.appendChild(p);
      el.appendChild(editBtn);
    } else {
      var startBtn = document.createElement("button");
      startBtn.type = "button";
      startBtn.className = "primary-btn";
      startBtn.textContent = "Start check-in";
      startBtn.addEventListener("click", function () {
        showScreen("checkin");
        renderCheckinScreen();
      });
      el.appendChild(startBtn);
    }

    if (!record || !record.checkin) {
      renderPlanSlots(null);
      renderSkippedLine(null);
      return;
    }

    var hasFilledPlan = !!(record.plan && record.plan.slots && record.plan.slots.length && record.plan.slots[0].items);
    var planPromise = hasFilledPlan ? Promise.resolve(record.plan) : buildAndSavePlanForToday(todayISO, record.checkin);

    planPromise.then(function (plan) {
      return getRuleMetaMap().then(function (ruleMeta) {
        renderPlanSlots(plan, ruleMeta);
        renderSkippedLine(plan, ruleMeta);
      });
    });
  });
}

function renderCheckinScreen() {
  var container = document.getElementById("checkin-form");
  if (!container) return;
  var todayISO = getLocalDateISO(new Date());
  var dayKey = getTodayDayKey();

  Promise.all([
    FuelDB.getDayRecord(todayISO),
    loadWeekTemplate(),
    FuelDB.getWeekOverride(getCurrentWeekStartISO())
  ]).then(function (results) {
    var record = results[0];
    var template = results[1];
    var overrides = results[2];
    var effectiveDay = Object.assign({}, template[dayKey], overrides[dayKey] || {});

    var initial = record && record.checkin ? record.checkin : {
      workDay: effectiveDay.workDay,
      run: effectiveDay.run,
      runLength: effectiveDay.run === "none" ? null : DEFAULT_RUN_LENGTH,
      strength: effectiveDay.strength,
      start: effectiveDay.start,
      eveningOrder: effectiveDay.eveningOrder,
      feelings: [],
      jointPain: null,
      period: false
    };

    buildCheckinForm(container, initial, todayISO);
  });
}

function buildCheckinForm(container, initial, todayISO) {
  container.innerHTML = "";

  function field(labelText, groupEl) {
    var wrap = document.createElement("div");
    wrap.className = "field-group";
    var label = document.createElement("p");
    label.className = "field-label";
    label.textContent = labelText;
    wrap.appendChild(label);
    wrap.appendChild(groupEl);
    container.appendChild(wrap);
    return wrap;
  }

  var workDayGroup = createToggleGroup([["yes", "Yes"], ["no", "No"]], false);
  workDayGroup.set(initial.workDay ? "yes" : "no");
  var workDayWrap = field("Office day", workDayGroup.el);
  var workDayHint = document.createElement("p");
  workDayHint.className = "screen-hint";
  workDayHint.textContent = "No for work-from-home days and days off.";
  workDayWrap.appendChild(workDayHint);

  var runGroup = createToggleGroup([["none", "None"], ["easy", "Easy"], ["hard", "Hard"], ["long", "Long"]], false);
  runGroup.set(initial.run);
  field("Run today", runGroup.el);

  var runLengthGroup = createToggleGroup(RUN_LENGTH_OPTIONS, false);
  var runLengthWrap = field("Rough run length", runLengthGroup.el);
  runLengthGroup.set(initial.runLength || DEFAULT_RUN_LENGTH);
  runLengthWrap.hidden = initial.run === "none";

  runGroup.el.addEventListener("toggle-change", function () {
    if (runGroup.get() === "none") {
      runLengthWrap.hidden = true;
      runLengthGroup.set(null);
    } else {
      runLengthWrap.hidden = false;
      if (!runLengthGroup.get()) runLengthGroup.set(DEFAULT_RUN_LENGTH);
    }
  });

  var strengthGroup = createToggleGroup([["heavy", "Heavy"], ["light", "Light"], ["stretch", "Stretch"]], false);
  strengthGroup.set(initial.strength);
  field("Strength today", strengthGroup.el);

  var startWrap = document.createElement("div");
  startWrap.className = "field-group";
  var startLabel = document.createElement("label");
  startLabel.textContent = "Training start time";
  var startInput = document.createElement("input");
  startInput.type = "time";
  startInput.value = initial.start;
  startLabel.appendChild(startInput);
  startWrap.appendChild(startLabel);
  container.appendChild(startWrap);

  var eveningGroup = createToggleGroup([["snack-first", "Snack first"], ["dinner-first", "Dinner first"]], false);
  eveningGroup.set(initial.eveningOrder);
  field("Evening order", eveningGroup.el);

  var feelingsGroup = createToggleGroup(FEELING_OPTIONS, true);
  feelingsGroup.set(initial.feelings);
  field("How I feel", feelingsGroup.el);

  var jointPainOptions = [0, 1, 2, 3, 4, 5].map(function (n) { return [String(n), String(n)]; });
  var jointPainGroup = createToggleGroup(jointPainOptions, false);
  if (initial.jointPain !== null && initial.jointPain !== undefined) {
    jointPainGroup.set(String(initial.jointPain));
  }
  field("Joint pain (0–5)", jointPainGroup.el);

  var periodGroup = createToggleGroup([["yes", "Yes"], ["no", "No"]], false);
  periodGroup.set(initial.period ? "yes" : "no");
  field("Period today", periodGroup.el);

  var saveBtn = document.createElement("button");
  saveBtn.type = "button";
  saveBtn.className = "save-btn";
  saveBtn.textContent = "Save check-in";
  saveBtn.disabled = jointPainGroup.get() === null;
  container.appendChild(saveBtn);

  jointPainGroup.el.addEventListener("toggle-change", function () {
    saveBtn.disabled = jointPainGroup.get() === null;
  });

  saveBtn.addEventListener("click", function () {
    var now = new Date();
    var savedAt = String(now.getHours()).padStart(2, "0") + ":" + String(now.getMinutes()).padStart(2, "0");
    var checkinData = {
      workDay: workDayGroup.get() === "yes",
      run: runGroup.get(),
      runLength: runGroup.get() === "none" ? null : runLengthGroup.get(),
      strength: strengthGroup.get(),
      start: startInput.value,
      eveningOrder: eveningGroup.get(),
      feelings: feelingsGroup.get(),
      jointPain: Number(jointPainGroup.get()),
      period: periodGroup.get() === "yes",
      savedAt: savedAt
    };
    FuelDB.saveCheckin(todayISO, checkinData).then(function () {
      return buildAndSavePlanForToday(todayISO, checkinData);
    }).then(function () {
      showScreen("home");
      renderHomeStatus();
    });
  });
}
