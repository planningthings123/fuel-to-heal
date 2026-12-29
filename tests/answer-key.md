# Fuel to Heal: test-day answer key (Days 7–9)

Neutral content for the public repository. It describes "the user" and fake test data only.

**What this is.** An answer key for `buildPlan` and `tests.html`. Each test day lists the **properties** a correct plan must have: which slots exist and when, which tags each slot must or must not have, which rule supplies each "why," and what appears in "Skipped today." It doesn't name specific meals. Rotation and seasons mean several meals can be correct, so a test passes when **every** property holds, whichever meal the engine picked.

Status: decisions D1–D14 approved Dec 1 2026. T10 and T11 added Dec 1 after the Day 7 review. T12 added, and D3/D6(d)/G8 reworded, during the Day 8 review. D10, G4, and G7 touched up, and T12's timeline text corrected, during the Day 8 fixes (v0.8.2) review. D15–D18 added, and G3 reworded, for Day 9 (rotation, seasons, and the top-up's gentle-food check).

---

## 1. Decisions (approved)

| # | Question | Decision |
| --- | --- | --- |
| D1 | Clock times for everyday meals | Anchor times in section 2. Office days: breakfast 05:45, mid-morning snack 10:00. Non-office days (home or off): breakfast 08:00, mid-morning snack 10:00. Every day: lunch 12:00, afternoon snack 15:30, dinner 18:30. Tests check ranges, not exact minutes. |
| D2 | When does a session end? | Session length comes from the check-in's `runLength`, using the top of the range: `under-30` → 30 min, `30-60` → 60, `60-75` → 75, `over-75` → 90. Heavy strength alone: 60 min. A run plus heavy strength: run length + 30 min. E (session end) = S + length. |
| D3 | When does the top-up slot exist? | Only when R4 (hard run, or long run over 60 min) or R8 (light-headed, session still planned) is active. R8 asks for `fast-carb` there only when R4 isn't active; when both are active, the why is R4 — unless this same top-up is also R8's own "next slot after `savedAt`/`fromTime`" target, in which case R8's `carb`/`fluid`/`salty` requests apply there too and the why is R8. |
| D4 | Where does gelatin (R5) go? | An optional **add-on** at S − 60 min. It isn't a slot, never creates a top-up, has no "why" of its own (R5's text is shown beside it), and isn't counted in slot lists. Avoid rules still apply to it. |
| D5 | R11 (period) and R13 (no-run day) both ask for a second iron food | They don't stack: at most **two** slots need `iron-strong` in a day. |
| D6 | Which rule supplies the "why"? | (a) Rules whose **prioritize** request is satisfied in that slot come first, then rules whose avoid is active there. (b) Within that, body > training > daily, and earlier in `rules.json` wins. (c) An **all-day** rule (currently R10) counts only in the **first** slot of the plan. (d) R2's placement counts as satisfied in the slot that holds the R1 iron meal when that slot is before S, or at E + 6h or later. (e) A fallback slot shows the fallback note. |
| D7 | Slots with no rule have no "why" | New rule **R19** (daily, last in the file): every breakfast, snack, lunch, dinner, and recovery slot prioritizes `protein`. Not used in pre-training (R3 already asks for protein) or the top-up. Why: "Spreading protein through the day helps muscles repair." Source: SportsPos. Evidence: strong. studiedInWomen: mixed. `showWhenSkipped: false`, so R19 drops never appear in "Skipped today." |
| D8 | Morning-session layout | Replaced by D14. |
| D9 | A cancelled session and the recovery meal | With no session, the training slots disappear and the everyday meals return (section 2), so the evening has a normal dinner at 18:30. |
| D10 | Re-checking mid-day | `buildPlan(date, checkin, fromTime)` re-evaluates every rule with the updated check-in. Slots before `fromTime` stay exactly as planned and count toward rules (for example, an iron meal already eaten counts toward R13) — judged by the food actually saved there, never by re-searching for something else that might also have fit. |
| D11 | Pack list on a Friday before a Saturday run | No pack list when tomorrow isn't an office day. Pack-list tests move to Day 10 and use an office day. |
| D12 | Yogurt before training | Data fix: add `pre-training` to the slots of `greek-yogurt` and of the "yogurt with banana" meal. |
| D13 | R17's "hard session" | A hard run, or a long run over 60 minutes. Heavy strength doesn't count. |
| D14 | Training at any time of day (including midday on half days or home days) | **Training slots first, everyday meals around them.** See section 2. |
| D15 | Rotation order (variety across days) | Meals are tried before single foods, and single foods before pairs — a candidate is ranked only against others in its own tier, and a lower tier is tried only when nothing in the tier above fits at all. Within whichever tier has a fit, rank by, in order, moving on only to break a tie: (1) not already planned in an earlier slot today; (2) not the item in the same slot yesterday (snacks matched by kind — morning/extra/afternoon); (3) doesn't reuse a `protein` food already planned today; (4) planned fewest times in the 6 days before today; (5) first in file order. The added drink is ignored when comparing whether two items are "the same." Always repeatable: the same inputs give the same plan. |
| D16 | Counting `iron-strong` on a re-check | A re-check counts `iron-strong` already locked into frozen slots first, wherever it sits, not just the slot types R1/R11/R13 prefer. It never re-opens a frozen slot. If the frozen slots already hold two, no more are chosen; if they hold one, at most one more is. A frozen slot counts as the R1 iron meal only if it has both `iron-strong` and `vitamin-c`. On a re-check, a frozen slot already marked as the iron meal stays the iron meal. The two-slot cap only ever applies on a day when R11 or R13 is active (asking for a second iron-strong slot) and two iron-strong slots are chosen or already frozen — once that's true, every remaining slot leaves `iron-strong` out. On a day with one iron-strong slot or none, no block applies and extra `iron-strong` food elsewhere is welcome. |
| D17 | When is a food "in season" (seasons, variety, swaps) | A food is available if the month is in its `inSeason`, or if its `forms` include `frozen` or `canned`. A meal is available only if every one of its foods is — the engine never reads a meal's own `inSeason` (meals don't carry one). Using a food in its frozen or canned form outside its fresh months adds a short note to that slot. A food with neither a matching month nor a frozen/canned form is simply unavailable that month, so another option (the swap) gets picked instead. |
| D18 | The top-up's gentle-food check (R10) | When R10 (stomach unsettled) is active, the top-up's single food must carry the `gut-gentle` tag itself, not merely lack `high-fiber`/`high-fat`/`spicy` — the ordinary, lack-of-those-tags meaning of "gentle" used everywhere else. (Dried fruit passes the lack-of-those-tags test but isn't tagged `gut-gentle`, so it's still kept out of the top-up specifically.) |

**`workDay` means "office day."** Its label in the app is "Office day." Choose No for work-from-home days and days off. It controls the pack list and which breakfast time applies (D1). A half day at the office is an office day: set the earlier training start time, and D14 lays out the meals.

---

## 2. Building the timeline (D1, D2, D14)

An analogy: training meals are booked appointments. They go in the diary first. Everyday meals fill the gaps that are left, and any that would land on top of an appointment are skipped.

**Step 1: training slots** (only on a day with a session, meaning a run or heavy strength):

| Evening order | Training slots |
| --- | --- |
| Snack first | pre-training snack at S − 2h30 [S − 3h, S − 2h] · top-up at S − 45m [S − 60m, S − 30m], only if D3 · recovery meal at E + 30m [E, E + 60m] |
| Dinner first | dinner (the pre-training meal) at S − 2h; never later than S − 2h for a hard run or S − 1h30 for an easy one · top-up only if D3 · recovery snack at E + 30m [E, E + 60m] |

Training slots are never placed before 05:30.

**Step 2: everyday meals** at their anchor times:

| | Breakfast | Mid-morning snack | Lunch | Afternoon snack | Dinner |
| --- | --- | --- | --- | --- | --- |
| Office day | 05:45 | 10:00 | 12:00 | 15:30 | 18:30 |
| Home or day off | 08:00 | 10:00 | 12:00 | 15:30 | 18:30 |

An everyday meal is **skipped** if it falls inside the training window (from the first training slot to the recovery slot) or within 90 minutes of a training slot.

**Step 3: take-overs.** When breakfast or lunch is skipped, the training slot nearest to its anchor time takes it over. Only the pre-training snack, the dinner-first dinner, and the recovery slot can take over a meal; the top-up never does (it's a quick carb, not a meal). If two are equally near, the earlier one takes over. That slot may also use that meal's foods and meals. Its own rules still apply: for example, R3's avoids still apply to a pre-training snack that took over lunch. Dinner is always replaced by the dinner-first meal or the recovery meal, both of which already allow dinner meals.

**Extras:**
- **Extra snack** (R4 or R9): on any day, with or without a session, one extra snack, even if both rules are active, placed midway between lunch (or the slot that took over lunch) and the next slot, rounded to 15 minutes. If that time falls inside the training window, it moves to midway between the recovery slot and the next slot, or 2 hours after recovery if nothing follows.
- **R5 add-on:** S − 60m [S − 75m, S − 45m].

**Which items can go in which slot**

| Slot | Meals allowed (by the meal's own `slots`) | Single foods allowed (1–2 foods, by the food's `slots`) |
| --- | --- | --- |
| breakfast | `breakfast` | `breakfast` |
| mid-morning, afternoon, extra snack | `snack` | `snack` |
| pre-training snack | `pre-training`, plus the taken-over meal's slot (step 3) | `pre-training`, plus the taken-over meal's slot |
| top-up | — | `top-up` |
| lunch | `lunch` | — |
| dinner, recovery meal (snack-first evenings) | `dinner` or `recovery`, plus the taken-over meal's slot — but never a meal that also lists `snack` among its own slots | — |
| recovery snack (dinner-first evenings) | `recovery` or `snack` | `recovery` or `snack` |

- A meal's own `slots` list decides where it can go. Its foods' `slots` don't matter there.
- On a snack-first evening, recovery is a full meal — a meal sized for the dinner-first recovery snack (one that also lists `snack`, like milk-banana-recovery) is excluded there, even though it also lists `recovery`.
- `water` and `water-electrolyte` (slots `any`) can be the one added drink in any slot.
- `gut-gentle` for a 1–2-food snack is computed with the meal rule: gentle if, and only if, none of its foods is `high-fiber`, `high-fat`, or `spicy`.

---

## 3. Fixed test conditions

Unless a test says otherwise:

- **Dates** fall in December 2026, so seasons are fixed (month 12). Region `ca`.
- No disliked foods. No history: no "yesterday," and no safety check fires.
- The morning check-in happens at **05:30**, before breakfast. Joint pain is 0.
- Each test gives **every check-in input itself**. Tests never read the template, so changing the weekly template can't break them.

---

## 4. Properties every plan must have (run on every test day)

| ID | Property |
| --- | --- |
| G1 | Every slot has exactly one "why," and its `whyRuleId` is in that slot's expected set (section 5). A fallback slot shows the fallback note instead. |
| G2 | No slot contains a food with a tag that is avoided in that slot. |
| G3 | Every item is available for the test date (D17 — fresh, or frozen/canned) and allowed in its slot (section 2). No disliked food appears. |
| G4 | **R1:** exactly one slot is marked as the iron meal, and it contains `iron-strong` and `vitamin-c` — unless no slot fits at all, in which case "Skipped today" lists R1 (tag `iron-strong`, reason "no fitting option before training") and no slot is marked. On days when R11 or R13 is active, there are never more than two `iron-strong` slots (D16). On other days, extra `iron-strong` food is allowed. |
| G5 | **Iron spacing:** no `iron-blocker` in the iron meal, or in any slot within 60 minutes before or after it. |
| G6 | **R7:** breakfast has no `high-fat` food. |
| G7 | **R16:** exactly one snack slot has a `fermented` food, it is never the same slot as the iron meal or the second iron slot, and no fermented dairy sits within 60 minutes of the iron meal. When R10 is active: no fermented food anywhere, and "Skipped today" lists R16 (tag `fermented`, avoided by R10). When no snack slot can hold one, "Skipped today" lists R16 with reason "no snack fits today." |
| G8 | **R2**, on any day with a session: no `iron-strong` food in a slot timed strictly after E and strictly before E + 6h (a slot at exactly E + 6h is allowed), and the iron meal is before S or at E + 6h or later. |
| G9 | Slots are in time order, and no two slots share a time. No everyday meal sits inside the training window or within 90 minutes of a training slot (D14). |
| G10 | Every portion line starts with "at least." No calories, grams per day, or totals appear. |
| G11 | **R19:** every breakfast, snack, lunch, dinner, and recovery slot has `protein`, unless that request was dropped. |
| G12 | The skipped list contains only the entries the test expects. R19 drops are never listed. |

---

## 5. Test days

Notation: "needs" = tags the slot's items must include. "Never" = tags that must not appear. "Why" = the allowed `whyRuleId`s for that slot.

### T1 · Monday Dec 7 · dinner first, easy run at 19:30, heavy strength

Inputs: office day; run `easy`; runLength `30-60`; strength `heavy`; S 19:30 (E 21:00: run 60 + 30 for strength); evening order `dinner-first`; feelings none; period no.
Active rules: R18a, R18b, R2, R6, R5, R1, R7, R16, R19. Not active: R3 (no pre-training snack slot), R4, R13, R17.

| Slot | Time range | Needs | Never | Why |
| --- | --- | --- | --- | --- |
| breakfast | 05:45 | protein | high-fat | R7 |
| mid-morning snack | 10:00 | protein | — | R16 or R19; R2 if it's the iron meal |
| lunch | 12:00 | protein | — | R2 if it's the iron meal, otherwise R19 |
| afternoon snack | 15:30 | protein | fermented dairy within 60 min of the iron meal | R16 or R19 |
| dinner (pre-training meal) | 17:30 | carb, protein, gut-gentle | high-fat, high-fiber | R18b |
| recovery snack | 21:00–22:00 | carb, protein | iron-strong (G8) | R6 |
| R5 add-on | 18:15–18:45 | collagen, vitamin-c | — | (R5 text) |

Also: no top-up slot. The iron meal is before 19:30. Skipped: none.

### T2 · Wednesday Dec 9 · hard run at 18:30, light-headed in the morning

Inputs: office day; run `hard`; runLength `30-60`; strength `light`; S 18:30 (E 19:30); `snack-first`; feelings `light-headed`; period no.
Active rules: R8, R3, R4, R2, R6, R17, R1, R7, R16, R19.

| Slot | Time range | Needs | Never | Why |
| --- | --- | --- | --- | --- |
| breakfast | 05:45 | carb, fluid, salty | high-fat | R8 |
| mid-morning snack | 10:00 | protein | — | R16 or R19 (R2 if it's the iron meal) |
| lunch | 12:00 | protein | — | R2 if it's the iron meal, otherwise R19 |
| extra snack (R4) | 14:00 | protein | — | R16 or R19 |
| pre-training snack | 15:30–16:30 | carb, protein | high-fiber, high-fat | R3 |
| top-up | 17:30–18:00 | fast-carb | high-fiber, high-fat | R4 |
| recovery | 19:30–20:30 | carb, protein, fluid | alcohol, iron-strong | R6 |

Also: 7 slots in total; the afternoon snack and dinner are skipped (D14). The meals before and after training use the `hard` portion text. Skipped: none.

### T3 · Thursday Dec 10 · no run, heavy strength at 18:30, period

Inputs: office day; run `none`; runLength null; strength `heavy`; S 18:30 (E 19:30); `snack-first`; feelings none; period yes.
Active rules: R11, R3, R2, R6, R13, R5, R1, R7, R16, R19. Not active: R4, R17 (D13).

| Slot | Time range | Needs | Never | Why |
| --- | --- | --- | --- | --- |
| breakfast | 05:45 | protein | high-fat | R7 |
| mid-morning snack | 10:00 | protein | — | see iron note |
| lunch | 12:00 | protein | — | see iron note |
| pre-training snack | 15:30–16:30 | carb, protein | high-fiber, high-fat | R3 |
| recovery | 19:30–20:30 | carb, protein | iron-strong | R6 |
| R5 add-on | 17:15–17:45 | collagen, vitamin-c | — | (R5 text) |

**Iron note:** exactly two different slots have `iron-strong`, both before 18:30 (D5). One is the R1 iron meal (with `vitamin-c`), and its why is R2. The other's why is R11. Any other slot's why is R16 or R19.
Also: no top-up slot. Skipped: none. (This relies on D12.)

### T4 · Friday Dec 11 · easy run at 18:30, long run Saturday 09:00

Inputs: office day; run `easy`; runLength `30-60`; strength `light`; S 18:30 (E 19:30); `snack-first`; feelings none; period no. Tomorrow: run `long`, start 09:00, not an office day.
Active rules: R3, R12, R2, R6, R1, R7, R16, R19.

| Slot | Time range | Needs | Never | Why |
| --- | --- | --- | --- | --- |
| breakfast | 05:45 | protein | high-fat | R7 |
| mid-morning snack | 10:00 | protein | — | R16 or R19 (R2 if it's the iron meal) |
| lunch | 12:00 | protein | — | R2 if it's the iron meal, otherwise R19 |
| pre-training snack | 15:30–16:30 | carb, protein | high-fiber, high-fat | R3 |
| recovery (doubles as the night-before dinner) | 19:30–20:30 | carb, protein, gut-gentle | high-fiber, alcohol, iron-strong | R12 |

Also: no top-up slot and no pack list (D11). Skipped: none.

### T5 · Conflict · Tuesday Dec 8 · no run, heavy strength, period, stomach unsettled

Inputs: office day; run `none`; runLength null; strength `heavy`; S 18:30 (E 19:30); `snack-first`; feelings `stomach-unsettled`; period yes.
Active rules: R10, R11, R3, R2, R6, R13, R5, R1, R7, R16, R19.

**Every slot:** needs `gut-gentle`; never `high-fiber`, `high-fat`, `spicy`, or `fermented`. The R5 add-on must also avoid those tags.

| Slot | Time range | Extra needs | Extra never | Why |
| --- | --- | --- | --- | --- |
| breakfast | 05:45 | protein | — | R10 (first slot, D6c) |
| mid-morning snack | 10:00 | protein | — | see iron note |
| lunch | 12:00 | protein | — | see iron note |
| pre-training snack | 15:30–16:30 | carb, protein | — | R3 |
| recovery | 19:30–20:30 | carb, protein | iron-strong | R6 |

**Iron note:** as in T3, two gentle iron slots before 18:30, with whys R2 and R11. With the December data this is possible, so the second iron request is **not** skipped.
**Skipped:** exactly one entry: R16, tag `fermented`, reason "avoided by R10." The display reads like "Skipped today: fermented food (stomach unsettled)."

### T5b · Conflict fallback · same as T5, with sardines disliked

Inputs: as T5, plus disliked foods `sardines-canned`.
Why this test exists: it keeps the "skip with a note" path tested. Without sardines, no gentle iron food fits a snack slot, and the only other pre-session slot that allows iron is lunch.

- Exactly **one** slot has `iron-strong`: lunch, which is also the R1 iron meal with `vitamin-c`. Its why is R2.
- **Skipped:** R16 (`fermented`, avoided by R10), plus one entry for the second iron request (R11 and/or R13, tag `iron-strong`, reason "no fitting option before training"). The display mentions both.
- Every other property from T5 still holds.

### T6 · Conflict · Wednesday Dec 9 · hard run at 18:30, light-headed and stomach unsettled

Inputs: office day; run `hard`; runLength `30-60`; strength `light`; S 18:30 (E 19:30); `snack-first`; feelings `light-headed`, `stomach-unsettled`; period no.
Active rules: R8, R10, R3, R4, R2, R6, R17, R1, R7, R16, R19.

**Every slot:** needs `gut-gentle`; never `high-fiber`, `high-fat`, `spicy`, or `fermented`. Slots and times are the same as T2.

| Slot | Extra needs | Extra never | Why |
| --- | --- | --- | --- |
| breakfast | carb, fluid, salty | — | R8 (R8 comes before R10 in the file) |
| mid-morning snack | protein | — | R2 if it's the iron meal, otherwise R19 |
| lunch | protein | — | R2 if it's the iron meal, otherwise R19 |
| extra snack | protein | — | R19 |
| pre-training snack | carb, protein | — | R3 |
| top-up | fast-carb | — | R4 |
| recovery | carb, protein, fluid | alcohol, iron-strong | R6 |

**Skipped:** exactly R16 (`fermented`, avoided by R10). Nothing else is skipped.

### T7 · Conflict · Friday Dec 11 · training cancelled at 14:00, light-headed

Morning check-in: office day; run `easy`; runLength `30-60`; strength `light`; S 18:30; `snack-first`; feelings none; period no. Build the morning plan.
Mid-day re-check at 14:00: plan changed `training-cancelled`; feelings `light-headed`. Call `buildPlan(date, updatedCheckin, "14:00")`.

- Breakfast, the mid-morning snack, and lunch stay **identical** to the morning plan: same items, times, and whys.
- After 14:00 there's no session, so the training slots disappear and the everyday meals return (D9, D14): afternoon snack 15:30 and dinner 18:30. No top-up, no recovery slot, no R5 add-on.
- The afternoon snack is the next slot after 14:00, so R8 applies there: needs carb, fluid, salty. Why: R8.
- R2 no longer applies. R13 now applies (no run today, D10). If the morning plan had one iron slot, exactly one more slot after 14:00 has `iron-strong`.
- Dinner: needs protein. Why: R13 if it holds the second iron food, otherwise R19.
- Skipped: none.

### T8 · Monday Dec 14 · day off, easy run at 10:00 (morning session)

Inputs: **not** an office day; run `easy`; runLength `30-60`; strength `stretch`; S 10:00 (E 11:00); `snack-first`; feelings none; period no.
Active rules: R3, R2, R6, R1, R7, R16, R19.

Timeline (D14): the training slots are pre-training 07:30 and recovery 11:30. Breakfast 08:00 and the mid-morning snack 10:00 fall in the training window, and lunch 12:00 is within 90 minutes of recovery, so all three are skipped. Pre-training takes over breakfast; recovery takes over lunch.

| Slot | Time range | Needs | Never | Why |
| --- | --- | --- | --- | --- |
| pre-training snack (takes over breakfast) | 07:00–08:00 | carb, protein | high-fiber, high-fat | R3 |
| recovery (takes over lunch) | 11:00–12:00 | carb, protein | iron-strong | R6 |
| afternoon snack | 15:30 | protein | iron-strong (still inside E + 6h) | R16 or R19 |
| dinner | 18:30 | iron-strong, vitamin-c (the R1 iron meal) | — | R2 |

Also: exactly 4 slots; no top-up, no pack list. The iron meal has to be dinner: no breakfast or pre-training food is `iron-strong`, and 11:00 to 17:00 is inside R2's window.

### T9 · Wednesday Dec 16 · half day at the office, easy run at 13:00 (midday session)

Inputs: office day; run `easy`; runLength `30-60`; strength `light`; S 13:00 (E 14:00); `snack-first`; feelings none; period no.
Active rules: R3, R2, R6, R1, R7, R16, R19.

Timeline (D14): the training slots are pre-training 10:30 and recovery 14:30. Breakfast 05:45 stays. The mid-morning snack 10:00 is within 90 minutes of pre-training, lunch 12:00 is inside the training window, and the afternoon snack 15:30 is within 90 minutes of recovery, so all three are skipped. Lunch's nearest training slot is pre-training (90 minutes, against 150 for recovery), so pre-training takes over lunch. Dinner 18:30 stays.

| Slot | Time range | Needs | Never | Why |
| --- | --- | --- | --- | --- |
| breakfast | 05:45 | protein | high-fat | R7 |
| pre-training snack (takes over lunch) | 10:00–11:00 | carb, protein; also iron-strong and vitamin-c (the R1 iron meal) | high-fiber, high-fat | R3 |
| recovery | 14:00–15:00 | carb, protein | iron-strong | R6 |
| dinner | 18:30 | protein | iron-strong (inside E + 6h, which runs to 20:00) | R19 |

Also: exactly 4 slots; no top-up. The iron meal has to be the pre-training snack: it's the only slot before 13:00 that allows an `iron-strong` food, through the lunch take-over. Its why is R3, which comes before R2 in the file.
**Skipped:** R16 (`fermented`, reason "no snack fits today"). The only snack slot is the iron meal, where dairy isn't allowed.
Pack list (Day 10 test): yes, because it's an office day.

### T10 · Tuesday Dec 15 · rest day, slept badly

Inputs: office day; run `none`; runLength null; strength `stretch`; S none; feelings `slept-badly`; period no.
Active rules: R9, R13, R1, R7, R16, R19. No session, so no R2, R3, or R6.
Why this test exists: R9's extra snack applies on any day, not only on training days.

| Slot | Time | Needs | Never | Why |
| --- | --- | --- | --- | --- |
| breakfast | 05:45 | protein | high-fat | R7 (R13 if it's an iron slot, though no breakfast food is `iron-strong`) |
| mid-morning snack | 10:00 | protein | — | R13 if it's an iron slot, otherwise R16 or R19 |
| lunch | 12:00 | protein | — | R13 if it's an iron slot, otherwise R19 |
| extra snack (R9) | 13:45 | carb | — | R9 |
| afternoon snack | 15:30 | protein | — | R13 if it's an iron slot, otherwise R16 or R19 |
| dinner | 18:30 | protein | — | R13 if it's an iron slot, otherwise R19 |

Also: exactly 6 slots; exactly two slots have `iron-strong` (R13), one of them the R1 iron meal with `vitamin-c`. Skipped: none.

### T11 · Saturday Dec 12 · day off, long run over 75 minutes at 09:00

Inputs: **not** an office day; run `long`; runLength `over-75`; strength `stretch`; S 09:00 (E 10:30); `snack-first`; feelings none; period no.
Active rules: R3, R4, R2, R6, R17, R1, R7, R16, R19.
Why this test exists: the top-up must never take over a meal, and a long run over 60 minutes counts as hard.

Timeline: pre-training 06:30, top-up 08:15, recovery 11:00. Breakfast 08:00 is skipped and taken over by the pre-training snack (90 minutes away; the top-up is nearer but can't take over). The mid-morning snack 10:00 is skipped. Lunch 12:00 is skipped and taken over by recovery. The extra snack (R4) is midway between recovery 11:00 and the afternoon snack 15:30.

| Slot | Time | Needs | Never | Why |
| --- | --- | --- | --- | --- |
| pre-training snack (takes over breakfast) | 06:30 | carb, protein | high-fiber, high-fat | R3 |
| top-up | 08:15 | fast-carb | high-fiber, high-fat | R4 |
| recovery (takes over lunch) | 11:00 | carb, protein, fluid | alcohol, iron-strong | R6 |
| extra snack (R4) | 13:15 | protein | iron-strong (inside E + 6h, which runs to 16:30) | R16 or R19 |
| afternoon snack | 15:30 | protein | iron-strong | R16 or R19 |
| dinner | 18:30 | iron-strong, vitamin-c (the R1 iron meal) | — | R2 |

Also: exactly 6 slots, with the `hard` portion text at the meals before and after the run. Skipped: none.

### T12 · Wednesday Dec 16 · same as T9, plus slept-badly

Inputs: same as T9 (office day; run `easy`; runLength `30-60`; strength `light`; S 13:00, E 14:00; `snack-first`; period no), plus feelings `slept-badly`.
Active rules: adds R9 to T9's set (R3, R2, R6, R1, R7, R16, R19).
Why this test exists: R9's extra snack can land inside the training window — its first candidate time must then move past the window to the midpoint-after-recovery fallback, not sit inside it; and at that slot R9 (body) must outrank R16/R19 (daily) for the "why."

Timeline: breakfast 05:45 stays. The mid-morning snack is skipped and just dropped (snacks are never taken over). Lunch is skipped and taken over by the pre-training snack at 10:30, which holds the R1 iron meal. Recovery is 14:30. The afternoon snack 15:30 is skipped (within 90 minutes of recovery). The extra snack (R9) is placed midway between the taken-over lunch (10:30) and the next slot, recovery (14:30) — 12:30 — but that falls inside the 10:30–14:30 training window, so it moves instead to the midpoint between recovery (14:30) and dinner (18:30), rounded to 15 minutes: 16:30. Dinner is 18:30.

| Slot | Time | Needs | Never | Why |
| --- | --- | --- | --- | --- |
| breakfast | 05:45 | protein | high-fat | R7 |
| pre-training (takes over lunch) | 10:30 | carb, protein, iron-strong, vitamin-c | high-fiber, high-fat | R3 |
| recovery | 14:30 | carb, protein | iron-strong | R6 |
| extra snack (R9) | 16:30 | carb, protein | iron-strong | R9 |
| dinner | 18:30 | protein | iron-strong | R19 |

Also: exactly 5 slots (no 15:30 afternoon snack). The fermented snack (R16) can be placed at the extra snack, so nothing is skipped.

---

## 6. Extra checks for Day 9

- **Rotation:** run T3 twice, with the first run saved as "yesterday." No slot repeats yesterday's item in the same slot (snacks matched by kind) when another meal, single food, or pair fits every rule and isn't already used elsewhere that day (D15); meals are tried before single foods, and single foods before pairs.
- **Seasons:** run T5 with the date moved to Tuesday Jul 13 2027. No item is out of season, and the plan still meets every T5 property. Gentle iron options exist year-round (for example lean beef at lunch, and sardines as a single-food snack).
- **Fallback list:** `tests.html` lists every slot that used the fallback. In T1–T12 and T5b that list should be empty.

---

## 7. Data and documentation changes (one Claude Code prompt, before Day 7)

1. D12: add `pre-training` to the slots of `greek-yogurt` and of the "yogurt with banana" meal.
2. D7: add R19 to `rules.json`, last in the file, with `showWhenSkipped: false`.
3. D3: R8 asks for `fast-carb` in the top-up when it makes the top-up required.
4. D13: R17's `when` covers a hard run, or a long run over 60 minutes, only.
5. R2: add a second source, Barney et al. 2022, J Nutr (https://pubmed.ncbi.nlm.nih.gov/35661896/). Evidence stays `moderate`; studiedInWomen stays `mixed`.
6. Label `workDay` as "Office day" in the Week screen, check-in, and "My usual week," with the hint "No for work-from-home days and days off." The data key stays `workDay`.
7. Add this file to the repository as `tests/answer-key.md`. In CLAUDE.md, update "How a day's plan is built" with section 2 of this file (timeline), D5, D6, D9, and D10. Replace CLAUDE.md's test-day list with a pointer to `tests/answer-key.md`.
