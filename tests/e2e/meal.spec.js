const { test, expect } = require("@playwright/test");

test.beforeEach(({ page }) => {
  page.on("pageerror", (err) => {
    throw err;
  });
});

test("plans two dishes back from serving time", async ({ page }) => {
  await page.goto("/recipes/#/recipe/oven-beef-stew");
  await page.getByRole("button", { name: "Add to a meal" }).click();
  await page.goto("/recipes/#/meal");
  await page.getByLabel("Add a dish").selectOption({ label: "Pistachio Salad" });
  await page.getByLabel("Serve at").fill("18:00");
  const steps = page.locator(".timeline > li");
  await expect(steps.filter({ hasText: "Bake at 250°F for 5 hours" }).locator("time")).toHaveText("1:00 PM");
  await expect(steps.filter({ hasText: "Turn the oven to 250°F" }).locator("time")).toHaveText("12:45 PM");
  await expect(steps.filter({ hasText: "Top with cherries" }).locator("time")).toHaveText("5:55 PM");

  await page.getByLabel(/Minutes for Top with cherries/).fill("20");
  await page.getByLabel(/Minutes for Top with cherries/).blur();
  await expect(steps.filter({ hasText: "Top with cherries" }).locator("time")).toHaveText("5:40 PM");
  await steps.filter({ hasText: "Mix together" }).getByRole("checkbox").check();
  await page.reload();
  await expect(steps.filter({ hasText: "Mix together" }).getByRole("checkbox")).toBeChecked();
  await expect(steps.filter({ hasText: "Top with cherries" }).locator("time")).toHaveText("5:40 PM");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);

  await page.getByRole("button", { name: "Shopping list for this meal" }).click();
  await expect(page.locator("#shopping-view h3")).toHaveCount(2);
});

test("a timer counts down and says when it is done", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-24T12:00:00") });
  await page.addInitScript(() => localStorage.setItem("recipeMeal", JSON.stringify({ ids: ["graham-muffins"] })));
  await page.goto("/recipes/#/meal");
  await page.getByRole("button", { name: "Start 20 min timer" }).click();
  await page.clock.runFor(61_000);
  await expect(page.getByRole("button", { name: "18:59 left" })).toBeVisible();
  await page.clock.runFor(19 * 60_000);
  await expect(page.getByText("Graham Muffins: time's up.")).toBeVisible();
});

test("a relative adds a memory and sends it back", async ({ browser }) => {
  const person = async () => {
    const context = await browser.newContext();
    await context.addInitScript(() => {
      navigator.share = undefined;
      navigator.clipboard.writeText = async (text) => (window.copied = text);
    });
    return context.newPage();
  };
  const remember = async (page, note, by) => {
    await page.getByLabel("Memory or cooking note").fill(note);
    await page.getByLabel("From", { exact: true }).fill(by);
    await page.getByRole("button", { name: "Add memory" }).click();
    await expect(page.locator(".memories")).toContainText(note);
  };
  const link = async (page) => {
    await page.getByRole("button", { name: "Send to family" }).click();
    await expect(page.getByText("Link copied")).toBeVisible();
    return page.evaluate(() => window.copied);
  };

  const ann = await person();
  await ann.goto("/recipes/");
  await ann.getByRole("button", { name: "New recipe" }).click();
  await ann.getByLabel("Title").fill("Sunday rolls");
  await ann.getByRole("button", { name: "Save changes" }).click();
  await remember(ann, "Made every Sunday", "Ann");

  const ben = await person();
  await ben.goto(await link(ann));
  await expect(ben.locator("#detail h2")).toHaveText("Sunday rolls");
  await expect(ben.locator(".memories li")).toHaveCount(1);
  await remember(ben, "She used honey, not sugar", "Ben");

  await ann.goto(await link(ben));
  await expect(ann.locator(".memories li")).toHaveCount(2);
  await ann.goto("/recipes/#/from/broken");
  await expect(ann.getByText("That link is damaged")).toBeVisible();
  await ann.reload();
  await expect(ann.locator(".card").filter({ hasText: "Sunday rolls" })).toHaveCount(1);
});
