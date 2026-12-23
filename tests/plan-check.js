// Node script: runs T1-T12, T5b, T7's 14:00 re-check, and the Dec 12 11:30
// boundary case through buildPlan and checks each slot's tags, "why", and
// the skipped list against tests/answer-key.md section 5 (typed in by
// hand, never computed from the engine). Fake data only.
var fs = require("fs");
var path = require("path");
var FuelEngine = require("../engine.js");

var DATA_DIR = path.join(__dirname, "..", "data");
var foods = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "foods.json")));
var meals = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "meals.json")));
var rules = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "rules.json")));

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

var passCount = 0, totalCount = 0;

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

// Is there any in-season, non-disliked meal or food for this slot type that
// carries `tag`? Used by G11 to tell a real drop (nothing could have had
// protein) from a bug (something could have, but didn't).
function anyOptionWithTag(slotType, month, disliked, tag) {
  var hasIt = meals.some(function (m) {
    if (m.slots.indexOf(slotType) === -1) return false;
    if (m.inSeason !== "all" && m.inSeason.indexOf(month) === -1) return false;
    if (m.foods.some(function (fid) { return disliked.indexOf(fid) !== -1; })) return false;
    return (mealTagsById[m.id] || []).indexOf(tag) !== -1;
  });
  if (hasIt) return true;
  return foods.some(function (f) {
    if (f.slots.indexOf(slotType) === -1) return false;
    if (f.inSeason !== "all" && f.inSeason.indexOf(month) === -1) return false;
    if (disliked.indexOf(f.id) !== -1) return false;
    return (f.tags || []).indexOf(tag) !== -1;
  });
}

// Generic properties (section 4, G1-G12) run against every plan, on top of
// each test's own hand-typed expectations above.
function checkGenericProperties(plan, def) {
  var fails = [];
  var checkin = def.checkin;
  var feelings = checkin.feelings || [];
  var r10Active = feelings.indexOf("stomach-unsettled") !== -1;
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

  // G3: in season, no disliked food
  plan.slots.forEach(function (s) {
    var ids = (s.mealId ? (mealFoodsById[s.mealId] || []) : []).concat(s.foodIds || []);
    ids.forEach(function (fid) {
      if (disliked.indexOf(fid) !== -1) fails.push("G3: " + s.time + " " + s.slot + " contains disliked food " + fid);
      var f = foodsById[fid];
      if (f && f.inSeason !== "all" && f.inSeason.indexOf(month) === -1) {
        fails.push("G3: " + s.time + " " + s.slot + " food " + fid + " not in season for month " + month);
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

function runPlanTest(def) {
  totalCount++;
  var data = {
    foods: foods, meals: meals, rules: rules,
    dislikedFoods: def.dislikedFoods || [],
    region: "ca",
    tomorrowEffectiveDay: def.tomorrowEffectiveDay || null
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

  var ok = fails.length === 0;
  if (ok) passCount++;
  console.log((ok ? "PASS" : "FAIL") + "  " + def.label);
  plan.slots.forEach(function (s) {
    console.log("  " + s.time + " " + s.slot + (s.tookOver ? " (took over " + s.tookOver + ")" : "") +
      " | " + s.items.map(function (i) { return i.name; }).join(" + ") +
      " | portion: " + s.portion + " | why: " + s.whyRuleId + (s.fallbackNote ? " (" + s.fallbackNote + ")" : ""));
  });
  if (plan.r5AddOn) console.log("  R5 add-on " + plan.r5AddOn.time + ": " + plan.r5AddOn.items.map(function (i) { return i.name; }).join(" + ") + " (" + plan.r5AddOn.portion + ")");
  console.log("  skipped: " + JSON.stringify(plan.skipped));
  if (!ok) fails.forEach(function (f) { console.log("    - " + f); });
  console.log();
  return plan;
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
  extra: function (plan, tagsForSlot) {
    var fails = [];
    var ironSlots = plan.slots.filter(function (s) { return tagsForSlot(s).indexOf("iron-strong") !== -1; });
    if (ironSlots.length !== 2) fails.push("expected exactly 2 iron-strong slots, got " + ironSlots.length);
    var r1Slot = plan.slots.filter(function (s) { return s.slot === "lunch"; })[0];
    if (!r1Slot || tagsForSlot(r1Slot).indexOf("vitamin-c") === -1) fails.push("R1 iron meal (lunch) should also have vitamin-c");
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
  extra: function (plan, tagsForSlot) {
    var fails = [];
    plan.slots.forEach(function (s) {
      ["high-fiber", "high-fat", "spicy", "fermented"].forEach(function (bad) {
        if (tagsForSlot(s).indexOf(bad) !== -1) fails.push(s.time + " " + s.slot + ": R10 active, should never have " + bad);
      });
    });
    var ironSlots = plan.slots.filter(function (s) { return tagsForSlot(s).indexOf("iron-strong") !== -1; });
    if (ironSlots.length !== 2) fails.push("expected exactly 2 iron-strong slots, got " + ironSlots.length);
    var r1Slot = plan.slots.filter(function (s) { return s.slot === "lunch"; })[0];
    if (!r1Slot || tagsForSlot(r1Slot).indexOf("vitamin-c") === -1) fails.push("R1 iron meal (lunch) should also have vitamin-c");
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
  extra: function (plan, tagsForSlot) {
    var ironSlots = plan.slots.filter(function (s) { return tagsForSlot(s).indexOf("iron-strong") !== -1; });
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
  skipped: [{ ruleId: "R16", tag: "fermented", reason: "avoided by R10" }]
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
  extra: function (plan, tagsForSlot) {
    var ironSlots = plan.slots.filter(function (s) { return tagsForSlot(s).indexOf("iron-strong") !== -1; });
    var fails = ironSlots.length === 2 ? [] : ["expected exactly 2 iron-strong slots, got " + ironSlots.length];
    var r1Slot = plan.slots.filter(function (s) { return s.isIronMeal; })[0];
    if (!r1Slot || tagsForSlot(r1Slot).indexOf("vitamin-c") === -1) fails.push("R1 iron meal should also have vitamin-c");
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
  var starts = ["06:30", "13:00", "18:30", "20:00"];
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

  var sweepFails = [];
  var sweepCount = 0;
  var N = 400;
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

    var checkin = {
      workDay: true, run: run, runLength: runLength, strength: strength, start: start,
      eveningOrder: eveningOrder, feelings: feelings, jointPain: 0, period: period, savedAt: savedAt
    };
    var def = { date: date, checkin: checkin, dislikedFoods: [] };
    var data = { foods: foods, meals: meals, rules: rules, dislikedFoods: [], region: "ca", tomorrowEffectiveDay: null };

    var plan;
    try {
      plan = FuelEngine.buildPlan(date, checkin, null, null, data);
    } catch (e) {
      sweepFails.push("n=" + n + " threw " + e.message + " checkin=" + JSON.stringify(checkin));
      continue;
    }
    sweepCount++;
    var fails = checkGenericProperties(plan, def);
    if (plan.usedFallback.length > 0) fails.push("fallback used: " + JSON.stringify(plan.usedFallback));
    if (fails.length) sweepFails.push("n=" + n + " checkin=" + JSON.stringify(checkin) + ":\n    " + fails.join("\n    "));
  }

  console.log("Sweep: " + sweepCount + " combinations checked, " + sweepFails.length + " with failures.");
  if (sweepFails.length) {
    sweepFails.slice(0, 20).forEach(function (f) { console.log("  SWEEP FAIL " + f); });
    if (sweepFails.length > 20) console.log("  ... and " + (sweepFails.length - 20) + " more.");
  }
  return sweepFails.length === 0;
}

var sweepOk = runSweep();
if (!sweepOk) process.exitCode = 1;

console.log(passCount + " / " + totalCount + " plan checks passed.");
if (passCount !== totalCount) process.exit(1);
