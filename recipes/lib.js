/**
 * Pure helpers for the recipe library. No DOM and no storage, so the browser
 * and the unit tests load the same file.
 */
(function (root, factory) {
  const lib = factory();
  if (typeof module === "object" && module.exports) module.exports = lib;
  else root.RecipeLib = lib;
})(typeof self !== "undefined" ? self : this, function () {
  function escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function slugify(text) {
    return (
      String(text || "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "")
        .slice(0, 60) || "recipe"
    );
  }

  /** An id for `title` that isn't in `taken`. */
  function uniqueId(title, taken) {
    const used = new Set(taken);
    const base = slugify(title);
    let id = base;
    for (let n = 2; used.has(id); n++) id = `${base}-${n}`;
    return id;
  }

  const FRACTIONS = [
    [0, ""],
    [1 / 8, "1/8"],
    [1 / 6, "1/6"],
    [1 / 4, "1/4"],
    [1 / 3, "1/3"],
    [3 / 8, "3/8"],
    [1 / 2, "1/2"],
    [5 / 8, "5/8"],
    [2 / 3, "2/3"],
    [3 / 4, "3/4"],
    [5 / 6, "5/6"],
    [7 / 8, "7/8"],
    [1, ""],
  ];
  const UNICODE = { "¼": "1/4", "½": "1/2", "¾": "3/4", "⅓": "1/3", "⅔": "2/3", "⅛": "1/8" };

  function formatAmount(value) {
    let whole = Math.floor(value + 1e-9);
    const rest = value - whole;
    const [near, text] = FRACTIONS.reduce((a, b) => (Math.abs(b[0] - rest) < Math.abs(a[0] - rest) ? b : a));
    if (Math.abs(near - rest) > 0.02) return String(Math.round(value * 100) / 100);
    if (near === 1) whole += 1;
    return [whole || "", text].filter(Boolean).join(" ") || "0";
  }

  const AMOUNT = String.raw`\d+\s+\d+\/\d+|\d+\/\d+|\d+(?:\.\d+)?`;
  // Up to a label ("Sauce: "), then an amount, then perhaps a range ("4 to 6").
  const LEADING = new RegExp(`^((?:[A-Za-z ]+:\\s*)?)(${AMOUNT})(?:(\\s*(?:-|–|to)\\s*)(${AMOUNT}))?(?![\\d/])`);

  function parseAmount(text) {
    return text
      .trim()
      .split(/\s+/)
      .reduce((sum, part) => {
        const [a, b] = part.split("/").map(Number);
        return sum + (b ? a / b : a);
      }, 0);
  }

  /**
   * Multiply the amount an ingredient starts with. Anything later in the line,
   * such as "(12 oz)" or "1-inch chunks", describes the item and stays as is.
   */
  function scaleIngredient(line, factor) {
    if (factor === 1) return line;
    const plain = String(line).replace(/(\d)?([¼½¾⅓⅔⅛])/g, (_, digit, f) => (digit ? `${digit} ` : "") + UNICODE[f]);
    const match = plain.match(LEADING);
    if (!match) return line;
    const [all, label, low, separator, high] = match;
    const scaled = formatAmount(parseAmount(low) * factor);
    const range = high ? separator + formatAmount(parseAmount(high) * factor) : "";
    return label + scaled + range + plain.slice(all.length);
  }

  /** Newest first, first id wins, with this browser's edits on top. */
  function mergeRecipes(catalog, session, saved, edits) {
    const seen = new Set();
    return [...session, ...saved, ...catalog]
      .filter((recipe) => recipe && recipe.id && !seen.has(recipe.id) && seen.add(recipe.id))
      .map((recipe) => (edits[recipe.id] ? { ...recipe, ...edits[recipe.id] } : recipe));
  }

  function shoppingListText(items) {
    const open = items.filter((i) => !i.done);
    return [...new Set(open.map((i) => i.recipe))]
      .map((name) => [name, ...open.filter((i) => i.recipe === name).map((i) => `- ${i.text}`)].join("\n"))
      .join("\n\n");
  }

  const text = (v) => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");
  const lines = (v) => (Array.isArray(v) ? v.map(text).filter(Boolean) : []);
  /** Only images this site can show: its own files and embedded photos. */
  const image = (v) => (typeof v === "string" && /^(\/(?!\/)|data:image\/(jpeg|png|webp);)/.test(v) ? v : null);

  /** Read an export file. Recipes already here (same id) are skipped. */
  function parseImport(json, existingIds) {
    const data = JSON.parse(json);
    const list = Array.isArray(data) ? data : data.recipes;
    if (!Array.isArray(list)) throw new Error("Not a recipe export");
    const taken = new Set(existingIds);
    const result = [];
    for (const raw of list) {
      if (!raw || !text(raw.title)) continue;
      const id = slugify(text(raw.id) || raw.title);
      if (taken.has(id)) continue;
      taken.add(id);
      result.push({
        id,
        title: text(raw.title),
        description: text(raw.description),
        servings: text(raw.servings) || null,
        prep_time: text(raw.prep_time) || null,
        cook_time: text(raw.cook_time) || null,
        ingredients: lines(raw.ingredients),
        instructions: lines(raw.instructions),
        notes: text(raw.notes),
        tags: lines(raw.tags),
        image: image(raw.image),
        more_images: (Array.isArray(raw.more_images) ? raw.more_images : []).map(image).filter(Boolean),
        incomplete: raw.incomplete === true,
        quality: "extracted",
      });
    }
    return result;
  }

  /** Memories of a recipe: who made it, when, and what they want remembered. */
  function cleanMemories(list) {
    return (Array.isArray(list) ? list : [])
      .filter((m) => m && text(m.note).trim())
      .slice(0, 200)
      .map((m) => ({
        id: text(m.id).slice(0, 60) || slugify(`${text(m.by)} ${text(m.note)}`),
        by: text(m.by).trim().slice(0, 60),
        date: /^\d{4}-\d{2}-\d{2}$/.test(m.date) ? m.date : "",
        note: text(m.note).trim().slice(0, 1000),
      }));
  }

  /** Both lists without repeats, newest first. Undated ones go last. */
  function mergeMemories(mine, theirs) {
    const byId = new Map([...cleanMemories(theirs), ...cleanMemories(mine)].map((m) => [m.id, m]));
    return [...byId.values()].sort((a, b) => b.date.localeCompare(a.date));
  }

  /** A recipe and its memories as text for a link. Photos taken in the browser are too big and stay behind. */
  function encodeShare(recipe, memories) {
    const { id, title, description, servings, prep_time, cook_time, ingredients, instructions, notes, tags, incomplete } = recipe;
    const site = (src) => typeof src === "string" && src.startsWith("/");
    const data = {
      recipes: [
        {
          id, title, description, servings, prep_time, cook_time, ingredients, instructions, notes, tags, incomplete,
          image: site(recipe.image) ? recipe.image : undefined,
          more_images: (recipe.more_images || []).filter(site),
        },
      ],
      memories: cleanMemories(memories),
    };
    const bytes = new TextEncoder().encode(JSON.stringify(data));
    return btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(""))
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");
  }

  /** Throws when the link is damaged. */
  function decodeShare(code) {
    const bytes = Uint8Array.from(atob(code.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
    const json = new TextDecoder().decode(bytes);
    const [recipe] = parseImport(json, []);
    if (!recipe) throw new Error("No recipe in that link");
    return { recipe, memories: cleanMemories(JSON.parse(json).memories) };
  }

  return { cleanMemories, mergeMemories, encodeShare, decodeShare, escapeHtml, slugify, uniqueId, formatAmount, scaleIngredient, mergeRecipes, shoppingListText, parseImport };
});
