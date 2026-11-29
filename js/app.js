const DAYS = ["Samedi", "Dimanche", "Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi"];
const STORAGE_KEY_PLAN = "menu_famille_plan_v1";
const STORAGE_KEY_CUSTOM_DISHES = "menu_famille_custom_dishes_v1";
const STORAGE_KEY_SHOPPING_EXTRA = "menu_famille_shopping_extra_v1";
const STORAGE_KEY_CHECKED = "menu_famille_shopping_checked_v1";

let allDishes = [];
let historyWeeks = [];
let currentPlan = [];
let pickerTargetIndex = null;
let pickerTargetSlot = "midi"; // "midi" ou "soir"

// --- INITIALISATION ---
document.addEventListener("DOMContentLoaded", async () => {
  const [dishesRes, historyRes] = await Promise.all([
    fetch("data/dishes.json"),
    fetch("data/history.json")
  ]);
  const baseDishes = await dishesRes.json();
  historyWeeks = await historyRes.json();

  const customDishes = JSON.parse(localStorage.getItem(STORAGE_KEY_CUSTOM_DISHES) || "[]");
  allDishes = [...baseDishes, ...customDishes];

  // Semaine ISO actuelle
  const currentIsoWeek = getISOWeek(new Date());
  document.getElementById("week-number").value = currentIsoWeek;

  setupNavigation();
  setupControls();
  populateCatalogFilters();

  const savedPlan = JSON.parse(localStorage.getItem(STORAGE_KEY_PLAN) || "null");
  if (savedPlan && savedPlan.length === 7) {
    currentPlan = savedPlan;
  } else {
    generateWeekPlan(false);
  }

  renderAll();
});

function getISOWeek(date) {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return Math.ceil((((d - yearStart) / 86400000) + 1) / 7);
}

function getSeasonFromWeek(sem) {
  if (sem >= 50 || sem <= 11) return "Hiver";
  if (sem >= 12 && sem <= 23) return "Printemps";
  if (sem >= 24 && sem <= 36) return "Été";
  return "Automne";
}

function getActiveSeason() {
  const sel = document.getElementById("season-select").value;
  if (sel !== "Auto") return sel;
  const sem = parseInt(document.getElementById("week-number").value, 10) || 1;
  return getSeasonFromWeek(sem);
}

// --- NAVIGATION ---
function setupNavigation() {
  document.querySelectorAll(".tab-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".tab-btn").forEach(b => b.classList.remove("active"));
      document.querySelectorAll(".tab-panel").forEach(p => p.classList.remove("active"));
      btn.classList.add("active");
      document.getElementById(`tab-${btn.dataset.tab}`).classList.add("active");
      if (btn.dataset.tab === "shopping") renderShoppingList();
      if (btn.dataset.tab === "stats") renderStats();
    });
  });
}

// --- CONTRÔLES ---
function setupControls() {
  const noveltySlider = document.getElementById("novelty-slider");
  noveltySlider.addEventListener("input", () => {
    document.getElementById("novelty-val").textContent = `${noveltySlider.value}%`;
  });

  document.getElementById("btn-generate").addEventListener("click", () => {
    generateWeekPlan(false);
    showToast("Nouvelle semaine générée !");
  });

  document.getElementById("btn-reroll-unlocked").addEventListener("click", () => {
    generateWeekPlan(true);
    showToast("Jours non verrouillés régénérés !");
  });

  document.getElementById("btn-export-md").addEventListener("click", copyMenuToClipboard);
  document.getElementById("btn-print").addEventListener("click", () => window.print());

  // Courses
  document.getElementById("btn-add-custom").addEventListener("click", addCustomShoppingItem);
  document.getElementById("custom-item-input").addEventListener("keydown", e => {
    if (e.key === "Enter") addCustomShoppingItem();
  });
  document.getElementById("btn-copy-shopping").addEventListener("click", copyShoppingToClipboard);
  document.getElementById("btn-clear-checked").addEventListener("click", () => {
    localStorage.removeItem(STORAGE_KEY_CHECKED);
    renderShoppingList();
  });

  // Catalogue
  document.getElementById("catalog-search").addEventListener("input", renderCatalog);
  document.getElementById("catalog-cat-filter").addEventListener("change", renderCatalog);
  document.getElementById("catalog-season-filter").addEventListener("change", renderCatalog);
  document.getElementById("btn-open-add-modal").addEventListener("click", () => {
    document.getElementById("add-dish-modal").classList.remove("hidden");
  });

  document.getElementById("add-dish-form").addEventListener("submit", handleAddDish);

  // Fermeture modals
  document.querySelectorAll("[data-close], .modal-backdrop").forEach(el => {
    el.addEventListener("click", () => {
      document.querySelectorAll(".modal").forEach(m => m.classList.add("hidden"));
    });
  });

  document.getElementById("picker-search").addEventListener("input", renderPickerResults);
}

// --- ALGORITHME DE GÉNÉRATION INTELLIGENT ---
function weightedPick(pool, usedNames, noveltyRatio) {
  const available = pool.filter(d => !usedNames.has(d.name));
  const candidates = available.length > 0 ? available : pool;

  const weights = candidates.map(d => {
    const isNew = d.category === "Nouveautés Inspirées" || (d.history_count || 0) === 0;
    const baseHist = Math.max(1, d.history_count || 1);
    if (isNew) {
      return Math.max(0.5, (noveltyRatio / 100) * 18);
    }
    return baseHist * (1 - noveltyRatio / 120);
  });

  const total = weights.reduce((a, b) => a + b, 0);
  let r = Math.random() * total;
  for (let i = 0; i < candidates.length; i++) {
    r -= weights[i];
    if (r <= 0) return candidates[i];
  }
  return candidates[candidates.length - 1];
}

function generateWeekPlan(keepLocked) {
  const season = getActiveSeason();
  const noveltyRatio = parseInt(document.getElementById("novelty-slider").value, 10);
  const useBatch = document.getElementById("opt-batch").checked;
  const fishTuesday = document.getElementById("opt-fish-tuesday").checked;
  const includeEvening = document.getElementById("opt-evening").checked;
  const basePortions = parseInt(document.getElementById("default-portions").value, 10) || 4;

  const seasonalDishes = allDishes.filter(d => d.seasons.includes(season));
  const usedNames = new Set();

  // Préserver les jours verrouillés
  const plan = DAYS.map((day, idx) => {
    if (keepLocked && currentPlan[idx] && currentPlan[idx].locked) {
      usedNames.add(currentPlan[idx].midi.name);
      return { ...currentPlan[idx] };
    }
    return {
      day,
      locked: false,
      isLeftover: false,
      guests: 0,
      portions: basePortions,
      midi: null,
      side: "",
      soir: null
    };
  });

  // 1. Samedi midi (plat batch idéal pour Mercredi)
  if (!plan[0].midi) {
    const satPool = seasonalDishes.filter(d => (useBatch ? d.two_day : true) && d.category !== "Poisson & Mer");
    const chosen = weightedPick(satPool.length ? satPool : seasonalDishes, usedNames, noveltyRatio);
    plan[0].midi = chosen;
    plan[0].side = pickSide(chosen);
    usedNames.add(chosen.name);
  }

  // 2. Dimanche midi (plat dominical / batch idéal pour Jeudi)
  if (!plan[1].midi) {
    const sunPool = seasonalDishes.filter(d => (useBatch ? d.two_day : true) && d.category !== "Poisson & Mer");
    const chosen = weightedPick(sunPool.length ? sunPool : seasonalDishes, usedNames, noveltyRatio);
    plan[1].midi = chosen;
    plan[1].side = pickSide(chosen);
    usedNames.add(chosen.name);
  }

  // 3. Mardi midi (rituel Poisson & Mer)
  if (!plan[3].midi) {
    const tuePool = fishTuesday
      ? seasonalDishes.filter(d => d.category === "Poisson & Mer" || d.protein === "Poisson")
      : seasonalDishes;
    const chosen = weightedPick(tuePool.length ? tuePool : seasonalDishes, usedNames, noveltyRatio);
    plan[3].midi = chosen;
    plan[3].side = pickSide(chosen);
    usedNames.add(chosen.name);
  }

  // 4. Mercredi midi (Restes de Samedi si option batch active et plat compatible)
  if (!plan[4].midi) {
    if (useBatch && plan[0].midi && plan[0].midi.two_day) {
      plan[4].midi = plan[0].midi;
      plan[4].side = pickSide(plan[0].midi, plan[0].side);
      plan[4].isLeftover = true;
    } else {
      const wedPool = seasonalDishes.filter(d => d.category !== "Poisson & Mer");
      const chosen = weightedPick(wedPool, usedNames, noveltyRatio);
      plan[4].midi = chosen;
      plan[4].side = pickSide(chosen);
      usedNames.add(chosen.name);
    }
  }

  // 5. Jeudi midi (Restes de Dimanche si option batch active et plat compatible)
  if (!plan[5].midi) {
    if (useBatch && plan[1].midi && plan[1].midi.two_day) {
      plan[5].midi = plan[1].midi;
      plan[5].side = pickSide(plan[1].midi, plan[1].side);
      plan[5].isLeftover = true;
    } else {
      const thuPool = seasonalDishes.filter(d => d.category !== "Poisson & Mer");
      const chosen = weightedPick(thuPool, usedNames, noveltyRatio);
      plan[5].midi = chosen;
      plan[5].side = pickSide(chosen);
      usedNames.add(chosen.name);
    }
  }

  // 6. Lundi & Vendredi midi (plats variés, pâtes, alsacien rapide...)
  [2, 6].forEach(idx => {
    if (!plan[idx].midi) {
      const pool = seasonalDishes.filter(d => !d.two_day || idx === 2);
      const chosen = weightedPick(pool.length ? pool : seasonalDishes, usedNames, noveltyRatio);
      plan[idx].midi = chosen;
      plan[idx].side = pickSide(chosen);
      usedNames.add(chosen.name);
    }
  });

  // 7. Repas du soir optionnels
  const eveningPool = seasonalDishes.filter(d => d.evening_ok);
  plan.forEach((slot, idx) => {
    if (includeEvening) {
      if (!slot.soir) {
        const ev = weightedPick(eveningPool.length ? eveningPool : seasonalDishes, new Set([slot.midi.name]), 20);
        slot.soir = ev;
      }
    } else {
      slot.soir = null;
    }
  });

  currentPlan = plan;
  savePlan();
  renderAll();
}

function pickSide(dish, avoidSide = "") {
  if (!dish.sides || dish.sides.length === 0) return "";
  const alternatives = dish.sides.filter(s => s !== avoidSide);
  const list = alternatives.length > 0 ? alternatives : dish.sides;
  return list[Math.floor(Math.random() * list.length)];
}

function savePlan() {
  localStorage.setItem(STORAGE_KEY_PLAN, JSON.stringify(currentPlan));
}

// --- RENDU DE LA SEMAINE ---
function renderAll() {
  renderWeekBanner();
  renderWeekGrid();
  renderCatalog();
  renderShoppingList();
}

function renderWeekBanner() {
  const sem = document.getElementById("week-number").value;
  const season = getActiveSeason();
  const leftoverCount = currentPlan.filter(d => d.isLeftover).length;
  const totalGuests = currentPlan.reduce((sum, d) => sum + (d.guests || 0), 0);

  document.getElementById("week-banner").innerHTML = `
    <span>📅 Semaine <strong>${sem}</strong> • Saison : <strong>${season}</strong></span>
    <span>♻️ ${leftoverCount} repas "restes" optimisés • 👥 ${totalGuests > 0 ? `+${totalGuests} invité(s) prévu(s)` : "Repas en famille"}</span>
  `;
}

function renderWeekGrid() {
  const grid = document.getElementById("week-grid");
  grid.innerHTML = "";

  currentPlan.forEach((slot, idx) => {
    const dish = slot.midi;
    const isFish = dish.category === "Poisson & Mer" || dish.protein === "Poisson";
    const isNew = dish.category === "Nouveautés Inspirées" || (dish.history_count || 0) === 0;

    let badgeHtml = "";
    if (slot.isLeftover) badgeHtml = `<span class="day-tag leftover">♻️ Restes</span>`;
    else if (isFish) badgeHtml = `<span class="day-tag fish">🐟 Poisson</span>`;
    else if (isNew) badgeHtml = `<span class="day-tag new">✨ Nouveauté</span>`;

    const card = document.createElement("article");
    card.className = `day-card ${slot.locked ? "locked" : ""} ${slot.isLeftover ? "leftover-card" : ""}`;

    card.innerHTML = `
      <div class="day-header">
        <div class="day-title">${slot.day} ${badgeHtml}</div>
        <div class="day-tools">
          <button class="icon-btn ${slot.locked ? "active" : ""}" title="Verrouiller ce jour" onclick="toggleLock(${idx})">
            ${slot.locked ? "🔒" : "🔓"}
          </button>
          <button class="icon-btn" title="Changer ce plat aléatoirement" onclick="rerollSingleDay(${idx})">🎲</button>
          <button class="icon-btn" title="Choisir dans la liste" onclick="openPicker(${idx}, 'midi')">✏️</button>
        </div>
      </div>

      <div class="meal-block">
        <label>Midi</label>
        <div class="dish-name">${dish.name}</div>
        <div class="dish-meta">
          ${slot.side ? `Accompagnement : <strong>${slot.side}</strong> • ` : ""}
          <span>${dish.category}</span>
        </div>
      </div>

      ${slot.soir ? `
        <div class="evening-box">
          <strong>🌙 Soir :</strong> ${slot.soir.name}
          <button class="icon-btn" style="float:right;width:24px;height:24px;font-size:0.75rem;" onclick="openPicker(${idx}, 'soir')" title="Changer le soir">✏️</button>
        </div>
      ` : ""}

      <div class="day-footer">
        <span class="dish-meta">⏱️ ~${dish.prep_time || 30} min</span>
        <div class="guests-control">
          <label for="guests-${idx}">+ Invités :</label>
          <input type="number" id="guests-${idx}" min="0" max="20" value="${slot.guests || 0}" onchange="updateGuests(${idx}, this.value)" />
        </div>
      </div>
    `;

    grid.appendChild(card);
  });
}

window.toggleLock = function(idx) {
  currentPlan[idx].locked = !currentPlan[idx].locked;
  savePlan();
  renderWeekGrid();
};

window.rerollSingleDay = function(idx) {
  const season = getActiveSeason();
  const noveltyRatio = parseInt(document.getElementById("novelty-slider").value, 10);
  const used = new Set(currentPlan.map(d => d.midi.name));
  const pool = allDishes.filter(d => d.seasons.includes(season));
  const chosen = weightedPick(pool.length ? pool : allDishes, used, noveltyRatio);

  currentPlan[idx].midi = chosen;
  currentPlan[idx].side = pickSide(chosen);
  currentPlan[idx].isLeftover = false;
  savePlan();
  renderAll();
};

window.updateGuests = function(idx, val) {
  currentPlan[idx].guests = Math.max(0, parseInt(val, 10) || 0);
  savePlan();
  renderWeekBanner();
  renderShoppingList();
};

// --- PICKER MANUEL ---
window.openPicker = function(idx, slotType) {
  pickerTargetIndex = idx;
  pickerTargetSlot = slotType;
  document.getElementById("picker-title").textContent = `Choisir un plat — ${currentPlan[idx].day} (${slotType})`;
  document.getElementById("picker-search").value = "";
  renderPickerResults();
  document.getElementById("picker-modal").classList.remove("hidden");
};

function renderPickerResults() {
  const q = document.getElementById("picker-search").value.toLowerCase().trim();
  const container = document.getElementById("picker-results");
  const filtered = allDishes.filter(d =>
    d.name.toLowerCase().includes(q) ||
    d.category.toLowerCase().includes(q) ||
    (d.ingredients || []).some(i => i.toLowerCase().includes(q))
  );

  container.innerHTML = filtered.map(d => `
    <div class="picker-item" onclick="selectPickedDish('${d.name.replace(/'/g, "\\'")}')">
      <div>
        <strong>${d.name}</strong>
        <div class="dish-meta">${d.category} • ${d.seasons.join(", ")}</div>
      </div>
      <span class="pill">${d.history_count || 0}x</span>
    </div>
  `).join("");
}

window.selectPickedDish = function(dishName) {
  const dish = allDishes.find(d => d.name === dishName);
  if (!dish || pickerTargetIndex === null) return;

  if (pickerTargetSlot === "midi") {
    currentPlan[pickerTargetIndex].midi = dish;
    currentPlan[pickerTargetIndex].side = pickSide(dish);
    currentPlan[pickerTargetIndex].isLeftover = false;
  } else {
    currentPlan[pickerTargetIndex].soir = dish;
  }

  document.getElementById("picker-modal").classList.add("hidden");
  savePlan();
  renderAll();
};

// --- LISTE DE COURSES INTELLIGENTE ---
function categorizeIngredient(ing) {
  const low = ing.toLowerCase();
  if (/bœuf|poulet|porc|veau|canard|lapin|saucisse|lardon|jambon|merguez|chipolata|knack|palette|kassler|filet mignon|chair/.test(low)) return "🥩 Boucherie & Charcuterie";
  if (/poisson|cabillaud|saumon|truite|crevette|surimi|fruits de mer|thon/.test(low)) return "🐟 Poissonnerie";
  if (/carotte|courgette|aubergine|tomate|oignon|échalote|ail|poireau|chou|endive|épinard|pomme de terre|salade|champignon|poivron|citron/.test(low)) return "🥬 Fruits & Légumes";
  if (/crème|fromage|gruyère|parmesan|ricotta|reblochon|munster|beurre|lait|œuf|mozzarella|blanc/.test(low)) return "🧀 Crèmerie & Œufs";
  return "🥫 Épicerie, Pâtes & Féculents";
}

function renderShoppingList() {
  const basePortions = parseInt(document.getElementById("default-portions").value, 10) || 4;
  const itemMap = new Map();

  currentPlan.forEach(slot => {
    // On ne rachète pas les ingrédients si c'est un jour de restes déjà cuisiné !
    if (!slot.isLeftover && slot.midi) {
      const mult = (basePortions + (slot.guests || 0)) / 4;
      (slot.midi.ingredients || []).forEach(ing => {
        const key = ing.trim();
        const prev = itemMap.get(key) || { count: 0, meals: [] };
        prev.count += Math.max(1, Math.round(mult * 10) / 10);
        if (!prev.meals.includes(slot.day)) prev.meals.push(slot.day);
        itemMap.set(key, prev);
      });
      if (slot.side && slot.side !== "(Plat complet)" && !slot.side.includes("inclus")) {
        const sideKey = slot.side.replace(/\(.*\)/, "").trim();
        if (sideKey) {
          const prev = itemMap.get(sideKey) || { count: 0, meals: [] };
          prev.count += 1;
          if (!prev.meals.includes(slot.day)) prev.meals.push(slot.day);
          itemMap.set(sideKey, prev);
        }
      }
    }
    if (slot.soir) {
      (slot.soir.ingredients || []).forEach(ing => {
        const key = ing.trim();
        const prev = itemMap.get(key) || { count: 0, meals: [] };
        prev.count += 1;
        prev.meals.push(`${slot.day} soir`);
        itemMap.set(key, prev);
      });
    }
  });

  // Articles ajoutés manuellement
  const extras = JSON.parse(localStorage.getItem(STORAGE_KEY_SHOPPING_EXTRA) || "[]");
  extras.forEach(ext => {
    itemMap.set(ext, { count: 1, meals: ["Ajout manuel"], isExtra: true });
  });

  const checked = JSON.parse(localStorage.getItem(STORAGE_KEY_CHECKED) || "{}");
  const grouped = {};

  itemMap.forEach((info, name) => {
    const cat = info.isExtra ? "📝 Ajouts manuels" : categorizeIngredient(name);
    if (!grouped[cat]) grouped[cat] = [];
    grouped[cat].push({ name, ...info });
  });

  document.getElementById("shopping-badge").textContent = itemMap.size;

  const container = document.getElementById("shopping-container");
  container.innerHTML = Object.entries(grouped).map(([cat, items]) => `
    <div class="shop-category">
      <h3>${cat}</h3>
      ${items.map(it => `
        <div class="shop-item">
          <label>
            <input type="checkbox" ${checked[it.name] ? "checked" : ""} onchange="toggleShopItem('${it.name.replace(/'/g, "\\'")}', this.checked)" />
            <span>${it.name}</span>
          </label>
          <span class="shop-count" title="${it.meals.join(", ")}">×${it.count}</span>
        </div>
      `).join("")}
    </div>
  `).join("");
}

window.toggleShopItem = function(name, isChecked) {
  const checked = JSON.parse(localStorage.getItem(STORAGE_KEY_CHECKED) || "{}");
  checked[name] = isChecked;
  localStorage.setItem(STORAGE_KEY_CHECKED, JSON.stringify(checked));
};

function addCustomShoppingItem() {
  const input = document.getElementById("custom-item-input");
  const val = input.value.trim();
  if (!val) return;
  const extras = JSON.parse(localStorage.getItem(STORAGE_KEY_SHOPPING_EXTRA) || "[]");
  if (!extras.includes(val)) extras.push(val);
  localStorage.setItem(STORAGE_KEY_SHOPPING_EXTRA, JSON.stringify(extras));
  input.value = "";
  renderShoppingList();
}

// --- RÉPERTOIRE & AJOUT ---
function populateCatalogFilters() {
  const cats = [...new Set(allDishes.map(d => d.category))];
  const sel = document.getElementById("catalog-cat-filter");
  sel.innerHTML = `<option value="ALL">Toutes catégories</option>` +
    cats.map(c => `<option value="${c}">${c}</option>`).join("");
  document.getElementById("catalog-count").textContent = allDishes.length;
}

function renderCatalog() {
  const q = document.getElementById("catalog-search").value.toLowerCase().trim();
  const cat = document.getElementById("catalog-cat-filter").value;
  const season = document.getElementById("catalog-season-filter").value;

  const filtered = allDishes.filter(d => {
    const matchQ = !q || d.name.toLowerCase().includes(q) || (d.ingredients || []).some(i => i.toLowerCase().includes(q));
    const matchCat = cat === "ALL" || d.category === cat;
    const matchSeason = season === "ALL" || d.seasons.includes(season);
    return matchQ && matchCat && matchSeason;
  });

  document.getElementById("catalog-list").innerHTML = filtered.map(d => `
    <div class="dish-card">
      <div class="dish-card-top">
        <strong>${d.name}</strong>
        <span class="pill">${d.history_count || 0}× mangé</span>
      </div>
      <div class="pill-row">
        <span class="pill">${d.category}</span>
        <span class="pill">${d.seasons.join(" • ")}</span>
        ${d.two_day ? `<span class="pill" style="background:var(--accent-soft);color:#0a6e3d;">♻️ 2 repas</span>` : ""}
      </div>
      <p class="dish-meta">${d.notes || ""}</p>
      <div class="dish-meta"><strong>Ingrédients :</strong> ${(d.ingredients || []).join(", ")}</div>
    </div>
  `).join("");
}

function handleAddDish(e) {
  e.preventDefault();
  const name = document.getElementById("new-dish-name").value.trim();
  if (!name) return;

  const seasons = [...document.querySelectorAll('input[name="new-season"]:checked')].map(el => el.value);
  const newDish = {
    name,
    category: document.getElementById("new-dish-cat").value,
    protein: document.getElementById("new-dish-protein").value.trim() || "Autre",
    seasons: seasons.length ? seasons : ["Hiver", "Printemps", "Été", "Automne"],
    two_day: document.getElementById("new-dish-twoday").checked,
    evening_ok: true,
    guest_ok: true,
    prep_time: 35,
    sides: document.getElementById("new-dish-sides").value.split(",").map(s => s.trim()).filter(Boolean),
    ingredients: document.getElementById("new-dish-ingredients").value.split(",").map(s => s.trim()).filter(Boolean),
    notes: "Plat ajouté manuellement.",
    history_count: 1
  };

  const customDishes = JSON.parse(localStorage.getItem(STORAGE_KEY_CUSTOM_DISHES) || "[]");
  customDishes.push(newDish);
  localStorage.setItem(STORAGE_KEY_CUSTOM_DISHES, JSON.stringify(customDishes));

  allDishes.push(newDish);
  populateCatalogFilters();
  renderCatalog();

  e.target.reset();
  document.getElementById("add-dish-modal").classList.add("hidden");
  showToast(`"${name}" ajouté à votre répertoire !`);
}

// --- STATISTIQUES ---
function renderStats() {
  const totalWeeks = historyWeeks.length;
  const totalMeals = historyWeeks.reduce((acc, w) => acc + w.meals.length, 0);
  const leftoverMeals = historyWeeks.reduce((acc, w) => acc + w.meals.filter(m => m.is_leftover).length, 0);

  document.getElementById("stats-kpis").innerHTML = `
    <div class="kpi-card"><div class="kpi-val">${totalWeeks}</div><div class="muted">Semaines analysées</div></div>
    <div class="kpi-card"><div class="kpi-val">${totalMeals}</div><div class="muted">Jours de menus archivés</div></div>
    <div class="kpi-card"><div class="kpi-val">${Math.round((leftoverMeals / totalMeals) * 100)}%</div><div class="muted">Repas optimisés (restes)</div></div>
    <div class="kpi-card"><div class="kpi-val">${allDishes.length}</div><div class="muted">Recettes dans la base</div></div>
  `;

  const top15 = [...allDishes]
    .filter(d => (d.history_count || 0) > 0)
    .sort((a, b) => b.history_count - a.history_count)
    .slice(0, 15);
  const maxVal = top15[0]?.history_count || 1;

  document.getElementById("top-dishes-chart").innerHTML = top15.map(d => `
    <div class="bar-row">
      <div class="bar-label"><span>${d.name}</span><span>${d.history_count}×</span></div>
      <div class="bar-track"><div class="bar-fill" style="width:${(d.history_count / maxVal) * 100}%"></div></div>
    </div>
  `).join("");

  document.getElementById("history-list").innerHTML = historyWeeks.slice(0, 15).map(w => `
    <div class="history-item">
      <strong>Semaine ${w.sem} (${w.year})</strong> :
      ${w.meals.map(m => `${m.day.slice(0,3)}. ${m.midi}`).join(" • ")}
    </div>
  `).join("");
}

// --- EXPORTS ---
function copyMenuToClipboard() {
  const sem = document.getElementById("week-number").value;
  let text = `🍽️ MENU DE LA SEMAINE ${sem} (${getActiveSeason()})\n\n`;
  currentPlan.forEach(d => {
    text += `• ${d.day} midi : ${d.midi.name}${d.side ? ` (${d.side})` : ""}${d.isLeftover ? " [Restes]" : ""}${d.guests > 0 ? ` [+${d.guests} invité(s)]` : ""}\n`;
    if (d.soir) text += `  └ Soir : ${d.soir.name}\n`;
  });
  navigator.clipboard.writeText(text);
  showToast("Menu copié dans le presse-papier !");
}

function copyShoppingToClipboard() {
  const items = [...document.querySelectorAll("#shopping-container .shop-item")]
    .map(el => `- [ ] ${el.querySelector("span").textContent} (${el.querySelector(".shop-count").textContent})`)
    .join("\n");
  navigator.clipboard.writeText(`🛒 LISTE DE COURSES\n\n${items}`);
  showToast("Liste de courses copiée !");
}

function showToast(msg) {
  const t = document.getElementById("toast");
  t.textContent = msg;
  t.classList.remove("hidden");
  clearTimeout(window._toastTimer);
  window._toastTimer = setTimeout(() => t.classList.add("hidden"), 2800);
}
