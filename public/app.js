const state = {
  rows: [],
  filtered: [],
  sortKey: "modifiedAt",
  sortDir: "desc",
  timer: null
};

const els = {
  statusDot: document.querySelector("#statusDot"),
  statusText: document.querySelector("#statusText"),
  searchInput: document.querySelector("#searchInput"),
  modeSelect: document.querySelector("#modeSelect"),
  systemSelect: document.querySelector("#systemSelect"),
  minStockInput: document.querySelector("#minStockInput"),
  refreshSelect: document.querySelector("#refreshSelect"),
  refreshButton: document.querySelector("#refreshButton"),
  rowCount: document.querySelector("#rowCount"),
  buyableCount: document.querySelector("#buyableCount"),
  sellableCount: document.querySelector("#sellableCount"),
  updatedAt: document.querySelector("#updatedAt"),
  tbody: document.querySelector("#priceRows"),
  emptyState: document.querySelector("#emptyState")
};

function formatNumber(value, decimals = 0) {
  if (value === null || value === undefined) return "-";
  return new Intl.NumberFormat("de-DE", {
    maximumFractionDigits: decimals,
    minimumFractionDigits: decimals
  }).format(value);
}

function formatTime(value) {
  if (!value) return "-";
  return new Intl.DateTimeFormat("de-DE", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit"
  }).format(new Date(value));
}

function setStatus(text, type = "") {
  els.statusText.textContent = text;
  els.statusDot.className = `dot ${type}`.trim();
}

function matchesMode(row, mode, minStock) {
  if (mode === "buyable") return (row.buyStockScu || 0) >= minStock && row.buyPrice;
  if (mode === "sellable") return (row.sellDemandScu || 0) >= minStock && row.sellPrice;
  if (mode === "profitable") return row.sellPrice && row.buyPrice && row.sellPrice > row.buyPrice;
  return Math.max(row.buyStockScu || 0, row.sellDemandScu || 0, row.sellStockScu || 0) >= minStock;
}

function applyFilters() {
  const query = els.searchInput.value.trim().toLowerCase();
  const mode = els.modeSelect.value;
  const system = els.systemSelect.value;
  const minStock = Number(els.minStockInput.value || 0);

  state.filtered = state.rows.filter((row) => {
    const haystack = [
      row.commodity,
      row.commodityCode,
      row.terminal,
      row.terminalCode,
      row.system,
      row.planet,
      row.orbit,
      row.moon,
      row.city,
      row.station,
      row.outpost
    ].filter(Boolean).join(" ").toLowerCase();
    return (!query || haystack.includes(query)) &&
      (system === "all" || row.system === system) &&
      matchesMode(row, mode, minStock);
  });

  sortRows();
  render();
}

function sortRows() {
  const { sortKey, sortDir } = state;
  const dir = sortDir === "asc" ? 1 : -1;
  state.filtered.sort((a, b) => {
    const av = a[sortKey] ?? "";
    const bv = b[sortKey] ?? "";
    if (typeof av === "number" && typeof bv === "number") return (av - bv) * dir;
    return String(av).localeCompare(String(bv), "de") * dir;
  });
}

function render() {
  els.rowCount.textContent = formatNumber(state.filtered.length);
  els.buyableCount.textContent = formatNumber(state.rows.filter((row) => row.buyPrice && row.buyStockScu).length);
  els.sellableCount.textContent = formatNumber(state.rows.filter((row) => row.sellPrice && row.sellDemandScu).length);

  const rows = state.filtered.slice(0, 1000).map((row) => `
    <tr>
      <td><strong>${escapeHtml(row.commodity || "-")}</strong><br><span class="code">${escapeHtml(row.commodityCode || "")}</span></td>
      <td>${escapeHtml(row.terminal || "-")}<br><span class="code">${escapeHtml(row.terminalCode || "")}</span></td>
      <td><strong>${escapeHtml(row.system || "-")}</strong><br><span class="code">${escapeHtml(row.displayLocation || "")}</span></td>
      <td class="${row.buyPrice ? "good" : ""}">${formatNumber(row.buyPrice, 2)}</td>
      <td class="${row.sellPrice ? "warn" : ""}">${formatNumber(row.sellPrice, 2)}</td>
      <td>${formatNumber(row.buyStockScu, 0)}</td>
      <td>${formatNumber(row.sellDemandScu, 0)}</td>
      <td>${formatNumber(row.sellStockScu, 0)}</td>
      <td>${formatTime(row.modifiedAt)}</td>
    </tr>
  `).join("");

  els.tbody.innerHTML = rows;
  els.emptyState.hidden = state.filtered.length > 0;
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "\"": "&quot;",
    "'": "&#039;"
  }[char]));
}

async function loadPrices(force = false) {
  setStatus("Lade UEX-Daten...", "");
  const response = await fetch(`/api/prices${force ? "?force=1" : ""}`);
  const data = await response.json();

  if (!response.ok) {
    throw new Error(data.message || "API Fehler");
  }

  state.rows = data.rows;
  els.updatedAt.textContent = formatTime(data.fetchedAt);
  setStatus(data.cached ? "Aktuell aus lokalem Cache" : "UEX-Daten geladen", "ok");
  applyFilters();
}

function scheduleRefresh() {
  if (state.timer) clearInterval(state.timer);
  const seconds = Number(els.refreshSelect.value);
  if (seconds > 0) {
    state.timer = setInterval(() => loadPrices(false).catch(showError), seconds * 1000);
  }
}

function showError(error) {
  setStatus(error.message, "error");
}

els.searchInput.addEventListener("input", applyFilters);
els.modeSelect.addEventListener("change", applyFilters);
els.systemSelect.addEventListener("change", applyFilters);
els.minStockInput.addEventListener("input", applyFilters);
els.refreshButton.addEventListener("click", () => loadPrices(true).catch(showError));
els.refreshSelect.addEventListener("change", scheduleRefresh);

document.querySelectorAll("th[data-sort]").forEach((th) => {
  th.addEventListener("click", () => {
    const key = th.dataset.sort;
    if (state.sortKey === key) {
      state.sortDir = state.sortDir === "asc" ? "desc" : "asc";
    } else {
      state.sortKey = key;
      state.sortDir = "asc";
    }
    applyFilters();
  });
});

scheduleRefresh();
loadPrices(false).catch(showError);
