/**
 * API local só para desenvolver a tela.
 * Os registros são de exemplo e não são o histórico do bot.
 *
 *   node dev/example-api.mjs
 *   EMPTY=1 node dev/example-api.mjs
 *   LEGACY=1 node dev/example-api.mjs   (sem as rotas novas, como a API publicada hoje)
 */
import { createServer } from "node:http";
import { pathToFileURL } from "node:url";

import { deriveSummary, matchesFilters, normalizeOrder, normalizeTrade } from "../js/api.js";
import { sampleOrders, sampleStatus, sampleSummary, sampleTrades } from "../js/sample-data.js";
import { sampleLive } from "../js/sample-live.js";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Accept, Content-Type",
  "Content-Type": "application/json; charset=utf-8",
  "X-Example-Data": "true",
  "Cache-Control": "no-store",
};

function filtersFrom(url) {
  return {
    mode: url.searchParams.get("mode") || "",
    market: url.searchParams.get("market") || "",
    symbol: url.searchParams.get("symbol") || "",
    strategy: url.searchParams.get("strategy") || "",
    from: url.searchParams.get("from") || "",
    to: url.searchParams.get("to") || "",
  };
}

function filteredRaw(records, filters, normalize) {
  return records.filter((raw) => {
    const record = normalize(raw);
    return record && matchesFilters(record, filters);
  });
}

function summaryBody(filters, empty) {
  if (empty) {
    return {
      example: true,
      gains_quote: 0,
      losses_quote: 0,
      net_quote: 0,
      closed_trades: 0,
      winning_trades: 0,
      losing_trades: 0,
      win_rate: null,
    };
  }

  const onlyMode = !filters.market && !filters.symbol && !filters.strategy && !filters.from && !filters.to && filters.mode;
  if (onlyMode) return sampleSummary(filters.mode);

  const trades = filteredRaw(sampleTrades(), filters, normalizeTrade).map(normalizeTrade);
  const derived = deriveSummary(trades);
  return {
    example: true,
    mode: filters.mode,
    gains_quote: derived.gainsQuote,
    losses_quote: derived.lossesQuote,
    net_quote: derived.netQuote,
    closed_trades: derived.closedTrades,
    winning_trades: derived.winningTrades,
    losing_trades: derived.losingTrades,
    win_rate: derived.winRate,
  };
}

function emptyOverview() {
  const zero = { gains_quote: 0, losses_quote: 0, net_quote: 0, closed_trades: 0, winning_trades: 0, losing_trades: 0, win_rate: null };
  return {
    example: true,
    server_time: new Date().toISOString(),
    mode: "dry_run",
    instance: null,
    online: false,
    instances: [],
    totals: zero,
    today: zero,
    positions: [],
    pairs: [],
    reasons: [],
    daily: [],
    equity: [],
    signals: [],
  };
}

/** Mesma paginação da API: mais novo primeiro, before/before_id exclusivos, after exclusivo. */
function timelineBody(url, empty) {
  const all = empty ? [] : sampleLive().timeline.items;
  const kinds = (url.searchParams.get("kinds") || "").split(",").filter(Boolean);
  const symbol = url.searchParams.get("symbol") || "";
  const after = url.searchParams.get("after");
  const before = url.searchParams.get("before");
  const beforeId = url.searchParams.get("before_id") || "";
  const limit = Math.min(Math.max(Number(url.searchParams.get("limit")) || 200, 1), 1000);
  const sorted = [...all].sort((a, b) => b.occurred_at.localeCompare(a.occurred_at) || b.id.localeCompare(a.id));
  const items = sorted.filter((item) => {
    if (kinds.length && !kinds.includes(item.kind)) return false;
    // Como a API: sem kinds, o garimpo, o farol e o bnb ficam de fora.
    if (!kinds.length && ["garimpo", "garimpo_aviso", "farol", "farol_aviso", "bnb"].includes(item.kind)) return false;
    if (symbol && item.symbol !== symbol) return false;
    const t = Date.parse(item.occurred_at);
    if (after && !(t > Date.parse(after))) return false;
    if (before) {
      const b = Date.parse(before);
      if (t > b || (t === b && !(beforeId && item.id < beforeId))) return false;
    }
    return true;
  });
  const page = items.slice(0, limit);
  const last = items.length > limit ? page.at(-1) : null;
  return {
    example: true,
    server_time: new Date().toISOString(),
    items: page,
    next_before: last ? last.occurred_at : null,
    next_before_id: last ? last.id : "",
  };
}

export function createExampleApi({ empty = false, legacy = false } = {}) {
  return createServer((request, response) => {
    if (request.method === "OPTIONS") {
      response.writeHead(204, CORS);
      response.end();
      return;
    }

    const url = new URL(request.url || "/", "http://127.0.0.1");
    const filters = filtersFrom(url);
    let status = 200;
    let body;

    if (url.pathname === "/api/v1/orders") {
      body = { example: true, orders: empty ? [] : filteredRaw(sampleOrders(), filters, normalizeOrder) };
    } else if (url.pathname === "/api/v1/trades") {
      body = { example: true, trades: empty ? [] : filteredRaw(sampleTrades(), filters, normalizeTrade) };
    } else if (url.pathname === "/api/v1/summary") {
      body = summaryBody(filters, empty);
    } else if (!legacy && url.pathname === "/api/v1/overview") {
      body = empty ? emptyOverview() : { example: true, ...sampleLive().overview };
    } else if (!legacy && url.pathname === "/api/v1/timeline") {
      body = timelineBody(url, empty);
    } else if (url.pathname === "/api/v1/status") {
      body = empty ? { example: true, instances: [], server_time: new Date().toISOString() } : sampleStatus();
    } else {
      status = 404;
      body = { example: true, error: "caminho não encontrado" };
    }

    response.writeHead(status, CORS);
    response.end(JSON.stringify(body));
  });
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const port = Number(process.env.PORT || 8787);
  const empty = process.env.EMPTY === "1";
  const legacy = process.env.LEGACY === "1";
  createExampleApi({ empty, legacy }).listen(port, "127.0.0.1", () => {
    console.log(
      `API de exemplo em http://127.0.0.1:${port} — dados fictícios, não são do bot.${empty ? " Respostas vazias." : ""}${legacy ? " Só as rotas antigas." : ""}`,
    );
  });
}
