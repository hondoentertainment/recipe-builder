const { test, expect } = require("@playwright/test");

test.beforeEach(({ page }) => {
  page.on("pageerror", (err) => {
    throw err;
  });
});

const open = (page, name) => page.getByRole("link", { name, exact: true }).click();

test("finds a recipe, scales it and builds a shopping list", async ({ page }) => {
  await page.goto("/recipes/");
  await expect(page.locator(".card")).toHaveCount(19);
  await page.getByLabel("Search").fill("dates");
  await expect(page.locator(".card")).toHaveCount(1);
  await open(page, "Skillet Cookies");
  await page.getByRole("button", { name: "2×" }).click();
  await expect(page.getByText("3 cups chopped dates")).toBeVisible();
  await page.getByRole("button", { name: "Add to shopping list" }).click();
  await page.getByRole("link", { name: "Shopping list (6)" }).click();
  await page.getByLabel("4 eggs").check();
  await page.reload();
  await expect(page.getByLabel("4 eggs")).toBeChecked();
  await page.getByRole("button", { name: "Remove ticked" }).click();
  await expect(page.getByLabel("4 eggs")).toHaveCount(0);
});

test("says when part of a card is missing", async ({ page }) => {
  await page.goto("/recipes/#/recipe/divinity");
  await expect(page.locator("#detail .badge")).toHaveText("Card incomplete");
  await expect(page.getByText("a side that was not photographed")).toBeVisible();
});

test("searching from a recipe goes back to the list", async ({ page, isMobile }) => {
  test.skip(isMobile, "phones show the search box on the list only");
  await page.goto("/recipes/#/recipe/divinity");
  await page.getByLabel("Search").fill("dates");
  await expect(page.locator(".card")).toHaveCount(1);
  await expect(page.locator(".card")).toBeVisible();
});

test("a recipe opens near the top of a phone screen", async ({ page }) => {
  await page.goto("/recipes/#/recipe/melting-moments");
  await expect(page.locator("#page-title")).toHaveText("Melting Moments");
  expect((await page.locator("#page-title").boundingBox()).y).toBeLessThan(200);
});

test("ticks off steps while cooking", async ({ page }) => {
  await page.goto("/recipes/#/recipe/lemon-muffins");
  await page.getByRole("button", { name: "Cook", exact: true }).click();
  await page.getByLabel("Add the egg yolks. Beat until light.").check();
  await page.getByRole("button", { name: "Stop cooking" }).click();
  await expect(page.locator("#detail input[type=checkbox]")).toHaveCount(0);
});

test("adds, edits, keeps and deletes a typed recipe", async ({ page }) => {
  await page.goto("/recipes/");
  await page.getByRole("button", { name: "New recipe" }).click();
  await page.getByLabel("Title").fill("Pistachio Salad");
  await page.getByLabel("Ingredients (one per line)").fill("1 cup <b>nuts</b>");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page).toHaveURL(/pistachio-salad-2$/);
  await expect(page.getByText("1 cup <b>nuts</b>")).toBeVisible();
  await page.getByRole("button", { name: "Edit" }).click();
  await page.getByLabel("Notes").fill("From Mom");
  await page.getByRole("button", { name: "Save changes" }).click();
  await page.reload();
  await expect(page.getByText("From Mom")).toBeVisible();
  await page.getByRole("button", { name: "Delete" }).click();
  await page.getByRole("button", { name: "Tap again to delete" }).click();
  await expect(page.locator(".card")).toHaveCount(19);
});

test("reads a photo and keeps it after a reload", async ({ page }) => {
  let sent;
  await page.route("**/api/extract-recipe", (route) => {
    sent = route.request().postDataJSON();
    return route.fulfill({ json: { title: "Pistachio Salad", ingredients: ["1 can pineapple"], instructions: ["Mix."], is_recipe: true } });
  });
  await page.goto("/picker/");
  await page.getByRole("button", { name: "Try a sample card" }).click();
  await page.getByRole("option").click();
  await page.getByRole("button", { name: "Extract recipes" }).click();
  await page.waitForURL(/\/recipes\//);
  await expect(page.locator(".card")).toHaveCount(20);
  expect(sent.imageBase64.length).toBeLessThan(4 * 1024 * 1024);
  await page.goto("/recipes/#/recipe/pistachio-salad-2");
  await page.reload();
  const photo = page.locator(".detail-hero img");
  await expect(photo).toHaveAttribute("src", /^data:image\/jpeg/);
  expect(await photo.evaluate((img) => img.decode().then(() => img.naturalWidth))).toBeGreaterThan(0);
});

test("explains when photo reading fails", async ({ page }) => {
  await page.route("**/api/extract-recipe", (route) => route.fulfill({ status: 500, json: { error: "Photo reading is not set up on this site" } }));
  await page.goto("/picker/");
  await page.getByRole("button", { name: "Try a sample card" }).click();
  await page.getByRole("option").click();
  await page.getByRole("button", { name: "Extract recipes" }).click();
  await expect(page.locator("#view-subtitle")).toContainText("Photo reading is not set up on this site");
});

test("prints a cookbook of the filtered recipes", async ({ page }) => {
  await page.addInitScript(() => (window.print = () => {}));
  await page.goto("/recipes/");
  await page.getByRole("button", { name: "Complete", exact: true }).click();
  await page.getByRole("button", { name: "Print cookbook" }).click();
  const shown = await page.locator(".card").count();
  await expect(page.locator("#cookbook article")).toHaveCount(shown);
  await page.emulateMedia({ media: "print" });
  await expect(page.locator("#cookbook h1")).toBeVisible();
  await expect(page.locator(".app")).toBeHidden();
});

test("fits a phone without sideways scrolling", async ({ page }) => {
  for (const url of ["/", "/recipes/", "/recipes/#/recipe/melting-moments", "/picker/"]) {
    await page.goto(url);
    await page.waitForLoadState("networkidle");
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), url).toBeLessThanOrEqual(0);
  }
});
