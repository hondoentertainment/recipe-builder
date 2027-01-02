const test = require("node:test");
const assert = require("node:assert/strict");
const lib = require("../../recipes/lib.js");

test("scales the leading amount only", () => {
  const cases = [
    ["2 cups sugar", 2, "4 cups sugar"],
    ["1 1/2 cups dates", 2, "3 cups dates"],
    ["3/4 cup sugar", 0.5, "3/8 cup sugar"],
    ["1/4 cup lemon juice", 3, "3/4 cup lemon juice"],
    ["1/3 cup flour", 2, "2/3 cup flour"],
    ["1½ cups milk", 2, "3 cups milk"],
    ["1 (9 oz) can pineapple", 2, "2 (9 oz) can pineapple"],
    ["1/2 small head cabbage, in 1-inch chunks", 2, "1 small head cabbage, in 1-inch chunks"],
    ["4 to 6 potatoes", 2, "8 to 12 potatoes"],
    ["Sauce: 1/2 cup butter", 3, "Sauce: 1 1/2 cup butter"],
    ["0.5 kg beef", 3, "1 1/2 kg beef"],
    ["Pinch of salt", 2, "Pinch of salt"],
    ["2 cups flour", 1, "2 cups flour"],
  ];
  for (const [line, factor, want] of cases) assert.equal(lib.scaleIngredient(line, factor), want, line);
});

test("formats amounts as kitchen fractions", () => {
  assert.equal(lib.formatAmount(2), "2");
  assert.equal(lib.formatAmount(2.5), "2 1/2");
  assert.equal(lib.formatAmount(0.999), "1");
  assert.equal(lib.formatAmount(1 / 3 + 1 / 3), "2/3");
  assert.equal(lib.formatAmount(0.2), "0.2");
});

test("escapes text for HTML and attributes", () => {
  assert.equal(lib.escapeHtml(`<img src="x" onerror='y'>&`), "&lt;img src=&quot;x&quot; onerror=&#39;y&#39;&gt;&amp;");
  assert.equal(lib.escapeHtml(null), "");
});

test("never reuses an id", () => {
  assert.equal(lib.uniqueId("Pancakes!", []), "pancakes");
  assert.equal(lib.uniqueId("Pancakes", ["pancakes", "pancakes-2"]), "pancakes-3");
  assert.equal(lib.uniqueId("", []), "recipe");
});

test("merges sources: newest wins, then edits apply", () => {
  const merged = lib.mergeRecipes(
    [{ id: "a", title: "Catalog A" }, { id: "b", title: "B" }],
    [],
    [{ id: "a", title: "Saved A" }],
    { b: { title: "Edited B" } }
  );
  assert.deepEqual(merged.map((r) => r.title), ["Saved A", "Edited B"]);
});

test("shopping list groups by recipe and drops ticked items", () => {
  const text = lib.shoppingListText([
    { text: "1 egg", recipe: "Cake", done: false },
    { text: "Milk", recipe: "Cake", done: true },
    { text: "Dates", recipe: "Cookies", done: false },
  ]);
  assert.equal(text, "Cake\n- 1 egg\n\nCookies\n- Dates");
});

test("import skips known recipes and refuses unsafe content", () => {
  const recipes = lib.parseImport(
    JSON.stringify({
      recipes: [
        { id: "a", title: "Already here" },
        { id: "new\"><script>", title: "New", ingredients: ["1 egg", { bad: 1 }], image: "javascript:alert(1)", quality: "x" },
        { title: "" },
      ],
    }),
    ["a"]
  );
  assert.equal(recipes.length, 1);
  assert.equal(recipes[0].id, "new-script");
  assert.equal(recipes[0].image, null);
  assert.deepEqual(recipes[0].ingredients, ["1 egg"]);
  assert.throws(() => lib.parseImport("{}", []));
});

test("a family link carries the recipe and its memories, and merges once", () => {
  const recipe = { id: "pie", title: "Omi’s pie", ingredients: ["2 cups flour"], image: "data:image/png;base64,AAAA", more_images: ["/a.jpg"] };
  const mine = [{ id: "1", note: "Every Christmas 🎄", by: "Jo", date: "1974-12-25" }];
  const code = lib.encodeShare(recipe, mine);
  assert.match(code, /^[\w-]+$/);
  const back = lib.decodeShare(code);
  assert.deepEqual([back.recipe.title, back.recipe.image, back.recipe.more_images], ["Omi’s pie", null, ["/a.jpg"]]);
  assert.deepEqual(back.memories, mine);
  const theirs = [...back.memories, { id: "2", note: "Less sugar", date: "2026-01-01" }];
  const merged = lib.mergeMemories(mine, theirs);
  assert.deepEqual(merged.map((m) => m.id), ["2", "1"]);
  assert.equal(lib.mergeMemories(merged, theirs).length, 2);
  assert.throws(() => lib.decodeShare(code.slice(0, 40)));
  assert.deepEqual(lib.cleanMemories([null, { note: " " }, { note: 5, date: "x" }]).map((m) => [m.note, m.date]), [["5", ""]]);
});
