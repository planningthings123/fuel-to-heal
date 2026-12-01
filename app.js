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
      showScreen(this.dataset.screen);
    });
  }

  initSettingsScreen();
  initWeekScreen();
});

// ---- Settings screen ----

var DEFAULT_TRAINING_TIME = "18:30";

function initSettingsScreen() {
  var timeInput = document.getElementById("settings-default-time");
  var regionSelect = document.getElementById("settings-region");
  var dislikedList = document.getElementById("settings-disliked-list");

  FuelDB.getSetting("defaultTrainingTime").then(function (value) {
    timeInput.value = value || DEFAULT_TRAINING_TIME;
  });
  timeInput.addEventListener("change", function () {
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

function getCurrentWeekStartISO() {
  var now = new Date();
  var dayNum = now.getDay(); // 0 = Sunday .. 6 = Saturday
  var diffToMonday = dayNum === 0 ? -6 : 1 - dayNum;
  var monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() + diffToMonday);
  var yyyy = monday.getFullYear();
  var mm = String(monday.getMonth() + 1).padStart(2, "0");
  var dd = String(monday.getDate()).padStart(2, "0");
  return yyyy + "-" + mm + "-" + dd;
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

function initWeekScreen() {
  var container = document.getElementById("week-days");
  var weekStart = getCurrentWeekStartISO();

  Promise.all([loadWeekTemplate(), FuelDB.getWeekOverride(weekStart)]).then(function (results) {
    var template = results[0];
    var overrides = results[1];
    container.innerHTML = "";
    WEEK_DAYS.forEach(function (dayKey) {
      container.appendChild(buildDayRow(dayKey, template, overrides[dayKey], weekStart));
    });
  });
}

function buildDayRow(dayKey, template, override, weekStart) {
  var effective = Object.assign({}, template[dayKey], override || {});
  var row = document.createElement("div");
  row.className = "week-day";

  var heading = document.createElement("h2");
  heading.textContent = WEEK_DAY_LABELS[dayKey];
  row.appendChild(heading);

  var workDayLabel = document.createElement("label");
  var workDayInput = document.createElement("input");
  workDayInput.type = "checkbox";
  workDayInput.checked = !!effective.workDay;
  workDayLabel.appendChild(workDayInput);
  workDayLabel.appendChild(document.createTextNode(" Work day"));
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
  var pendingDay = null;

  function currentFieldValues() {
    return {
      workDay: workDayInput.checked,
      run: runSelect.value,
      strength: strengthSelect.value,
      start: startInput.value,
      eveningOrder: eveningSelect.value
    };
  }

  function onFieldChanged() {
    var candidate = currentFieldValues();
    var nowTraining = isTrainingDay(candidate);
    if (!wasTraining && nowTraining) {
      FuelDB.getSetting("defaultTrainingTime").then(function (value) {
        startInput.value = value || DEFAULT_TRAINING_TIME;
        candidate.start = startInput.value;
        pendingDay = candidate;
        prompt.hidden = false;
      });
    } else {
      pendingDay = candidate;
      prompt.hidden = false;
    }
  }

  workDayInput.addEventListener("change", onFieldChanged);
  runSelect.addEventListener("change", onFieldChanged);
  strengthSelect.addEventListener("change", onFieldChanged);
  startInput.addEventListener("change", onFieldChanged);
  eveningSelect.addEventListener("change", onFieldChanged);

  weekBtn.addEventListener("click", function () {
    FuelDB.setWeekOverride(weekStart, dayKey, pendingDay).then(function () {
      effective = pendingDay;
      wasTraining = isTrainingDay(effective);
      pendingDay = null;
      prompt.hidden = true;
    });
  });

  templateBtn.addEventListener("click", function () {
    FuelDB.getSetting("weekTemplate").then(function (currentTemplate) {
      currentTemplate[dayKey] = pendingDay;
      return FuelDB.setSetting("weekTemplate", currentTemplate);
    }).then(function () {
      effective = pendingDay;
      wasTraining = isTrainingDay(effective);
      pendingDay = null;
      prompt.hidden = true;
    });
  });

  cancelBtn.addEventListener("click", function () {
    workDayInput.checked = !!effective.workDay;
    runSelect.value = effective.run;
    strengthSelect.value = effective.strength;
    startInput.value = effective.start;
    eveningSelect.value = effective.eveningOrder;
    pendingDay = null;
    prompt.hidden = true;
  });

  return row;
}
