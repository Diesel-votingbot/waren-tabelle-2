import http from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 4173);
const HOST = process.env.HOST || (process.env.RENDER ? "0.0.0.0" : "127.0.0.1");
const UEX_BASE = process.env.UEX_BASE || "https://api.uexcorp.uk/2.0";
const CLIENT_VERSION = process.env.CLIENT_VERSION || "sc-trade-bot/1.0.0";
const CACHE_MS = Number(process.env.CACHE_MS || 5 * 60 * 1000);

let priceCache = {
  fetchedAt: 0,
  payload: null
};

const mime = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8"
};

function sendJson(res, status, data) {
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store"
  });
  res.end(JSON.stringify(data));
}

function getShareUrls() {
  return [`http://localhost:${PORT}`];
}

function makeTerminalMap(terminals) {
  return new Map(terminals.map((terminal) => [Number(terminal.id), terminal]));
}

function normalizeRows(rows, terminalMap) {
  return rows.map((row) => ({
    id: row.id,
    terminalId: numberOrNull(row.id_terminal),
    commodity: row.commodity_name,
    commodityCode: row.commodity_code,
    terminal: row.terminal_name,
    terminalCode: row.terminal_code,
    system: terminalMap.get(Number(row.id_terminal))?.star_system_name || null,
    planet: terminalMap.get(Number(row.id_terminal))?.planet_name || null,
    orbit: terminalMap.get(Number(row.id_terminal))?.orbit_name || null,
    moon: terminalMap.get(Number(row.id_terminal))?.moon_name || null,
    city: terminalMap.get(Number(row.id_terminal))?.city_name || null,
    station: terminalMap.get(Number(row.id_terminal))?.space_station_name || null,
    outpost: terminalMap.get(Number(row.id_terminal))?.outpost_name || null,
    displayLocation: formatLocation(terminalMap.get(Number(row.id_terminal))),
    buyPrice: numberOrNull(row.price_buy),
    buyPriceAvg: numberOrNull(row.price_buy_avg),
    sellPrice: numberOrNull(row.price_sell),
    sellPriceAvg: numberOrNull(row.price_sell_avg),
    buyStockScu: numberOrNull(row.scu_buy),
    buyStockAvgScu: numberOrNull(row.scu_buy_avg),
    sellDemandScu: numberOrNull(row.scu_sell),
    sellDemandAvgScu: numberOrNull(row.scu_sell_avg),
    sellStockScu: numberOrNull(row.scu_sell_stock),
    sellStockAvgScu: numberOrNull(row.scu_sell_stock_avg),
    statusBuy: row.status_buy ?? null,
    statusSell: row.status_sell ?? null,
    containerSizes: row.container_sizes || "",
    quality: numberOrNull(row.quality),
    modifiedAt: timestampOrNull(row.date_modified)
  }));
}

function formatLocation(terminal) {
  if (!terminal) return null;
  return [
    terminal.star_system_name,
    terminal.planet_name || terminal.orbit_name,
    terminal.moon_name,
    terminal.city_name || terminal.space_station_name || terminal.outpost_name
  ].filter(Boolean).join(" / ");
}

function numberOrNull(value) {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function timestampOrNull(value) {
  const n = numberOrNull(value);
  return n ? new Date(n * 1000).toISOString() : null;
}

async function fetchPrices(force = false) {
  const now = Date.now();
  if (!force && priceCache.payload && now - priceCache.fetchedAt < CACHE_MS) {
    return { ...priceCache.payload, cached: true };
  }

  const headers = {
    accept: "application/json",
    "x-client-version": CLIENT_VERSION
  };
  const [pricesResponse, terminalsResponse] = await Promise.all([
    fetch(`${UEX_BASE}/commodities_prices_all`, { headers }),
    fetch(`${UEX_BASE}/terminals`, { headers })
  ]);

  if (!pricesResponse.ok) {
    throw new Error(`UEX prices returned HTTP ${pricesResponse.status}`);
  }
  if (!terminalsResponse.ok) {
    throw new Error(`UEX terminals returned HTTP ${terminalsResponse.status}`);
  }

  const [pricesJson, terminalsJson] = await Promise.all([
    pricesResponse.json(),
    terminalsResponse.json()
  ]);
  if (pricesJson.status !== "ok" || !Array.isArray(pricesJson.data)) {
    throw new Error(pricesJson.message || "Unexpected UEX prices response");
  }
  if (terminalsJson.status !== "ok" || !Array.isArray(terminalsJson.data)) {
    throw new Error(terminalsJson.message || "Unexpected UEX terminals response");
  }

  const terminalMap = makeTerminalMap(terminalsJson.data);
  const payload = {
    source: "UEX API 2.0 commodities_prices_all + terminals",
    sourceUrl: `${UEX_BASE}/commodities_prices_all`,
    fetchedAt: new Date().toISOString(),
    rows: normalizeRows(pricesJson.data, terminalMap)
  };
  priceCache = { fetchedAt: now, payload };
  return { ...payload, cached: false };
}

async function serveStatic(req, res) {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const safePath = url.pathname === "/" ? "/index.html" : url.pathname;
  const filePath = path.normalize(path.join(__dirname, "public", safePath));

  if (!filePath.startsWith(path.join(__dirname, "public"))) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }

  try {
    const body = await readFile(filePath);
    res.writeHead(200, {
      "content-type": mime[path.extname(filePath)] || "application/octet-stream",
      "cache-control": "no-store"
    });
    res.end(body);
  } catch {
    res.writeHead(404);
    res.end("Not found");
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);

  try {
    if (url.pathname === "/api/prices") {
      const force = url.searchParams.get("force") === "1";
      const payload = await fetchPrices(force);
      sendJson(res, 200, payload);
      return;
    }

    if (url.pathname === "/api/health") {
      sendJson(res, 200, { ok: true, cacheAgeMs: Date.now() - priceCache.fetchedAt });
      return;
    }

    if (url.pathname === "/api/share") {
      sendJson(res, 200, {
        name: "Waren Tabelle",
        port: PORT,
        host: HOST,
        urls: getShareUrls()
      });
      return;
    }

    await serveStatic(req, res);
  } catch (error) {
    sendJson(res, 502, {
      status: "error",
      message: error.message,
      hint: "Pruefe deine Internetverbindung oder ob die UEX API erreichbar ist."
    });
  }
});

server.listen(PORT, HOST, () => {
  console.log("Waren Tabelle laeuft.");
  console.log("Server ist nur lokal erreichbar; der oeffentliche Zugriff laeuft ausschliesslich ueber den Cloudflare-Tunnel.");
  for (const url of getShareUrls()) {
    console.log(`- ${url}`);
  }
});
