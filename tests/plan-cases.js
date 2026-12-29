// Shared test logic for Day 9: the test-day definitions (T1-T12, T5b, the
// extra Day 8 review cases, T7's re-check) and the generic properties
// (section 4, G1-G12) that every plan must satisfy, plus the Day 9 rotation,
// season, and fortnight checks. Fake data only.
//
// Data-agnostic: everything here is a function of the `foods`, `meals`,
// `rules`, `FuelEngine`, and `week` passed into runPlanChecks, so this file
// loads the same way in Node (tests/plan-check.js) and in the browser
// (tests.html) - neither reads a file or does its own require/fetch.
(function () {
  "use strict";

  function runPlanChecks(foods, meals, rules, FuelEngine, week, log) {
    log = log || function (s) { console.log(s); }; // eslint-disable-line no-console

    var foodsById = {};
    foods.forEach(function (f) { foodsById[f.id] = f; });

    var mealTagsById = {};
    var mealFoodsById = {};
    meals.forEach(function (m) {
      var set = {};
      m.foods.forEach(function (fid) {
        var f = foodsById[fid];
        if (f) (f.tags || []).forEach(function (t) { set[t] = true; });
      });
      mealTagsById[m.id] = Object.keys(set);
      mealFoodsById[m.id] = m.foods;
    });

    function tagsForSlot(slot) {
      var set = {};
      if (slot.mealId) {
        (mealTagsById[slot.mealId] || []).forEach(function (t) { set[t] = true; });
      }
      (slot.foodIds || []).forEach(function (fid) {
        var f = foodsById[fid];
        if (f) (f.tags || []).forEach(function (t) { set[t] = true; });
      });
      return Object.keys(set);
    }

    function hasNeed(tags, need) {
      if (need === "carb") return tags.indexOf("carb") !== -1 || tags.indexOf("fast-carb") !== -1;
      if (need === "gut-gentle") return tags.indexOf("high-fiber") === -1 && tags.indexOf("high-fat") === -1 && tags.indexOf("spicy") === -1;
      return tags.indexOf(need) !== -1;
    }

    function sameSkipped(actual, expected) {
      if (actual.length !== expected.length) return false;
      var used = actual.slice();
      return expected.every(function (exp) {
        var idx = used.findIndex(function (a) { return a.ruleId === exp.ruleId && a.tag === exp.tag && a.reason === exp.reason; });
        if (idx === -1) return false;
        used.splice(idx, 1);
        return true;
      });
    }

    function toMin(hhmm) {
      var parts = hhmm.split(":");
      return parseInt(parts[0], 10) * 60 + parseInt(parts[1], 10);
    }

    function addDaysISO(dateISO, delta) {
      var d = new Date(dateISO + "T00:00:00Z");
      d.setUTCDate(d.getUTCDate() + delta);
      return d.toISOString().slice(0, 10);
    }

    var isFoodAvailable = FuelEngine._internal.isFoodAvailable;
    var isMealAvailable = FuelEngine._internal.isMealAvailable;

    // Is there any available (D17), non-disliked meal or food for this slot
    // type that carries `tag`? Used by G11 to tell a real drop (nothing
    // could have had protein) from a bug (something could have, but didn't).
    function anyOptionWithTag(slotType, month, disliked, tag) {
      var hasIt = meals.some(function (m) {
        if (m.slots.indexOf(slotType) === -1) return false;
        if (!isMealAvailable(m, foodsById, month)) return false;
        if (m.foods.some(function (fid) { return disliked.indexOf(fid) !== -1; })) return false;
        return (mealTagsById[m.id] || []).indexOf(tag) !== -1;
      });
      if (hasIt) return true;
      return foods.some(function (f) {
        if (f.slots.indexOf(slotType) === -1) return false;
        if (!isFoodAvailable(f, month)) return false;
        if (disliked.indexOf(f.id) !== -1) return false;
        return (f.tags || []).indexOf(tag) !== -1;
      });
    }

    // Generic properties (section 4, G1-G12) run against every plan, on top
    // of each test's own hand-typed expectations.
    function checkGenericProperties(plan, def) {
      var fails = [];
      var checkin = def.checkin;
      var feelings = checkin.feelings || [];
      var r10Active = feelings.indexOf("stomach-unsettled") !== -1;
      // R11 (period) and R13 (no run today - a cancellation normalizes run
      // to "none" too, same as the engine's own flags) are the only rules
      // that ever ask for a second iron-strong slot; the two-slot cap only
      // applies on a day when one of them is active (D16).
      var normalizedRun = checkin.planChange === "cancelled" ? "none" : checkin.run;
      var needsSecondIron = !!checkin.period || normalizedRun === "none";
      var month = parseInt(def.date.split("-")[1], 10);
      var disliked = def.dislikedFoods || [];
      var sessionActive = !!plan.session;
      var E = sessionActive ? toMin(plan.session.end) : null;
      var S = sessionActive ? toMin(plan.session.start) : null;

      var ironMealSlots = plan.slots.filter(function (s) { return s.isIronMeal; });
      var ironSlotsAll = plan.slots.filter(function (s) { return tagsForSlot(s).indexOf("iron-strong") !== -1; });
      var fermentedSlots = plan.slots.filter(function (s) { return tagsForSlot(s).indexOf("fermented") !== -1; });
      var r1Skip = plan.skipped.some(function (e) { return e.ruleId === "R1"; });
      var r16Skip = plan.skipped.some(function (e) { return e.ruleId === "R16"; });

      // G1
      plan.slots.forEach(function (s) {
        if (!s.whyRuleId && !s.fallbackNote) fails.push("G1: " + s.time + " " + s.slot + " has no why");
      });

      // G2 (the universal cases: R10's stomach-gentle avoid everywhere active)
      if (r10Active) {
        plan.slots.forEach(function (s) {
          var tags = tagsForSlot(s);
          ["high-fiber", "high-fat", "spicy"].forEach(function (bad) {
            if (tags.indexOf(bad) !== -1) fails.push("G2: " + s.time + " " + s.slot + " has " + bad + " while R10 is active");
          });
        });
      }

      // G3: available (D17), no disliked food
      plan.slots.forEach(function (s) {
        var ids = (s.mealId ? (mealFoodsById[s.mealId] || []) : []).concat(s.foodIds || []);
        ids.forEach(function (fid) {
          if (disliked.indexOf(fid) !== -1) fails.push("G3: " + s.time + " " + s.slot + " contains disliked food " + fid);
          var f = foodsById[fid];
          if (f && !isFoodAvailable(f, month)) {
            fails.push("G3: " + s.time + " " + s.slot + " food " + fid + " not available for month " + month);
          }
        });
      });

      // G4
      if (!r1Skip) {
        if (ironMealSlots.length !== 1) {
          fails.push("G4: expected exactly one R1 iron-meal slot, got " + ironMealSlots.length);
        } else {
          var t4 = tagsForSlot(ironMealSlots[0]);
          if (t4.indexOf("iron-strong") === -1 || t4.indexOf("vitamin-c") === -1) fails.push("G4: R1 iron meal missing iron-strong/vitamin-c");
        }
      } else if (ironMealSlots.length !== 0) {
        fails.push("G4: R1 recorded as skipped but a slot is still marked as the iron meal");
      }
      if (needsSecondIron && ironSlotsAll.length > 2) {
        fails.push("G4: more than two iron-strong slots on a day when R11 or R13 is active (" + ironSlotsAll.length + ")");
      }

      // G5
      if (ironMealSlots.length === 1) {
        var ironTime = toMin(ironMealSlots[0].time);
        plan.slots.forEach(function (s) {
          if (Math.abs(toMin(s.time) - ironTime) <= 60 && tagsForSlot(s).indexOf("iron-blocker") !== -1) {
            fails.push("G5: " + s.time + " " + s.slot + " has iron-blocker within 60 min of the iron meal");
          }
        });
      }

      // G6
      var breakfastSlot = plan.slots.filter(function (s) { return s.slot === "breakfast"; })[0];
      if (breakfastSlot && tagsForSlot(breakfastSlot).indexOf("high-fat") !== -1) fails.push("G6: breakfast has high-fat");

      // G7
      if (r10Active) {
        if (fermentedSlots.length !== 0) fails.push("G7: fermented food present while R10 is active");
      } else if (!r16Skip && fermentedSlots.length !== 1) {
        fails.push("G7: expected exactly one fermented slot, got " + fermentedSlots.length);
      }
      fermentedSlots.forEach(function (fs) {
        if (ironSlotsAll.indexOf(fs) !== -1) fails.push("G7: " + fs.time + " " + fs.slot + " has both fermented and iron-strong");
      });

      // G8
      if (sessionActive) {
        plan.slots.forEach(function (s) {
          var t = toMin(s.time);
          if (t > E && t < E + 360 && tagsForSlot(s).indexOf("iron-strong") !== -1) {
            fails.push("G8: " + s.time + " " + s.slot + " has iron-strong strictly between E and E+6h");
          }
        });
        if (ironMealSlots.length === 1) {
          var it = toMin(ironMealSlots[0].time);
          if (!(it < S || it >= E + 360)) fails.push("G8: iron meal at " + ironMealSlots[0].time + " is neither before S nor at/after E+6h");
        }
      }

      // G9
      for (var i = 1; i < plan.slots.length; i++) {
        if (toMin(plan.slots[i].time) < toMin(plan.slots[i - 1].time)) fails.push("G9: slots are out of time order");
      }
      var seenTimes = {};
      plan.slots.forEach(function (s) {
        if (seenTimes[s.time]) fails.push("G9: two slots share time " + s.time);
        seenTimes[s.time] = true;
      });

      // G10
      plan.slots.forEach(function (s) {
        if (s.portion && s.portion.indexOf("at least") !== 0) {
          fails.push("G10: " + s.time + " " + s.slot + " portion doesn't start with 'at least': " + s.portion);
        }
      });

      // G11 - a missing protein must be a real drop (nothing eligible had it)
      ["breakfast", "snack", "lunch", "dinner", "recovery"].forEach(function (slotType) {
        plan.slots.filter(function (s) { return s.slot === slotType; }).forEach(function (s) {
          if (tagsForSlot(s).indexOf("protein") === -1 && !plan.usedFallback.some(function (f) { return f.time === s.time; })) {
            if (anyOptionWithTag(slotType, month, disliked, "protein")) {
              fails.push("G11: " + s.time + " " + s.slot + " has no protein, but an eligible option with protein exists");
            }
          }
        });
      });

      // G12
      if (plan.skipped.some(function (e) { return e.ruleId === "R19"; })) {
        fails.push("G12: R19 drops should never appear in the skipped list");
      }

      return fails;
    }

    var passCount = 0, totalCount = 0;
    var namedResults = [];
    var fallbackUsages = [];
    var missingWhys = [];

    function runPlanTest(def) {
      totalCount++;
      var data = {
        foods: foods, meals: meals, rules: rules,
        dislikedFoods: def.dislikedFoods || [],
        region: "ca",
        tomorrowEffectiveDay: def.tomorrowEffectiveDay || null,
        recentPlans: def.recentPlans || []
      };
      var plan = FuelEngine.buildPlan(def.date, def.checkin, def.fromTime || null, def.earlierPlan || null, data);
      var fails = [];

      if (!def.partial && plan.slots.length !== def.slots.length) {
        fails.push("expected " + def.slots.length + " slots, got " + plan.slots.length +
          " (" + plan.slots.map(function (s) { return s.time + " " + s.slot; }).join(", ") + ")");
      }

      def.slots.forEach(function (expSlot) {
        var actual = plan.slots.filter(function (s) { return s.time === expSlot.time && s.slot === expSlot.slot; })[0];
        if (!actual) { fails.push("missing slot " + expSlot.time + " " + expSlot.slot); return; }
        if (expSlot.tookOver) {
          var to = actual.tookOver ? (Array.isArray(actual.tookOver) ? actual.tookOver : [actual.tookOver]) : [];
          if (to.indexOf(expSlot.tookOver) === -1) fails.push(expSlot.time + " " + expSlot.slot + ": expected tookOver " + expSlot.tookOver + ", got " + JSON.stringify(actual.tookOver));
        }
        var tags = tagsForSlot(actual);
        (expSlot.needs || []).forEach(function (need) {
          if (!hasNeed(tags, need)) fails.push(expSlot.time + " " + expSlot.slot + ": missing '" + need + "' (tags: " + tags.join(",") + ")");
        });
        (expSlot.never || []).forEach(function (bad) {
          if (tags.indexOf(bad) !== -1) fails.push(expSlot.time + " " + expSlot.slot + ": should never have '" + bad + "' (tags: " + tags.join(",") + ")");
        });
        if (expSlot.why && expSlot.why.indexOf(actual.whyRuleId) === -1) {
          fails.push(expSlot.time + " " + expSlot.slot + ": why=" + actual.whyRuleId + ", expected one of " + expSlot.why.join("/"));
        }
      });

      if (def.skipped) {
        if (!sameSkipped(plan.skipped, def.skipped)) {
          fails.push("skipped mismatch: got " + JSON.stringify(plan.skipped) + ", expected " + JSON.stringify(def.skipped));
        }
      }

      if (def.extra) {
        var extraFails = def.extra(plan, tagsForSlot) || [];
        fails = fails.concat(extraFails);
      }

      fails = fails.concat(checkGenericProperties(plan, def));

      if (plan.usedFallback.length > 0) fallbackUsages.push({ label: def.label, usedFallback: plan.usedFallback });
      plan.slots.forEach(function (s) {
        if (!s.whyRuleId && !s.fallbackNote) missingWhys.push({ label: def.label, time: s.time, slot: s.slot });
      });

      var ok = fails.length === 0;
      if (ok) passCount++;
      var lines = [];
      plan.slots.forEach(function (s) {
        lines.push(s.time + " " + s.slot + (s.tookOver ? " (took over " + s.tookOver + ")" : "") +
          " | " + s.items.map(function (it) { return it.name; }).join(" + ") +
          " | portion: " + s.portion + " | why: " + s.whyRuleId + (s.fallbackNote ? " (" + s.fallbackNote + ")" : ""));
      });
      if (plan.r5AddOn) lines.push("R5 add-on " + plan.r5AddOn.time + ": " + plan.r5AddOn.items.map(function (it) { return it.name; }).join(" + ") + " (" + plan.r5AddOn.portion + ")");
      lines.push("skipped: " + JSON.stringify(plan.skipped));

      log((ok ? "PASS" : "FAIL") + "  " + def.label);
      lines.forEach(function (l) { log("  " + l); });
      if (!ok) fails.forEach(function (f) { log("    - " + f); });
      log("");

      namedResults.push({ label: def.label, pass: ok, fails: fails, lines: lines, plan: plan });
      return plan;
    }

    function runCustomTest(label, fn) {
      totalCount++;
      var result, fails, extra;
      try {
        result = fn() || [];
      } catch (e) {
        result = ["threw: " + e.message];
      }
      if (Array.isArray(result)) {
        fails = result;
      } else {
        fails = result.fails || [];
        extra = result;
      }
      var ok = fails.length === 0;
      if (ok) passCount++;
      log((ok ? "PASS" : "FAIL") + "  " + label);
      if (!ok) fails.forEach(function (f) { log("    - " + f); });
      log("");
      var entry = { label: label, pass: ok, fails: fails };
      if (extra) Object.keys(extra).forEach(function (k) { if (k !== "fails") entry[k] = extra[k]; });
      namedResults.push(entry);
      return entry;
    }

    // ---- T1 ----
    runPlanTest({
      label: "T1 - Monday dinner-first, easy run 19:30, heavy strength",
      date: "2026-12-07",
      checkin: { workDay: true, run: "easy", runLength: "30-60", strength: "heavy", start: "19:30", eveningOrder: "dinner-first", feelings: [], jointPain: 0, period: false, savedAt: "05:30" },
      slots: [
        { time: "05:45", slot: "breakfast", needs: ["protein"], never: ["high-fat"], why: ["R7"] },
        { time: "10:00", slot: "snack", needs: ["protein"], why: ["R16", "R19"] },
        { time: "12:00", slot: "lunch", needs: ["protein"], why: ["R2", "R19"] },
        { time: "15:30", slot: "snack", needs: ["protein"], why: ["R16", "R19"] },
        { time: "17:30", slot: "dinner", needs: ["carb", "protein", "gut-gentle"], never: ["high-fat", "high-fiber"], why: ["R18b"] },
        { time: "21:30", slot: "recovery", needs: ["carb", "protein"], never: ["iron-strong"], why: ["R6"] }
      ],
      skipped: [],
      extra: function (plan) {
        var fails = [];
        if (!plan.r5AddOn) fails.push("expected an R5 add-on");
        return fails;
      }
    });

    // ---- T2 ----
    runPlanTest({
      label: "T2 - Wednesday hard run 18:30, light-headed",
      date: "2026-12-09",
      checkin: { workDay: true, run: "hard", runLength: "30-60", strength: "light", start: "18:30", eveningOrder: "snack-first", feelings: ["light-headed"], jointPain: 0, period: false, savedAt: "05:30" },
      slots: [
        { time: "05:45", slot: "breakfast", needs: ["carb", "fluid", "salty"], never: ["high-fat"], why: ["R8"] },
        { time: "10:00", slot: "snack", needs: ["protein"], why: ["R16", "R19"] },
        { time: "12:00", slot: "lunch", needs: ["protein"], why: ["R2", "R19"] },
        { time: "14:00", slot: "snack", needs: ["protein"], why: ["R16", "R19"] },
        { time: "16:00", slot: "pre-training", needs: ["carb", "protein"], never: ["high-fiber", "high-fat"], why: ["R3"] },
        { time: "17:45", slot: "top-up", needs: ["fast-carb"], never: ["high-fiber", "high-fat"], why: ["R4"] },
        { time: "20:00", slot: "recovery", needs: ["carb", "protein", "fluid"], never: ["alcohol", "iron-strong"], why: ["R6"] }
      ],
      skipped: []
    });

    // ---- T3 ----
    runPlanTest({
      label: "T3 - Thursday no run, heavy strength at 18:30, period",
      date: "2026-12-10",
      checkin: { workDay: true, run: "none", runLength: null, strength: "heavy", start: "18:30", eveningOrder: "snack-first", feelings: [], jointPain: 0, period: true, savedAt: "05:30" },
      slots: [
        { time: "05:45", slot: "breakfast", needs: ["protein"], never: ["high-fat"], why: ["R7"] },
        { time: "10:00", slot: "snack", needs: ["protein"] },
        { time: "12:00", slot: "lunch", needs: ["protein"] },
        { time: "16:00", slot: "pre-training", needs: ["carb", "protein"], never: ["high-fiber", "high-fat"], why: ["R3"] },
        { time: "20:00", slot: "recovery", needs: ["carb", "protein"], never: ["iron-strong"], why: ["R6"] }
      ],
      skipped: [],
      extra: function (plan, tagsForSlotFn) {
        var fails = [];
        var ironSlots = plan.slots.filter(function (s) { return tagsForSlotFn(s).indexOf("iron-strong") !== -1; });
        if (ironSlots.length !== 2) fails.push("expected exactly 2 iron-strong slots, got " + ironSlots.length);
        var r1Slot = plan.slots.filter(function (s) { return s.slot === "lunch"; })[0];
        if (!r1Slot || tagsForSlotFn(r1Slot).indexOf("vitamin-c") === -1) fails.push("R1 iron meal (lunch) should also have vitamin-c");
        if (!r1Slot || r1Slot.whyRuleId !== "R2") fails.push("R1 iron meal (lunch) why should be R2, got " + (r1Slot && r1Slot.whyRuleId));
        var other = ironSlots.filter(function (s) { return s !== r1Slot; })[0];
        if (!other || other.whyRuleId !== "R11") fails.push("second iron slot's why should be R11, got " + (other && other.whyRuleId));
        if (!plan.r5AddOn) fails.push("expected an R5 add-on");
        return fails;
      }
    });

    // ---- T4 ----
    runPlanTest({
      label: "T4 - Friday easy run 18:30, long run Saturday 09:00",
      date: "2026-12-11",
      checkin: { workDay: true, run: "easy", runLength: "30-60", strength: "light", start: "18:30", eveningOrder: "snack-first", feelings: [], jointPain: 0, period: false, savedAt: "05:30" },
      tomorrowEffectiveDay: { run: "long", start: "09:00", workDay: false },
      slots: [
        { time: "05:45", slot: "breakfast", needs: ["protein"], never: ["high-fat"], why: ["R7"] },
        { time: "10:00", slot: "snack", needs: ["protein"], why: ["R16", "R19"] },
        { time: "12:00", slot: "lunch", needs: ["protein"], why: ["R2", "R19"] },
        { time: "16:00", slot: "pre-training", needs: ["carb", "protein"], never: ["high-fiber", "high-fat"], why: ["R3"] },
        { time: "20:00", slot: "recovery", needs: ["carb", "protein", "gut-gentle"], never: ["high-fiber", "alcohol", "iron-strong"], why: ["R12"] }
      ],
      skipped: []
    });

    // ---- T5 ----
    var T5checkin = { workDay: true, run: "none", runLength: null, strength: "heavy", start: "18:30", eveningOrder: "snack-first", feelings: ["stomach-unsettled"], jointPain: 0, period: true, savedAt: "05:30" };
    runPlanTest({
      label: "T5 - Conflict Tuesday no run, heavy strength, period, stomach unsettled",
      date: "2026-12-08",
      checkin: T5checkin,
      slots: [
        { time: "05:45", slot: "breakfast", needs: ["gut-gentle", "protein"], why: ["R10"] },
        { time: "10:00", slot: "snack", needs: ["gut-gentle", "protein"] },
        { time: "12:00", slot: "lunch", needs: ["gut-gentle", "protein"] },
        { time: "16:00", slot: "pre-training", needs: ["gut-gentle", "carb", "protein"], why: ["R3"] },
        { time: "20:00", slot: "recovery", needs: ["gut-gentle", "carb", "protein"], never: ["iron-strong"], why: ["R6"] }
      ],
      skipped: [{ ruleId: "R16", tag: "fermented", reason: "avoided by R10" }],
      extra: function (plan, tagsForSlotFn) {
        var fails = [];
        plan.slots.forEach(function (s) {
          ["high-fiber", "high-fat", "spicy", "fermented"].forEach(function (bad) {
            if (tagsForSlotFn(s).indexOf(bad) !== -1) fails.push(s.time + " " + s.slot + ": R10 active, should never have " + bad);
          });
        });
        var ironSlots = plan.slots.filter(function (s) { return tagsForSlotFn(s).indexOf("iron-strong") !== -1; });
        if (ironSlots.length !== 2) fails.push("expected exactly 2 iron-strong slots, got " + ironSlots.length);
        var r1Slot = plan.slots.filter(function (s) { return s.slot === "lunch"; })[0];
        if (!r1Slot || tagsForSlotFn(r1Slot).indexOf("vitamin-c") === -1) fails.push("R1 iron meal (lunch) should also have vitamin-c");
        if (!r1Slot || r1Slot.whyRuleId !== "R2") fails.push("R1 iron meal (lunch) why should be R2");
        var other = ironSlots.filter(function (s) { return s !== r1Slot; })[0];
        if (!other || other.whyRuleId !== "R11") fails.push("second iron slot's why should be R11, got " + (other && other.whyRuleId));
        return fails;
      }
    });

    // ---- T5b ----
    runPlanTest({
      label: "T5b - Conflict fallback, same as T5 with sardines disliked",
      date: "2026-12-08",
      checkin: T5checkin,
      dislikedFoods: ["sardines-canned"],
      slots: [
        { time: "05:45", slot: "breakfast", needs: ["gut-gentle", "protein"], why: ["R10"] },
        { time: "10:00", slot: "snack", needs: ["gut-gentle", "protein"] },
        { time: "12:00", slot: "lunch", needs: ["gut-gentle", "iron-strong", "vitamin-c", "protein"], why: ["R2"] },
        { time: "16:00", slot: "pre-training", needs: ["gut-gentle", "carb", "protein"], why: ["R3"] },
        { time: "20:00", slot: "recovery", needs: ["gut-gentle", "carb", "protein"], never: ["iron-strong"], why: ["R6"] }
      ],
      skipped: [
        { ruleId: "R11", tag: "iron-strong", reason: "no fitting option before training" },
        { ruleId: "R16", tag: "fermented", reason: "avoided by R10" }
      ],
      extra: function (plan, tagsForSlotFn) {
        var ironSlots = plan.slots.filter(function (s) { return tagsForSlotFn(s).indexOf("iron-strong") !== -1; });
        return ironSlots.length === 1 ? [] : ["expected exactly 1 iron-strong slot, got " + ironSlots.length];
      }
    });

    // ---- T6 ----
    runPlanTest({
      label: "T6 - Conflict Wednesday hard run 18:30, light-headed and stomach unsettled",
      date: "2026-12-09",
      checkin: { workDay: true, run: "hard", runLength: "30-60", strength: "light", start: "18:30", eveningOrder: "snack-first", feelings: ["light-headed", "stomach-unsettled"], jointPain: 0, period: false, savedAt: "05:30" },
      slots: [
        { time: "05:45", slot: "breakfast", needs: ["gut-gentle", "carb", "fluid", "salty"], why: ["R8"] },
        { time: "10:00", slot: "snack", needs: ["gut-gentle", "protein"], why: ["R2", "R19"] },
        { time: "12:00", slot: "lunch", needs: ["gut-gentle", "protein"], why: ["R2", "R19"] },
        { time: "14:00", slot: "snack", needs: ["gut-gentle", "protein"], why: ["R19"] },
        { time: "16:00", slot: "pre-training", needs: ["gut-gentle", "carb", "protein"], why: ["R3"] },
        { time: "17:45", slot: "top-up", needs: ["gut-gentle", "fast-carb"], why: ["R4"] },
        { time: "20:00", slot: "recovery", needs: ["gut-gentle", "carb", "protein", "fluid"], never: ["alcohol", "iron-strong"], why: ["R6"] }
      ],
      skipped: [{ ruleId: "R16", tag: "fermented", reason: "avoided by R10" }],
      extra: function (plan, tagsForSlotFn) {
        // D18: the top-up's food must carry the literal "gut-gentle" tag, not
        // just lack high-fiber/high-fat/spicy (dried fruit lacks those tags
        // too but isn't tagged gentle, so it must never be the top-up here).
        var topUp = plan.slots.filter(function (s) { return s.slot === "top-up"; })[0];
        if (!topUp || tagsForSlotFn(topUp).indexOf("gut-gentle") === -1) {
          return ["top-up food must literally carry the gut-gentle tag (D18)"];
        }
        return [];
      }
    });

    // ---- T8 ----
    runPlanTest({
      label: "T8 - Monday day off, easy run at 10:00 (morning session)",
      date: "2026-12-14",
      checkin: { workDay: false, run: "easy", runLength: "30-60", strength: "stretch", start: "10:00", eveningOrder: "snack-first", feelings: [], jointPain: 0, period: false, savedAt: "05:30" },
      slots: [
        { time: "07:30", slot: "pre-training", tookOver: "breakfast", needs: ["carb", "protein"], never: ["high-fiber", "high-fat"], why: ["R3"] },
        { time: "11:30", slot: "recovery", tookOver: "lunch", needs: ["carb", "protein"], never: ["iron-strong"], why: ["R6"] },
        { time: "15:30", slot: "snack", needs: ["protein"], never: ["iron-strong"], why: ["R16", "R19"] },
        { time: "18:30", slot: "dinner", needs: ["iron-strong", "vitamin-c"], why: ["R2"] }
      ],
      skipped: []
    });

    // ---- T9 ----
    runPlanTest({
      label: "T9 - Wednesday half day, easy run at 13:00 (midday session)",
      date: "2026-12-16",
      checkin: { workDay: true, run: "easy", runLength: "30-60", strength: "light", start: "13:00", eveningOrder: "snack-first", feelings: [], jointPain: 0, period: false, savedAt: "05:30" },
      slots: [
        { time: "05:45", slot: "breakfast", needs: ["protein"], never: ["high-fat"], why: ["R7"] },
        { time: "10:30", slot: "pre-training", tookOver: "lunch", needs: ["carb", "protein", "iron-strong", "vitamin-c"], never: ["high-fiber", "high-fat"], why: ["R3"] },
        { time: "14:30", slot: "recovery", needs: ["carb", "protein"], never: ["iron-strong"], why: ["R6"] },
        { time: "18:30", slot: "dinner", needs: ["protein"], never: ["iron-strong"], why: ["R19"] }
      ],
      skipped: [{ ruleId: "R16", tag: "fermented", reason: "no snack fits today" }]
    });

    // ---- T10 ----
    runPlanTest({
      label: "T10 - Tuesday rest day, slept badly",
      date: "2026-12-15",
      checkin: { workDay: true, run: "none", runLength: null, strength: "stretch", start: null, eveningOrder: "snack-first", feelings: ["slept-badly"], jointPain: 0, period: false, savedAt: "05:30" },
      slots: [
        { time: "05:45", slot: "breakfast", needs: ["protein"], never: ["high-fat"], why: ["R7", "R13"] },
        { time: "10:00", slot: "snack", needs: ["protein"], why: ["R13", "R16", "R19"] },
        { time: "12:00", slot: "lunch", needs: ["protein"], why: ["R13", "R19"] },
        { time: "13:45", slot: "snack", needs: ["carb"], why: ["R9"] },
        { time: "15:30", slot: "snack", needs: ["protein"], why: ["R13", "R16", "R19"] },
        { time: "18:30", slot: "dinner", needs: ["protein"], why: ["R13", "R19"] }
      ],
      skipped: [],
      extra: function (plan, tagsForSlotFn) {
        var ironSlots = plan.slots.filter(function (s) { return tagsForSlotFn(s).indexOf("iron-strong") !== -1; });
        var fails = ironSlots.length === 2 ? [] : ["expected exactly 2 iron-strong slots, got " + ironSlots.length];
        var r1Slot = plan.slots.filter(function (s) { return s.isIronMeal; })[0];
        if (!r1Slot || tagsForSlotFn(r1Slot).indexOf("vitamin-c") === -1) fails.push("R1 iron meal should also have vitamin-c");
        return fails;
      }
    });

    // ---- T11 ----
    runPlanTest({
      label: "T11 - Saturday day off, long run over 75 minutes at 09:00",
      date: "2026-12-12",
      checkin: { workDay: false, run: "long", runLength: "over-75", strength: "stretch", start: "09:00", eveningOrder: "snack-first", feelings: [], jointPain: 0, period: false, savedAt: "05:30" },
      slots: [
        { time: "06:30", slot: "pre-training", tookOver: "breakfast", needs: ["carb", "protein"], never: ["high-fiber", "high-fat"], why: ["R3"] },
        { time: "08:15", slot: "top-up", needs: ["fast-carb"], never: ["high-fiber", "high-fat"], why: ["R4"] },
        { time: "11:00", slot: "recovery", tookOver: "lunch", needs: ["carb", "protein", "fluid"], never: ["alcohol", "iron-strong"], why: ["R6"] },
        { time: "13:15", slot: "snack", needs: ["protein"], never: ["iron-strong"], why: ["R16", "R19"] },
        { time: "15:30", slot: "snack", needs: ["protein"], never: ["iron-strong"], why: ["R16", "R19"] },
        { time: "18:30", slot: "dinner", needs: ["iron-strong", "vitamin-c"], why: ["R2"] }
      ],
      skipped: []
    });

    // ---- T12 ----
    runPlanTest({
      label: "T12 - same as T9 plus slept-badly",
      date: "2026-12-16",
      checkin: { workDay: true, run: "easy", runLength: "30-60", strength: "light", start: "13:00", eveningOrder: "snack-first", feelings: ["slept-badly"], jointPain: 0, period: false, savedAt: "05:30" },
      slots: [
        { time: "05:45", slot: "breakfast", needs: ["protein"], never: ["high-fat"], why: ["R7"] },
        { time: "10:30", slot: "pre-training", tookOver: "lunch", needs: ["carb", "protein", "iron-strong", "vitamin-c"], never: ["high-fiber", "high-fat"], why: ["R3"] },
        { time: "14:30", slot: "recovery", needs: ["carb", "protein"], never: ["iron-strong"], why: ["R6"] },
        { time: "16:30", slot: "snack", needs: ["carb", "protein"], never: ["iron-strong"], why: ["R9"] },
        { time: "18:30", slot: "dinner", needs: ["protein"], never: ["iron-strong"], why: ["R19"] }
      ],
      skipped: []
    });

    // ---- Dec 12 11:30 boundary case (correction #3) ----
    runPlanTest({
      label: "Saturday Dec 12, not office, easy run 11:30 (E+6h boundary)",
      date: "2026-12-12",
      checkin: { workDay: false, run: "easy", runLength: "30-60", strength: "light", start: "11:30", eveningOrder: "snack-first", feelings: [], jointPain: 0, period: false, savedAt: "05:30" },
      slots: [
        { time: "09:00", slot: "pre-training", tookOver: "breakfast", needs: ["carb", "protein"], never: ["high-fiber", "high-fat"], why: ["R3"] },
        { time: "13:00", slot: "recovery", tookOver: "lunch", needs: ["carb", "protein"], never: ["iron-strong"], why: ["R6"] },
        { time: "15:30", slot: "snack", needs: ["protein"] },
        { time: "18:30", slot: "dinner", needs: ["iron-strong", "vitamin-c"], why: ["R2"] }
      ],
      skipped: []
    });

    // ---- Day 8 review case (a): T4's check-in, no long run tomorrow, light-headed, savedAt 11:00 ----
    runPlanTest({
      label: "Extra A - T4's check-in, no long run tomorrow, light-headed, savedAt 11:00",
      date: "2026-12-11",
      checkin: { workDay: true, run: "easy", runLength: "30-60", strength: "light", start: "18:30", eveningOrder: "snack-first", feelings: ["light-headed"], jointPain: 0, period: false, savedAt: "11:00" },
      partial: true,
      slots: [
        { time: "12:00", slot: "lunch", needs: ["carb", "fluid", "salty", "iron-strong", "vitamin-c"], why: ["R8"] }
      ],
      skipped: []
    });

    // ---- Day 8 review case (b): T10's check-in, light-headed instead of slept-badly, savedAt 17:00 ----
    runPlanTest({
      label: "Extra B - T10's check-in, light-headed instead of slept-badly, savedAt 17:00",
      date: "2026-12-15",
      checkin: { workDay: true, run: "none", runLength: null, strength: "stretch", start: null, eveningOrder: "snack-first", feelings: ["light-headed"], jointPain: 0, period: false, savedAt: "17:00" },
      partial: true,
      slots: [
        { time: "18:30", slot: "dinner", needs: ["carb", "fluid", "salty", "protein"], why: ["R8"] }
      ],
      skipped: []
    });

    // ---- Day 8 review case (c): Dec 16 office day, no run, heavy strength 07:00, stomach unsettled ----
    runPlanTest({
      label: "Extra C - Dec 16 office day, no run, heavy strength 07:00, stomach unsettled, savedAt 05:30",
      date: "2026-12-16",
      checkin: { workDay: true, run: "none", runLength: null, strength: "heavy", start: "07:00", eveningOrder: "snack-first", feelings: ["stomach-unsettled"], jointPain: 0, period: false, savedAt: "05:30" },
      partial: true,
      slots: [],
      extra: function (plan) {
        return plan.usedFallback.length === 0 ? [] : ["expected no fallback slots, got " + JSON.stringify(plan.usedFallback)];
      }
    });

    // ---- T7: morning plan, then a 14:00 re-check (cancelled + light-headed) ----
    var t7CommonData = { foods: foods, meals: meals, rules: rules, dislikedFoods: [], region: "ca", tomorrowEffectiveDay: null };
    var t7MorningCheckin = { workDay: true, run: "easy", runLength: "30-60", strength: "light", start: "18:30", eveningOrder: "snack-first", feelings: [], jointPain: 0, period: false, savedAt: "05:30" };
    var t7MorningPlan = FuelEngine.buildPlan("2026-12-11", t7MorningCheckin, null, null, t7CommonData);

    runPlanTest({
      label: "T7 - re-check at 14:00 (training cancelled, light-headed)",
      date: "2026-12-11",
      checkin: Object.assign({}, t7MorningCheckin, { planChange: "cancelled", feelings: ["light-headed"] }),
      fromTime: "14:00",
      earlierPlan: t7MorningPlan,
      slots: [
        { time: t7MorningPlan.slots[0].time, slot: t7MorningPlan.slots[0].slot, needs: [] },
        { time: t7MorningPlan.slots[1].time, slot: t7MorningPlan.slots[1].slot, needs: [] },
        { time: t7MorningPlan.slots[2].time, slot: t7MorningPlan.slots[2].slot, needs: [] },
        { time: "15:30", slot: "snack", needs: ["carb", "fluid", "salty"], why: ["R8"] },
        { time: "18:30", slot: "dinner", needs: ["protein"], why: ["R13", "R19"] }
      ],
      skipped: [],
      extra: function (plan) {
        var fails = [];
        // Breakfast, mid-morning snack, and lunch must stay byte-for-byte as
        // the morning plan had them (same items, portion, why).
        [0, 1, 2].forEach(function (i) {
          var before = t7MorningPlan.slots[i];
          var after = plan.slots.filter(function (s) { return s.time === before.time && s.slot === before.slot; })[0];
          if (!after || after.whyRuleId !== before.whyRuleId || after.portion !== before.portion ||
            JSON.stringify(after.items) !== JSON.stringify(before.items)) {
            fails.push(before.time + " " + before.slot + " changed across the re-check (should be frozen)");
          }
        });
        if (plan.session !== null) fails.push("expected no session after cancellation");
        if (plan.r5AddOn !== null) fails.push("expected no R5 add-on after cancellation");
        return fails;
      }
    });

    // ---- Day 9 extra checks (rotation, seasons, the top-up's gentle check) ----
    var baseData = { foods: foods, meals: meals, rules: rules, dislikedFoods: [], region: "ca", tomorrowEffectiveDay: null };

    // D15: run T3 twice, with the first run saved as "yesterday" - breakfast
    // has several fitting options (toast-egg, rice-egg-bowl, and others all
    // satisfy R7/R19 there), so the repeat must lose to whichever else fits.
    runCustomTest("Rotation (D15) - T3 run twice, first saved as yesterday", function () {
      var t3Checkin = { workDay: true, run: "none", runLength: null, strength: "heavy", start: "18:30", eveningOrder: "snack-first", feelings: [], jointPain: 0, period: true, savedAt: "05:30" };
      var plan1 = FuelEngine.buildPlan("2026-12-10", t3Checkin, null, null, Object.assign({}, baseData, { recentPlans: [] }));
      var plan2 = FuelEngine.buildPlan("2026-12-10", t3Checkin, null, null, Object.assign({}, baseData, { recentPlans: [{ date: "2026-12-09", plan: plan1 }] }));
      var b1 = plan1.slots.filter(function (s) { return s.slot === "breakfast"; })[0];
      var b2 = plan2.slots.filter(function (s) { return s.slot === "breakfast"; })[0];
      if (!b1 || !b2) return ["missing breakfast slot"];
      if (b1.mealId === b2.mealId && JSON.stringify(b1.foodIds) === JSON.stringify(b2.foodIds)) {
        return ["breakfast repeated yesterday's item (" + b1.mealId + ") even though another option fits"];
      }
      return [];
    });

    // D17: T5 moved to Jul 13 2027 - every T5 property still holds, with
    // gentle iron options that exist year-round (lean beef or canned
    // sardines don't need a fresh month; mandarin-based meals do, so they're
    // swapped out).
    var T5JulySlots = [
      { time: "05:45", slot: "breakfast", needs: ["gut-gentle", "protein"], why: ["R10"] },
      { time: "10:00", slot: "snack", needs: ["gut-gentle", "protein"] },
      { time: "12:00", slot: "lunch", needs: ["gut-gentle", "protein"] },
      { time: "16:00", slot: "pre-training", needs: ["gut-gentle", "carb", "protein"], why: ["R3"] },
      { time: "20:00", slot: "recovery", needs: ["gut-gentle", "carb", "protein"], never: ["iron-strong"], why: ["R6"] }
    ];
    runPlanTest({
      label: "T5 on Jul 13 2027 (D17) - seasons: every T5 property still holds",
      date: "2027-07-13",
      checkin: T5checkin,
      slots: T5JulySlots,
      skipped: [{ ruleId: "R16", tag: "fermented", reason: "avoided by R10" }],
      extra: function (plan, tagsForSlotFn) {
        var fails = [];
        plan.slots.forEach(function (s) {
          ["high-fiber", "high-fat", "spicy", "fermented"].forEach(function (bad) {
            if (tagsForSlotFn(s).indexOf(bad) !== -1) fails.push(s.time + " " + s.slot + ": R10 active, should never have " + bad);
          });
        });
        var ironSlots = plan.slots.filter(function (s) { return tagsForSlotFn(s).indexOf("iron-strong") !== -1; });
        if (ironSlots.length !== 2) fails.push("expected exactly 2 iron-strong slots, got " + ironSlots.length);
        var r1Slot = plan.slots.filter(function (s) { return s.slot === "lunch"; })[0];
        if (!r1Slot || tagsForSlotFn(r1Slot).indexOf("vitamin-c") === -1) fails.push("R1 iron meal (lunch) should also have vitamin-c");
        if (!r1Slot || r1Slot.whyRuleId !== "R2") fails.push("R1 iron meal (lunch) why should be R2");
        var other = ironSlots.filter(function (s) { return s !== r1Slot; })[0];
        if (!other || other.whyRuleId !== "R11") fails.push("second iron slot's why should be R11, got " + (other && other.whyRuleId));
        return fails;
      }
    });

    // D16: the day's iron-strong slots never exceed two, across a 14:00
    // cancel re-check, on both an afternoon-start and an evening-start
    // session day, each with varied recent plans feeding the rotation.
    runCustomTest("D16 - iron cap holds across a 14:00 cancel re-check, with varied recent plans", function () {
      var fails = [];
      var recentPlans = [];
      ["2026-12-10", "2026-12-11", "2026-12-12"].forEach(function (d, i) {
        var rc = {
          workDay: true, run: i % 2 === 0 ? "none" : "easy", runLength: i % 2 === 0 ? null : "30-60",
          strength: "light", start: i % 2 === 0 ? null : "18:30", eveningOrder: "snack-first",
          feelings: [], jointPain: 0, period: true, savedAt: "05:30"
        };
        var rplan = FuelEngine.buildPlan(d, rc, null, null, Object.assign({}, baseData, { recentPlans: recentPlans.slice() }));
        recentPlans.push({ date: d, plan: rplan });
      });

      [{ label: "afternoon", start: "14:30" }, { label: "evening", start: "19:00" }].forEach(function (variant) {
        var checkin = { workDay: true, run: "none", runLength: null, strength: "heavy", start: variant.start, eveningOrder: "snack-first", feelings: [], jointPain: 0, period: true, savedAt: "05:30" };
        var data = Object.assign({}, baseData, { recentPlans: recentPlans });
        var morningPlan = FuelEngine.buildPlan("2026-12-13", checkin, null, null, data);
        var ironMorning = morningPlan.slots.filter(function (s) { return tagsForSlot(s).indexOf("iron-strong") !== -1; });
        if (ironMorning.length > 2) fails.push(variant.label + "-session morning plan has " + ironMorning.length + " iron-strong slots");

        var recheckCheckin = Object.assign({}, checkin, { planChange: "cancelled", feelings: ["light-headed"] });
        var recheckPlan = FuelEngine.buildPlan("2026-12-13", recheckCheckin, "14:00", morningPlan, data);
        var ironRecheck = recheckPlan.slots.filter(function (s) { return tagsForSlot(s).indexOf("iron-strong") !== -1; });
        if (ironRecheck.length > 2) fails.push(variant.label + "-session 14:00 re-check has " + ironRecheck.length + " iron-strong slots");
      });

      return fails;
    });

    // R16 re-check: a fermented food already locked into a frozen slot (here,
    // the pre-training snack, before the 14:00 cancellation) must be counted
    // first - the search must never pass over it and add a second fermented
    // pick elsewhere (the afternoon snack).
    runCustomTest("R16 re-check - a frozen fermented slot is counted first, not searched past", function () {
      var fails = [];
      var checkin = { workDay: false, run: "easy", runLength: "30-60", strength: "light", start: "16:30", eveningOrder: "snack-first", feelings: [], jointPain: 0, period: true, savedAt: "05:30" };
      var data = Object.assign({}, baseData, { recentPlans: [] });
      var morningPlan = FuelEngine.buildPlan("2026-12-16", checkin, null, null, data);
      var preTraining = morningPlan.slots.filter(function (s) { return s.slot === "pre-training"; })[0];
      if (!preTraining || tagsForSlot(preTraining).indexOf("fermented") === -1) {
        fails.push("expected the morning plan's pre-training snack to be fermented");
      }
      var recheckCheckin = Object.assign({}, checkin, { planChange: "cancelled" });
      var recheckPlan = FuelEngine.buildPlan("2026-12-16", recheckCheckin, "14:00", morningPlan, data);
      var fermentedSlots = recheckPlan.slots.filter(function (s) { return tagsForSlot(s).indexOf("fermented") !== -1; });
      if (fermentedSlots.length !== 1) fails.push("expected exactly one fermented slot after the 14:00 cancellation re-check, got " + fermentedSlots.length);
      return fails;
    });

    // R16 placement: when a slot earlier in the preference order only has a
    // fermented-alone option, but a later slot has a fermented+protein
    // option, the two-pass search must prefer the fermented+protein one.
    runCustomTest("R16 placement - prefers a fermented+protein option over fermented alone", function () {
      var fails = [];
      var checkin = { workDay: false, run: "easy", runLength: "over-75", strength: "light", start: "16:30", eveningOrder: "snack-first", feelings: ["slept-badly"], jointPain: 0, period: true, savedAt: "05:30" };
      var data = Object.assign({}, baseData, { recentPlans: [] });
      var plan = FuelEngine.buildPlan("2026-12-16", checkin, null, null, data);
      var fermentedSlots = plan.slots.filter(function (s) { return tagsForSlot(s).indexOf("fermented") !== -1; });
      if (fermentedSlots.length !== 1) fails.push("expected exactly one fermented slot, got " + fermentedSlots.length);
      var extraSlot = plan.slots.filter(function (s) { return s.time === "13:00"; })[0];
      if (!extraSlot) {
        fails.push("expected an extra snack at 13:00");
      } else if (tagsForSlot(extraSlot).indexOf("protein") === -1) {
        fails.push("13:00 extra snack has no protein");
      }
      return fails;
    });

    // D16 re-check: when two frozen slots both carry iron-strong+vitamin-c,
    // the one already marked as the iron meal in the morning plan must stay
    // the iron meal after the re-check - never the other one, even though it
    // also qualifies by tags alone.
    runCustomTest("D16 re-check - the already-frozen iron meal slot stays the iron meal", function () {
      var fails = [];
      var checkin = { workDay: true, run: "long", runLength: "30-60", strength: "light", start: "19:30", eveningOrder: "snack-first", feelings: ["slept-badly"], jointPain: 0, period: true, savedAt: "05:30" };
      var data = Object.assign({}, baseData, { recentPlans: [] });
      var morningPlan = FuelEngine.buildPlan("2026-12-16", checkin, null, null, data);

      var frozenCandidates = morningPlan.slots.filter(function (s) {
        return toMin(s.time) <= toMin("14:00") && tagsForSlot(s).indexOf("iron-strong") !== -1 && tagsForSlot(s).indexOf("vitamin-c") !== -1;
      });
      if (frozenCandidates.length < 2) {
        fails.push("expected at least two slots at or before 14:00 with both iron-strong and vitamin-c, got " + frozenCandidates.length);
      }

      var morningIronMeal = morningPlan.slots.filter(function (s) { return s.isIronMeal; })[0];
      if (!morningIronMeal) fails.push("expected the morning plan to have an iron meal slot");

      var recheckCheckin = Object.assign({}, checkin, { planChange: "cancelled" });
      var recheckPlan = FuelEngine.buildPlan("2026-12-16", recheckCheckin, "14:00", morningPlan, data);
      var recheckIronMeals = recheckPlan.slots.filter(function (s) { return s.isIronMeal; });
      if (recheckIronMeals.length !== 1) {
        fails.push("expected exactly one iron meal slot after the re-check, got " + recheckIronMeals.length);
      } else if (morningIronMeal && recheckIronMeals[0].time !== morningIronMeal.time) {
        fails.push("the re-check moved the iron meal from " + morningIronMeal.time + " to " + recheckIronMeals[0].time);
      }
      return fails;
    });

    // Repeatability: the exact same inputs always give the exact same plan.
    runCustomTest("Determinism - the same inputs give exactly the same plan", function () {
      var checkin = { workDay: true, run: "hard", runLength: "30-60", strength: "light", start: "18:30", eveningOrder: "snack-first", feelings: ["light-headed"], jointPain: 0, period: false, savedAt: "05:30" };
      var data = Object.assign({}, baseData, { recentPlans: [] });
      var plan1 = FuelEngine.buildPlan("2026-12-09", checkin, null, null, data);
      var plan2 = FuelEngine.buildPlan("2026-12-09", checkin, null, null, data);
      return JSON.stringify(plan1) === JSON.stringify(plan2) ? [] : ["two runs of the same inputs produced different plans"];
    });

    // The top-up should vary day to day, not always pick the same fast-carb food.
    runCustomTest("Rotation - the top-up food differs on two hard-run days in a row", function () {
      var checkin = { workDay: true, run: "hard", runLength: "30-60", strength: "light", start: "18:30", eveningOrder: "snack-first", feelings: [], jointPain: 0, period: false, savedAt: "05:30" };
      var day1 = FuelEngine.buildPlan("2026-12-09", checkin, null, null, Object.assign({}, baseData, { recentPlans: [] }));
      var day2 = FuelEngine.buildPlan("2026-12-10", checkin, null, null, Object.assign({}, baseData, { recentPlans: [{ date: "2026-12-09", plan: day1 }] }));
      var t1 = day1.slots.filter(function (s) { return s.slot === "top-up"; })[0];
      var t2 = day2.slots.filter(function (s) { return s.slot === "top-up"; })[0];
      if (!t1 || !t2) return ["missing top-up slot on one of the two days"];
      if (JSON.stringify(t1.foodIds) === JSON.stringify(t2.foodIds)) {
        return ["top-up repeated the same food two hard-run days in a row: " + JSON.stringify(t1.foodIds)];
      }
      return [];
    });

    // ---- Two fake fortnights (D15 rotation + D17 seasons + R12, over real days) ----
    var WEEKDAY_NAMES = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
    function weekdayAbbrev(dateISO) {
      return WEEKDAY_NAMES[new Date(dateISO + "T00:00:00Z").getUTCDay()];
    }
    var DEFAULT_RUN_LENGTH = { none: null, easy: "30-60", hard: "30-60", long: "over-75" };
    function effectiveDayFor(dateISO) {
      var tmpl = week[weekdayAbbrev(dateISO)];
      return { workDay: tmpl.workDay, run: tmpl.run, strength: tmpl.strength, start: tmpl.start, eveningOrder: tmpl.eveningOrder };
    }
    function checkinFor(dateISO) {
      var day = effectiveDayFor(dateISO);
      return {
        workDay: day.workDay, run: day.run, runLength: DEFAULT_RUN_LENGTH[day.run],
        strength: day.strength, start: day.start, eveningOrder: day.eveningOrder,
        feelings: [], jointPain: 0, period: false, savedAt: "05:30"
      };
    }

    function buildFortnight(startDate, label) {
      log("=== Fortnight: " + label + " (starting " + startDate + ") ===");
      var fails = [];
      var days = [];
      var recentPlans = [];
      for (var i = 0; i < 14; i++) {
        var date = addDaysISO(startDate, i);
        var checkin = checkinFor(date);
        var tomorrowEffectiveDay = effectiveDayFor(addDaysISO(date, 1));
        var data = {
          foods: foods, meals: meals, rules: rules, dislikedFoods: [], region: "ca",
          tomorrowEffectiveDay: tomorrowEffectiveDay, recentPlans: recentPlans.slice(-6)
        };
        var plan = FuelEngine.buildPlan(date, checkin, null, null, data);
        days.push({ date: date, weekday: weekdayAbbrev(date), checkin: checkin, plan: plan });
        recentPlans.push({ date: date, plan: plan });

        log("--- " + date + " (" + weekdayAbbrev(date) + ") run=" + checkin.run + " strength=" + checkin.strength + " start=" + checkin.start + " ---");
        plan.slots.forEach(function (s) {
          log("  " + s.time + " " + s.slot + (s.tookOver ? " (took over " + s.tookOver + ")" : "") +
            " | " + s.items.map(function (it) { return it.name; }).join(" + ") +
            " | why: " + s.whyRuleId + (s.pairingTip ? " | tip: " + s.pairingTip : "") + (s.seasonNote ? " | " + s.seasonNote : ""));
        });
        if (plan.r5AddOn) log("  R5 add-on " + plan.r5AddOn.time + ": " + plan.r5AddOn.items.map(function (it) { return it.name; }).join(" + "));
        if (plan.skipped.length) log("  skipped: " + JSON.stringify(plan.skipped));

        if (plan.usedFallback.length > 0) {
          fails.push(date + ": used the fallback (" + JSON.stringify(plan.usedFallback) + ")");
        }

        var mealIdsToday = plan.slots.map(function (s) { return s.mealId; }).filter(Boolean);
        mealIdsToday.forEach(function (mid, idx) {
          if (mealIdsToday.indexOf(mid) !== idx) fails.push(date + ": meal " + mid + " appears twice in one day");
        });

        if (i > 0) {
          var prevPlan = days[i - 1].plan;
          plan.slots.forEach(function (s) {
            var sid = s.kind ? ("snack:" + s.kind) : s.slot;
            var prevSlot = prevPlan.slots.filter(function (ps) { return (ps.kind ? ("snack:" + ps.kind) : ps.slot) === sid; })[0];
            if (!prevSlot) return;
            var key = s.mealId ? ("meal:" + s.mealId) : "foods:" + (s.foodIds || []).filter(function (f) { return f !== "water" && f !== "water-electrolyte"; }).sort().join("+");
            var prevKey = prevSlot.mealId ? ("meal:" + prevSlot.mealId) : "foods:" + (prevSlot.foodIds || []).filter(function (f) { return f !== "water" && f !== "water-electrolyte"; }).sort().join("+");
            if (key === prevKey) fails.push(date + " " + s.slot + ": repeats yesterday's item (" + key + ")");
          });
        }

        if (weekdayAbbrev(date) === "fri") {
          var tonightSlot = plan.slots.filter(function (s) { return s.slot === "recovery"; })[0] || plan.slots.filter(function (s) { return s.slot === "dinner"; })[0];
          if (tonightSlot) {
            var t = tagsForSlot(tonightSlot);
            if (t.indexOf("high-fiber") !== -1) fails.push(date + ": Friday's recovery/dinner meal is high-fiber");
            var isGentle = t.indexOf("high-fiber") === -1 && t.indexOf("high-fat") === -1 && t.indexOf("spicy") === -1;
            if (!isGentle) fails.push(date + ": Friday's recovery/dinner meal is not gut-gentle");
          }
        }
      }

      [[0, 7, "week 1"], [7, 14, "week 2"]].forEach(function (w) {
        var weekDays = days.slice(w[0], w[1]);
        var lunchKeys = {}, breakfastKeys = {};
        weekDays.forEach(function (d) {
          var l = d.plan.slots.filter(function (s) { return s.slot === "lunch"; })[0];
          var b = d.plan.slots.filter(function (s) { return s.slot === "breakfast"; })[0];
          if (l) lunchKeys[l.mealId || JSON.stringify(l.foodIds)] = true;
          if (b) breakfastKeys[b.mealId || JSON.stringify(b.foodIds)] = true;
        });
        if (Object.keys(lunchKeys).length < 3) fails.push(w[2] + ": fewer than 3 distinct lunches (" + Object.keys(lunchKeys).length + ")");
        if (Object.keys(breakfastKeys).length < 4) fails.push(w[2] + ": fewer than 4 distinct breakfasts (" + Object.keys(breakfastKeys).length + ")");
      });

      log("");
      return { fails: fails, days: days };
    }

    runCustomTest("Fortnight - Dec 14 2026 (winter)", function () { return buildFortnight("2026-12-14", "Dec 14 2026"); });
    runCustomTest("Fortnight - Jul 12 2027 (summer)", function () { return buildFortnight("2027-07-12", "Jul 12 2027"); });

    // ---- Sweep test (section 4 properties, run over many combinations) ----
    function runSweep() {
      var runs = ["none", "easy", "hard", "long"];
      var lengthsByRun = {
        none: [null],
        easy: ["under-30", "30-60"],
        hard: ["30-60", "60-75"],
        long: ["60-75", "over-75"]
      };
      var strengths = ["heavy", "light", "stretch"];
      var starts = ["06:30", "09:00", "11:30", "13:00", "15:00", "16:30", "18:30", "20:00"];
      var eveningOrders = ["snack-first", "dinner-first"];
      var feelingsSets = [
        [], ["light-headed"], ["low-energy"], ["sore-muscles"],
        ["slept-badly"], ["stomach-unsettled"], ["feeling-good"],
        ["light-headed", "stomach-unsettled"]
      ];
      var periods = [false, true];
      var savedAts = ["05:30", "11:00", "17:00"];
      var monthDates = { 1: "2027-01-10", 4: "2027-04-10", 7: "2026-07-10", 10: "2026-10-10", 12: "2026-12-10" };
      var months = Object.keys(monthDates);

      // Checks every property a plan must satisfy (G1-G12, plus the sweep's
      // own iron-cap and fallback checks) - used for both the fresh plan and
      // (for a session starting after 14:00) its 14:00-cancellation re-check.
      function checkPlanInvariants(plan, def) {
        var fails = checkGenericProperties(plan, def);
        if (plan.usedFallback.length > 0) fails.push("fallback used: " + JSON.stringify(plan.usedFallback));
        var normalizedRun = def.checkin.planChange === "cancelled" ? "none" : def.checkin.run;
        var needsSecondIron = !!def.checkin.period || normalizedRun === "none";
        if (needsSecondIron && plan.slots.filter(function (s) { return tagsForSlot(s).indexOf("iron-strong") !== -1; }).length > 2) {
          fails.push("more than two iron-strong slots on a day when R11 or R13 is active");
        }
        return fails;
      }

      var sweepFails = [];
      var sweepCount = 0;
      var recheckCount = 0;
      var N = 2000;
      for (var n = 0; n < N; n++) {
        var run = runs[n % runs.length];
        var lengths = lengthsByRun[run];
        var runLength = lengths[Math.floor(n / runs.length) % lengths.length];
        var strength = strengths[Math.floor(n / 2) % strengths.length];
        var noSession = run === "none" && strength !== "heavy";
        var start = noSession ? null : starts[Math.floor(n / 3) % starts.length];
        var eveningOrder = eveningOrders[n % eveningOrders.length];
        var feelings = feelingsSets[Math.floor(n / 5) % feelingsSets.length];
        var period = periods[Math.floor(n / 7) % periods.length];
        var savedAt = savedAts[Math.floor(n / 11) % savedAts.length];
        var month = months[Math.floor(n / 13) % months.length];
        var date = monthDates[month];
        var workDay = Math.floor(n / 17) % 2 === 0;

        var checkin = {
          workDay: workDay, run: run, runLength: runLength, strength: strength, start: start,
          eveningOrder: eveningOrder, feelings: feelings, jointPain: 0, period: period, savedAt: savedAt
        };
        var def = { date: date, checkin: checkin, dislikedFoods: [] };

        // Every other iteration, give rotation some real recent history to
        // work with: the same checkin pattern built for the 3 days before
        // `date`.
        var recentPlans = [];
        if (n % 2 === 0) {
          for (var rd = 1; rd <= 3; rd++) {
            var rDate = addDaysISO(date, -rd);
            var rPlan;
            try {
              rPlan = FuelEngine.buildPlan(rDate, checkin, null, null, {
                foods: foods, meals: meals, rules: rules, dislikedFoods: [], region: "ca", tomorrowEffectiveDay: null, recentPlans: []
              });
            } catch (e) { continue; }
            recentPlans.push({ date: rDate, plan: rPlan });
          }
        }
        var data = { foods: foods, meals: meals, rules: rules, dislikedFoods: [], region: "ca", tomorrowEffectiveDay: null, recentPlans: recentPlans };

        var plan;
        try {
          plan = FuelEngine.buildPlan(date, checkin, null, null, data);
        } catch (e) {
          sweepFails.push("n=" + n + " threw " + e.message + " checkin=" + JSON.stringify(checkin));
          continue;
        }
        sweepCount++;
        var fails = checkPlanInvariants(plan, def);
        if (fails.length) sweepFails.push("n=" + n + " checkin=" + JSON.stringify(checkin) + ":\n    " + fails.join("\n    "));

        // A session starting after 14:00 also gets a 14:00 cancellation
        // re-check, run through the same invariants - the re-check changes
        // only the rest of the day, so these must still all hold.
        if (start !== null && toMin(start) > toMin("14:00")) {
          var recheckCheckin = Object.assign({}, checkin, { planChange: "cancelled" });
          var recheckDef = { date: date, checkin: recheckCheckin, dislikedFoods: [] };
          var recheckPlan;
          try {
            recheckPlan = FuelEngine.buildPlan(date, recheckCheckin, "14:00", plan, data);
          } catch (e) {
            sweepFails.push("n=" + n + " recheck threw " + e.message + " checkin=" + JSON.stringify(recheckCheckin));
            continue;
          }
          recheckCount++;
          var recheckFails = checkPlanInvariants(recheckPlan, recheckDef);
          // D16: if the morning plan's iron meal is already frozen (at or
          // before 14:00), the re-check must keep that same slot as the
          // iron meal, never swap in a different frozen slot.
          var freshIronMeal = plan.slots.filter(function (s) { return s.isIronMeal; })[0];
          if (freshIronMeal && toMin(freshIronMeal.time) <= toMin("14:00")) {
            var recheckIronMeal = recheckPlan.slots.filter(function (s) { return s.isIronMeal; })[0];
            if (!recheckIronMeal || recheckIronMeal.time !== freshIronMeal.time) {
              recheckFails.push("frozen iron meal moved from " + freshIronMeal.time + " to " + (recheckIronMeal ? recheckIronMeal.time : "none"));
            }
          }
          if (recheckFails.length) sweepFails.push("n=" + n + " recheck (14:00 cancellation) checkin=" + JSON.stringify(recheckCheckin) + ":\n    " + recheckFails.join("\n    "));
        }
      }

      log("Sweep: " + sweepCount + " combinations checked (" + recheckCount + " with a 14:00 cancellation re-check too), " + sweepFails.length + " with failures.");
      if (sweepFails.length) {
        sweepFails.slice(0, 20).forEach(function (f) { log("  SWEEP FAIL " + f); });
        if (sweepFails.length > 20) log("  ... and " + (sweepFails.length - 20) + " more.");
      }
      return { count: sweepCount, fails: sweepFails };
    }

    var sweepResult = runSweep();

    log(passCount + " / " + totalCount + " plan checks passed.");

    return {
      passCount: passCount,
      totalCount: totalCount,
      ok: passCount === totalCount && sweepResult.fails.length === 0,
      sweep: sweepResult,
      namedResults: namedResults,
      fallbackUsages: fallbackUsages,
      missingWhys: missingWhys
    };
  }

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { runPlanChecks: runPlanChecks };
  } else {
    window.FuelPlanCases = { runPlanChecks: runPlanChecks };
  }
})();
