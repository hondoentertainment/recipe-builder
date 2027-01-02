/**
 * Works out when to start each step so several recipes are ready together.
 * One cook, one oven. Pure functions, shared by the browser and the tests.
 */
(function (root, factory) {
  const lib = factory();
  if (typeof module === "object" && module.exports) module.exports = lib;
  else root.PlanLib = lib;
})(typeof self !== "undefined" ? self : this, function () {
  const NUM = String.raw`\d+\s+\d+\/\d+|\d+\/\d+|\d+(?:\.\d+)?`;
  const TIME = new RegExp(String.raw`(${NUM})(?:\s*(?:-|–|to|or)\s*(${NUM}))?\s*(hours?|hrs?|minutes?|mins?)\b`, "gi");
  const OVEN = /\b(\d{3})\s*°\s*F?/;
  const BAKE = /\b(?:bake|roast|broil|oven)\b/i;
  const WAIT = /\b(?:refrigerate|chill|freeze|cool|let (?:stand|dry|rest|rise)|stand|marinate|soak|rise|set aside)\b/i;
  const SIMMER = /\b(?:simmer|boil|steam|braise|slow cooker)\b/i;
  const WATCH = /\b(?:stir|constantly|beat|turn(?:ing)?|fry)\b/i;

  const value = (text) =>
    text.split(/\s+/).reduce((sum, part) => {
      const [a, b] = part.split("/").map(Number);
      return sum + (b ? a / b : a);
    }, 0);

  /** Longest reading of the times in a text: "12 to 15 minutes" is 15, "1 hour 10 minutes" is 70. */
  function minutesIn(text) {
    let total = 0;
    for (const [, low, high, unit] of String(text || "").matchAll(TIME)) {
      total += value(high || low) * (/^h/i.test(unit) ? 60 : 1);
    }
    return Math.round(total);
  }

  /** Recipe text as steps with a length. `guess` marks a length the recipe doesn't give. */
  function readSteps(recipe, overrides = {}) {
    const written = (recipe.instructions || []).filter(Boolean);
    const prep = minutesIn(recipe.prep_time);
    const count = (recipe.ingredients || []).length;
    const steps = [
      {
        text: "Get the ingredients ready",
        minutes: prep || Math.min(20, Math.max(5, count)),
        guess: !prep,
        handsOn: true,
        oven: null,
      },
    ];
    let usedCook = written.some((s) => minutesIn(s) && (BAKE.test(s) || SIMMER.test(s)));
    for (const text of written) {
      if (/^preheat\b/i.test(text) && !minutesIn(text)) continue;
      const given = minutesIn(text);
      const bakes = BAKE.test(text) && !/remove from the oven/i.test(text);
      const heat = text.match(OVEN);
      let minutes = given;
      if (!minutes && (bakes || SIMMER.test(text)) && !usedCook) {
        minutes = minutesIn(recipe.cook_time);
        usedCook = minutes > 0;
      }
      const waits = WAIT.test(text);
      steps.push({
        text,
        minutes: minutes || (bakes ? 30 : waits ? 15 : 5),
        guess: !minutes,
        handsOn: !(bakes || waits || (SIMMER.test(text) && !WATCH.test(text))),
        oven: bakes ? Number(heat?.[1] || preheat(written) || 350) : null,
      });
    }
    if (!written.length) {
      const cook = minutesIn(recipe.cook_time);
      steps.push({ text: "Make it. The card has no method", minutes: cook || 30, guess: !cook, handsOn: true, oven: null });
    }
    return steps.map((step, index) => {
      const set = Number(overrides[index]);
      return { ...step, index, ...(set > 0 ? { minutes: Math.round(set), guess: false } : {}) };
    });
  }

  /** Minutes to heat the oven, or to change its heat. */
  const HEAT = 15;
  const preheat = (written) => written.find((s) => /^preheat\b/i.test(s))?.match(OVEN)?.[1];
  const overlaps = (a, b) => a.start < b.end && b.start < a.end;

  /**
   * Schedule backwards from serving time (minutes, 0 = serve, negative = before).
   * Hands-on steps never overlap, and the oven holds one temperature at a time.
   */
  function planMeal(dishes) {
    const queues = dishes.map((d) => ({ ...d, steps: [...d.steps], bound: 0 }));
    const placed = [];
    const latest = (step, bound) => {
      let end = bound;
      for (;;) {
        const slot = { start: end - step.minutes, end };
        const before = placed.flatMap((p) => {
          if (step.handsOn && p.handsOn && overlaps(p, slot)) return [p.start];
          // A different heat needs the oven empty and time to get there.
          if (step.oven && p.oven && p.oven !== step.oven && p.start < slot.end + HEAT && slot.start < p.end + HEAT) {
            return [p.start - HEAT];
          }
          return [];
        });
        if (!before.length) return slot;
        end = Math.min(...before);
      }
    };
    while (queues.some((q) => q.steps.length)) {
      const next = queues
        .filter((q) => q.steps.length)
        .map((q) => ({ q, slot: latest(q.steps.at(-1), q.bound) }))
        // The step that can sit closest to serving goes there. Long waits win ties, so they start early.
        .sort((a, b) => b.slot.end - a.slot.end || a.slot.start - b.slot.start)[0];
      const step = next.q.steps.pop();
      placed.push({ ...step, ...next.slot, dish: next.q.title, dishId: next.q.id });
      next.q.bound = next.slot.start;
    }
    for (const temp of ovenRuns(placed)) {
      placed.push({
        text: `Turn the oven to ${temp.oven}°F`,
        minutes: HEAT,
        start: temp.start - HEAT,
        end: temp.start,
        handsOn: false,
        dish: "Oven",
        dishId: "oven",
        index: temp.start,
      });
    }
    return placed.sort((a, b) => a.start - b.start || a.end - b.end);
  }

  /** Stretches of oven use at one temperature, so it is turned on once for each. */
  function ovenRuns(placed) {
    const runs = [];
    for (const p of placed.filter((x) => x.oven).sort((a, b) => a.start - b.start)) {
      const last = runs.at(-1);
      if (last && last.oven === p.oven && p.start - last.end <= 30) last.end = Math.max(last.end, p.end);
      else runs.push({ oven: p.oven, start: p.start, end: p.end });
    }
    return runs;
  }

  /** How long before serving each dish is finished, for dishes that are done early. */
  function readyEarly(plan) {
    const last = new Map();
    for (const p of plan) if (p.dishId !== "oven") last.set(p.dish, Math.max(last.get(p.dish) ?? -Infinity, p.end));
    return [...last].filter(([, end]) => end < 0).map(([dish, end]) => ({ dish, minutes: -end }));
  }

  return { minutesIn, readSteps, planMeal, readyEarly };
});
