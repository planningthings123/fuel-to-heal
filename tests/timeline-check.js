// Checks buildPlan's timeline (Day 7: no food yet) against the literal
// times and ranges hand-copied from tests/answer-key.md section 5 — on
// purpose, so this test doesn't just re-check the engine's own formulas
// against themselves. Fake data only.
//
// Dual-mode: runTimelineChecks is a function of FuelEngine alone (no data
// files), so it loads the same way in Node (this file, run directly with
// `node tests/timeline-check.js`) and in the browser (tests.html).
(function () {
  "use strict";

  function runTimelineChecks(FuelEngine, log) {
    log = log || function (s) { console.log(s); }; // eslint-disable-line no-console

    function toMinutes(hhmm) {
      var parts = hhmm.split(":");
      return parseInt(parts[0], 10) * 60 + parseInt(parts[1], 10);
    }

    var failures = [];
    var passCount = 0;
    var totalCount = 0;

    function fail(testName, message) {
      failures.push(testName + ": " + message);
    }

    function describeSlots(slots) {
      return slots
        .map(function (s) {
          return s.time + " " + s.slot + (s.tookOver ? " (took over " + s.tookOver + ")" : "");
        })
        .join(", ");
    }

    // expected: ordered array of { slot, time } (exact) or { slot, range: [start, end] },
    // each optionally with tookOver: "breakfast" | "lunch".
    function checkSlots(testName, actualSlots, expected) {
      var ok = true;
      if (actualSlots.length !== expected.length) {
        fail(testName, "expected " + expected.length + " slots, got " + actualSlots.length +
          " (" + describeSlots(actualSlots) + ")");
        ok = false;
      }
      var count = Math.min(actualSlots.length, expected.length);
      for (var i = 0; i < count; i++) {
        var actual = actualSlots[i];
        var exp = expected[i];
        if (actual.slot !== exp.slot) {
          fail(testName, "slot " + i + ": expected type \"" + exp.slot + "\", got \"" + actual.slot + "\" at " + actual.time);
          ok = false;
          continue;
        }
        if (exp.time && actual.time !== exp.time) {
          fail(testName, exp.slot + ": expected exactly " + exp.time + ", got " + actual.time);
          ok = false;
        }
        if (exp.range) {
          var m = toMinutes(actual.time);
          if (m < toMinutes(exp.range[0]) || m > toMinutes(exp.range[1])) {
            fail(testName, exp.slot + ": expected " + actual.time + " to be within " + exp.range[0] + "–" + exp.range[1]);
            ok = false;
          }
        }
        if (exp.tookOver && actual.tookOver !== exp.tookOver) {
          fail(testName, exp.slot + " at " + actual.time + ": expected tookOver \"" + exp.tookOver + "\", got " +
            JSON.stringify(actual.tookOver));
          ok = false;
        }
        if (!exp.tookOver && actual.tookOver) {
          fail(testName, exp.slot + " at " + actual.time + ": unexpected tookOver " + JSON.stringify(actual.tookOver));
          ok = false;
        }
      }
      return ok;
    }

    function checkSession(testName, actual, expected) {
      if (expected === null) {
        if (actual !== null) {
          fail(testName, "expected no session, got " + JSON.stringify(actual));
          return false;
        }
        return true;
      }
      if (!actual || actual.start !== expected.start || actual.end !== expected.end) {
        fail(testName, "expected session " + JSON.stringify(expected) + ", got " + JSON.stringify(actual));
        return false;
      }
      return true;
    }

    function checkR5AddOn(testName, actual, expectedRange) {
      if (expectedRange === null) {
        if (actual !== null) {
          fail(testName, "expected no R5 add-on, got " + JSON.stringify(actual));
          return false;
        }
        return true;
      }
      var m = toMinutes(actual.time);
      if (m < toMinutes(expectedRange[0]) || m > toMinutes(expectedRange[1])) {
        fail(testName, "R5 add-on: expected " + actual.time + " to be within " + expectedRange[0] + "–" + expectedRange[1]);
        return false;
      }
      return true;
    }

    // G9, generic: sorted, no two slots share a time, and no everyday meal
    // sits inside the training window or within 90 minutes of a training
    // slot. Worked out from the plan's own output, not hand-copied per test.
    function checkG9(testName, plan, checkin) {
      var ok = true;
      var times = plan.slots.map(function (s) { return toMinutes(s.time); });
      for (var i = 1; i < times.length; i++) {
        if (times[i] < times[i - 1]) {
          fail(testName, "G9: slots are out of time order (" + describeSlots(plan.slots) + ")");
          ok = false;
        }
        if (times[i] === times[i - 1]) {
          fail(testName, "G9: two slots share the time " + plan.slots[i].time);
          ok = false;
        }
      }
      if (!plan.trainingWindow) return ok;

      function isTrainingSlot(s) {
        if (s.slot === "pre-training" || s.slot === "top-up" || s.slot === "recovery") return true;
        if (s.slot === "dinner" && checkin.eveningOrder === "dinner-first") return true;
        return false;
      }

      var trainingTimes = plan.slots.filter(isTrainingSlot).map(function (s) { return toMinutes(s.time); });
      var winStart = toMinutes(plan.trainingWindow.start);
      var winEnd = toMinutes(plan.trainingWindow.end);

      plan.slots.filter(function (s) { return !isTrainingSlot(s); }).forEach(function (s) {
        var t = toMinutes(s.time);
        if (t >= winStart && t <= winEnd) {
          fail(testName, "G9: " + s.slot + " at " + s.time + " sits inside the training window " +
            plan.trainingWindow.start + "–" + plan.trainingWindow.end);
          ok = false;
          return;
        }
        var tooClose = trainingTimes.some(function (tt) { return Math.abs(t - tt) <= 90; });
        if (tooClose) {
          fail(testName, "G9: " + s.slot + " at " + s.time + " is within 90 minutes of a training slot");
          ok = false;
        }
      });
      return ok;
    }

    function runTest(def) {
      var plan = FuelEngine.buildPlan(def.date, def.checkin, def.fromTime, def.earlierPlan);
      var ok = true;
      ok = checkSlots(def.name, plan.slots, def.expectedSlots) && ok;
      ok = checkSession(def.name, plan.session, def.expectedSession) && ok;
      ok = checkR5AddOn(def.name, plan.r5AddOn, def.expectedR5AddOnRange) && ok;
      ok = checkG9(def.name, plan, def.checkin) && ok;
      log((ok ? "PASS" : "FAIL") + "  " + def.name);
      log("  slots: " + describeSlots(plan.slots));
      log("  session: " + JSON.stringify(plan.session) + "  trainingWindow: " + JSON.stringify(plan.trainingWindow) +
        "  r5AddOn: " + JSON.stringify(plan.r5AddOn));
      totalCount++;
      if (ok) passCount++;
      return plan;
    }

    // ---- T1 ----
    runTest({
      name: "T1 - Monday dinner-first, easy run 19:30, heavy strength",
      date: "2026-12-07",
      checkin: { workDay: true, run: "easy", runLength: "30-60", strength: "heavy", start: "19:30", eveningOrder: "dinner-first", feelings: [], jointPain: 0, period: false },
      fromTime: null,
      earlierPlan: null,
      expectedSession: { start: "19:30", end: "21:00" },
      expectedR5AddOnRange: ["18:15", "18:45"],
      expectedSlots: [
        { slot: "breakfast", time: "05:45" },
        { slot: "snack", time: "10:00" },
        { slot: "lunch", time: "12:00" },
        { slot: "snack", time: "15:30" },
        { slot: "dinner", time: "17:30" },
        { slot: "recovery", range: ["21:00", "22:00"] }
      ]
    });

    // ---- T2 ----
    runTest({
      name: "T2 - Wednesday hard run 18:30, light-headed",
      date: "2026-12-09",
      checkin: { workDay: true, run: "hard", runLength: "30-60", strength: "light", start: "18:30", eveningOrder: "snack-first", feelings: ["light-headed"], jointPain: 0, period: false },
      fromTime: null,
      earlierPlan: null,
      expectedSession: { start: "18:30", end: "19:30" },
      expectedR5AddOnRange: null,
      expectedSlots: [
        { slot: "breakfast", time: "05:45" },
        { slot: "snack", time: "10:00" },
        { slot: "lunch", time: "12:00" },
        { slot: "snack", time: "14:00" },
        { slot: "pre-training", range: ["15:30", "16:30"] },
        { slot: "top-up", range: ["17:30", "18:00"] },
        { slot: "recovery", range: ["19:30", "20:30"] }
      ]
    });

    // ---- T3 ----
    runTest({
      name: "T3 - Thursday no run, heavy strength 18:30, period",
      date: "2026-12-10",
      checkin: { workDay: true, run: "none", runLength: null, strength: "heavy", start: "18:30", eveningOrder: "snack-first", feelings: [], jointPain: 0, period: true },
      fromTime: null,
      earlierPlan: null,
      expectedSession: { start: "18:30", end: "19:30" },
      expectedR5AddOnRange: ["17:15", "17:45"],
      expectedSlots: [
        { slot: "breakfast", time: "05:45" },
        { slot: "snack", time: "10:00" },
        { slot: "lunch", time: "12:00" },
        { slot: "pre-training", range: ["15:30", "16:30"] },
        { slot: "recovery", range: ["19:30", "20:30"] }
      ]
    });

    // ---- T4 ----
    runTest({
      name: "T4 - Friday easy run 18:30, long run tomorrow 09:00",
      date: "2026-12-11",
      checkin: { workDay: true, run: "easy", runLength: "30-60", strength: "light", start: "18:30", eveningOrder: "snack-first", feelings: [], jointPain: 0, period: false },
      fromTime: null,
      earlierPlan: null,
      expectedSession: { start: "18:30", end: "19:30" },
      expectedR5AddOnRange: null,
      expectedSlots: [
        { slot: "breakfast", time: "05:45" },
        { slot: "snack", time: "10:00" },
        { slot: "lunch", time: "12:00" },
        { slot: "pre-training", range: ["15:30", "16:30"] },
        { slot: "recovery", range: ["19:30", "20:30"] }
      ]
    });

    // ---- T5 ----
    runTest({
      name: "T5 - Conflict Tuesday no run, heavy strength, period, stomach unsettled",
      date: "2026-12-08",
      checkin: { workDay: true, run: "none", runLength: null, strength: "heavy", start: "18:30", eveningOrder: "snack-first", feelings: ["stomach-unsettled"], jointPain: 0, period: true },
      fromTime: null,
      earlierPlan: null,
      expectedSession: { start: "18:30", end: "19:30" },
      expectedR5AddOnRange: ["17:15", "17:45"],
      expectedSlots: [
        { slot: "breakfast", time: "05:45" },
        { slot: "snack", time: "10:00" },
        { slot: "lunch", time: "12:00" },
        { slot: "pre-training", range: ["15:30", "16:30"] },
        { slot: "recovery", range: ["19:30", "20:30"] }
      ]
    });

    // ---- T6 ----
    runTest({
      name: "T6 - Conflict Wednesday hard run 18:30, light-headed and stomach unsettled",
      date: "2026-12-09",
      checkin: { workDay: true, run: "hard", runLength: "30-60", strength: "light", start: "18:30", eveningOrder: "snack-first", feelings: ["light-headed", "stomach-unsettled"], jointPain: 0, period: false },
      fromTime: null,
      earlierPlan: null,
      expectedSession: { start: "18:30", end: "19:30" },
      expectedR5AddOnRange: null,
      expectedSlots: [
        { slot: "breakfast", time: "05:45" },
        { slot: "snack", time: "10:00" },
        { slot: "lunch", time: "12:00" },
        { slot: "snack", time: "14:00" },
        { slot: "pre-training", range: ["15:30", "16:30"] },
        { slot: "top-up", range: ["17:30", "18:00"] },
        { slot: "recovery", range: ["19:30", "20:30"] }
      ]
    });

    // ---- T7: morning plan, then the 14:00 re-check ----
    var t7MorningCheckin = { workDay: true, run: "easy", runLength: "30-60", strength: "light", start: "18:30", eveningOrder: "snack-first", feelings: [], jointPain: 0, period: false };
    var t7Morning = runTest({
      name: "T7 - Friday morning plan (before the cancellation)",
      date: "2026-12-11",
      checkin: t7MorningCheckin,
      fromTime: null,
      earlierPlan: null,
      expectedSession: { start: "18:30", end: "19:30" },
      expectedR5AddOnRange: null,
      expectedSlots: [
        { slot: "breakfast", time: "05:45" },
        { slot: "snack", time: "10:00" },
        { slot: "lunch", time: "12:00" },
        { slot: "pre-training", range: ["15:30", "16:30"] },
        { slot: "recovery", range: ["19:30", "20:30"] }
      ]
    });

    var t7UpdatedCheckin = { workDay: true, run: "easy", runLength: "30-60", strength: "light", start: "18:30", eveningOrder: "snack-first", feelings: ["light-headed"], jointPain: 0, period: false, planChange: "cancelled" };
    runTest({
      name: "T7 - Friday 14:00 re-check (training cancelled, light-headed)",
      date: "2026-12-11",
      checkin: t7UpdatedCheckin,
      fromTime: "14:00",
      earlierPlan: t7Morning,
      expectedSession: null,
      expectedR5AddOnRange: null,
      expectedSlots: [
        { slot: "breakfast", time: "05:45" },
        { slot: "snack", time: "10:00" },
        { slot: "lunch", time: "12:00" },
        { slot: "snack", time: "15:30" },
        { slot: "dinner", time: "18:30" }
      ]
    });

    // ---- T8 ----
    runTest({
      name: "T8 - Monday day off, easy run 10:00 (morning session)",
      date: "2026-12-14",
      checkin: { workDay: false, run: "easy", runLength: "30-60", strength: "stretch", start: "10:00", eveningOrder: "snack-first", feelings: [], jointPain: 0, period: false },
      fromTime: null,
      earlierPlan: null,
      expectedSession: { start: "10:00", end: "11:00" },
      expectedR5AddOnRange: null,
      expectedSlots: [
        { slot: "pre-training", range: ["07:00", "08:00"], tookOver: "breakfast" },
        { slot: "recovery", range: ["11:00", "12:00"], tookOver: "lunch" },
        { slot: "snack", time: "15:30" },
        { slot: "dinner", time: "18:30" }
      ]
    });

    // ---- T9 ----
    runTest({
      name: "T9 - Wednesday half day at the office, easy run 13:00 (midday session)",
      date: "2026-12-16",
      checkin: { workDay: true, run: "easy", runLength: "30-60", strength: "light", start: "13:00", eveningOrder: "snack-first", feelings: [], jointPain: 0, period: false },
      fromTime: null,
      earlierPlan: null,
      expectedSession: { start: "13:00", end: "14:00" },
      expectedR5AddOnRange: null,
      expectedSlots: [
        { slot: "breakfast", time: "05:45" },
        { slot: "pre-training", range: ["10:00", "11:00"], tookOver: "lunch" },
        { slot: "recovery", range: ["14:00", "15:00"] },
        { slot: "dinner", time: "18:30" }
      ]
    });

    // ---- T10 ----
    runTest({
      name: "T10 - Tuesday rest day, slept badly",
      date: "2026-12-15",
      checkin: { workDay: true, run: "none", runLength: null, strength: "stretch", start: null, eveningOrder: "snack-first", feelings: ["slept-badly"], jointPain: 0, period: false },
      fromTime: null,
      earlierPlan: null,
      expectedSession: null,
      expectedR5AddOnRange: null,
      expectedSlots: [
        { slot: "breakfast", time: "05:45" },
        { slot: "snack", time: "10:00" },
        { slot: "lunch", time: "12:00" },
        { slot: "snack", time: "13:45" },
        { slot: "snack", time: "15:30" },
        { slot: "dinner", time: "18:30" }
      ]
    });

    // ---- T11 ----
    runTest({
      name: "T11 - Saturday day off, long run over 75 min at 09:00",
      date: "2026-12-12",
      checkin: { workDay: false, run: "long", runLength: "over-75", strength: "stretch", start: "09:00", eveningOrder: "snack-first", feelings: [], jointPain: 0, period: false },
      fromTime: null,
      earlierPlan: null,
      expectedSession: { start: "09:00", end: "10:30" },
      expectedR5AddOnRange: null,
      expectedSlots: [
        { slot: "pre-training", time: "06:30", tookOver: "breakfast" },
        { slot: "top-up", time: "08:15" },
        { slot: "recovery", time: "11:00", tookOver: "lunch" },
        { slot: "snack", time: "13:15" },
        { slot: "snack", time: "15:30" },
        { slot: "dinner", time: "18:30" }
      ]
    });

    // ---- T12 ----
    runTest({
      name: "T12 - same as T9 plus slept-badly (extra snack falls inside the training window)",
      date: "2026-12-16",
      checkin: { workDay: true, run: "easy", runLength: "30-60", strength: "light", start: "13:00", eveningOrder: "snack-first", feelings: ["slept-badly"], jointPain: 0, period: false },
      fromTime: null,
      earlierPlan: null,
      expectedSession: { start: "13:00", end: "14:00" },
      expectedR5AddOnRange: null,
      expectedSlots: [
        { slot: "breakfast", time: "05:45" },
        { slot: "pre-training", range: ["10:00", "11:00"], tookOver: "lunch" },
        { slot: "recovery", range: ["14:00", "15:00"] },
        { slot: "snack", time: "16:30" },
        { slot: "dinner", time: "18:30" }
      ]
    });

    log("");
    log(passCount + " / " + totalCount + " test days passed.");
    log("");
    if (failures.length) {
      log(failures.length + " FAILURE(S):");
      failures.forEach(function (f) { log(" - " + f); });
    } else {
      log("All timeline checks passed.");
    }

    return { passCount: passCount, totalCount: totalCount, failures: failures, ok: failures.length === 0 };
  }

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { runTimelineChecks: runTimelineChecks };
    if (require.main === module) {
      var FuelEngine = require("../engine.js");
      var result = runTimelineChecks(FuelEngine);
      if (!result.ok) process.exitCode = 1;
    }
  } else {
    window.FuelTimelineCases = { runTimelineChecks: runTimelineChecks };
  }
})();
