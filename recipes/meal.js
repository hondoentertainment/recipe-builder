/** The "Plan a meal" view: pick recipes, set a serving time, follow one list. */
window.MealView = (function () {
  const { escapeHtml } = window.RecipeLib;
  const { readSteps, planMeal, readyEarly } = window.PlanLib;
  const KEY = "recipeMeal";
  const timers = new Map();
  let root, recipes, toast, ticking;
  let meal = { ids: [], serve: "18:00", minutes: {}, done: [] };

  try {
    const saved = JSON.parse(localStorage.getItem(KEY));
    if (saved && Array.isArray(saved.ids)) meal = { ...meal, ...saved };
  } catch {
    /* start with an empty meal */
  }

  function save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(meal));
    } catch {
      toast("This browser is out of storage, so the meal won't be kept.");
    }
  }

  /** The next time the clock shows the serving time. */
  function serveDate(now = new Date()) {
    const [h, m] = meal.serve.split(":").map(Number);
    const date = new Date(now);
    date.setHours(h || 0, m || 0, 0, 0);
    if (date < now - 3600000) date.setDate(date.getDate() + 1);
    return date;
  }
  const clock = (date) => date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const length = (min) => (min < 60 ? `${min} min` : `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ""}`);
  const key = (p) => `${p.dishId}:${p.index}`;

  function chosen() {
    return meal.ids.map((id) => recipes().find((r) => r.id === id)).filter(Boolean);
  }

  function has(id) {
    return meal.ids.includes(id);
  }

  function toggle(id) {
    meal.ids = has(id) ? meal.ids.filter((x) => x !== id) : [...meal.ids, id];
    meal.done = [];
    save();
  }

  function render() {
    const dishes = chosen();
    const rest = recipes().filter((r) => !has(r.id));
    const picker = rest.length
      ? `<label class="meal-add">Add a dish
          <select data-act="add"><option value="">Choose a recipe</option>${rest
            .map((r) => `<option value="${escapeHtml(r.id)}">${escapeHtml(r.title)}</option>`)
            .join("")}</select></label>`
      : "";
    if (!dishes.length) {
      root.innerHTML = `<div class="empty"><h3>What are you cooking?</h3>
        <p>Pick two or more dishes and a serving time. You get one list that says when to start each step, so everything is ready together.</p></div>
        <div class="panel meal-head">${picker}</div>`;
      return;
    }
    const plan = planMeal(dishes.map((r) => ({ id: r.id, title: r.title, steps: readSteps(r, meal.minutes[r.id]) })));
    const serve = serveDate();
    const at = (min) => new Date(serve.getTime() + min * 60000);
    const start = at(plan[0].start);
    const late = start < Date.now() && !meal.done.length;
    const early = readyEarly(plan).filter((e) => e.minutes >= 20);
    const guesses = plan.filter((p) => p.guess).length;
    const incomplete = dishes.filter((r) => r.incomplete).map((r) => r.title);

    root.innerHTML = `
      <div class="panel meal-head">
        <label>Serve at <input type="time" data-act="serve" value="${escapeHtml(meal.serve)}"></label>
        ${picker}
        <ul class="meal-dishes">${dishes
          .map(
            (r) => `<li><a href="#/recipe/${encodeURIComponent(r.id)}">${escapeHtml(r.title)}</a>
              <button type="button" class="icon-btn no-print" data-act="remove" data-id="${escapeHtml(r.id)}" aria-label="Remove ${escapeHtml(r.title)}">×</button></li>`
          )
          .join("")}</ul>
      </div>
      <div class="panel">
        <p class="meal-start" data-testid="meal-start">Start at <strong>${clock(start)}</strong>, serve at <strong>${clock(serve)}</strong></p>
        ${late ? `<p class="meal-warn">That start has already passed. <button type="button" class="btn-secondary" data-act="now">Start now instead</button></p>` : ""}
        ${early.length ? `<p class="muted">Done ahead: ${early.map((e) => `${escapeHtml(e.dish)} ${length(e.minutes)} early`).join(", ")}. One cook and one oven can't finish everything at once.</p>` : ""}
        ${incomplete.length ? `<p class="meal-warn">Part of the card is missing for ${incomplete.map(escapeHtml).join(", ")}, so its steps are not complete.</p>` : ""}
        ${guesses ? `<p class="muted">Times marked “guess” are not on the card. Change one and it is kept.</p>` : ""}
        <ol class="timeline">${plan
          .map((p) => {
            const done = meal.done.includes(key(p));
            return `<li class="${done ? "done" : ""} ${p.handsOn ? "" : "waiting"}">
              <time>${clock(at(p.start))}</time>
              <div>
                <label><input type="checkbox" data-act="done" data-key="${escapeHtml(key(p))}" ${done ? "checked" : ""}>
                  <span><strong>${escapeHtml(p.dish)}</strong> ${escapeHtml(p.text)}</span></label>
                <div class="step-meta">
                  ${
                    p.dishId === "oven"
                      ? "about 15 min to heat"
                      : `<label><input type="number" min="1" max="1440" value="${p.minutes}" data-act="minutes" data-id="${escapeHtml(p.dishId)}" data-index="${p.index}" aria-label="Minutes for ${escapeHtml(p.text)}"> min${p.guess ? " (guess)" : ""}</label>`
                  }
                  ${p.handsOn || p.dishId === "oven" ? "" : `<button type="button" class="btn-secondary no-print" data-act="timer" data-key="${escapeHtml(key(p))}" data-min="${p.minutes}" data-label="${escapeHtml(p.dish)}">${timerText(key(p), p.minutes)}</button>`}
                </div>
              </div></li>`;
          })
          .join("")}
          <li class="serve"><time>${clock(serve)}</time><div><strong>Serve</strong></div></li></ol>
        <div class="detail-actions no-print">
          <button type="button" class="btn-primary" data-act="shop">Shopping list for this meal</button>
          <button type="button" class="btn-secondary" data-act="print">Print</button>
          <button type="button" class="btn-secondary" data-act="reset">Start over</button>
        </div>
      </div>`;
  }

  function timerText(id, minutes) {
    const timer = timers.get(id);
    if (!timer) return `Start ${length(minutes)} timer`;
    const left = Math.max(0, Math.ceil((timer.ends - Date.now()) / 1000));
    return left ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")} left` : "Time's up";
  }

  function beep() {
    try {
      const audio = new AudioContext();
      for (const at of [0, 0.4, 0.8]) {
        const tone = audio.createOscillator();
        tone.frequency.value = 880;
        tone.connect(audio.destination);
        tone.start(audio.currentTime + at);
        tone.stop(audio.currentTime + at + 0.2);
      }
    } catch {
      /* the message on screen still shows */
    }
  }

  function tick() {
    for (const [id, timer] of timers) {
      if (!timer.rang && timer.ends <= Date.now()) {
        timer.rang = true;
        beep();
        toast(`${timer.label}: time's up.`);
      }
      const button = root.querySelector(`[data-act="timer"][data-key="${CSS.escape(id)}"]`);
      if (button) button.textContent = timerText(id, timer.minutes);
    }
    if (![...timers.values()].some((t) => !t.rang)) {
      clearInterval(ticking);
      ticking = null;
    }
  }

  function init(options) {
    ({ root, recipes, toast } = options);
    root.addEventListener("change", (e) => {
      const { act, id, index, key: stepKey } = e.target.dataset;
      if (act === "add" && e.target.value) toggle(e.target.value);
      else if (act === "serve" && e.target.value) meal.serve = e.target.value;
      else if (act === "minutes") meal.minutes[id] = { ...meal.minutes[id], [index]: Number(e.target.value) };
      else if (act === "done") {
        meal.done = e.target.checked ? [...meal.done, stepKey] : meal.done.filter((k) => k !== stepKey);
        e.target.closest("li").classList.toggle("done", e.target.checked);
        save();
        return;
      } else return;
      save();
      render();
    });
    root.addEventListener("click", (e) => {
      const button = e.target.closest("button[data-act]");
      if (!button) return;
      const { act, id, min, label, key: stepKey } = button.dataset;
      if (act === "print") return window.print();
      if (act === "shop") return options.onShop(chosen());
      if (act === "timer") {
        if (timers.has(stepKey)) timers.delete(stepKey);
        else timers.set(stepKey, { ends: Date.now() + Number(min) * 60000, minutes: Number(min), label });
        button.textContent = timerText(stepKey, Number(min));
        ticking ??= setInterval(tick, 1000);
        return;
      }
      if (act === "remove") toggle(id);
      if (act === "reset") meal = { ...meal, ids: [], done: [] };
      if (act === "now") {
        const plan = planMeal(chosen().map((r) => ({ id: r.id, title: r.title, steps: readSteps(r, meal.minutes[r.id]) })));
        const serve = new Date(Date.now() - plan[0].start * 60000 + 60000);
        meal.serve = `${String(serve.getHours()).padStart(2, "0")}:${String(serve.getMinutes()).padStart(2, "0")}`;
      }
      save();
      render();
    });
  }

  return { init, render, toggle, has, count: () => chosen().length };
})();
