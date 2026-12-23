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
    var trainingSlots = []; // { slot, time (minutes), tookOver?, kind? }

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
      everydaySlots.push({ slot: "snack", time: morningSnackMin, kind: "morning" });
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
      everydaySlots.push({ slot: "snack", time: afternoonSnackMin, kind: "afternoon" });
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
        var midpoint = roundTo15((lunchAnchorTime + nextSlot.time) / 2);
        // If that midpoint falls inside the training window, it would land
        // on top of training — recompute as the midpoint between recovery
        // and whatever comes after it (or 2h after recovery if nothing does).
        if (trainingWindow) {
          var winStartM = toMinutes(trainingWindow.start);
          var winEndM = toMinutes(trainingWindow.end);
          if (midpoint >= winStartM && midpoint <= winEndM) {
            var recoveryTime = recoverySlotTime;
            var afterRecovery = null;
            for (var k = 0; k < soFar.length; k++) {
              if (soFar[k].time > recoveryTime) { afterRecovery = soFar[k]; break; }
            }
            midpoint = afterRecovery ? roundTo15((recoveryTime + afterRecovery.time) / 2) : recoveryTime + 120;
          }
        }
        extraSnack = { slot: "snack", time: midpoint, kind: "extra" };
      }
    }

    var allSlots = trainingSlots.concat(everydaySlots);
    if (extraSnack) allSlots.push(extraSnack);
    allSlots.sort(function (a, b) { return a.time - b.time; });

    var slots = allSlots.map(function (s) {
      var out = { slot: s.slot, time: toHHMM(s.time) };
      if (s.kind) out.kind = s.kind;
      if (s.tookOver && s.tookOver.length) {
        out.tookOver = s.tookOver.length === 1 ? s.tookOver[0] : s.tookOver;
      }
      return out;
    });

    return { session: session, trainingWindow: trainingWindow, r5AddOn: r5AddOn, slots: slots };
  }

  // ---- Day 8: filling slots with food ----

  function normalizeCheckinForRules(checkin) {
    if (checkin.planChange === "cancelled") {
      return Object.assign({}, checkin, { run: "none", strength: "none" });
    }
    return checkin;
  }

  function foodsById(foods) {
    var map = {};
    foods.forEach(function (f) { map[f.id] = f; });
    return map;
  }

  function computeMealTags(meal, byId) {
    var tagSet = {};
    (meal.foods || []).forEach(function (fid) {
      var f = byId[fid];
      if (!f) return;
      (f.tags || []).forEach(function (t) { tagSet[t] = true; });
    });
    return Object.keys(tagSet);
  }

  // "carb" is also satisfied by "fast-carb"; "gut-gentle" is a derived
  // property (true unless the item is high-fiber, high-fat, or spicy),
  // not something that must be explicitly tagged.
  function hasTagReq(tags, req) {
    if (req === "carb") return tags.indexOf("carb") !== -1 || tags.indexOf("fast-carb") !== -1;
    if (req === "gut-gentle") {
      return tags.indexOf("high-fiber") === -1 && tags.indexOf("high-fat") === -1 && tags.indexOf("spicy") === -1;
    }
    return tags.indexOf(req) !== -1;
  }
  function satisfiesAll(tags, required) {
    return required.every(function (r) { return hasTagReq(tags, r); });
  }
  function hasAnyOf(tags, list) {
    return list.some(function (t) { return tags.indexOf(t) !== -1; });
  }

  function monthOf(dateISO) {
    return parseInt(dateISO.split("-")[1], 10);
  }

  function isInSeason(item, month) {
    if (!item.inSeason || item.inSeason === "all") return true;
    if (Array.isArray(item.inSeason)) return item.inSeason.indexOf(month) !== -1;
    return true;
  }

  function mealContainsDisliked(meal, disliked) {
    return (meal.foods || []).some(function (fid) { return disliked.indexOf(fid) !== -1; });
  }

  // Which meal `slots` values and single-food `slots` values are eligible
  // for a given timeline slot (CLAUDE.md section 2's placement table).
  // `singles: null` means single foods are never allowed in this slot.
  function slotAllowances(slotType, tookOverList, dinnerFirstActive) {
    switch (slotType) {
      case "breakfast":
        return { meals: ["breakfast"], singles: ["breakfast"] };
      case "snack":
        return { meals: ["snack"], singles: ["snack"] };
      case "pre-training":
        return { meals: ["pre-training"].concat(tookOverList), singles: ["pre-training"].concat(tookOverList) };
      case "top-up":
        return { meals: [], singles: ["top-up"] };
      case "lunch":
        return { meals: ["lunch"], singles: null };
      case "dinner":
        return { meals: ["dinner"], singles: null };
      case "recovery":
        if (dinnerFirstActive) {
          return { meals: ["recovery", "snack"], singles: ["recovery", "snack"] };
        }
        // On a snack-first evening, recovery is a full meal — exclude any
        // meal that's also a snack (for example milk-banana-recovery),
        // which is sized for the dinner-first recovery snack instead.
        return { meals: ["dinner", "recovery"].concat(tookOverList), singles: null, excludeMealOwnSlots: ["snack"] };
      default:
        return { meals: [], singles: null };
    }
  }

  function mealEligible(meal, allowedMealSlots, excludeMealOwnSlots) {
    if (allowedMealSlots.length === 0) return false;
    if (excludeMealOwnSlots && meal.slots.some(function (s) { return excludeMealOwnSlots.indexOf(s) !== -1; })) return false;
    return meal.slots.some(function (s) { return allowedMealSlots.indexOf(s) !== -1; });
  }

  function foodEligibleForSingles(food, allowedSingleSlots) {
    return !!allowedSingleSlots && food.slots.some(function (s) { return allowedSingleSlots.indexOf(s) !== -1; });
  }

  // Drink options to try on top of a candidate's own tags, in order: no
  // drink, water, water-electrolyte — tried only when `fluid` or `salty` is
  // actually requested, so a slot never gets a drink it doesn't need.
  function drinkOptions(byId, required) {
    if (required.indexOf("fluid") === -1 && required.indexOf("salty") === -1) return [null];
    var options = [null];
    if (byId.water) options.push(byId.water);
    if (byId["water-electrolyte"]) options.push(byId["water-electrolyte"]);
    return options;
  }

  // Finds the first candidate (a meal, or 1-2 single foods, each optionally
  // paired with a drink) in file order that satisfies every tag in
  // `required`, no tag in `avoided`, is in season, and isn't disliked. The
  // drink is tried as part of the match itself — alone, then with water,
  // then with water-electrolyte — so a slot that needs fluid/salty on top
  // of its other tags doesn't need a single food to carry everything itself.
  // No drop/fallback logic here — that's layered on top by fillOneSlot, below.
  function findCandidate(ctx, required, avoided) {
    var drinks = drinkOptions(ctx.byId, required);

    function withDrink(baseTags, drink) {
      if (!drink) return baseTags;
      return baseTags.concat(drink.tags || []);
    }
    function drinkOk(drink) {
      return !drink || !hasAnyOf(drink.tags || [], avoided);
    }
    function tryMatch(baseTags, excludeIds) {
      for (var d = 0; d < drinks.length; d++) {
        var drink = drinks[d];
        if (drink && excludeIds.indexOf(drink.id) !== -1) continue;
        if (!drinkOk(drink)) continue;
        var tags = withDrink(baseTags, drink);
        if (satisfiesAll(tags, required) && !hasAnyOf(tags, avoided)) {
          return { tags: tags, drink: drink };
        }
      }
      return null;
    }

    var meals = ctx.data.meals.filter(function (m) {
      return mealEligible(m, ctx.allow.meals, ctx.allow.excludeMealOwnSlots) && isInSeason(m, ctx.month) && !mealContainsDisliked(m, ctx.dislikedFoods);
    });
    for (var i = 0; i < meals.length; i++) {
      var match = tryMatch(ctx.mealTags[meals[i].id], []);
      if (match) return { type: "meal", meal: meals[i], tags: match.tags, drink: match.drink };
    }
    if (ctx.allow.singles) {
      var foods = ctx.data.foods.filter(function (f) {
        return foodEligibleForSingles(f, ctx.allow.singles) && isInSeason(f, ctx.month) && ctx.dislikedFoods.indexOf(f.id) === -1;
      });
      for (var a = 0; a < foods.length; a++) {
        var matchA = tryMatch(foods[a].tags || [], [foods[a].id]);
        if (matchA) return { type: "foods", foods: [foods[a]], tags: matchA.tags, drink: matchA.drink };
      }
      for (var b = 0; b < foods.length; b++) {
        for (var c = b + 1; c < foods.length; c++) {
          var unionTags = (foods[b].tags || []).concat(foods[c].tags || []);
          var matchBC = tryMatch(unionTags, [foods[b].id, foods[c].id]);
          if (matchBC) return { type: "foods", foods: [foods[b], foods[c]], tags: matchBC.tags, drink: matchBC.drink };
        }
      }
    }
    return null;
  }

  var DROP_GROUP_RANK = { daily: 0, training: 1, body: 2 };
  var WHY_GROUP_RANK = { body: 0, training: 1, daily: 2 };

  // Fills one slot: tries every required tag; if nothing fits, drops
  // prioritize requests lowest-group-first (daily, then training, then
  // body — within a group, the rule listed last in rules.json drops
  // first), retrying after each drop; if still nothing fits, falls back
  // to water plus a gut-gentle carb that breaks no avoid rule.
  function fillOneSlot(ctx, entries, avoidTags) {
    var active = entries.slice();
    var dropped = [];
    var candidate = null;
    for (;;) {
      var requiredTags = unique(active.map(function (e) { return e.tag; }).filter(Boolean));
      candidate = findCandidate(ctx, requiredTags, avoidTags);
      if (candidate) break;
      if (active.length === 0) break;
      // Drop lowest group first (daily, then training, then body); within a
      // group, drop the rule listed last in rules.json first.
      var worstIdx = -1, worstRank = Infinity, worstFileIndex = -1;
      active.forEach(function (e, idx) {
        var rank = DROP_GROUP_RANK[e.group];
        if (rank < worstRank || (rank === worstRank && e.fileIndex > worstFileIndex)) {
          worstRank = rank; worstFileIndex = e.fileIndex; worstIdx = idx;
        }
      });
      dropped.push(active[worstIdx]);
      active.splice(worstIdx, 1);
    }
    if (!candidate) {
      var fallbackFoods = ctx.data.foods.filter(function (f) {
        return isInSeason(f, ctx.month) && ctx.dislikedFoods.indexOf(f.id) === -1 &&
          hasTagReq(f.tags || [], "gut-gentle") && !hasAnyOf(f.tags || [], avoidTags);
      });
      var carb = fallbackFoods.filter(function (f) { return hasTagReq(f.tags || [], "carb"); })[0];
      var water = ctx.byId.water;
      candidate = { type: "foods", foods: [carb, water].filter(Boolean), tags: [], isFallback: true };
    }
    return { candidate: candidate, active: active, dropped: dropped };
  }

  function unique(arr) {
    var seen = {}, out = [];
    arr.forEach(function (x) { if (!seen[x]) { seen[x] = true; out.push(x); } });
    return out;
  }

  function slotsOfType(slots, type) {
    var idxs = [];
    slots.forEach(function (s, i) { if (s.slot === type) idxs.push(i); });
    return idxs;
  }

  function snackIdxByKind(slots, kind) {
    for (var i = 0; i < slots.length; i++) {
      if (slots[i].slot === "snack" && slots[i].kind === kind) return i;
    }
    return undefined;
  }

  function slotThatTookOver(slots, mealType) {
    for (var i = 0; i < slots.length; i++) {
      var t = slots[i].tookOver;
      if (!t) continue;
      var list = Array.isArray(t) ? t : [t];
      if (list.indexOf(mealType) !== -1) return i;
    }
    return -1;
  }

  function tookOverListFor(slot) {
    if (!slot.tookOver) return [];
    return Array.isArray(slot.tookOver) ? slot.tookOver : [slot.tookOver];
  }

  function amountWord(n) {
    if (n === 0.5) return "½";
    return String(n);
  }

  var UNIT_WORDS = {
    palm: ["palm", "palms"],
    "cupped-hand": ["cupped hand", "cupped hands"],
    fist: ["fist", "fists"],
    thumb: ["thumb", "thumbs"]
  };

  function foodPortionFragment(food) {
    var p = food.portion;
    if (p.unit === "fixed") return p.household;
    var words = UNIT_WORDS[p.unit] || [p.unit, p.unit];
    var word = p.amount > 1 ? words[1] : words[0];
    return amountWord(p.amount) + " " + word + " " + food.name.toLowerCase() + " (" + p.household + ")";
  }

  function dayTypeFor(normalized) {
    if (isHardOrLongOver60(normalized)) return "hard";
    if (normalized.run !== "none" || normalized.strength === "heavy") return "easy";
    return "noRun";
  }

  // Builds the whole day's food plan on top of an already-built timeline.
  // Mutates nothing; returns { slots, r5AddOn, skipped, usedFallback }.
  function fillFoodPlan(timelineSlots, rawCheckin, session, trainingWindow, r5AddOn, planDate, data) {
    var byId = foodsById(data.foods);
    var normalized = normalizeCheckinForRules(rawCheckin);
    var month = monthOf(planDate);
    var dislikedFoods = data.dislikedFoods || [];
    var dayType = dayTypeFor(normalized);

    var ruleFileIndex = {}, ruleGroup = {}, ruleShowWhenSkipped = {};
    data.rules.forEach(function (r, i) {
      ruleFileIndex[r.id] = i;
      ruleGroup[r.id] = r.group;
      ruleShowWhenSkipped[r.id] = r.showWhenSkipped !== false;
    });

    var mealTags = {};
    data.meals.forEach(function (m) { mealTags[m.id] = computeMealTags(m, byId); });

    var sessionPlanned = !!session;
    var dinnerFirstActive = sessionPlanned && rawCheckin.eveningOrder === "dinner-first";
    var sessionEndMin = session ? toMinutes(session.end) : null;
    var sessionStartMin = session ? toMinutes(session.start) : null;

    var flags = {
      r2: sessionPlanned,
      r3: sessionPlanned,
      r4: isHardOrLongOver60(normalized),
      r5: !!(sessionPlanned && normalized.strength === "heavy"),
      r6: sessionPlanned,
      r8: hasFeeling(rawCheckin, "light-headed"),
      r9: hasFeeling(rawCheckin, "low-energy") || hasFeeling(rawCheckin, "slept-badly"),
      r10: hasFeeling(rawCheckin, "stomach-unsettled"),
      r11: !!rawCheckin.period,
      r13: normalized.run === "none",
      r17: isHardOrLongOver60(normalized),
      r18b: dinnerFirstActive
    };

    var slots = timelineSlots.map(function (s) { return Object.assign({}, s); });
    var required = slots.map(function () { return []; });
    var avoid = slots.map(function () { return []; });

    function req(idx, tag, ruleId, whyEligible) {
      if (idx === undefined || idx === -1 || idx === null) return;
      required[idx].push({ tag: tag, ruleId: ruleId, group: ruleGroup[ruleId], fileIndex: ruleFileIndex[ruleId], whyEligible: whyEligible !== false });
    }
    function avd(idx, tag) {
      if (idx === undefined || idx === -1 || idx === null) return;
      avoid[idx].push(tag);
    }

    // R2: no iron-strong strictly after E and strictly before E + 6h,
    // anywhere in the day (independent of where the iron meal ends up).
    if (flags.r2 && sessionEndMin !== null) {
      slots.forEach(function (s, i) {
        var t = toMinutes(s.time);
        if (t > sessionEndMin && t < sessionEndMin + 360) avd(i, "iron-strong");
      });
    }

    // R3: pre-training snack.
    var preIdx = slotsOfType(slots, "pre-training")[0];
    if (flags.r3 && preIdx !== undefined) {
      req(preIdx, "carb", "R3"); req(preIdx, "protein", "R3");
      avd(preIdx, "high-fiber"); avd(preIdx, "high-fat");
    }

    // R4: top-up fast-carb (only when R4 itself needs it — see R8 below for
    // the shared case), avoid high-fiber/high-fat before training.
    var topIdx = slotsOfType(slots, "top-up")[0];
    if (flags.r4 && topIdx !== undefined) {
      req(topIdx, "fast-carb", "R4");
    }
    var dinnerIdx = slotsOfType(slots, "dinner")[0];
    if (flags.r4) {
      [preIdx, topIdx].forEach(function (i) { avd(i, "high-fiber"); avd(i, "high-fat"); });
      if (dinnerFirstActive) { avd(dinnerIdx, "high-fiber"); avd(dinnerIdx, "high-fat"); }
    }

    // R6: recovery slot.
    var recIdx = slotsOfType(slots, "recovery")[0];
    if (flags.r6 && recIdx !== undefined) {
      req(recIdx, "carb", "R6"); req(recIdx, "protein", "R6");
    }

    // R17: fluid at recovery, avoid alcohol.
    if (flags.r17 && recIdx !== undefined) {
      req(recIdx, "fluid", "R17"); avd(recIdx, "alcohol");
    }

    // R18b: the dinner-first dinner.
    if (flags.r18b && dinnerIdx !== undefined) {
      req(dinnerIdx, "carb", "R18b"); req(dinnerIdx, "protein", "R18b"); req(dinnerIdx, "gut-gentle", "R18b");
      avd(dinnerIdx, "high-fat"); avd(dinnerIdx, "high-fiber");
    }

    // R12: tonight's dinner (or recovery, if there's no plain dinner slot),
    // when tomorrow is a long run starting before noon.
    var r12Active = !!(data.tomorrowEffectiveDay && data.tomorrowEffectiveDay.run === "long" &&
      data.tomorrowEffectiveDay.start && toMinutes(data.tomorrowEffectiveDay.start) < 720);
    if (r12Active) {
      var tonightIdx = dinnerIdx !== undefined ? dinnerIdx : recIdx;
      if (tonightIdx !== undefined) {
        req(tonightIdx, "carb", "R12"); req(tonightIdx, "gut-gentle", "R12");
        avd(tonightIdx, "high-fiber"); avd(tonightIdx, "alcohol");
      }
    }

    // R10: gut-gentle everywhere, avoiding high-fiber/high-fat/spicy/fermented
    // everywhere (including slots that don't exist yet to be filled — harmless).
    // Its own "why" only ever applies to the first slot of the plan (D6c).
    if (flags.r10) {
      slots.forEach(function (s, i) {
        req(i, "gut-gentle", "R10", i === 0);
        avd(i, "high-fiber"); avd(i, "high-fat"); avd(i, "spicy"); avd(i, "fermented");
      });
    }

    // R7: breakfast's small/low-fat portion and avoid; the avoid also
    // follows a slot that took over breakfast, but the portion/why do not.
    var breakfastIdx = slotsOfType(slots, "breakfast")[0];
    var breakfastTakeoverIdx = slotThatTookOver(slots, "breakfast");
    if (breakfastIdx !== undefined) {
      req(breakfastIdx, null, "R7");
      avd(breakfastIdx, "high-fat");
    }
    if (breakfastTakeoverIdx !== -1) {
      avd(breakfastTakeoverIdx, "high-fat");
    }

    // R19: protein at every breakfast/snack/lunch/dinner/recovery slot,
    // including one gained via a breakfast/lunch take-over. Never
    // pre-training or top-up.
    ["breakfast", "snack", "lunch", "dinner", "recovery"].forEach(function (type) {
      slotsOfType(slots, type).forEach(function (i) { req(i, "protein", "R19"); });
    });
    var lunchTakeoverIdx = slotThatTookOver(slots, "lunch");
    if (breakfastTakeoverIdx !== -1) req(breakfastTakeoverIdx, "protein", "R19");
    if (lunchTakeoverIdx !== -1) req(lunchTakeoverIdx, "protein", "R19");

    // R9: carb at the extra snack (R4's own extra-snack slot carries no tag
    // of its own beyond what R19 already supplies there).
    var extraIdx = snackIdxByKind(slots, "extra");
    if (flags.r9 && extraIdx !== undefined) {
      req(extraIdx, "carb", "R9");
    }

    // R8: the first slot after savedAt/fromTime gets carb+fluid+salty; the
    // top-up (if it exists) gets fast-carb, but only when R4 doesn't already
    // ask for it — if both ask, the fast-carb "why" still goes to R4 unless
    // this same top-up is also R8's next-slot target.
    var dayLevel = { r8NextSlotIdx: -1, r8NoSlotLeft: false, r8SuppliesTopUp: false };
    if (flags.r8) {
      var afterTime = rawCheckin.__fromTime || rawCheckin.savedAt;
      if (afterTime) {
        var afterMin = toMinutes(afterTime);
        var bestIdx = -1, bestTime = Infinity;
        slots.forEach(function (s, i) {
          var t = toMinutes(s.time);
          if (t > afterMin && t < bestTime) { bestTime = t; bestIdx = i; }
        });
        if (bestIdx === -1) {
          dayLevel.r8NoSlotLeft = true;
        } else {
          dayLevel.r8NextSlotIdx = bestIdx;
          req(bestIdx, "carb", "R8"); req(bestIdx, "fluid", "R8"); req(bestIdx, "salty", "R8");
        }
      }
      if (topIdx !== undefined && !flags.r4) {
        req(topIdx, "fast-carb", "R8");
        dayLevel.r8SuppliesTopUp = true;
      }
    }

    // The tags actually carried by whatever is already saved in a frozen
    // slot (from an earlier plan) — used instead of a fresh search, since a
    // re-check must judge a frozen slot by what's really in it, not by
    // whatever else might have fit there.
    function frozenSlotTags(slot) {
      var set = {};
      if (slot.mealId && mealTags[slot.mealId]) {
        mealTags[slot.mealId].forEach(function (t) { set[t] = true; });
      }
      (slot.foodIds || []).forEach(function (fid) {
        var f = byId[fid];
        if (f) (f.tags || []).forEach(function (t) { set[t] = true; });
      });
      return Object.keys(set);
    }

    // ---- Day-level placements: R1 (the iron meal), R11/R13 (a second iron
    // slot), R16 (the one fermented snack). Resolved in that order because
    // R16's proximity check and exclusivity depend on knowing the iron meal.
    // "An option fits" only ever means the body/training requests already
    // active there (never another daily rule's own tag, like R19's protein)
    // plus the day-level tag itself.
    var byTagOk = function (idx, extraTags) {
      var bodyTrainingTags = unique(required[idx].filter(function (e) {
        return e.tag && (e.group === "body" || e.group === "training");
      }).map(function (e) { return e.tag; }).concat(extraTags));
      var avoidTags = unique(avoid[idx]);
      if (slots[idx].__frozen) {
        var frozenTags = frozenSlotTags(slots[idx]);
        return satisfiesAll(frozenTags, bodyTrainingTags) && !hasAnyOf(frozenTags, avoidTags);
      }
      return !!findCandidateForSlot(slots[idx], idx, dinnerFirstActive, byId, mealTags, data, month, dislikedFoods, bodyTrainingTags, avoidTags);
    };

    function findCandidateForSlot(slot, idx, dinnerFirstActive, byId, mealTags, data, month, dislikedFoods, requiredTags, avoidTags) {
      var ctx = {
        data: data, byId: byId, mealTags: mealTags, month: month, dislikedFoods: dislikedFoods,
        allow: slotAllowances(slot.slot, tookOverListFor(slot), dinnerFirstActive)
      };
      return findCandidate(ctx, requiredTags, avoidTags);
    }

    function ironPreferenceOrder() {
      var order = [];
      var lunchIdx = slotsOfType(slots, "lunch")[0];
      if (lunchIdx !== undefined) order.push(lunchIdx);
      if (lunchTakeoverIdx !== -1) order.push(lunchTakeoverIdx);
      if (dinnerIdx !== undefined) order.push(dinnerIdx);
      var morningIdx = snackIdxByKind(slots, "morning");
      if (morningIdx !== undefined) order.push(morningIdx);
      var afternoonIdx = snackIdxByKind(slots, "afternoon");
      if (afternoonIdx !== undefined) order.push(afternoonIdx);
      return order;
    }

    var skipped = [];
    var ironSlots = []; // [firstIdx, secondIdx?]

    var needsSecondIron = flags.r11 || flags.r13;
    var ironBudget = needsSecondIron ? 2 : 1;
    var candidatesTried = ironPreferenceOrder();
    for (var ci = 0; ci < candidatesTried.length && ironSlots.length < ironBudget; ci++) {
      var idx = candidatesTried[ci];
      var extra = ironSlots.length === 0 ? ["iron-strong", "vitamin-c"] : ["iron-strong"];
      if (byTagOk(idx, extra)) {
        ironSlots.push(idx);
      }
    }

    if (ironSlots.length >= 1) {
      slots[ironSlots[0]].isIronMeal = true;
      req(ironSlots[0], "iron-strong", "R1"); req(ironSlots[0], "vitamin-c", "R1");
      // R1's avoid: no iron-blocker in the iron meal, or within 60 minutes
      // before or after it (G5). This is scoped to the R1 slot specifically,
      // not any second iron-strong slot from R11/R13.
      var ironMealTime = toMinutes(slots[ironSlots[0]].time);
      slots.forEach(function (s, i) {
        if (Math.abs(toMinutes(s.time) - ironMealTime) <= 60) avd(i, "iron-blocker");
      });
      if (flags.r2) {
        var t0 = toMinutes(slots[ironSlots[0]].time);
        if (t0 < sessionStartMin || t0 >= sessionEndMin + 360) {
          req(ironSlots[0], null, "R2");
        }
      }
      if (flags.r13) req(ironSlots[0], "iron-strong", "R13");
    } else {
      skipped.push({ ruleId: "R1", tag: "iron-strong", reason: "no fitting option before training" });
    }
    if (ironSlots.length >= 2) {
      if (flags.r13) req(ironSlots[1], "iron-strong", "R13");
      if (flags.r11) req(ironSlots[1], "iron-strong", "R11");
    } else if (needsSecondIron && ironSlots.length < 2) {
      var secondRuleId = flags.r11 ? "R11" : "R13";
      skipped.push({ ruleId: secondRuleId, tag: "iron-strong", reason: "no fitting option before training" });
    }

    // R16: the one fermented snack.
    var fermentedIdx = -1;
    if (flags.r10) {
      skipped.push({ ruleId: "R16", tag: "fermented", reason: "avoided by R10" });
    } else {
      var fermentedOrder = [];
      ["morning", "extra", "afternoon"].forEach(function (kind) {
        var i = snackIdxByKind(slots, kind);
        if (i !== undefined) fermentedOrder.push(i);
      });
      fermentedOrder.sort(function (a, b) { return toMinutes(slots[a].time) - toMinutes(slots[b].time); });
      if (preIdx !== undefined) fermentedOrder.push(preIdx);
      for (var fi = 0; fi < fermentedOrder.length; fi++) {
        var fIdx = fermentedOrder[fi];
        // R16 never uses a slot that holds iron-strong food (its own avoid,
        // plus R1's avoid, already keep calcium-rich dairy away from the
        // iron meal — stacking the fermented pick there too would defeat that).
        if (ironSlots.indexOf(fIdx) !== -1) continue;
        if (byTagOk(fIdx, ["fermented"])) {
          fermentedIdx = fIdx;
          break;
        }
      }
      if (fermentedIdx !== -1) {
        req(fermentedIdx, "fermented", "R16");
      } else {
        skipped.push({ ruleId: "R16", tag: "fermented", reason: "no snack fits today" });
      }
    }

    // ---- Generic per-slot fill ----
    var usedFallback = [];
    slots.forEach(function (slot, i) {
      if (slot.__frozen) { delete slot.__frozen; return; }

      var allow = slotAllowances(slot.slot, tookOverListFor(slot), dinnerFirstActive);
      var avoidTags = unique(avoid[i]).concat(i === fermentedIdx ? [] : ["fermented"]);
      var ctx = { data: data, byId: byId, mealTags: mealTags, month: month, dislikedFoods: dislikedFoods, allow: allow };

      var result = fillOneSlot(ctx, required[i], avoidTags);
      var candidate = result.candidate;

      result.dropped.forEach(function (d) {
        if (d.tag && ruleShowWhenSkipped[d.ruleId]) {
          skipped.push({ ruleId: d.ruleId, tag: d.tag, reason: "nothing fits every rule today" });
        }
      });

      var items, mealId = null, foodIds = [];
      if (candidate.type === "meal") {
        items = [{ id: candidate.meal.id, name: candidate.meal.name }];
        mealId = candidate.meal.id;
      } else {
        items = candidate.foods.map(function (f) { return { id: f.id, name: f.name }; });
        foodIds = candidate.foods.map(function (f) { return f.id; });
      }

      var portion;
      if (candidate.isFallback) {
        portion = "at least " + candidate.foods.map(foodPortionFragment).join(", ");
      } else if (slot.slot === "breakfast") {
        portion = candidate.type === "meal" ? candidate.meal.portionsByDayType.easy : ("at least " + candidate.foods.map(foodPortionFragment).join(", "));
      } else {
        portion = candidate.type === "meal" ? candidate.meal.portionsByDayType[dayType] : ("at least " + candidate.foods.map(foodPortionFragment).join(", "));
      }

      if (candidate.drink) {
        items.push({ id: candidate.drink.id, name: candidate.drink.name });
        foodIds.push(candidate.drink.id);
        portion += ", plus " + candidate.drink.name.toLowerCase() + " (" + candidate.drink.portion.household + ")";
      }

      var whyRuleId = null;
      if (candidate.isFallback) {
        usedFallback.push({ slot: slot.slot, time: slot.time });
      } else {
        var candidatesForWhy = result.active.filter(function (e) { return e.whyEligible; });
        if (slot.slot === "top-up") {
          if (dayLevel.r8NextSlotIdx === i) whyRuleId = "R8";
          else if (flags.r4) whyRuleId = "R4";
          else if (dayLevel.r8SuppliesTopUp) whyRuleId = "R8";
        }
        if (!whyRuleId) {
          var best = null;
          candidatesForWhy.forEach(function (e) {
            var rank = WHY_GROUP_RANK[e.group];
            if (!best || rank < WHY_GROUP_RANK[best.group] ||
              (rank === WHY_GROUP_RANK[best.group] && e.fileIndex < best.fileIndex)) {
              best = e;
            }
          });
          whyRuleId = best ? best.ruleId : null;
        }
      }

      slot.items = items;
      slot.mealId = mealId;
      slot.foodIds = foodIds;
      slot.portion = portion;
      slot.whyRuleId = whyRuleId;
      if (candidate.isFallback) slot.fallbackNote = "No perfect match: worth adding a food.";
    });

    if (dayLevel.r8NoSlotLeft) {
      skipped.push({ ruleId: "R8", tag: "carb, fluid, salty", reason: "no meals left today" });
    }

    var filledR5AddOn = null;
    if (r5AddOn) {
      var gelatin = byId["gelatin-oj"];
      filledR5AddOn = {
        time: r5AddOn.time,
        items: gelatin ? [{ id: gelatin.id, name: gelatin.name }] : [],
        portion: gelatin ? foodPortionFragment(gelatin) : ""
      };
    }

    return { slots: slots, r5AddOn: filledR5AddOn, skipped: skipped, usedFallback: usedFallback };
  }

  // The morning plan, the mid-day re-check, and Tomorrow all call this with
  // different inputs. `fromTime` + `earlierPlan` together mean "re-check":
  // everything is recomputed fresh from `checkin`, but any slot at or
  // before `fromTime` is taken verbatim from `earlierPlan` instead, since
  // it's already happened and the plan for it is locked in (D10).
  // `data` (foods, meals, rules, dislikedFoods, region, tomorrowEffectiveDay)
  // is optional: without it, only the timeline (slot types and times) is
  // returned, as in Day 7.
  function buildPlan(date, checkin, fromTime, earlierPlan, data) {
    var fresh = buildFullTimeline(checkin);
    var slots = fresh.slots;

    if (fromTime && earlierPlan) {
      var fromMinutes = toMinutes(fromTime);
      var frozen = earlierPlan.slots.filter(function (s) { return toMinutes(s.time) <= fromMinutes; })
        .map(function (s) { return Object.assign({}, s, { __frozen: true }); });
      var rebuilt = fresh.slots.filter(function (s) { return toMinutes(s.time) > fromMinutes; });
      slots = frozen.concat(rebuilt).sort(function (a, b) { return toMinutes(a.time) - toMinutes(b.time); });
    }

    var plan = {
      date: date,
      safetyNotes: [],
      session: fresh.session,
      trainingWindow: fresh.trainingWindow,
      r5AddOn: fresh.r5AddOn,
      slots: slots
    };

    if (data) {
      var checkinForFill = fromTime ? Object.assign({}, checkin, { __fromTime: fromTime }) : checkin;
      var filled = fillFoodPlan(slots, checkinForFill, fresh.session, fresh.trainingWindow, fresh.r5AddOn, date, data);
      plan.slots = filled.slots;
      plan.r5AddOn = filled.r5AddOn;
      plan.skipped = filled.skipped;
      plan.usedFallback = filled.usedFallback;
    } else {
      plan.skipped = [];
    }

    return plan;
  }

  return {
    buildPlan: buildPlan,
    _internal: { toMinutes: toMinutes, toHHMM: toHHMM, buildFullTimeline: buildFullTimeline, fillFoodPlan: fillFoodPlan }
  };
})();

if (typeof module !== "undefined" && module.exports) {
  module.exports = FuelEngine;
}
