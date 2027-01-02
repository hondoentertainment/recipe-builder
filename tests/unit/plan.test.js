const test = require("node:test");
const assert = require("node:assert/strict");
const { minutesIn, readSteps, planMeal, readyEarly } = require("../../recipes/plan.js");
const { recipes } = require("../../recipes/data/catalog.json");

const dish = (id, ...steps) => ({
  id,
  title: id,
  steps: steps.map(([minutes, handsOn, oven = null], index) => ({ text: `${id} ${index}`, minutes, handsOn, oven, index })),
});
const noClash = (plan) => {
  for (const a of plan) {
    for (const b of plan) {
      if (a === b) continue;
      if (a.oven && b.oven && a.oven !== b.oven) {
        assert.ok(a.end + 15 <= b.start || b.end + 15 <= a.start, `${a.text} leaves no time to change the oven for ${b.text}`);
      }
      if (a.start >= b.end || b.start >= a.end) continue;
      assert.ok(!(a.handsOn && b.handsOn), `${a.text} and ${b.text} both need the cook`);
    }
  }
};

test("reads times as written on cards", () => {
  const cases = { "25 minutes": 25, "12 to 15 minutes": 15, "1 1/2 hours": 90, "1 hour 10 minutes": 70, "About 20 minutes": 20, soon: 0 };
  for (const [text, min] of Object.entries(cases)) assert.equal(minutesIn(text), min, text);
  assert.equal(minutesIn(null), 0);
});

test("knows what needs the cook, the oven or only time", () => {
  const steps = readSteps({
    ingredients: ["a", "b"],
    cook_time: "40 minutes",
    instructions: ["Preheat oven to 325°F.", "Mix well.", "Refrigerate the dough at least 2 hours.", "Bake until golden."],
  });
  assert.deepEqual(
    steps.map((s) => [s.minutes, s.handsOn, s.oven, s.guess]),
    [
      [5, true, null, true],
      [5, true, null, true],
      [120, false, null, false],
      [40, false, 325, false],
    ]
  );
  assert.equal(readSteps({ instructions: ["Mix."] }, { 1: 12 })[1].minutes, 12);
  assert.equal(readSteps({ ingredients: [] }).length, 2);
});

test("finishes dishes together, with one cook and one oven", () => {
  const plan = planMeal([dish("roast", [10, true], [60, false, 350]), dish("salad", [15, true])]);
  noClash(plan);
  const at = (text) => plan.find((p) => p.text === text);
  assert.deepEqual([at("roast 1").end, at("salad 0").end], [0, 0]);
  assert.equal(at("roast 0").end, -60);
  assert.equal(at("Turn the oven to 350°F").start, -75);
  assert.deepEqual(readyEarly(plan), []);
});

test("bakes at two temperatures one after the other and says what is early", () => {
  const plan = planMeal([dish("stew", [300, false, 250]), dish("muffins", [20, false, 425])]);
  noClash(plan);
  assert.equal(readyEarly(plan).length, 1);
  assert.equal(plan.filter((p) => p.dishId === "oven").length, 2);
});

test("plans every pair of recipes in the catalog in order", () => {
  for (const a of recipes) {
    for (const b of recipes) {
      if (a.id >= b.id) continue;
      const plan = planMeal([a, b].map((r) => ({ id: r.id, title: r.title, steps: readSteps(r) })));
      noClash(plan);
      for (const r of [a, b]) {
        const own = plan.filter((p) => p.dishId === r.id);
        assert.deepEqual(own.map((p) => p.index), own.map((_, i) => i), `${r.id} steps are in order`);
        assert.ok(own.at(-1).end <= 0);
      }
    }
  }
});
