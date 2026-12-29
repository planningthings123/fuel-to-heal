// Renders tests.html: fetches the fake-only data files, runs the shared
// plan and timeline checks, and shows pass/fail with tap-to-expand detail.
// Never opens IndexedDB and never loads db.js.
(function () {
  "use strict";

  function el(tag, opts) {
    var e = document.createElement(tag);
    if (opts) {
      if (opts.className) e.className = opts.className;
      if (opts.text !== undefined) e.textContent = opts.text;
    }
    return e;
  }

  function fetchJSON(path) {
    return fetch(path).then(function (r) { return r.json(); });
  }

  function renderListSection(title, items) {
    var section = el("div", { className: "tests-section" });
    section.appendChild(el("h3", { text: title + " (" + items.length + ")" }));
    if (items.length === 0) {
      section.appendChild(el("p", { className: "tests-empty", text: "None." }));
    } else {
      var ul = document.createElement("ul");
      items.forEach(function (it) { ul.appendChild(el("li", { text: it })); });
      section.appendChild(ul);
    }
    return section;
  }

  function renderTestItem(r) {
    var li = el("li", { className: "tests-item " + (r.pass ? "tests-item-pass" : "tests-item-fail") });
    var details = document.createElement("details");
    var summary = document.createElement("summary");
    summary.textContent = (r.pass ? "PASS  " : "FAIL  ") + r.label;
    details.appendChild(summary);
    var body = el("div", { className: "tests-item-body" });
    (r.lines || []).forEach(function (l) { body.appendChild(el("p", { className: "tests-line", text: l })); });
    if (!r.pass) {
      r.fails.forEach(function (f) { body.appendChild(el("p", { className: "tests-fail-line", text: "- " + f })); });
    }
    details.appendChild(body);
    li.appendChild(details);
    return li;
  }

  function slotLine(s) {
    var line = s.time + " " + s.slot + (s.tookOver ? " (took over " + s.tookOver + ")" : "") +
      " | " + s.items.map(function (it) { return it.name; }).join(" + ") + " | why: " + s.whyRuleId;
    if (s.pairingTip) line += " | tip: " + s.pairingTip;
    if (s.seasonNote) line += " | " + s.seasonNote;
    return line;
  }

  function renderFortnight(r) {
    var section = el("div", { className: "tests-section" });
    section.appendChild(el("h3", { text: (r.pass ? "PASS  " : "FAIL  ") + r.label }));
    if (!r.pass) {
      var failList = document.createElement("ul");
      r.fails.forEach(function (f) { failList.appendChild(el("li", { className: "tests-fail-line", text: f })); });
      section.appendChild(failList);
    }
    (r.days || []).forEach(function (d) {
      var details = document.createElement("details");
      var summary = document.createElement("summary");
      summary.textContent = d.date + " (" + d.weekday + ") run=" + d.checkin.run + " strength=" + d.checkin.strength + " start=" + d.checkin.start;
      details.appendChild(summary);
      var ul = document.createElement("ul");
      d.plan.slots.forEach(function (s) { ul.appendChild(el("li", { className: "tests-line", text: slotLine(s) })); });
      if (d.plan.r5AddOn) {
        ul.appendChild(el("li", {
          className: "tests-line",
          text: "R5 add-on " + d.plan.r5AddOn.time + ": " + d.plan.r5AddOn.items.map(function (it) { return it.name; }).join(" + ")
        }));
      }
      details.appendChild(ul);
      section.appendChild(details);
    });
    return section;
  }

  function renderRawLog(title, lines) {
    var details = document.createElement("details");
    var summary = document.createElement("summary");
    summary.textContent = title;
    details.appendChild(summary);
    var pre = document.createElement("pre");
    pre.className = "tests-raw-log";
    pre.textContent = lines.join("\n");
    details.appendChild(pre);
    return details;
  }

  function render(root, planResult, planLog, timelineResult, timelineLog) {
    root.textContent = "";

    var overallOk = planResult.ok && timelineResult.ok;
    root.appendChild(el("h1", { className: overallOk ? "tests-pass" : "tests-fail", text: overallOk ? "All tests passed" : "Some tests failed" }));
    root.appendChild(el("p", {
      text: "Plan checks: " + planResult.passCount + " / " + planResult.totalCount +
        " (sweep: " + planResult.sweep.count + " combinations, " + planResult.sweep.fails.length + " failures). " +
        "Timeline checks: " + timelineResult.passCount + " / " + timelineResult.totalCount + "."
    }));

    root.appendChild(renderListSection(
      "Fallback-using slots (should be empty)",
      planResult.fallbackUsages.map(function (u) { return u.label + ": " + JSON.stringify(u.usedFallback); })
    ));
    root.appendChild(renderListSection(
      "Slots missing a \"why\" (should be empty)",
      planResult.missingWhys.map(function (m) { return m.label + " " + m.time + " " + m.slot; })
    ));

    root.appendChild(el("h2", { text: "Plan checks" }));
    var list = el("ul", { className: "tests-list" });
    planResult.namedResults.forEach(function (r) {
      if (r.days) return; // fortnights get their own section below
      list.appendChild(renderTestItem(r));
    });
    root.appendChild(list);

    if (planResult.sweep.fails.length) {
      root.appendChild(renderListSection("Sweep failures", planResult.sweep.fails));
    }

    root.appendChild(el("h2", { text: "Fake fortnights" }));
    planResult.namedResults.forEach(function (r) {
      if (!r.days) return;
      root.appendChild(renderFortnight(r));
    });

    root.appendChild(el("h2", { text: "Timeline checks" }));
    root.appendChild(el("p", { text: timelineResult.passCount + " / " + timelineResult.totalCount + " test days passed." }));
    if (timelineResult.failures.length) {
      root.appendChild(renderListSection("Timeline failures", timelineResult.failures));
    }

    root.appendChild(renderRawLog("Full plan-check log", planLog));
    root.appendChild(renderRawLog("Full timeline-check log", timelineLog));
  }

  var root = document.getElementById("tests-root");

  Promise.all([
    fetchJSON("./data/foods.json"),
    fetchJSON("./data/meals.json"),
    fetchJSON("./data/rules.json"),
    fetchJSON("./data/week.json")
  ]).then(function (results) {
    var foods = results[0], meals = results[1], rules = results[2], week = results[3];

    var planLog = [];
    var planResult = window.FuelPlanCases.runPlanChecks(foods, meals, rules, window.FuelEngine, week, function (s) { planLog.push(s); });

    var timelineLog = [];
    var timelineResult = window.FuelTimelineCases.runTimelineChecks(window.FuelEngine, function (s) { timelineLog.push(s); });

    render(root, planResult, planLog, timelineResult, timelineLog);
  }).catch(function (err) {
    root.textContent = "Could not load or run the tests: " + err.message;
  });
})();
