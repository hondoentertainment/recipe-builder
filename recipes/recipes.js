(function () {
  const { escapeHtml, scaleIngredient, mergeRecipes, uniqueId, shoppingListText, parseImport, mergeMemories, encodeShare, decodeShare } =
    window.RecipeLib;

  const STORAGE_KEYS = {
    favorites: "recipeFavorites",
    edits: "recipeEdits",
    saved: "savedRecipes",
    session: "sessionRecipes",
    shopping: "recipeShoppingList",
    memories: "recipeMemories",
    name: "recipeMyName",
  };
  const SCALES = [0.5, 1, 2, 3];

  const state = {
    catalog: null,
    recipes: [],
    filter: "all",
    tag: "all",
    query: "",
    selectedId: null,
    favorites: new Set(loadJson(STORAGE_KEYS.favorites, [])),
    edits: loadJson(STORAGE_KEYS.edits, {}),
    shopping: loadJson(STORAGE_KEYS.shopping, []),
    memories: loadJson(STORAGE_KEYS.memories, {}),
    scale: 1,
    cooking: false,
    editingNew: false,
  };
  let wakeLock = null;

  const els = {
    gridView: document.getElementById("grid-view"),
    detailView: document.getElementById("detail-view"),
    grid: document.getElementById("recipe-grid"),
    search: document.getElementById("search"),
    qualityChips: document.querySelectorAll("#quality-chips .chip"),
    tagChips: document.getElementById("tag-chips"),
    count: document.getElementById("recipe-count"),
    stats: document.getElementById("stats"),
    detail: document.getElementById("detail"),
    pageTitle: document.getElementById("page-title"),
    pageSubtitle: document.getElementById("page-subtitle"),
    backBtn: document.getElementById("back-btn"),
    btnFavorite: document.getElementById("btn-favorite"),
    btnEdit: document.getElementById("btn-edit"),
    btnShare: document.getElementById("btn-share"),
    btnPrint: document.getElementById("btn-print"),
    btnExport: document.getElementById("btn-export"),
    btnImport: document.getElementById("btn-import"),
    importFile: document.getElementById("import-file"),
    btnNew: document.getElementById("btn-new"),
    btnCookbook: document.getElementById("btn-cookbook"),
    btnCook: document.getElementById("btn-cook"),
    btnShop: document.getElementById("btn-shop"),
    btnDelete: document.getElementById("btn-delete"),
    shoppingView: document.getElementById("shopping-view"),
    shoppingLink: document.getElementById("shopping-link"),
    mealView: document.getElementById("meal-view"),
    mealLink: document.getElementById("meal-link"),
    btnMeal: document.getElementById("btn-meal"),
    memories: document.getElementById("memories"),
    cookbook: document.getElementById("cookbook"),
    toast: document.getElementById("toast"),
    editModal: document.getElementById("edit-modal"),
    editForm: document.getElementById("edit-form"),
    editClose: document.getElementById("edit-close"),
    editCancel: document.getElementById("edit-cancel"),
  };

  function loadJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function saveJson(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch {
      toast("This browser is out of storage. Export your recipes, then delete a few.");
      return false;
    }
  }

  let toastTimer;
  function toast(message) {
    els.toast.textContent = message;
    els.toast.classList.remove("hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => els.toast.classList.add("hidden"), 3500);
  }

  function qualityLabel(q) {
    return {
      curated: "From the card",
      cleaned: "Cleaned",
      review: "Needs review",
      extracted: "Just extracted",
    }[q] || String(q || "");
  }

  function badge(recipe) {
    if (recipe.incomplete) return `<span class="badge badge-review">Card incomplete</span>`;
    return `<span class="badge badge-${escapeHtml(recipe.quality)}">${escapeHtml(qualityLabel(recipe.quality))}</span>`;
  }

  function loadSessionRecipes() {
    try {
      const raw = sessionStorage.getItem(STORAGE_KEYS.session);
      if (!raw) return [];
      return JSON.parse(raw);
    } catch {
      return [];
    }
  }

  function persistSessionToSaved(sessionRecipes) {
    if (!sessionRecipes.length) return;
    const saved = loadJson(STORAGE_KEYS.saved, []);
    const byId = new Map(saved.map((r) => [r.id, r]));
    for (const recipe of sessionRecipes) {
      byId.set(recipe.id, { ...recipe, quality: recipe.quality || "extracted" });
    }
    saveJson(STORAGE_KEYS.saved, [...byId.values()]);
    sessionStorage.removeItem(STORAGE_KEYS.session);
  }

  function allTags() {
    const counts = new Map();
    for (const recipe of state.recipes) {
      for (const tag of recipe.tags || []) {
        counts.set(tag, (counts.get(tag) || 0) + 1);
      }
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }

  function renderTagChips() {
    const tags = allTags();
    els.tagChips.innerHTML = `<button class="chip ${state.tag === "all" ? "active" : ""}" data-tag="all" type="button">All tags</button>`;
    for (const [tag, count] of tags) {
      const btn = document.createElement("button");
      btn.className = `chip ${state.tag === tag ? "active" : ""}`;
      btn.dataset.tag = tag;
      btn.type = "button";
      btn.textContent = `${tag} (${count})`;
      els.tagChips.appendChild(btn);
    }
    els.tagChips.querySelectorAll(".chip").forEach((chip) => {
      chip.addEventListener("click", () => {
        state.tag = chip.dataset.tag;
        renderTagChips();
        if (!state.selectedId) renderGrid();
      });
    });
  }

  function isMine(recipe) {
    return !(state.catalog?.recipes || []).some((r) => r.id === recipe.id);
  }

  function matches(recipe) {
    if (state.filter === "favorites" && !state.favorites.has(recipe.id)) return false;
    if (state.filter === "mine" && !isMine(recipe)) return false;
    if (state.filter === "complete" && recipe.incomplete) return false;
    if (state.filter === "incomplete" && !recipe.incomplete) return false;
    if (state.tag !== "all" && !(recipe.tags || []).includes(state.tag)) return false;
    if (!state.query) return true;
    const hay = [
      recipe.title,
      recipe.description,
      ...(recipe.ingredients || []),
      ...(recipe.tags || []),
    ]
      .join(" ")
      .toLowerCase();
    return hay.includes(state.query);
  }

  function renderGrid() {
    const list = state.recipes.filter(matches);
    els.count.textContent = `${list.length} recipe${list.length === 1 ? "" : "s"}`;
    els.grid.innerHTML = "";

    if (!list.length) {
      els.grid.innerHTML = `
        <div class="empty" style="grid-column:1/-1">
          <h3>No recipes match</h3>
          <p>Try a different search, tag, or filter.</p>
        </div>`;
      return;
    }

    for (const recipe of list) {
      const card = document.createElement("article");
      card.className = "card";
      const fav = state.favorites.has(recipe.id);
      card.innerHTML = `
        ${recipe.image ? `<img class="card-image" src="${escapeHtml(recipe.image)}" alt="" loading="lazy">` : `<div class="card-image placeholder"></div>`}
        <div class="card-body">
          <div class="card-top">
            ${badge(recipe)}
            <button class="fav-btn ${fav ? "on" : ""}" type="button" data-id="${escapeHtml(recipe.id)}" aria-pressed="${fav}" aria-label="Favorite ${escapeHtml(recipe.title)}">${fav ? "★" : "☆"}</button>
          </div>
          <h3><a href="#/recipe/${encodeURIComponent(recipe.id)}">${escapeHtml(recipe.title)}</a></h3>
          <p>${escapeHtml(recipe.description || "Recipe extracted from a family photo.")}</p>
          <div class="meta-row">
            ${recipe.servings ? `<span>${escapeHtml(String(recipe.servings))}</span>` : ""}
            ${recipe.ingredients?.length ? `<span>${recipe.ingredients.length} ingredients</span>` : ""}
          </div>
          ${(recipe.tags || []).length ? `<div class="tag-row">${recipe.tags.map((t) => `<span class="tag">${escapeHtml(t)}</span>`).join("")}</div>` : ""}
        </div>`;
      card.addEventListener("click", (e) => {
        if (e.target.closest(".fav-btn")) return;
        openRecipe(recipe.id);
      });
      card.querySelector(".fav-btn")?.addEventListener("click", (e) => {
        e.stopPropagation();
        toggleFavorite(recipe.id);
        renderGrid();
      });
      els.grid.appendChild(card);
    }
  }

  /** One ingredient or step. While cooking, it can be ticked off. */
  function step(text) {
    return state.cooking
      ? `<li><label><input type="checkbox"> <span>${escapeHtml(text)}</span></label></li>`
      : `<li>${escapeHtml(text)}</li>`;
  }

  async function setCooking(on) {
    state.cooking = on;
    try {
      if (on) wakeLock = await navigator.wakeLock?.request("screen");
      else await wakeLock?.release();
    } catch {
      /* the screen may dim; cooking mode still works */
    }
    if (!on) wakeLock = null;
  }

  function showView(name) {
    els.gridView.classList.toggle("hidden", name !== "grid");
    els.detailView.classList.toggle("hidden", name !== "detail");
    els.shoppingView.classList.toggle("hidden", name !== "shopping");
    els.mealView.classList.toggle("hidden", name !== "meal");
  }

  function renderDetail(recipe) {
    const ingredients = (recipe.ingredients || []).filter(Boolean);
    const instructions = (recipe.instructions || []).filter(Boolean);
    const fav = state.favorites.has(recipe.id);

    els.btnFavorite.textContent = fav ? "★ Favorited" : "☆ Favorite";
    els.btnFavorite.classList.toggle("on", fav);

    els.detail.innerHTML = `
      <div class="detail-hero">
        ${[recipe.image, ...(recipe.more_images || [])]
          .filter(Boolean)
          .map((src) => `<a href="${escapeHtml(src)}" target="_blank" rel="noopener"><img src="${escapeHtml(src)}" alt="Original photo for ${escapeHtml(recipe.title)}"></a>`)
          .join("")}
      </div>
      <div class="detail-header">
        ${badge(recipe)}
        <h2>${escapeHtml(recipe.title)}</h2>
        ${recipe.description ? `<p class="lead">${escapeHtml(recipe.description)}</p>` : ""}
        <div class="meta-row">
          ${recipe.servings ? `<span>Servings: ${escapeHtml(String(recipe.servings))}</span>` : ""}
          ${recipe.prep_time ? `<span>Prep: ${escapeHtml(recipe.prep_time)}</span>` : ""}
          ${recipe.cook_time ? `<span>Cook: ${escapeHtml(recipe.cook_time)}</span>` : ""}
        </div>
        ${(recipe.tags || []).length ? `<div class="tag-row">${recipe.tags.map((t) => `<span class="tag">${escapeHtml(t)}</span>`).join("")}</div>` : ""}
      </div>
      <div class="panel">
        <div class="panel-head">
          <h3>Ingredients</h3>
          <div class="scale no-print" role="group" aria-label="Scale ingredients">
            ${SCALES.map((n) => `<button type="button" class="scale-btn" data-scale="${n}" aria-pressed="${state.scale === n}">${n === 0.5 ? "½" : n}×</button>`).join("")}
          </div>
        </div>
        ${state.scale !== 1 ? `<p class="muted scale-note">Amounts are ${state.scale === 0.5 ? "halved" : `multiplied by ${state.scale}`}. Pan sizes and times are not adjusted.</p>` : ""}
        ${ingredients.length ? `<ul class="${state.cooking ? "checks" : ""}">${ingredients.map((i) => step(scaleIngredient(i, state.scale))).join("")}</ul>` : `<p class="muted">No ingredients listed.</p>`}
      </div>
      <div class="panel">
        <h3>Instructions</h3>
        ${instructions.length ? `<ol class="${state.cooking ? "checks" : ""}">${instructions.map(step).join("")}</ol>` : `<p class="muted">No instructions listed.</p>`}
      </div>
      ${recipe.notes ? `<div class="panel"><h3>Notes</h3><p>${escapeHtml(recipe.notes)}</p></div>` : ""}
    `;

    els.detail.querySelectorAll(".scale-btn").forEach((btn) =>
      btn.addEventListener("click", () => {
        state.scale = Number(btn.dataset.scale);
        renderDetail(recipe);
        els.detail.querySelector(`[data-scale="${state.scale}"]`)?.focus();
      })
    );
    els.detail.classList.toggle("cooking", state.cooking);
    els.btnCook.textContent = state.cooking ? "Stop cooking" : "Cook";
    els.btnCook.setAttribute("aria-pressed", String(state.cooking));
    els.btnDelete.classList.toggle("hidden", !isMine(recipe));
    els.btnMeal.textContent = window.MealView.has(recipe.id) ? "Remove from meal" : "Add to a meal";
    renderMemories(recipe);

    els.pageTitle.textContent = recipe.title;
    els.pageSubtitle.textContent = recipe.incomplete
      ? "Part of this card is missing. See the notes."
      : qualityLabel(recipe.quality);
  }

  function showGrid() {
    document.body.dataset.view = "grid";
    state.selectedId = null;
    setCooking(false);
    showView("grid");
    els.pageTitle.textContent = "Recipe Collection";
    els.pageSubtitle.textContent = "Transcribed from family recipe cards and clippings";
    document.title = "Recipes — Recipe Builder";
    renderGrid();
  }

  function openRecipe(id) {
    document.body.dataset.view = "detail";
    const recipe = state.recipes.find((r) => r.id === id);
    if (!recipe) {
      toast("That recipe isn't in this browser.");
      location.hash = "#/";
      showGrid();
      return;
    }
    if (state.selectedId !== id) {
      state.scale = 1;
      setCooking(false);
    }
    state.selectedId = id;
    location.hash = `#/recipe/${encodeURIComponent(id)}`;
    showView("detail");
    renderDetail(recipe);
    document.title = `${recipe.title} — Recipe Builder`;
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function currentRecipe() {
    return state.recipes.find((r) => r.id === state.selectedId);
  }

  function toggleFavorite(id) {
    if (state.favorites.has(id)) state.favorites.delete(id);
    else state.favorites.add(id);
    saveJson(STORAGE_KEYS.favorites, [...state.favorites]);
    updateStats();
    if (state.selectedId === id) {
      const recipe = currentRecipe();
      if (recipe) renderDetail(recipe);
    }
  }

  function openEditor(isNew) {
    state.editingNew = isNew === true;
    const recipe = state.editingNew ? {} : currentRecipe();
    if (!recipe) return;
    document.getElementById("edit-heading").textContent = state.editingNew ? "New recipe" : "Edit recipe";
    document.getElementById("edit-title").value = recipe.title || "";
    document.getElementById("edit-description").value = recipe.description || "";
    document.getElementById("edit-servings").value = recipe.servings || "";
    document.getElementById("edit-prep").value = recipe.prep_time || "";
    document.getElementById("edit-cook").value = recipe.cook_time || "";
    document.getElementById("edit-tags").value = (recipe.tags || []).join(", ");
    document.getElementById("edit-ingredients").value = (recipe.ingredients || []).join("\n");
    document.getElementById("edit-instructions").value = (recipe.instructions || []).join("\n");
    document.getElementById("edit-notes").value = recipe.notes || "";
    els.editModal.classList.remove("hidden");
    document.getElementById("edit-title").focus();
  }

  function closeEditor() {
    els.editModal.classList.add("hidden");
  }

  function saveEditor(e) {
    e.preventDefault();
    const recipe = state.editingNew ? null : currentRecipe();
    if (!recipe && !state.editingNew) return;

    const patch = {
      title: document.getElementById("edit-title").value.trim(),
      description: document.getElementById("edit-description").value.trim(),
      servings: document.getElementById("edit-servings").value.trim() || null,
      prep_time: document.getElementById("edit-prep").value.trim() || null,
      cook_time: document.getElementById("edit-cook").value.trim() || null,
      tags: document
        .getElementById("edit-tags")
        .value.split(",")
        .map((t) => t.trim().toLowerCase())
        .filter(Boolean),
      ingredients: document
        .getElementById("edit-ingredients")
        .value.split("\n")
        .map((l) => l.trim())
        .filter(Boolean),
      instructions: document
        .getElementById("edit-instructions")
        .value.split("\n")
        .map((l) => l.trim())
        .filter(Boolean),
      notes: document.getElementById("edit-notes").value.trim(),
    };

    closeEditor();

    if (!recipe) {
      const created = {
        ...patch,
        id: uniqueId(patch.title, state.recipes.map((r) => r.id)),
        quality: "extracted",
      };
      const saved = loadJson(STORAGE_KEYS.saved, []);
      if (!saveJson(STORAGE_KEYS.saved, [created, ...saved])) return;
      state.recipes.unshift(created);
      renderTagChips();
      updateStats();
      openRecipe(created.id);
      return;
    }

    if (!saveJson(STORAGE_KEYS.edits, { ...state.edits, [recipe.id]: patch })) return;
    state.edits[recipe.id] = patch;
    const idx = state.recipes.findIndex((r) => r.id === recipe.id);
    state.recipes[idx] = { ...recipe, ...patch };
    renderTagChips();
    renderDetail(state.recipes[idx]);
    updateStats();
  }

  function deleteRecipe() {
    const recipe = currentRecipe();
    if (!recipe || !isMine(recipe)) return;
    if (els.btnDelete.dataset.confirm !== recipe.id) {
      els.btnDelete.dataset.confirm = recipe.id;
      els.btnDelete.textContent = "Tap again to delete";
      setTimeout(resetDelete, 4000);
      return;
    }
    resetDelete();
    saveJson(STORAGE_KEYS.saved, loadJson(STORAGE_KEYS.saved, []).filter((r) => r.id !== recipe.id));
    saveMemories(recipe.id, []);
    delete state.edits[recipe.id];
    saveJson(STORAGE_KEYS.edits, state.edits);
    state.favorites.delete(recipe.id);
    saveJson(STORAGE_KEYS.favorites, [...state.favorites]);
    state.recipes = state.recipes.filter((r) => r.id !== recipe.id);
    renderTagChips();
    updateStats();
    location.hash = "#/";
    toast(`Deleted ${recipe.title}.`);
  }

  function resetDelete() {
    delete els.btnDelete.dataset.confirm;
    els.btnDelete.textContent = "Delete";
  }

  function updateShoppingLink() {
    const left = state.shopping.filter((i) => !i.done).length;
    els.shoppingLink.textContent = left ? `Shopping list (${left})` : "Shopping list";
  }

  function saveShopping() {
    saveJson(STORAGE_KEYS.shopping, state.shopping);
    updateShoppingLink();
  }

  function updateMealLink() {
    const n = window.MealView.count();
    els.mealLink.textContent = n ? `Plan a meal (${n})` : "Plan a meal";
  }

  function showMeal() {
    document.body.dataset.view = "shopping";
    state.selectedId = null;
    setCooking(false);
    showView("meal");
    els.pageTitle.textContent = "Plan a meal";
    els.pageSubtitle.textContent = "Every dish ready at the same time";
    document.title = "Plan a meal — Recipe Builder";
    window.MealView.render();
  }

  const day = (iso) =>
    new Date(`${iso}T12:00:00`).toLocaleDateString([], { year: "numeric", month: "long", day: "numeric" });

  function memoryHtml(m) {
    const who = [m.by, m.date && day(m.date)].filter(Boolean).map(escapeHtml).join(", ");
    return `<p>${escapeHtml(m.note)}</p>${who ? `<p class="muted">${who}</p>` : ""}`;
  }

  function renderMemories(recipe) {
    const list = state.memories[recipe.id] || [];
    els.memories.innerHTML = `
      <h3>Family memories</h3>
      ${
        list.length
          ? `<ul class="memories">${list
              .map(
                (m) => `<li>${memoryHtml(m)}
                  <button type="button" class="icon-btn no-print" data-forget="${escapeHtml(m.id)}" aria-label="Remove this memory">×</button></li>`
              )
              .join("")}</ul>`
          : `<p class="muted no-print">Who made this, and when? What would they change? Write it down while someone still remembers.</p>`
      }
      <form class="memory-form no-print">
        <label>Memory or cooking note<textarea name="note" rows="2" maxlength="1000" required></textarea></label>
        <div class="edit-row">
          <label>From<input name="by" maxlength="60" value="${escapeHtml(loadJson(STORAGE_KEYS.name, ""))}"></label>
          <label>Date, if known<input name="date" type="date"></label>
        </div>
        <div class="detail-actions">
          <button class="btn-primary" type="submit">Add memory</button>
          <button class="btn-secondary" type="button" data-send>Send to family</button>
        </div>
        <p class="muted">“Send to family” makes a link with this recipe and its memories. Relatives can add theirs and send one back. Nothing is lost when you open it.</p>
      </form>`;
  }

  function saveMemories(id, list) {
    const next = { ...state.memories, [id]: list };
    if (!list.length) delete next[id];
    if (!saveJson(STORAGE_KEYS.memories, next)) return false;
    state.memories = next;
    return true;
  }

  els.memories.addEventListener("submit", (e) => {
    e.preventDefault();
    const recipe = currentRecipe();
    const form = new FormData(e.target);
    const memory = { id: crypto.randomUUID?.() ?? String(Date.now()), note: form.get("note"), by: form.get("by"), date: form.get("date") };
    const merged = mergeMemories([memory], state.memories[recipe.id]);
    if (!saveMemories(recipe.id, merged)) return;
    saveJson(STORAGE_KEYS.name, String(form.get("by")).trim());
    renderMemories(recipe);
  });

  els.memories.addEventListener("click", (e) => {
    const recipe = currentRecipe();
    const forget = e.target.closest("[data-forget]")?.dataset.forget;
    if (forget) {
      if (!confirmTap(e.target, "Remove?")) return;
      saveMemories(recipe.id, state.memories[recipe.id].filter((m) => m.id !== forget));
      renderMemories(recipe);
    } else if (e.target.closest("[data-send]")) sendToFamily(recipe);
  });

  /** True on the second tap. The first one asks. */
  function confirmTap(button, question) {
    if (button.dataset.asked) return true;
    const label = button.textContent;
    button.dataset.asked = "1";
    button.textContent = question;
    setTimeout(() => {
      delete button.dataset.asked;
      button.textContent = label;
    }, 4000);
    return false;
  }

  async function sendToFamily(recipe) {
    const url = `${location.origin}${location.pathname}#/from/${encodeShare(recipe, state.memories[recipe.id])}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: recipe.title, text: `${recipe.title}: add what you remember and send it back.`, url });
        return;
      }
    } catch (err) {
      if (err.name === "AbortError") return;
    }
    try {
      await navigator.clipboard.writeText(url);
      toast("Link copied. It carries the recipe and its memories.");
    } catch {
      toast("This browser blocked copying.");
    }
  }

  /** Open a link from family: keep the recipe if it's new, and add any memories not here yet. */
  function receive(code) {
    let shared;
    try {
      shared = decodeShare(code);
    } catch {
      toast("That link is damaged or was cut short. Ask for it again.");
      location.replace("#/");
      return;
    }
    const { recipe, memories } = shared;
    const same = state.recipes.find((r) => r.id === recipe.id);
    // Two people can each add a different "Apple pie", so a new title keeps both.
    const clash = same && same.title !== recipe.title;
    if (clash) recipe.id = uniqueId(recipe.title, state.recipes.map((r) => r.id));
    const isNew = !same || clash;
    if (isNew) {
      if (!saveJson(STORAGE_KEYS.saved, [recipe, ...loadJson(STORAGE_KEYS.saved, [])])) return;
      state.recipes.unshift(recipe);
      renderTagChips();
      updateStats();
    }
    const before = (state.memories[recipe.id] || []).length;
    const merged = mergeMemories(state.memories[recipe.id], memories);
    saveMemories(recipe.id, merged);
    const added = merged.length - before;
    toast(
      `${isNew ? `Added ${recipe.title}` : "You already have this recipe"}. ${added ? `${added} new ${added === 1 ? "memory" : "memories"}.` : "No new memories."}`
    );
    location.replace(`#/recipe/${encodeURIComponent(recipe.id)}`);
  }

  function shopFor(recipes) {
    const names = new Set(recipes.map((r) => r.title));
    state.shopping = state.shopping.filter((i) => !names.has(i.recipe));
    for (const r of recipes) {
      state.shopping.push(...(r.ingredients || []).filter(Boolean).map((text) => ({ text, recipe: r.title, done: false })));
    }
    saveShopping();
    location.hash = "#/shopping";
  }

  function addToShopping() {
    const recipe = currentRecipe();
    if (!recipe) return;
    const items = (recipe.ingredients || []).filter(Boolean);
    state.shopping = state.shopping.filter((i) => i.recipe !== recipe.title);
    state.shopping.push(
      ...items.map((i) => ({ text: scaleIngredient(i, state.scale), recipe: recipe.title, done: false }))
    );
    saveShopping();
    toast(`${items.length} ingredients added to your shopping list.`);
  }

  function showShopping() {
    document.body.dataset.view = "shopping";
    state.selectedId = null;
    setCooking(false);
    showView("shopping");
    els.pageTitle.textContent = "Shopping list";
    els.pageSubtitle.textContent = "Saved in this browser";
    document.title = "Shopping list — Recipe Builder";
    renderShopping();
  }

  function renderShopping() {
    const groups = [...new Set(state.shopping.map((i) => i.recipe))];
    els.shoppingView.innerHTML = groups.length
      ? `<div class="detail-actions no-print">
           <button class="btn-primary" type="button" data-act="copy">Copy</button>
           <button class="btn-secondary" type="button" data-act="done">Remove ticked</button>
           <button class="btn-secondary" type="button" data-act="clear">Clear list</button>
         </div>` +
        groups
          .map(
            (g) => `<div class="panel"><h3>${escapeHtml(g)}</h3><ul class="checks">${state.shopping
              .map((i, n) =>
                i.recipe === g
                  ? `<li><label><input type="checkbox" data-n="${n}" ${i.done ? "checked" : ""}> <span>${escapeHtml(i.text)}</span></label></li>`
                  : ""
              )
              .join("")}</ul></div>`
          )
          .join("")
      : `<div class="empty"><h3>Your shopping list is empty</h3><p>Open a recipe and choose “Add to shopping list”.</p></div>`;
  }

  els.shoppingView.addEventListener("change", (e) => {
    const item = state.shopping[e.target.dataset.n];
    if (!item) return;
    item.done = e.target.checked;
    saveShopping();
  });

  els.shoppingView.addEventListener("click", async (e) => {
    const act = e.target.dataset.act;
    if (!act) return;
    if (act === "copy") {
      try {
        await navigator.clipboard.writeText(shoppingListText(state.shopping));
        toast("Shopping list copied.");
      } catch {
        toast("This browser blocked copying.");
      }
      return;
    }
    state.shopping = act === "clear" ? [] : state.shopping.filter((i) => !i.done);
    saveShopping();
    renderShopping();
  });

  /** Print every recipe that matches the current filters, one per page. */
  function printCookbook() {
    const list = state.recipes.filter(matches);
    if (!list.length) return toast("No recipes match, so there is nothing to print.");
    els.cookbook.innerHTML =
      `<section class="cookbook-cover"><h1>Family Cookbook</h1><p>${list.length} recipe${list.length === 1 ? "" : "s"}</p>
        <ol>${list.map((r) => `<li>${escapeHtml(r.title)}</li>`).join("")}</ol></section>` +
      list
        .map(
          (r) => `<article>
            <h2>${escapeHtml(r.title)}</h2>
            ${r.description ? `<p>${escapeHtml(r.description)}</p>` : ""}
            <p>${[r.servings && `Makes: ${r.servings}`, r.cook_time && `Cook: ${r.cook_time}`].filter(Boolean).map(escapeHtml).join(" · ")}</p>
            <h3>Ingredients</h3><ul>${(r.ingredients || []).map((i) => `<li>${escapeHtml(i)}</li>`).join("")}</ul>
            ${(r.instructions || []).length ? `<h3>Instructions</h3><ol>${r.instructions.map((i) => `<li>${escapeHtml(i)}</li>`).join("")}</ol>` : ""}
            ${r.notes ? `<p><em>${escapeHtml(r.notes)}</em></p>` : ""}
            ${state.memories[r.id] ? `<h3>Family memories</h3>${state.memories[r.id].map(memoryHtml).join("")}` : ""}
          </article>`
        )
        .join("");
    document.body.classList.add("printing-cookbook");
    window.print();
  }
  window.addEventListener("afterprint", () => document.body.classList.remove("printing-cookbook"));

  async function importJson(file) {
    try {
      const json = await file.text();
      const incoming = parseImport(json, state.recipes.map((r) => r.id));
      let remembered = 0;
      const memories = { ...state.memories };
      for (const [id, list] of Object.entries(JSON.parse(json).memories || {})) {
        const merged = mergeMemories(memories[id], list);
        remembered += merged.length - (memories[id] || []).length;
        if (merged.length) memories[id] = merged;
      }
      if (remembered && saveJson(STORAGE_KEYS.memories, memories)) state.memories = memories;
      if (!incoming.length) {
        return toast(remembered ? `${remembered} memories imported.` : "No new recipes in that file.");
      }
      const saved = loadJson(STORAGE_KEYS.saved, []);
      if (!saveJson(STORAGE_KEYS.saved, [...incoming, ...saved])) return;
      state.recipes.unshift(...incoming);
      renderTagChips();
      updateStats();
      renderGrid();
      toast(`${incoming.length} recipe${incoming.length === 1 ? "" : "s"} imported.`);
    } catch {
      toast("That file isn't a recipe export.");
    }
  }

  async function shareRecipe() {
    const recipe = currentRecipe();
    if (!recipe) return;
    const url = `${location.origin}${location.pathname}#/recipe/${encodeURIComponent(recipe.id)}`;
    const text = `${recipe.title}\n\n${(recipe.ingredients || []).map((i) => `• ${i}`).join("\n")}\n\n${(recipe.instructions || [])
      .map((s, i) => `${i + 1}. ${s}`)
      .join("\n")}`;

    try {
      if (navigator.share) {
        await navigator.share({ title: recipe.title, text, url });
        return;
      }
    } catch (err) {
      if (err.name === "AbortError") return;
    }

    try {
      await navigator.clipboard.writeText(`${text}\n\n${url}`);
      toast("Recipe copied.");
    } catch {
      toast("This browser blocked copying.");
    }
  }

  function exportJson() {
    const payload = {
      exported: new Date().toISOString(),
      favorites: [...state.favorites],
      memories: state.memories,
      recipes: state.recipes.filter(matches),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "recipes-export.json";
    a.click();
    URL.revokeObjectURL(a.href);
  }

  function route() {
    const match = location.hash.match(/^#\/recipe\/([^/?#]+)/);
    const from = location.hash.match(/^#\/from\/([\w-]+)/);
    updateMealLink();
    if (from) receive(from[1]);
    else if (location.hash === "#/shopping") showShopping();
    else if (location.hash === "#/meal") showMeal();
    else if (match) openRecipe(decodeURIComponent(match[1]));
    else showGrid();
  }

  function updateStats() {
    const incomplete = state.recipes.filter((r) => r.incomplete).length;
    const mine = state.recipes.filter(isMine).length;
    els.stats.innerHTML = `
      <div><strong>${state.recipes.length}</strong> total · <strong>${state.favorites.size}</strong> favorites</div>
      <div>${incomplete} from incomplete cards · ${mine} added here</div>
    `;
  }

  els.search?.addEventListener("input", (e) => {
    state.query = e.target.value.trim().toLowerCase();
    if (document.body.dataset.view === "grid") renderGrid();
    else location.hash = "#/";
  });

  els.qualityChips.forEach((chip) => {
    chip.addEventListener("click", () => {
      els.qualityChips.forEach((c) => c.classList.remove("active"));
      chip.classList.add("active");
      state.filter = chip.dataset.filter;
      if (!state.selectedId) renderGrid();
    });
  });

  els.backBtn?.addEventListener("click", () => {
    location.hash = "#/";
  });
  els.btnFavorite?.addEventListener("click", () => {
    if (state.selectedId) toggleFavorite(state.selectedId);
  });
  els.btnEdit?.addEventListener("click", () => openEditor());
  els.btnNew?.addEventListener("click", () => openEditor(true));
  els.btnShop?.addEventListener("click", addToShopping);
  els.btnDelete?.addEventListener("click", deleteRecipe);
  els.btnCook?.addEventListener("click", async () => {
    await setCooking(!state.cooking);
    const recipe = currentRecipe();
    if (recipe) renderDetail(recipe);
  });
  els.btnCookbook?.addEventListener("click", printCookbook);
  els.btnImport?.addEventListener("click", () => els.importFile.click());
  els.importFile?.addEventListener("change", (e) => {
    if (e.target.files[0]) importJson(e.target.files[0]);
    e.target.value = "";
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeEditor();
  });
  els.btnShare?.addEventListener("click", shareRecipe);
  els.btnPrint?.addEventListener("click", () => window.print());
  els.btnExport?.addEventListener("click", exportJson);
  els.editClose?.addEventListener("click", closeEditor);
  els.editCancel?.addEventListener("click", closeEditor);
  els.editForm?.addEventListener("submit", saveEditor);
  els.editModal?.addEventListener("click", (e) => {
    if (e.target === els.editModal) closeEditor();
  });

  window.MealView.init({
    root: els.mealView,
    recipes: () => state.recipes,
    toast,
    onShop: shopFor,
  });
  els.mealView.addEventListener("change", updateMealLink);
  els.mealView.addEventListener("click", updateMealLink);
  els.btnMeal.addEventListener("click", () => {
    const recipe = currentRecipe();
    window.MealView.toggle(recipe.id);
    updateMealLink();
    renderDetail(recipe);
    toast(window.MealView.has(recipe.id) ? "Added. Open “Plan a meal” for the timeline." : "Removed from the meal.");
  });

  window.addEventListener("hashchange", route);

  fetch("/recipes/data/catalog.json")
    .then((r) => {
      if (!r.ok) throw new Error("Catalog not found");
      return r.json();
    })
    .then((data) => {
      state.catalog = data;
      const session = loadSessionRecipes();
      if (session.length) persistSessionToSaved(session);
      const saved = loadJson(STORAGE_KEYS.saved, []);
      state.recipes = mergeRecipes(data.recipes || [], session, saved, state.edits);
      if (new URLSearchParams(location.search).get("session") && session.length) {
        toast(`${session.length} new recipe${session.length === 1 ? "" : "s"} saved to this browser.`);
      }
      updateStats();
      updateShoppingLink();
      renderTagChips();
      route();
    })
    .catch(() => {
      els.grid.innerHTML = `
        <div class="empty" style="grid-column:1/-1">
          <h3>Recipe catalog not loaded</h3>
          <p>Check your connection and reload the page.</p>
        </div>`;
    });
})();
