# CLAUDE.md — Fuel to Heal

This file is read by Claude Code at the start of every session. It describes the app, the rules for working on it, and the current build plan. It contains no personal health information and must stay that way.

## What this app is

Fuel to Heal is a personal, offline iPhone web app (a PWA) for one user. Each day it plans meals around the user's training schedule and how they feel. Every suggestion includes a portion in hand sizes, a one-line "why", and a pairing tip. It also teaches: the user can tap for "learn more" cards and see weekly patterns.

It is **not** a calorie tracker, a training plan, or medical advice.

## Working with the user

- The user is new to coding and doesn't read code. After every change, explain in plain English what changed and why. Use an analogy when it helps.
- Build one feature per session. Keep changes small.
- Commit after every working step, with a clear message. Commits are the user's save points.
- Ask before deleting files, renaming folders, adding a dependency, or making large refactors.
- Content and advice live in the `data/` files. Prefer editing data over editing code. Change code only when a new kind of rule or screen is needed.
- When something is ambiguous, ask one short question instead of guessing.

## Privacy rules (non-negotiable)

Treat this repository as if it could become public at any time.

1. **Health data stays on the phone.** Check-ins, meal checks, body checks, notes, and settings are saved only in the phone's IndexedDB. They are never written to repository files.
2. **No network calls.** Keep this Content Security Policy in `index.html` and never weaken it:
   `<meta http-equiv="Content-Security-Policy" content="default-src 'self'; connect-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; manifest-src 'self'">`
3. **No outside services.** No analytics, ads, trackers, accounts, logins, CDNs, web fonts, or third-party scripts.
4. **No personal details in any file.** Code, data files, comments, research briefs, and commit messages refer to "the user" generically. Data notes are written neutrally (for example "keep portion small at breakfast", not a personal symptom).
5. **Exports can't be committed.** `.gitignore` must include `*export*.json` and `exports/`.
6. **Fake data only.** Tests and samples use made-up check-ins. Never ask for, or accept, a real export file.
7. **No upload code.** Never add code that sends, syncs, or backs up data anywhere. Export is a file the user saves manually.
8. **Check before every commit.** List the files about to be committed and confirm none contain personal information, real data, or export files. Also confirm the app version was bumped if any app or data file changed (see "App version and updates"). The repository is public: anything committed stays visible in its history even if deleted later.
9. **Neutral wording in the UI and data.** Labels describe general features (for example "Joint pain", "Stomach"), never a specific person's conditions.
10. If a request would break any of these rules, say so and suggest a safe alternative.

## Tech stack

- Plain HTML, CSS, and JavaScript. No framework, no build step, and no npm packages at runtime.
- Storage: IndexedDB for daily records; a small settings object can live there too.
- Installable and offline: `manifest.json` plus `service-worker.js`, which caches all app files and `data/*.json`.
- Hosting: GitHub Pages, deployed from the `main` branch, root folder. The repository is public for now (it may become private later with GitHub Pro; nothing else changes).
- GitHub Pages serves the app from a sub-path (`https://<username>.github.io/<repo-name>/`). Use **relative paths everywhere**: links, scripts, `data/*.json` fetches, the manifest's `start_url` and `scope` (`"./"`), and the service worker registration and cache list. Never use paths that start with `/`.
- Target: iPhone Safari, added to the home screen. Design for a phone-width screen with large tap targets. Every check-in input is a tap; never require typing, except for optional notes.

## App version and updates

The service worker keeps a cached copy of the app on the phone. Without a version change, the phone can keep showing an old copy after a push. Build this on Day 1 and keep it working:

- **One version number, in one place:** a constant at the top of `service-worker.js`, for example `const APP_VERSION = "0.7.2";`. Format: `0.<build day>.<change number>`. Set `1.0.0` at the end of Day 14.
- **Bump it in every commit that changes any app file or `data/*.json`.** Changing the service worker file is what makes the browser fetch the update.
- Name the cache with the version (for example `fuel-to-heal-0.7.2`). On `activate`, delete every cache with a different name.
- Use `skipWaiting()` and `clients.claim()`. In the page, listen for `controllerchange` and reload once, with a guard so it can never loop.
- Call `registration.update()` when the app becomes visible again (`visibilitychange`), because a home-screen app can resume without a fresh page load.
- Show the running version in small text on Day 1's page, and on the Settings screen from Day 3 (get it from the service worker with `postMessage` so the number isn't duplicated).
- Tell the user that GitHub Pages can take a few minutes to serve new files, so they may need to close and reopen the app once or twice.

## File layout

```
index.html            screens (single page, sections shown and hidden)
style.css             look and layout
app.js                screens: calls engine.js and db.js, no plan logic of its own
engine.js             pure plan-building logic (buildPlan); no DOM, no IndexedDB; also runs in Node
db.js                 IndexedDB helpers (save/load day records, settings, export/import)
manifest.json         install info and icon
service-worker.js     offline caching and APP_VERSION
tests.html            runs the test days with fake data; shows pass/fail (not linked from the app)
tests/answer-key.md   the test days and properties tests.html checks against
tests/plan-cases.js   the test-day definitions and G1-G12 checks; shared by tests/plan-check.js and tests.html
data/foods.json       foods and drinks with tags, portions, seasons, sources
data/meals.json       ~20 meal templates with pairing tips
data/rules.json       safety checks and rules, each with a group
data/week.json        default weekly training template
data/cards.json       learn-more cards
research/             plain-English research briefs (no personal data)
.claude/skills/research-nutrition/SKILL.md
.gitignore
CLAUDE.md
```

## Data shapes

Every food, meal, rule, and card carries its evidence: `sources` (URLs, or one of the special source types below), `evidence` (`strong` / `moderate` / `promising`, or `preference` for a `user-preference` source), `studiedInWomen` (`yes` / `mixed` / `no` / `n/a`), and `lastChecked` (date).

`studiedInWomen` is `n/a` for a plain food-composition fact (how much iron is in a food) where no group of people was studied — most food entries are `n/a`. Use `yes` / `mixed` / `no` only when the claim rests on a study or guideline that actually looked at people.

**Source types besides URLs.** Some entries are app logic or settings, not nutrition claims:
- `"app-logic"`: how the app schedules slots. No health claim.
- `"guardrail"`: a safety rule the app always follows.
- `"user-preference"`: a comfort or preference setting the user can change. Its `evidence` is `"preference"`.

**Food** (`data/foods.json`)
```json
{
  "id": "sardines-canned",
  "name": "Canned sardines",
  "tags": ["iron-strong", "omega-3", "protein", "portable", "salty"],
  "slots": ["lunch", "snack"],
  "portion": { "unit": "palm", "amount": 1, "household": "1 tin, about 3 oz" },
  "inSeason": "all",
  "forms": ["canned"],
  "note": "Iron and omega-3 in one",
  "sources": ["https://ods.od.nih.gov/factsheets/Iron-HealthProfessional/"],
  "evidence": "strong",
  "studiedInWomen": "n/a",
  "lastChecked": "2026-12-01"
}
```
Slots: `breakfast`, `snack`, `lunch`, `pre-training`, `top-up`, `dinner`, `recovery`. "Snack" covers the mid-morning and afternoon snacks.

Tags and how each is applied:

| Tag | Meaning | Basis |
| --- | --- | --- |
| `iron-strong` | Meat, fish, or seafood with iron (heme iron) | NIH: heme iron is better absorbed than plant iron |
| `iron-plant` | Plant or fortified food with at least about 1 mg iron per serving in the NIH iron table | NIH Iron fact sheet, Table 2 |
| `vitamin-c` | Listed as a vitamin C source by NIH | NIH Vitamin C fact sheets |
| `carb` | Grain, starchy food, or fruit eaten mainly for carbohydrate | MyPlate food groups |
| `fast-carb` | Carbohydrate that is quick to digest and low in fat and fiber | Sports nutrition position stand: low-fat, low-fiber choices before exercise |
| `protein` | MyPlate protein food or dairy with protein | MyPlate |
| `omega-3` | Fish named by NIH as an EPA/DHA source | NIH Omega-3 fact sheet |
| `collagen` | Gelatin or collagen | Shaw et al. 2017 |
| `fermented` | Fermented food | Wastyk et al. 2021 |
| `fluid` | A drink | — |
| `salty` | Noticeably salty, or contains electrolytes | — |
| `gut-gentle` | Low in fat and low in fiber | Sports nutrition position stand |
| `portable` | Packs and travels without a fridge for a few hours | — |
| `high-fiber` | About 5 g fiber or more in a typical portion in the Dietary Guidelines fiber table, or a bean, lentil, or chickpea food | Dietary Guidelines for Americans fiber table |
| `high-fat` | High-fat food | — |
| `spicy` | Spicy food | — |
| `iron-blocker` | Coffee, tea, or calcium-rich dairy | NIH (calcium); Hurrell 1999, Morck 1983 (coffee, tea) |
| `alcohol` | Alcoholic drink | — |

Portion units: `palm` (protein), `cupped-hand` (carbs), `fist` (vegetables), `thumb` (fats), `fixed` (drinks, condiments, and set amounts that don't fit a hand size — uses the `household` text only, for example `{ "unit": "fixed", "amount": 1, "household": "1 cup" }`). Hand portions are a practical estimating tool, not a measurement: always phrase them as "at least," never as a target. `inSeason` is `"all"` or a list of month numbers for the region set in Settings, drawn from market-fact sources (state education department, trade press), never a health claim; an entry may add `"verify": true` when its months are provisional (no sourced month list yet).

**Seasons (D17).** A food is available this month if it's fresh (`inSeason` matches), or if its `forms` include `frozen` or `canned` — a food with neither, used outside its fresh months, simply isn't offered, and another option gets picked instead (the swap). When a chosen food is used in its frozen or canned form outside its fresh months, the engine notes it on that slot (for example "Use frozen Brussels sprouts: fresh is out of season.") and Home shows the note quietly, next to the food. A meal is available only if every one of its foods is — meals carry no `inSeason` of their own (see below).

**Meal** (`data/meals.json`)
```json
{
  "id": "beef-bean-chili",
  "name": "Beef and bean chili with canned tomatoes",
  "slots": ["lunch"],
  "foods": ["beef-lean", "beans-canned", "tomatoes-canned"],
  "portionsByDayType": { "noRun": "1 palm, 1 cupped hand", "easy": "1 palm, 1-2 cupped hands", "hard": "1-1.5 palms, 2-3 cupped hands" },
  "pairingTip": "Meat plus beans plus tomatoes: heme iron, plant iron, and vitamin C together.",
  "cardId": "iron-pairing"
}
```
A meal can fit more than one slot (for example `["lunch", "dinner"]`), so it only needs one entry. Snacks don't need meal entries for single foods: the engine already picks 1–2 foods itself for a snack slot. A snack meal entry is only for a combination worth naming (for example "yogurt with raisins"). On a snack-first evening, the recovery slot is a full meal, not a snack — a meal that also lists `"snack"` among its own slots (for example a recovery meal sized for the dinner-first evening's recovery snack) is excluded there, even though it also lists `"recovery"`; on a dinner-first evening, where recovery really is a snack, that same meal is eligible.

Meals carry no `inSeason` field — a meal is available only when every one of its foods is (see Seasons, above); the engine never reads a meal's own season data, because it has none.

Meals don't store their own tags. The app computes a meal's tags from its foods' tags when it loads, with one exception: a meal counts as `gut-gentle` only if none of its foods is `high-fiber`, `high-fat`, or `spicy` (rice with beans is not gentle, even though rice is; yogurt with a mandarin is). A rule that asks for `carb` is also satisfied by a `fast-carb` food (banana, pretzels, raisins) — `fast-carb` counts as `carb`.

A slot can add one drink: to satisfy a `fluid` or `salty` request, the engine may add one food tagged `fluid` (water, electrolyte water, juice, milk) to whichever meal it already picked for that slot, instead of needing a meal that itself contains a drink. The drink is tried as part of the search itself, not bolted on afterward: for each candidate in turn, the engine tries it alone, then with water, then with water-electrolyte, and only when `fluid` or `salty` is actually requested — so a candidate that's missing only a drink is never passed over (and nothing else dropped) just because it doesn't carry `fluid`/`salty` by itself.

**Pairing tips.** Home shows "Tip: " plus the meal's own `pairingTip` under its "why" (quieter text than the food and portion) — single foods have no tip of their own. The slot holding the day's iron meal (R1) also shows a fixed tip about coffee and tea timing; both are tips, never warnings.

**Rule** (`data/rules.json`)
```json
{
  "id": "R2",
  "group": "training",
  "when": { "any": [{ "run": ["easy", "hard", "long"] }, { "strength": "heavy" }] },
  "prioritize": [{ "tag": "iron-strong", "placement": "before-training-or-6h-after" }],
  "avoid": [{ "tag": "iron-strong", "window": "0-6h-after-training" }],
  "why": "The body absorbs less iron for a few hours after training.",
  "sources": ["..."], "evidence": "moderate", "studiedInWomen": "mixed", "lastChecked": "2026-12-01"
}
```
`group` is one of `safety`, `slot`, `body`, `training`, `daily`. A rule with both a timing part and a food part (dinner first) is stored as two entries, one `slot` and one `training`. Within a group, the order of rules in the file is their priority (first wins). A rule may add `"showWhenSkipped": false` so a dropped prioritize request from it never appears in "Skipped today" (used by R19, so a day with no natural protein slot left doesn't nag about it).

**What counts as training.** For R2 (iron timing) and the slot layout, a training session is a run or a heavy strength session. Light strength and stretching don't count. R4 and R17 use a narrower condition — a hard run, or a long run over 60 minutes — and heavy strength never satisfies it; see "How a day's plan is built" for why that's checked against `runLength` rather than a raw minutes figure.

**The iron meal.** The 1-hour spacing for `iron-blocker` foods applies only around the specific meal chosen to satisfy R1 (the day's `iron-strong` meal), not around every food that happens to contain some iron. R16's own fermented-dairy avoid (the same 1-hour spacing, but just for fermented dairy) never needs its own check: every fermented dairy food in `foods.json` already carries `iron-blocker` too, so R1's avoid already keeps it out of that window.

**Day record** (IndexedDB, never a file)
```json
{
  "date": "2026-12-01",
  "checkin": { "workDay": true, "run": "easy", "runLength": "30-60", "strength": "heavy", "start": "18:30", "eveningOrder": "snack-first", "feelings": ["low-energy"], "jointPain": 1, "period": false, "savedAt": "07:15" },
  "plan": {
    "slots": [{ "slot": "lunch", "time": "12:00", "mealId": "beef-bean-chili", "whyRuleId": "R1" }],
    "skipped": [{ "ruleId": "R16", "tag": "fermented", "reason": "avoided by R10" }]
  },
  "mealCheck": [{ "slot": "lunch", "status": "ate", "actual": null }],
  "body": { "training": "ok", "energy": "steady", "stomach": "calm", "hunger": "satisfied", "note": "" }
}
```
`runLength` is one of `under-30`, `30-60`, `60-75`, `over-75`, or `null` when `run` is `none`. `savedAt` is the local time (24-hour, `"HH:MM"`) the check-in was last saved — shown to the user as 12-hour time (for example "6:42 PM"). Saving a check-in again the same day replaces only the `checkin` part of that date's record, never `plan`, `mealCheck`, or `body`.

## How a day's plan is built

Build this as **one function**, `buildPlan(date, checkin, fromTime, earlierPlan, data)`, in `engine.js` (pure logic — no screen or IndexedDB code, so it also runs in Node for `tests/timeline-check.js`, `tests/plan-check.js`, and `tests.html`). The morning plan, the mid-day re-check, and Tomorrow all call it with different inputs. `data` carries `foods`, `meals`, `rules`, `dislikedFoods`, `region`, `tomorrowEffectiveDay` (the run/strength/start/workDay the user's weekly template and this week's — or, on a Sunday, next week's — overrides say tomorrow will be, used only by R12; never an actual saved check-in), and `recentPlans` (the saved plans of up to the 6 days before `date`, each `{ date, plan }`, used only for rotation — D15; a missing day, or a plan with no food, is just left out). `app.js` loads `data` from IndexedDB and the `data/*.json` files; the Node tests load it straight from the files. Without `data`, `buildPlan` only builds the timeline (slots and times, no food) — this is how `tests/timeline-check.js` still calls it. The function always re-evaluates every rule against the given check-in; a re-check only ever changes the rest of today — slots at or before `fromTime` stay exactly as in `earlierPlan`, and still count toward rules (an iron meal already eaten still counts toward R13, for example). If `checkin.planChange === "cancelled"`, every rule and the day type treat `run` and `strength` as `"none"` — the dinner-first rules (R18a, R18b) only ever apply when a session is actually planned.

The formulas below (S − 2h30, S − 45m, E + 30m, and so on) are exact targets to compute, not ranges — `buildPlan` always produces one specific time. `tests/answer-key.md`'s bracketed ranges are test tolerances for checking that result, not something to compute. The plan carries the session's own start/end as `session: {start, end}`, separate from `trainingWindow: {start, end}` (the first training slot through the recovery slot) — the two can differ, and the skip rule below always uses `trainingWindow`, never `session`.

1. **Safety checks** run first (from saved history). If one fires, show a "see a doctor" or "talk to your physio" note **above** the plan. The plan still shows underneath.
2. **Training slots first, everyday meals around them.** Training meals are like booked appointments: they go in the diary first, and everyday meals fill whatever gaps are left.
   - **Session length.** A session's end time is its start time plus its length. Length comes from the check-in's `runLength`, using the top of the checked-in range: `under-30` → 30 min, `30-60` → 60, `60-75` → 75, `over-75` → 90. Heavy strength alone is 60 min; a run plus heavy strength adds 30 min to the run's length. (This is also why R4 and R17's "hard run, or a long run over 60 minutes" condition checks `runLength` directly — `60-75` or `over-75` — rather than a raw minutes figure: comparing minutes would wrongly count a `30-60` run, whose length rounds up to 60, as being over 60.)
   - **Training slots** exist only on a day with a run or heavy strength:
     - Snack-first evenings: pre-training snack 2–3 h before the start; an optional top-up 30–60 min before (only when it exists — see below); a recovery meal 0–1 h after the end.
     - Dinner-first evenings: dinner becomes the pre-training meal, at least 2 h before a hard run or 1.5 h before an easy one; the same top-up rule; a recovery snack 0–1 h after the end.
     - Training slots are never placed before 5:30am.
   - **The top-up** exists only when R4 (a hard run, or a long run over 60 minutes) or R8 (light-headed, with a session still planned) asks for one. R8 asks for its own quick carb (`fast-carb`) there only when R4 isn't active that day; when both are active, R4 wins the top-up's "why" — unless this same slot is also R8's "next slot after the check-in was saved" target (see R8 below), in which case R8's carb/fluid/salty requests apply there too and R8 wins the "why" outright. The top-up only ever holds a single food, never a meal; when R10 (stomach unsettled) is active, that food must carry the `gut-gentle` tag itself, not merely lack `high-fiber`/`high-fat`/`spicy` — dried fruit, for example, passes the lack-of-those-tags test but isn't tagged `gut-gentle`, so it's still kept out of the top-up specifically.
   - **Everyday meals** sit at anchor times that depend on whether today is an office day (`workDay`, labelled "Office day" in the app, also controls the work-day pack list): breakfast 5:45am on an office day, 8:00am otherwise; the mid-morning snack 10:00am, lunch 12:00pm, the afternoon snack 3:30pm, and dinner 6:30pm every day.
   - **Skipping and taking over.** An everyday meal is skipped if it falls inside the training window (the first training slot through the recovery slot, inclusive) or within 90 minutes of any training slot — 90 minutes exactly still counts as "within." When breakfast or lunch is skipped, the training slot nearest to its anchor time takes it over (a tie goes to the earlier training slot) — that slot may also use the taken-over meal's own foods and meals and rules (for example R7's and R19's breakfast requests transfer to the slot that took breakfast over), but its own avoid rules still apply on top. R7's own portion request (see below) counts as satisfied at breakfast even when a training slot took it over. Only the pre-training snack, the dinner-first dinner, and the recovery slot can take over a meal this way; **the top-up never does** — it's a quick carb, not a meal, even when it happens to be the nearest training slot. A skipped snack is just dropped, with no take-over. Dinner is always replaced by the dinner-first meal or the recovery meal, both of which already allow dinner meals.
   - **Extra snack** (from R4 or R9): at most one extra snack a day, even when both rules ask for one, placed midway between lunch (or whatever took it over) and the next slot. If that midpoint falls inside the training window, it moves instead to the midpoint between the recovery slot and whatever follows it (or 2 hours after recovery, if nothing follows), rounded to the nearest 15 minutes. R4 only asks for this on a day with a session; **R9 (low-energy or slept-badly) asks for it on any day**, session or not.
   - **The R5 add-on** (gelatin, before heavy strength) is not a slot: it sits 45–75 min before the session, has no "why" of its own (R5's own text is shown beside it instead), is never counted in a slot list, and never creates a top-up — but avoid rules still apply to it. Home shows it in time order among the day's meals, not always tacked on after the last one.
   - **Cancelled or moved training.** A cancelled session removes every training slot and the R5 add-on; the everyday meals return to their normal anchor times, including a normal dinner (never just "drop the top-up and keep a pre-training snack"). A moved session shifts all its training slots to the new time.
3. **Collect active rules.** Each active `body`, `training`, and `daily` rule adds "prioritize" and "avoid" tags to particular slots, remembering which rule and group each came from. R8's `next-slot-tags` request lands on the first slot strictly after the check-in's `savedAt` (or the re-check's `fromTime`); if no slot is left after that time, record it as skipped with reason "no meals left today" instead of crashing or attaching it to an earlier slot.
4. **Day-level requests go to one slot each, not a fixed slot.** R1 (the iron meal: `iron-strong` + `vitamin-c`), R11/R13 (a second `iron-strong` slot), and R16 (one `fermented` slot) are each placed in whichever eligible slot they reach first in a preference order, not at a hardcoded anchor:
   - **R1's order:** lunch → the training slot that took lunch over (if any) → dinner → mid-morning snack → afternoon snack.
   - **R11/R13's order** (the second iron slot): the same order as R1, skipping whichever slot R1 already used.
   - **R16's order:** on a re-check, a fermented food already locked into any frozen slot — wherever it sits, not just R16's usual preference order — satisfies R16 outright; it's never re-opened, and no later slot gets a fermented pick on top of it. Otherwise, go through whichever of the mid-morning, extra, and afternoon snacks exist, earliest time first, then the pre-training snack as a last resort — but never a slot that already holds `iron-strong` food (the R1 slot or the R11/R13 second slot): R16's own avoid already keeps calcium-rich dairy away from the iron meal, so stacking the fermented pick on the same slot would undo that. Go through that order **twice**: first accepting only a slot where an option carries both `fermented` and `protein` together, and only if none does, accepting `fermented` alone. Once R16's slot is chosen, every other slot in the day excludes `fermented` food, so the same dairy item can't also turn up at, say, the recovery slot just because it happens to fit there too.
   - "An option fits" a day-level request means: it carries the requested tag(s), breaks no avoid rule active there, and still satisfies every body/training request already placed in that slot. If no slot fits, record the request as skipped instead of forcing a fallback — this includes R1 itself: if the iron meal fits nowhere at all, that's always recorded as skipped (`R1`, `iron-strong`, "no fitting option before training"), never silently dropped.
   - R11 and R13 don't stack (at most two slots a day are ever asked for `iron-strong`), but when R13 is active it is also satisfied at the R1 slot itself, not only at the second slot — R11, by contrast, is never satisfied at the R1 slot, only at the second one.
   - On a re-check, whether an option "fits" a frozen slot (one at or before `fromTime`) is judged by the food actually saved there, not by searching for some other candidate that might also have fit — a re-check must never second-guess a meal that's already locked in.
   - **D16, counting iron on a re-check.** A re-check first counts `iron-strong` already locked into frozen slots, wherever it sits — not just the slot types R1/R11/R13 normally prefer. It never re-opens those; it only decides how many *more* iron-strong slots (if any) the rest of today still gets: none more if the frozen slots already hold two, at most one more if they hold one. A frozen slot counts as the R1 iron meal only if it carries both `iron-strong` and `vitamin-c` — if no frozen slot does, R1 is still open and the next new iron-strong slot chosen fills it. On a re-check, a frozen slot already marked as the iron meal stays the iron meal.
   - **The iron-strong cap.** Only once the day actually has two iron-strong slots (frozen, newly chosen, or both together) does every other slot exclude `iron-strong` — the same way R16 excludes `fermented` everywhere but its own slot. On an ordinary day with just one iron-strong slot (or none), extra iron-strong food elsewhere is welcome; the cap exists only to stop rotation from adding an unwanted third slot once R11 or R13 has asked for a second.
5. **Fill each slot** with the best-fitting meal, single food, or pair of foods for that slot — in season (or available in a frozen/canned form; see Seasons, above), passing the pairing check, skipping disliked foods. Within whichever tier has a fit, rotation (D15) picks the winner by five tie-breakers, moving on only when the earlier one ties: not already used in an earlier slot today; not the same item in the same slot yesterday (snacks matched by kind — morning/extra/afternoon); doesn't reuse a protein food already used today; planned fewest times in the last 6 days; then file order, so the result is always exactly repeatable (no randomness). Meals are tried first; single foods, then pairs of foods, are tried only when no meal fits at all — each of those three tiers is itself ranked the same way before the fallback in (d) below ever comes into play. Apply the rule priority:
   - **a. Try for everything first.** Look for a candidate with every prioritized tag and no avoided tag. If one exists, use it; no rule loses.
   - **b. Avoid always wins.** A tag that is avoided in a slot is never added there, even if another rule prioritizes it. Remove those prioritize requests and record them as skipped.
   - **c. Drop by group.** If nothing fits, drop prioritize requests one at a time, lowest group first: `daily`, then `training`, then `body`. Within a group, drop the rule listed last in `rules.json` first. Retry after each drop. Never drop an avoid.
   - **d. Fallback.** If nothing fits even with every prioritize request dropped, use water plus a `gut-gentle` carb that breaks no avoid rule, and show "No perfect match: worth adding a food." List these cases in `tests.html` so the user can add foods.
6. **Pairing check:** R1's own avoid keeps any `iron-blocker` food out of every slot timed within 1 hour before or after the slot holding the day's iron meal (not just any food that happens to contain some iron) — show a tip about this pairing, never a warning.
7. **Portions** come from the day type: hand sizes plus a household amount. Always phrase them as "at least," except the R5 add-on, which is a fixed amount with no "at least." Breakfast always uses the "easy" day's portion text, even on a hard day — including when a training slot took breakfast over, which instead uses the day's actual portion text. Each slot has one portion line; an added drink is appended at the end (for example "...plus 1 glass of water"), and the one drink a slot can add is always water or water-with-electrolyte, water tried first.
8. **The "why" line.** Every slot shows exactly one plain-English "why." To pick it: (a) a rule whose **prioritize** request that slot actually satisfies always wins over a rule whose **avoid** is merely active there; (b) within that, rank by group — safety, then body, then training, then daily — and within a group, the rule listed first in `rules.json` wins; (c) a rule that applies "all day" (currently R10) only ever supplies the why for the first slot of the plan; (d) R2 (iron timing) counts as satisfied by the slot holding the day's R1 iron meal when that slot is before the session start, or at (or after) 6 hours past the session end — R2's own avoid keeps `iron-strong` out of every slot timed strictly after the session end and strictly before that 6-hour mark, so a slot at exactly 6 hours is free to hold the iron meal; (e) R7's own request (a plain "why," no tag) only ever applies at breakfast itself, never at a slot that merely took breakfast over; (f) at the top-up, when both R4 and R8 are active, R4 wins the "why" unless the same slot is also R8's own next-slot target, in which case R8 wins outright. A slot that only got a fallback food shows the fallback note instead. Never leave a slot without a "why."
9. **Save and explain.** Store each slot's meal, its `whyRuleId`, and every skipped request (each with `ruleId`, `tag`, and `reason`) in the day record. A reason is always short and plain, never a rule's own "why" text — a request dropped by the ordinary group-priority rules in step 5 gets the fixed reason "nothing fits every rule today"; R1/R11/R13/R16/R8's own placement failures keep their own specific plain reasons ("no fitting option before training," "avoided by R10," "no snack fits today," "no meals left today"). Today shows one short "Skipped today" line naming the food, with a plain-words label for every tag, and the reason, for example "Skipped today: fermented food (stomach unsettled)" or "Skipped today: extra food, fluid and salt (no meals left today)" — except a dropped request from a rule marked `showWhenSkipped: false`, which never appears there, and each rule appears at most once on that line even if its request was dropped at more than one slot. Home shows the saved plan every time the app opens, not only right after a check-in is saved — if today already has a check-in but no plan yet, build one and save it before showing Home.

An analogy for the priority: the rules are referees. Safety speaks first. A "no" from any referee beats a "please add" from another. When two want different things added and only one fits, the senior group wins. But first, look for an option that keeps every referee happy.

`data/rules.json` is the source of truth for the specific rules: 3 safety checks (S1–S3) and 19 rules (R1–R19, with R18 stored as R18a and R18b). They are written on Day 2 from the tables the user provides, with later additions and fixes layered on afterward.

## Screens

Today (home: safety note, meals, "Skipped today" line) · Check-in (morning and mid-day) · Week (move, skip, or add sessions; "just this week or change my template?") · Tomorrow (plan and work pack list) · Evening note (body check + meal check) · Learn (cards; weekly "worth noticing" patterns) · Settings (weekly template, default training time, region, disliked foods, export/import, app version).

`data/week.json` only seeds the weekly template into IndexedDB the first time the app runs. After that, the template lives in IndexedDB and is edited in the app (Week screen, or viewed read-only in Settings as "My usual week") — the file itself is never read again.

The work-day pack list on Tomorrow only appears when tomorrow is an office day (`workDay`); a long run the night before a day off or work-from-home day gets no pack list.

Supplements are **not** part of version 1. Do not build supplement settings, scheduling, buy lists, or reminders.

## Check-in inputs (all taps)

| Input | Options | When |
| --- | --- | --- |
| Office day | Yes / No | Morning (prefilled), night before |
| Run today | None, Easy, Hard, Long (+ rough length) | Morning (prefilled), night before |
| Strength today | Heavy strength, Light strength, Stretch | Morning (prefilled), night before |
| Training start time | Time picker, default 6:30pm | Morning (prefilled) |
| Evening order | Snack first, or Dinner first | Morning, mid-day |
| How I feel | Any of: Light-headed, Low energy, Sore muscles, Slept badly, Stomach unsettled, Feeling good | Morning, mid-day |
| Joint pain | 0 to 5 | Morning |
| Period today | Yes / No | Morning |
| Plan changed | Training moved (new time), Training cancelled | Mid-day |
| Meal check | Per slot: Ate it, Swapped (pick what), Skipped | After meals or in the evening |
| Body check | Training: Rough / OK / Strong. Energy: low / steady / high. Stomach: calm / unsettled / urgent. Hunger: often hungry / satisfied / too full. Optional note | Evening |

Long runs under about 60 minutes use easy-day portions plus a top-up. Hard runs and long runs over 60 minutes use hard-day portions. Fueling during the run starts above about 75 minutes.

## Two-week build plan

1. **Day 1 — Setup and version number.** Public GitHub repository, GitHub Pages turned on, a blank page installable to the home screen with relative paths, the CSP tag, `.gitignore`, `manifest.json`, and `service-worker.js` with `APP_VERSION` and the update-and-reload behavior. Show the version in small text on the page. Done when the home-screen icon opens the page full-screen showing v0.1.0, and after bumping to v0.1.1 and pushing, reopening the app shows v0.1.1.
2. **Day 2 — Data.** `foods.json`, `rules.json` (with groups), `meals.json`, `week.json` from the user's prepared tables, rewritten neutrally. Add the research skill. Done when every entry has a portion and at least one source.
3. **Days 3–4 — Settings and Week.** Template, Week screen, region, default training time, disliked foods, export/import buttons (wired up fully on Day 12), app version. Done when settings survive closing the app.
4. **Days 5–6 — Morning check-in.** Tap-only, prefilled from the template. Done when a check-in takes under 30 seconds and is saved.
5. **Day 7 — Plan engine 1: the timeline.** `buildPlan(date, checkin, fromTime)` returns slots and times only (steps 1–2 above). Done when the test days, a cancelled session, and a 10am day-off run show the right slots at the right times.
6. **Day 8 — Plan engine 2: filling slots and the "why".** Steps 3, 4, 5, 7, 8, and 9: rules as tags, the day-level placement order for R1/R11/R13/R16, the rule priority, portions, the one-line "why" on every slot, and the skipped list. Done when every test day, including the conflict days, produces a sensible plan with the expected winner, and every slot on Today shows a "why".
7. **Day 9 — Plan engine 3: polish and proof.** Season swaps, the pairing check (step 6), rotation, and `tests.html` running every test day with pass/fail, including a check that no slot is missing a "why". Done when every test passes and a fake week of check-ins shows varied plans.
8. **Day 10 — Mid-day re-check and Tomorrow.** Both call `buildPlan` with different inputs. The re-check changes only the rest of today; Tomorrow shows the plan and a work-day pack list. Done when tapping "Light-headed" at 2pm makes the desk snack and top-up required without changing earlier meals, and the pack list shows tomorrow's breakfast, desk snack, and lunch.
9. **Day 11 — Evening note.** Body check, meal check, safety checks S1–S3. Done when fake history with 5 light-headed days shows the doctor note above the plan.
10. **Day 12 — Backup, offline, then learn-more cards, in that order.** Build and test export and import first, then confirm the app works in airplane mode, and only then add tap-to-open cards from `data/cards.json`. If the session runs long, stop after offline works and tell the user; cards move to Day 13. Done when export → delete → import restores everything, the app opens offline, and tapping a meal opens its card.
11. **Days 13–14 — Live with it.** Finish the cards first if they slipped. Then fix the user's top three annoyances. No new features. Set `APP_VERSION` to `1.0.0`.

Version 1 is full. New ideas go to version 1.5 (lessons library, experiments, weekly patterns) or version 2.

## Test days

See [`tests/answer-key.md`](tests/answer-key.md) for the full set of test days (T1–T9, plus a T5b fallback variant) and the properties (G1–G12) every plan must satisfy. It replaces the short test-day list that used to live here, now that the engine's exact behavior is decided in more detail than a one-line description can carry.

## Safety behavior in the app

- Safety checks: light-headed on 5 of the last 7 days → doctor note; joint pain 4–5 → physio note; no period logged for 90 days → doctor note. Notes appear above the plan; the plan stays visible.
- Never suggest supplements. Supplements are not part of version 1.
- Patterns need at least 5 days with and 5 days without a factor, list other factors that differed, and are worded as "worth noticing," never as proof.
