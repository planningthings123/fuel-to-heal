// Pure plan-building logic: no DOM, no IndexedDB. Loadable as a browser
// global (FuelEngine) and, unchanged, as a Node module for tests/*.js.
var FuelEngine = (function () {
  "use strict";

  var SESSION_MINUTES_BY_RUN_LENGTH = {
    "under-30": 30,
    "30-60": 60,
    "60-75": 75,
    "over-75": 90
  };

  var EVERYDAY_ANCHORS_OFFICE = {
    breakfast: "05:45",
    morningSnack: "10:00",
    lunch: "12:00",
    afternoonSnack: "15:30",
    dinner: "18:30"
  };
  var EVERYDAY_ANCHORS_HOME = {
    breakfast: "08:00",
    morningSnack: "10:00",
    lunch: "12:00",
    afternoonSnack: "15:30",
    dinner: "18:30"
  };

  var EARLIEST_TRAINING_MINUTES = 5 * 60 + 30; // 05:30

  function toMinutes(hhmm) {
    var parts = hhmm.split(":");
    return parseInt(parts[0], 10) * 60 + parseInt(parts[1], 10);
  }

  function toHHMM(totalMinutes) {
    var m = ((totalMinutes % 1440) + 1440) % 1440;
    var h = Math.floor(m / 60);
    var mm = m % 60;
    return String(h).padStart(2, "0") + ":" + String(mm).padStart(2, "0");
  }

  function clampTrainingMinutes(minutes) {
    return minutes < EARLIEST_TRAINING_MINUTES ? EARLIEST_TRAINING_MINUTES : minutes;
  }

  function roundTo15(minutes) {
    return Math.round(minutes / 15) * 15;
  }

  function hasFeeling(checkin, feeling) {
    return !!(checkin.feelings && checkin.feelings.indexOf(feeling) !== -1);
  }

  // A hard run, or a long run over 60 minutes (D13) — the condition R4 and
  // R17 share. Checked against `runLength` itself, not raw minutes: session
  // length (below) uses the top of the checked-in range, so a plain minutes
  // comparison would wrongly count a "30-60" run (which rounds up to 60) as
  // being over 60.
  function isHardOrLongOver60(checkin) {
    if (checkin.run === "hard") return true;
    if (checkin.run === "long" && (checkin.runLength === "60-75" || checkin.runLength === "over-75")) return true;
    return false;
  }

  function sessionLengthMinutes(checkin) {
    var hasRun = checkin.run !== "none";
    var hasHeavyStrength = checkin.strength === "heavy";
    if (hasRun && hasHeavyStrength) {
      return SESSION_MINUTES_BY_RUN_LENGTH[checkin.runLength] + 30;
    }
    if (hasRun) {
      return SESSION_MINUTES_BY_RUN_LENGTH[checkin.runLength];
    }
    if (hasHeavyStrength) {
      return 60;
    }
    return 0;
  }

  function wantsTopUp(checkin) {
    // D3: R4 (hard run, or long run over 60 min) or R8 (light-headed, with
    // a session still planned — callers only ask this when one is).
    return isHardOrLongOver60(checkin) || hasFeeling(checkin, "light-headed");
  }

  function wantsExtraSnack(checkin, sessionPlanned) {
    // R4 needs a session; R9 (low-energy / slept-badly) applies on any day.
    var r4Active = sessionPlanned && isHardOrLongOver60(checkin);
    var r9Active = hasFeeling(checkin, "low-energy") || hasFeeling(checkin, "slept-badly");
    return r4Active || r9Active;
  }

  // Builds the whole day's timeline fresh from one check-in, with no
  // knowledge of any earlier plan. buildPlan (below) is what applies the
  // mid-day freeze on top of this.
  function buildFullTimeline(checkin) {
    var hasSession = checkin.run !== "none" || checkin.strength === "heavy";
    var sessionPlanned = hasSession && checkin.planChange !== "cancelled";
    var isHeavyStrength = sessionPlanned && checkin.strength === "heavy";

    var session = null;
    var trainingWindow = null;
    var r5AddOn = null;
    var trainingSlots = []; // { slot, time (minutes), tookOver? }

    var anchors = checkin.workDay ? EVERYDAY_ANCHORS_OFFICE : EVERYDAY_ANCHORS_HOME;
    var dinnerFirstActive = sessionPlanned && checkin.eveningOrder === "dinner-first";

    if (sessionPlanned) {
      var S = toMinutes(checkin.start);
      var E = S + sessionLengthMinutes(checkin);
      session = { start: toHHMM(S), end: toHHMM(E) };

      var needsTopUp = wantsTopUp(checkin);

      if (dinnerFirstActive) {
        trainingSlots.push({ slot: "dinner", time: clampTrainingMinutes(S - 120) });
      } else {
        trainingSlots.push({ slot: "pre-training", time: clampTrainingMinutes(S - 150) });
      }
      if (needsTopUp) {
        trainingSlots.push({ slot: "top-up", time: clampTrainingMinutes(S - 45) });
      }
      trainingSlots.push({ slot: "recovery", time: clampTrainingMinutes(E + 30) });

      if (isHeavyStrength) {
        r5AddOn = { time: toHHMM(clampTrainingMinutes(S - 60)) };
      }

      var firstTrainingTime = trainingSlots.reduce(function (min, s) {
        return Math.min(min, s.time);
      }, Infinity);
      var recoverySlotTime = trainingSlots.filter(function (s) { return s.slot === "recovery"; })[0].time;
      // The training window runs from the first training slot to the
      // recovery slot — not from the session's own start/end.
      trainingWindow = { start: toHHMM(firstTrainingTime), end: toHHMM(recoverySlotTime) };
    }

    function isSkipped(anchorMinutes) {
      if (!trainingWindow) return false;
      var winStart = toMinutes(trainingWindow.start);
      var winEnd = toMinutes(trainingWindow.end);
      if (anchorMinutes >= winStart && anchorMinutes <= winEnd) return true;
      // "Within 90 minutes" is inclusive: exactly 90 minutes still skips.
      for (var i = 0; i < trainingSlots.length; i++) {
        if (Math.abs(anchorMinutes - trainingSlots[i].time) <= 90) return true;
      }
      return false;
    }

    // Nearest training slot to an anchor time; ties go to the earlier slot.
    // Only the pre-training snack, the dinner-first dinner, and the
    // recovery slot can take over a meal — the top-up never does, since
    // it's a quick carb, not a meal.
    function nearestTrainingSlot(anchorMinutes) {
      var eligible = trainingSlots.filter(function (s) { return s.slot !== "top-up"; });
      var best = null;
      var bestDist = Infinity;
      eligible.forEach(function (s) {
        var dist = Math.abs(anchorMinutes - s.time);
        if (dist < bestDist || (dist === bestDist && best !== null && s.time < best.time)) {
          bestDist = dist;
          best = s;
        }
      });
      return best;
    }

    var everydaySlots = [];
    var breakfastMin = toMinutes(anchors.breakfast);
    var morningSnackMin = toMinutes(anchors.morningSnack);
    var lunchMin = toMinutes(anchors.lunch);
    var afternoonSnackMin = toMinutes(anchors.afternoonSnack);
    var dinnerMin = toMinutes(anchors.dinner);

    if (!isSkipped(breakfastMin)) {
      everydaySlots.push({ slot: "breakfast", time: breakfastMin });
    } else {
      var breakfastTakenBy = nearestTrainingSlot(breakfastMin);
      if (breakfastTakenBy) {
        breakfastTakenBy.tookOver = (breakfastTakenBy.tookOver || []).concat("breakfast");
      }
    }

    // A skipped snack is just dropped — only breakfast and lunch get a take-over.
    if (!isSkipped(morningSnackMin)) {
      everydaySlots.push({ slot: "snack", time: morningSnackMin });
    }

    if (!isSkipped(lunchMin)) {
      everydaySlots.push({ slot: "lunch", time: lunchMin });
    } else {
      var lunchTakenBy = nearestTrainingSlot(lunchMin);
      if (lunchTakenBy) {
        lunchTakenBy.tookOver = (lunchTakenBy.tookOver || []).concat("lunch");
      }
    }

    if (!isSkipped(afternoonSnackMin)) {
      everydaySlots.push({ slot: "snack", time: afternoonSnackMin });
    }

    // Dinner is unconditionally replaced by the dinner-first meal when one
    // exists; otherwise it follows the normal skip rule (dropped, no take-over).
    if (!dinnerFirstActive && !isSkipped(dinnerMin)) {
      everydaySlots.push({ slot: "dinner", time: dinnerMin });
    }

    var extraSnack = null;
    if (wantsExtraSnack(checkin, sessionPlanned)) {
      var lunchAnchorTime = lunchMin;
      var tookOverLunchSlot = trainingSlots.filter(function (s) {
        return s.tookOver && s.tookOver.indexOf("lunch") !== -1;
      })[0];
      if (tookOverLunchSlot) lunchAnchorTime = tookOverLunchSlot.time;

      var soFar = trainingSlots.concat(everydaySlots).sort(function (a, b) { return a.time - b.time; });
      var nextSlot = null;
      for (var j = 0; j < soFar.length; j++) {
        if (soFar[j].time > lunchAnchorTime) {
          nextSlot = soFar[j];
          break;
        }
      }
      if (nextSlot) {
        extraSnack = { slot: "snack", time: roundTo15((lunchAnchorTime + nextSlot.time) / 2) };
      }
    }

    var allSlots = trainingSlots.concat(everydaySlots);
    if (extraSnack) allSlots.push(extraSnack);
    allSlots.sort(function (a, b) { return a.time - b.time; });

    var slots = allSlots.map(function (s) {
      var out = { slot: s.slot, time: toHHMM(s.time) };
      if (s.tookOver && s.tookOver.length) {
        out.tookOver = s.tookOver.length === 1 ? s.tookOver[0] : s.tookOver;
      }
      return out;
    });

    return { session: session, trainingWindow: trainingWindow, r5AddOn: r5AddOn, slots: slots };
  }

  // The morning plan, the mid-day re-check, and Tomorrow all call this with
  // different inputs. `fromTime` + `earlierPlan` together mean "re-check":
  // everything is recomputed fresh from `checkin`, but any slot at or
  // before `fromTime` is taken verbatim from `earlierPlan` instead, since
  // it's already happened and the plan for it is locked in (D10).
  function buildPlan(date, checkin, fromTime, earlierPlan) {
    var fresh = buildFullTimeline(checkin);
    var slots = fresh.slots;

    if (fromTime && earlierPlan) {
      var fromMinutes = toMinutes(fromTime);
      var frozen = earlierPlan.slots.filter(function (s) { return toMinutes(s.time) <= fromMinutes; });
      var rebuilt = fresh.slots.filter(function (s) { return toMinutes(s.time) > fromMinutes; });
      slots = frozen.concat(rebuilt).sort(function (a, b) { return toMinutes(a.time) - toMinutes(b.time); });
    }

    return {
      date: date,
      safetyNotes: [],
      session: fresh.session,
      trainingWindow: fresh.trainingWindow,
      r5AddOn: fresh.r5AddOn,
      slots: slots
    };
  }

  return {
    buildPlan: buildPlan,
    _internal: { toMinutes: toMinutes, toHHMM: toHHMM, buildFullTimeline: buildFullTimeline }
  };
})();

if (typeof module !== "undefined" && module.exports) {
  module.exports = FuelEngine;
}
