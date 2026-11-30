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

function escapeHtml(str) {
  return String(str ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function escapeJsSingleQuote(str) {
  return String(str ?? "").replaceAll("\\", "\\\\").replaceAll("'", "\\'");
}

function safeJsonParse(raw, fallback) {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw);
  } catch (_) {
    return fallback;
  }
}

async function fetchJsonSafe(url) {
  const sep = url.includes("?") ? "&" : "?";
  const res = await fetch(`${url}${sep}v=${Date.now()}`, { cache: "no-store" });
  if (!res.ok) {
    throw new Error(`Impossible de charger ${url} (HTTP ${res.status})`);
  }
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch (err) {
    throw new Error(`JSON invalide dans ${url} : ${err.message}`);
  }
}

function showLoadError(message) {
  const banner = document.getElementById("week-banner");
  const grid = document.getElementById("week-grid");
  if (banner) {
    banner.innerHTML = `<span>⚠️ <strong>Erreur de chargement</strong></span>`;
  }
  if (grid) {
    grid.innerHTML = `
      <article class="day-card">
        <div class="day-title">Problème de données</div>
        <div class="dish-meta">${escapeHtml(message)}</div>
      </article>
    `;
  }
}

// --- INITIALISATION ---
document.addEventListener("DOMContentLoaded", async () => {
  try {
    const [baseDishes, loadedHistory] = await Promise.all([
      fetchJsonSafe("data/dishes.json"),
      fetchJsonSafe("data/history.json")
    ]);

    historyWeeks = Array.isArray(loadedHistory) ? loadedHistory : [];
    const customDishes = safeJsonParse(localStorage.getItem(STORAGE_KEY_CUSTOM_DISHES), []);
    allDishes = [
      ...(Array.isArray(baseDishes) ? baseDishes : []),
      ...(Array.isArray(customDishes) ? customDishes : [])
    ];

    if (allDishes.length === 0) {
      showLoadError("Aucun plat trouvé dans data/dishes.json.");
      return;
    }

    // Semaine ISO actuelle
    const weekInput = document.getElementById("week-number");
    if (weekInput) {
      weekInput.value = getISOWeek(new Date());
    }

    setupNavigation();
    setupControls();
    populateCatalogFilters();

    const savedPlan = safeJsonParse(localStorage.getItem(STORAGE_KEY_PLAN), null);
    if (Array.isArray(savedPlan) && savedPlan.length === 7 && savedPlan.every(d => d && d.midi)) {
      currentPlan = savedPlan;
    } else {
      generateWeekPlan(false);
    }

    renderAll();
  } catch (err) {
    console.error(err);
    showLoadError(`${err.message}. Vérifie que data/dishes.json et data/history.json sont bien présents et valides.`);
    if (typeof showToast === "function") {
      showToast("Erreur de chargement des données");
    }
  }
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
  const sel = document.getElementById("season-select")?.value;
  if (sel && sel !== "Auto") return sel;
  const sem = parseInt(document.getElementById("week-number")?.value, 10) || 1;
  return getSeasonFromWeek(sem);
}

// --- NAVIGATION ---
function setupNavigation() {
  document.querySelectorAll(".tab-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".tab-btn").forEach(b => b.classList.remove("active"));
      document.querySelectorAll(".tab-panel").forEach(p => p.classList.remove("active"));
      btn.classList.add("active");
      document.getElementById(`tab-${btn.dataset.tab}`)?.classList.add("active");
      if (btn.dataset.tab === "shopping") renderShoppingList();
      if (btn.dataset.tab === "stats") renderStats();
    });
  });
}

// --- CONTRÔLES ---
function setupControls() {
  const noveltySlider = document.getElementById("novelty-slider");
  if (noveltySlider) {
    noveltySlider.addEventListener("input", () => {
      const valEl = document.getElementById("novelty-val");
      if (valEl) valEl.textContent = `${noveltySlider.value}%`;
    });
  }

  document.getElementById("btn-generate")?.addEventListener("click", () => {
    generateWeekPlan(false);
    showToast("Nouvelle semaine générée !");
  });

  document.getElementById("btn-reroll-unlocked")?.addEventListener("click", () => {
    generateWeekPlan(true);
    showToast("Jours non verrouillés régénérés !");
  });

  document.getElementById("btn-export-md")?.addEventListener("click", copyMenuToClipboard);
  document.getElementById("btn-print")?.addEventListener("click", () => window.print());

  // Courses
  document.getElementById("btn-add-custom")?.addEventListener("click", addCustomShoppingItem);
  document.getElementById("custom-item-input")?.addEventListener("keydown", e => {
    if (e.key === "Enter") addCustomShoppingItem();
  });
  document.getElementById("btn-copy-shopping")?.addEventListener("click", copyShoppingToClipboard);
  document.getElementById("btn-clear-checked")?.addEventListener("click", () => {
    localStorage.removeItem(STORAGE_KEY_CHECKED);
    renderShoppingList();
  });

  // Catalogue
  document.getElementById("catalog-search")?.addEventListener("input", renderCatalog);
  document.getElementById("catalog-cat-filter")?.addEventListener("change", renderCatalog);
  document.getElementById("catalog-season-filter")?.addEventListener("change", renderCatalog);
  document.getElementById("btn-open-add-modal")?.addEventListener("click", () => {
    document.getElementById("add-dish-modal")?.classList.remove("hidden");
  });

  document.getElementById("add-dish-form")?.addEventListener("submit", handleAddDish);

  // Fermeture modals
  document.querySelectorAll("[data-close], .modal-backdrop").forEach(el => {
    el.addEventListener("click", () => {
      document.querySelectorAll(".modal").forEach(m => m.classList.add("hidden"));
    });
  });

  document.getElementById("picker-search")?.addEventListener("input", renderPickerResults);
}

// --- ALGORITHME DE GÉNÉRATION INTELLIGENT ---
function weightedPick(pool, usedNames, noveltyRatio) {
  const sourcePool = pool.length > 0 ? pool : allDishes;
  const available = sourcePool.filter(d => !usedNames.has(d.name));
  const candidates = available.length > 0 ? available : sourcePool;

  const weights = candidates.map(d => {
    const isNew = d.category === "Nouveautés Inspirées" || (d.history_count || 0) === 0;
    const baseHist = Math.max(1, d.history_count || 1);
    if (isNew) {
      return Math.max(0.5, (noveltyRatio / 100) * 18);
    }
    return Math.max(0.1, baseHist * (1 - noveltyRatio / 120));
  });

  const total = weights.reduce((a, b) => a + b, 0);
  if (total <= 0) return candidates[0];
  let r = Math.random() * total;
  for (let i = 0; i < candidates.length; i++) {
    r -= weights[i];
    if (r <= 0) return candidates[i];
  }
  return candidates[candidates.length - 1];
}

function generateWeekPlan(keepLocked) {
  const season = getActiveSeason();
  const noveltyRatio = parseInt(document.getElementById("novelty-slider")?.value ?? "30", 10);
  const useBatch = Boolean(document.getElementById("opt-batch")?.checked);
  const fishTuesday = Boolean(document.getElementById("opt-fish-tuesday")?.checked);
  const includeEvening = Boolean(document.getElementById("opt-evening")?.checked);
  const basePortions = parseInt(document.getElementById("default-portions")?.value ?? "4", 10) || 4;

  const seasonalDishes = allDishes.filter(d => Array.isArray(d.seasons) && d.seasons.includes(season));
  const activePool = seasonalDishes.length > 0 ? seasonalDishes : allDishes;
  const usedNames = new Set();

  // Préserver les jours verrouillés
  const plan = DAYS.map((day, idx) => {
    if (keepLocked && currentPlan[idx] && currentPlan[idx].locked && currentPlan[idx].midi) {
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
    const satPool = activePool.filter(d => (useBatch ? d.two_day : true) && d.category !== "Poisson & Mer");
    const chosen = weightedPick(satPool.length ? satPool : activePool, usedNames, noveltyRatio);
    plan[0].midi = chosen;
    plan[0].side = pickSide(chosen);
    usedNames.add(chosen.name);
  }

  // 2. Dimanche midi (plat dominical / batch idéal pour Jeudi)
  if (!plan[1].midi) {
    const sunPool = activePool.filter(d => (useBatch ? d.two_day : true) && d.category !== "Poisson & Mer");
    const chosen = weightedPick(sunPool.length ? sunPool : activePool, usedNames, noveltyRatio);
    plan[1].midi = chosen;
    plan[1].side = pickSide(chosen);
    usedNames.add(chosen.name);
  }

  // 3. Mardi midi (rituel Poisson & Mer)
  if (!plan[3].midi) {
    const tuePool = fishTuesday
      ? activePool.filter(d => d.category === "Poisson & Mer" || d.protein === "Poisson")
      : activePool;
    const chosen = weightedPick(tuePool.length ? tuePool : activePool, usedNames, noveltyRatio);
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
      const wedPool = activePool.filter(d => d.category !== "Poisson & Mer");
      const chosen = weightedPick(wedPool.length ? wedPool : activePool, usedNames, noveltyRatio);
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
      const thuPool = activePool.filter(d => d.category !== "Poisson & Mer");
      const chosen = weightedPick(thuPool.length ? thuPool : activePool, usedNames, noveltyRatio);
      plan[5].midi = chosen;
      plan[5].side = pickSide(chosen);
      usedNames.add(chosen.name);
    }
  }

  // 6. Lundi & Vendredi midi (plats variés, pâtes, alsacien rapide...)
  [2, 6].forEach(idx => {
    if (!plan[idx].midi) {
      const pool = activePool.filter(d => !d.two_day || idx === 2);
      const chosen = weightedPick(pool.length ? pool : activePool, usedNames, noveltyRatio);
      plan[idx].midi = chosen;
      plan[idx].side = pickSide(chosen);
      usedNames.add(chosen.name);
    }
  });

  // 7. Repas du soir optionnels
  const eveningPool = activePool.filter(d => d.evening_ok);
  plan.forEach(slot => {
    if (includeEvening) {
      if (!slot.soir) {
        const exclude = new Set(slot.midi ? [slot.midi.name] : []);
        const ev = weightedPick(eveningPool.length ? eveningPool : activePool, exclude, 20);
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
  if (!dish || !Array.isArray(dish.sides) || dish.sides.length === 0) return "";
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
  const banner = document.getElementById("week-banner");
  if (!banner) return;
  const sem = escapeHtml(document.getElementById("week-number")?.value ?? "");
  const season = escapeHtml(getActiveSeason());
  const leftoverCount = currentPlan.filter(d => d.isLeftover).length;
  const totalGuests = currentPlan.reduce((sum, d) => sum + (d.guests || 0), 0);

  banner.innerHTML = `
    <span>📅 Semaine <strong>${sem}</strong> • Saison : <strong>${season}</strong></span>
    <span>♻️ ${leftoverCount} repas "restes" optimisés • 👥 ${totalGuests > 0 ? `+${totalGuests} invité(s) prévu(s)` : "Repas en famille"}</span>
  `;
}

function renderWeekGrid() {
  const grid = document.getElementById("week-grid");
  if (!grid) return;
  grid.innerHTML = "";

  currentPlan.forEach((slot, idx) => {
    const dish = slot.midi || { name: "Plat non défini", category: "", seasons: [], prep_time: 30 };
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
        <div class="day-title">${escapeHtml(slot.day)} ${badgeHtml}</div>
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
        <div class="dish-name">${escapeHtml(dish.name)}</div>
        <div class="dish-meta">
          ${slot.side ? `Accompagnement : <strong>${escapeHtml(slot.side)}</strong> • ` : ""}
          <span>${escapeHtml(dish.category || "")}</span>
        </div>
      </div>

      ${slot.soir ? `
        <div class="evening-box">
          <strong>🌙 Soir :</strong> ${escapeHtml(slot.soir.name)}
          <button class="icon-btn" style="float:right;width:24px;height:24px;font-size:0.75rem;" onclick="openPicker(${idx}, 'soir')" title="Changer le soir">✏️</button>
        </div>
      ` : ""}

      <div class="day-footer">
        <span class="dish-meta">⏱️ ~${escapeHtml(dish.prep_time || 30)} min</span>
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
  if (!currentPlan[idx]) return;
  currentPlan[idx].locked = !currentPlan[idx].locked;
  savePlan();
  renderWeekGrid();
};

window.rerollSingleDay = function(idx) {
  if (!currentPlan[idx] || !allDishes.length) return;
  const season = getActiveSeason();
  const noveltyRatio = parseInt(document.getElementById("novelty-slider")?.value ?? "30", 10);
  const used = new Set(currentPlan.map(d => d.midi?.name).filter(Boolean));
  const pool = allDishes.filter(d => Array.isArray(d.seasons) && d.seasons.includes(season));
  const chosen = weightedPick(pool.length ? pool : allDishes, used, noveltyRatio);

  currentPlan[idx].midi = chosen;
  currentPlan[idx].side = pickSide(chosen);
  currentPlan[idx].isLeftover = false;
  savePlan();
  renderAll();
};

window.updateGuests = function(idx, val) {
  if (!currentPlan[idx]) return;
  currentPlan[idx].guests = Math.max(0, parseInt(val, 10) || 0);
  savePlan();
  renderWeekBanner();
  renderShoppingList();
};

// --- PICKER MANUEL ---
window.openPicker = function(idx, slotType) {
  pickerTargetIndex = idx;
  pickerTargetSlot = slotType;
  const titleEl = document.getElementById("picker-title");
  if (titleEl && currentPlan[idx]) {
    titleEl.textContent = `Choisir un plat — ${currentPlan[idx].day} (${slotType})`;
  }
  const searchEl = document.getElementById("picker-search");
  if (searchEl) searchEl.value = "";
  renderPickerResults();
  document.getElementById("picker-modal")?.classList.remove("hidden");
};

function renderPickerResults() {
  const q = (document.getElementById("picker-search")?.value || "").toLowerCase().trim();
  const container = document.getElementById("picker-results");
  if (!container) return;

  const filtered = allDishes.filter(d =>
    (d.name || "").toLowerCase().includes(q) ||
    (d.category || "").toLowerCase().includes(q) ||
    (d.ingredients || []).some(i => i.toLowerCase().includes(q))
  );

  container.innerHTML = filtered.map(d => `
    <div class="picker-item" onclick="selectPickedDish('${escapeJsSingleQuote(d.name)}')">
      <div>
        <strong>${escapeHtml(d.name)}</strong>
        <div class="dish-meta">${escapeHtml(d.category || "")} • ${escapeHtml((d.seasons || []).join(", "))}</div>
      </div>
      <span class="pill">${d.history_count || 0}x</span>
    </div>
  `).join("");
}

window.selectPickedDish = function(dishName) {
  const dish = allDishes.find(d => d.name === dishName);
  if (!dish || pickerTargetIndex === null || !currentPlan[pickerTargetIndex]) return;

  if (pickerTargetSlot === "midi") {
    currentPlan[pickerTargetIndex].midi = dish;
    currentPlan[pickerTargetIndex].side = pickSide(dish);
    currentPlan[pickerTargetIndex].isLeftover = false;
  } else {
    currentPlan[pickerTargetIndex].soir = dish;
  }

  document.getElementById("picker-modal")?.classList.add("hidden");
  savePlan();
  renderAll();
};

// --- LISTE DE COURSES INTELLIGENTE ---
function categorizeIngredient(ing) {
  const low = String(ing || "").toLowerCase();
  if (/bœuf|poulet|porc|veau|canard|lapin|saucisse|lardon|jambon|merguez|chipolata|knack|palette|kassler|filet mignon|chair/.test(low)) return "🥩 Boucherie & Charcuterie";
  if (/poisson|cabillaud|saumon|truite|crevette|surimi|fruits de mer|thon/.test(low)) return "🐟 Poissonnerie";
  if (/carotte|courgette|aubergine|tomate|oignon|échalote|ail|poireau|chou|endive|épinard|pomme de terre|salade|champignon|poivron|citron/.test(low)) return "🥬 Fruits & Légumes";
  if (/crème|fromage|gruyère|parmesan|ricotta|reblochon|munster|beurre|lait|œuf|mozzarella|blanc/.test(low)) return "🧀 Crèmerie & Œufs";
  return "🥫 Épicerie, Pâtes & Féculents";
}

function renderShoppingList() {
  const basePortions = parseInt(document.getElementById("default-portions")?.value ?? "4", 10) || 4;
  const itemMap = new Map();

  currentPlan.forEach(slot => {
    if (!slot.isLeftover && slot.midi) {
      const mult = (basePortions + (slot.guests || 0)) / 4;
      (slot.midi.ingredients || []).forEach(ing => {
        const key = String(ing || "").trim();
        if (!key) return;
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
        const key = String(ing || "").trim();
        if (!key) return;
        const prev = itemMap.get(key) || { count: 0, meals: [] };
        prev.count += 1;
        prev.meals.push(`${slot.day} soir`);
        itemMap.set(key, prev);
      });
    }
  });

  // Articles ajoutés manuellement
  const extras = safeJsonParse(localStorage.getItem(STORAGE_KEY_SHOPPING_EXTRA), []);
  if (Array.isArray(extras)) {
    extras.forEach(ext => {
      if (ext) itemMap.set(ext, { count: 1, meals: ["Ajout manuel"], isExtra: true });
    });
  }

  const checked = safeJsonParse(localStorage.getItem(STORAGE_KEY_CHECKED), {});
  const grouped = {};

  itemMap.forEach((info, name) => {
    const cat = info.isExtra ? "📝 Ajouts manuels" : categorizeIngredient(name);
    if (!grouped[cat]) grouped[cat] = [];
    grouped[cat].push({ name, ...info });
  });

  const badgeEl = document.getElementById("shopping-badge");
  if (badgeEl) badgeEl.textContent = itemMap.size;

  const container = document.getElementById("shopping-container");
  if (!container) return;

  container.innerHTML = Object.entries(grouped).map(([cat, items]) => `
    <div class="shop-category">
      <h3>${escapeHtml(cat)}</h3>
      ${items.map(it => `
        <div class="shop-item">
          <label>
            <input type="checkbox" ${checked[it.name] ? "checked" : ""} onchange="toggleShopItem('${escapeJsSingleQuote(it.name)}', this.checked)" />
            <span>${escapeHtml(it.name)}</span>
          </label>
          <span class="shop-count" title="${escapeHtml(it.meals.join(", "))}">×${it.count}</span>
        </div>
      `).join("")}
    </div>
  `).join("");
}

window.toggleShopItem = function(name, isChecked) {
  const checked = safeJsonParse(localStorage.getItem(STORAGE_KEY_CHECKED), {});
  checked[name] = Boolean(isChecked);
  localStorage.setItem(STORAGE_KEY_CHECKED, JSON.stringify(checked));
};

function addCustomShoppingItem() {
  const input = document.getElementById("custom-item-input");
  if (!input) return;
  const val = input.value.trim();
  if (!val) return;
  const extras = safeJsonParse(localStorage.getItem(STORAGE_KEY_SHOPPING_EXTRA), []);
  const nextExtras = Array.isArray(extras) ? extras : [];
  if (!nextExtras.includes(val)) nextExtras.push(val);
  localStorage.setItem(STORAGE_KEY_SHOPPING_EXTRA, JSON.stringify(nextExtras));
  input.value = "";
  renderShoppingList();
}

// --- RÉPERTOIRE & AJOUT ---
function populateCatalogFilters() {
  const cats = [...new Set(allDishes.map(d => d.category).filter(Boolean))];
  const sel = document.getElementById("catalog-cat-filter");
  if (sel) {
    sel.innerHTML = `<option value="ALL">Toutes catégories</option>` +
      cats.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join("");
  }
  const countEl = document.getElementById("catalog-count");
  if (countEl) countEl.textContent = allDishes.length;
}

function renderCatalog() {
  const q = (document.getElementById("catalog-search")?.value || "").toLowerCase().trim();
  const cat = document.getElementById("catalog-cat-filter")?.value || "ALL";
  const season = document.getElementById("catalog-season-filter")?.value || "ALL";
  const listEl = document.getElementById("catalog-list");
  if (!listEl) return;

  const filtered = allDishes.filter(d => {
    const matchQ = !q || (d.name || "").toLowerCase().includes(q) || (d.ingredients || []).some(i => i.toLowerCase().includes(q));
    const matchCat = cat === "ALL" || d.category === cat;
    const matchSeason = season === "ALL" || (Array.isArray(d.seasons) && d.seasons.includes(season));
    return matchQ && matchCat && matchSeason;
  });

  listEl.innerHTML = filtered.map(d => `
    <div class="dish-card">
      <div class="dish-card-top">
        <strong>${escapeHtml(d.name)}</strong>
        <span class="pill">${d.history_count || 0}× mangé</span>
      </div>
      <div class="pill-row">
        <span class="pill">${escapeHtml(d.category || "")}</span>
        <span class="pill">${escapeHtml((d.seasons || []).join(" • "))}</span>
        ${d.two_day ? `<span class="pill" style="background:var(--accent-soft);color:#0a6e3d;">♻️ 2 repas</span>` : ""}
      </div>
      <p class="dish-meta">${escapeHtml(d.notes || "")}</p>
      <div class="dish-meta"><strong>Ingrédients :</strong> ${escapeHtml((d.ingredients || []).join(", "))}</div>
    </div>
  `).join("");
}

function handleAddDish(e) {
  e.preventDefault();
  const nameInput = document.getElementById("new-dish-name");
  const name = nameInput ? nameInput.value.trim() : "";
  if (!name) return;

  const seasons = [...document.querySelectorAll('input[name="new-season"]:checked')].map(el => el.value);
  const newDish = {
    name,
    category: document.getElementById("new-dish-cat")?.value || "Plat principal",
    protein: document.getElementById("new-dish-protein")?.value.trim() || "Autre",
    seasons: seasons.length ? seasons : ["Hiver", "Printemps", "Été", "Automne"],
    two_day: Boolean(document.getElementById("new-dish-twoday")?.checked),
    evening_ok: true,
    guest_ok: true,
    prep_time: 35,
    sides: (document.getElementById("new-dish-sides")?.value || "").split(",").map(s => s.trim()).filter(Boolean),
    ingredients: (document.getElementById("new-dish-ingredients")?.value || "").split(",").map(s => s.trim()).filter(Boolean),
    notes: "Plat ajouté manuellement.",
    history_count: 1
  };

  const customDishes = safeJsonParse(localStorage.getItem(STORAGE_KEY_CUSTOM_DISHES), []);
  const nextCustom = Array.isArray(customDishes) ? customDishes : [];
  nextCustom.push(newDish);
  localStorage.setItem(STORAGE_KEY_CUSTOM_DISHES, JSON.stringify(nextCustom));

  allDishes.push(newDish);
  populateCatalogFilters();
  renderCatalog();

  e.target.reset();
  document.getElementById("add-dish-modal")?.classList.add("hidden");
  showToast(`"${name}" ajouté à votre répertoire !`);
}

// --- STATISTIQUES ---
function renderStats() {
  const totalWeeks = historyWeeks.length;
  const totalMeals = historyWeeks.reduce((acc, w) => acc + (Array.isArray(w.meals) ? w.meals.length : 0), 0);
  const leftoverMeals = historyWeeks.reduce(
    (acc, w) => acc + (Array.isArray(w.meals) ? w.meals.filter(m => m && m.is_leftover).length : 0),
    0
  );
  const leftoverPct = totalMeals > 0 ? Math.round((leftoverMeals / totalMeals) * 100) : 0;

  const kpisEl = document.getElementById("stats-kpis");
  if (kpisEl) {
    kpisEl.innerHTML = `
      <div class="kpi-card"><div class="kpi-val">${totalWeeks}</div><div class="muted">Semaines analysées</div></div>
      <div class="kpi-card"><div class="kpi-val">${totalMeals}</div><div class="muted">Jours de menus archivés</div></div>
      <div class="kpi-card"><div class="kpi-val">${leftoverPct}%</div><div class="muted">Repas optimisés (restes)</div></div>
      <div class="kpi-card"><div class="kpi-val">${allDishes.length}</div><div class="muted">Recettes dans la base</div></div>
    `;
  }

  const top15 = [...allDishes]
    .filter(d => (d.history_count || 0) > 0)
    .sort((a, b) => (b.history_count || 0) - (a.history_count || 0))
    .slice(0, 15);
  const maxVal = top15[0]?.history_count || 1;

  const chartEl = document.getElementById("top-dishes-chart");
  if (chartEl) {
    chartEl.innerHTML = top15.map(d => `
      <div class="bar-row">
        <div class="bar-label"><span>${escapeHtml(d.name)}</span><span>${d.history_count}×</span></div>
        <div class="bar-track"><div class="bar-fill" style="width:${((d.history_count || 0) / maxVal) * 100}%"></div></div>
      </div>
    `).join("");
  }

  const histEl = document.getElementById("history-list");
  if (histEl) {
    histEl.innerHTML = historyWeeks.slice(0, 15).map(w => `
      <div class="history-item">
        <strong>Semaine ${escapeHtml(w.sem ?? "")} (${escapeHtml(w.year ?? "")})</strong> :
        ${(Array.isArray(w.meals) ? w.meals : []).map(m => `${escapeHtml((m.day || "").slice(0, 3))}. ${escapeHtml(m.midi || "")}`).join(" • ")}
      </div>
    `).join("");
  }
}

// --- EXPORTS ---
function copyMenuToClipboard() {
  const sem = document.getElementById("week-number")?.value ?? "";
  let text = `🍽️ MENU DE LA SEMAINE ${sem} (${getActiveSeason()})\n\n`;
  currentPlan.forEach(d => {
    const midiName = d.midi?.name || "-";
    text += `• ${d.day} midi : ${midiName}${d.side ? ` (${d.side})` : ""}${d.isLeftover ? " [Restes]" : ""}${d.guests > 0 ? ` [+${d.guests} invité(s)]` : ""}\n`;
    if (d.soir?.name) text += `  └ Soir : ${d.soir.name}\n`;
  });
  navigator.clipboard?.writeText(text).catch(() => {});
  showToast("Menu copié dans le presse-papier !");
}

function copyShoppingToClipboard() {
  const items = [...document.querySelectorAll("#shopping-container .shop-item")]
    .map(el => {
      const label = el.querySelector("span")?.textContent || "";
      const count = el.querySelector(".shop-count")?.textContent || "";
      return `- [ ] ${label} (${count})`;
    })
    .join("\n");
  navigator.clipboard?.writeText(`🛒 LISTE DE COURSES\n\n${items}`).catch(() => {});
  showToast("Liste de courses copiée !");
}

function showToast(msg) {
  const t = document.getElementById("toast");
  if (!t) return;
  t.textContent = msg;
  t.classList.remove("hidden");
  clearTimeout(window._toastTimer);
  window._toastTimer = setTimeout(() => t.classList.add("hidden"), 2800);
}
