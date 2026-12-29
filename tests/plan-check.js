// Node script: runs T1-T12, T5b, T7's 14:00 re-check, the Dec 12 11:30
// boundary case, the Day 9 rotation/season/fortnight checks, and a 400-case
// sweep through buildPlan, checking each plan against tests/answer-key.md
// (typed in by hand, never computed from the engine). Fake data only.
//
// The actual test-day definitions and checking logic live in
// tests/plan-cases.js, shared with tests.html.
var fs = require("fs");
var path = require("path");
var FuelEngine = require("../engine.js");
var PlanCases = require("./plan-cases.js");

var DATA_DIR = path.join(__dirname, "..", "data");
var foods = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "foods.json")));
var meals = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "meals.json")));
var rules = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "rules.json")));
var week = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "week.json")));

var result = PlanCases.runPlanChecks(foods, meals, rules, FuelEngine, week);

if (!result.ok) process.exitCode = 1;
