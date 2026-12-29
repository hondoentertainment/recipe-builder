const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..", "..");
const { recipes, count } = JSON.parse(fs.readFileSync(path.join(root, "recipes/data/catalog.json"), "utf8"));

test("every recipe is usable and its photos exist", () => {
  assert.equal(count, recipes.length);
  assert.equal(new Set(recipes.map((r) => r.id)).size, recipes.length);
  for (const r of recipes) {
    assert.ok(r.ingredients.length, `${r.id} has no ingredients`);
    for (const src of [r.image, ...r.more_images]) assert.ok(fs.existsSync(path.join(root, src)), src);
  }
});

test("a recipe with no steps says why", () => {
  for (const r of recipes) {
    if (!r.instructions.length || r.incomplete) assert.ok(r.incomplete && r.notes, r.id);
  }
});

test("photos are web sized", () => {
  const dir = path.join(root, "recipes/images");
  for (const f of fs.readdirSync(dir)) assert.ok(fs.statSync(path.join(dir, f)).size < 1_000_000, f);
});
