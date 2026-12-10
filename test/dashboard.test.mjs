import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import {
  ApiError,
  applyLocalFilters,
  buildEndpointUrl,
  dateInputToInstant,
  deriveSummary,
  fetchDashboard,
  normalizeBaseUrl,
  normalizeOrder,
  normalizeTrade,
  splitDashboardFilters,
  summaryForMode,
} from "../js/api.js";
import { formatQuoteMagnitude, formatWinRate } from "../js/format.js";
import { sampleSummary, sampleTrades } from "../js/sample-data.js";

describe("ordens", () => {
  it("não carrega ganho nem perda, mesmo se o JSON trouxer pnl", () => {
    const order = normalizeOrder({
      type: "order",
      event_id: "ord-1",
      mode: "live",
      role: "entry",
      side: "BUY",
      position_side: "long",
      order_type: "MARKET",
      status: "FILLED",
      pnl_quote: 80,
      entry_price: 1,
      exit_price: 2,
    });

    assert.equal(order.kind, "order");
    assert.equal(order.role, "entry");
    assert.equal(order.pnlQuote, null);
    assert.equal(order.pnlPercent, null);
    assert.equal(order.entryPrice, null);
    assert.equal(order.mode, "live");
  });

  it("trata simulated como dry_run para não parecer operação ao vivo", () => {
    const order = normalizeOrder({ type: "order", mode: "live", simulated: true, role: "stop" });
    assert.equal(order.mode, "dry_run");
    assert.equal(order.simulated, true);
  });
});

describe("trades", () => {
  it("lê type trade, com pnl positivo de ganho e negativo de perda", () => {
    const [gain, loss, flat] = sampleTrades().map(normalizeTrade);

    assert.equal(gain.type, "trade");
    assert.notEqual(gain.type, "trade_closed");
    assert.equal(gain.pnlQuote, 10);
    assert.equal(gain.pnlPercent, 1);
    assert.equal(gain.feesIncluded, false);
    assert.equal(gain.approximate, true);
    assert.equal(gain.closeReason, "signal");
    assert.equal(gain.exitPriceSource, "fill");
    assert.equal(gain.positionSide, "long");

    assert.equal(loss.positionSide, "short");
    assert.equal(loss.pnlQuote, -4);
    assert.equal(loss.pnlPercent, -4);
    assert.equal(loss.closeReason, "flatten");

    assert.equal(flat.pnlQuote, 0);
    assert.equal(flat.pnlPercent, 0);
  });

  it("omite o percentual quando falta entrada ou saída", () => {
    const trade = normalizeTrade({
      type: "trade",
      position_side: "long",
      entry_price: 10,
      exit_price: null,
      pnl_quote: 1,
    });
    assert.equal(trade.pnlPercent, null);
    assert.equal(trade.pnlQuote, 1);
  });
});

describe("totais por modo", () => {
  it("não mistura dry_run, testnet e live, e ignora trade zero", () => {
    const trades = sampleTrades().map(normalizeTrade);
    const dry = deriveSummary(trades.filter((trade) => trade.mode === "dry_run"));
    assert.equal(dry.gainsQuote, 10);
    assert.equal(dry.lossesQuote, 4);
    assert.equal(dry.netQuote, 6);
    assert.equal(dry.closedTrades, 3);
    assert.equal(dry.winningTrades, 1);
    assert.equal(dry.losingTrades, 1);
    assert.equal(dry.winRate, 0.5);

    for (const mode of ["dry_run", "testnet", "live"]) {
      const expected = deriveSummary(trades.filter((trade) => trade.mode === mode));
      const published = summaryForMode(sampleSummary(mode), mode);
      assert.equal(published.gainsQuote, expected.gainsQuote);
      assert.equal(published.lossesQuote, expected.lossesQuote);
      assert.equal(published.netQuote, expected.netQuote);
      assert.equal(published.closedTrades, expected.closedTrades);
    }
  });

  it("aceita o resumo plano e um mapa by_mode", () => {
    const flat = summaryForMode({ gains_quote: 2, losses_quote: -5, net_quote: -3, win_rate: 0.25 }, "testnet");
    assert.equal(flat.lossesQuote, 5);
    assert.equal(flat.netQuote, -3);

    const split = summaryForMode(
      { by_mode: { live: { gains_quote: 8, losses_quote: 0, net_quote: 8 } } },
      "live",
    );
    assert.equal(split.netQuote, 8);
    assert.equal(summaryForMode({ modes: [{ mode: "dry_run", gains_quote: 1, net_quote: 1 }] }, "dry_run").gainsQuote, 1);
  });

  it("pede um summary por modo e não soma os três num único número", async () => {
    const calls = [];
    const fetchImpl = async (url) => {
      const href = String(url);
      calls.push(href);
      const mode = new URL(href).searchParams.get("mode");
      if (href.includes("/orders")) {
        return json({ orders: [{ type: "order", event_id: "o", mode: "live", pnl_quote: 80, role: "entry" }] });
      }
      if (href.includes("/trades")) {
        return json({
          trades: [{ type: "trade", event_id: "t", mode: "live", position_side: "long", entry_price: 10, exit_price: 8, pnl_quote: -2 }],
        });
      }
      return json({
        example: false,
        gains_quote: mode === "live" ? 8 : 0,
        losses_quote: mode === "dry_run" ? 4 : 0,
        net_quote: mode === "live" ? 8 : mode === "dry_run" ? -4 : 0,
        closed_trades: 1,
      });
    };

    const result = await fetchDashboard("https://api.example.test", {}, { fetchImpl });
    const summaries = calls.filter((href) => href.includes("/api/v1/summary"));
    assert.deepEqual(
      summaries.map((href) => new URL(href).searchParams.get("mode")).sort(),
      ["dry_run", "live", "testnet"],
    );
    assert.equal(new URL(calls.find((href) => href.includes("/orders"))).searchParams.get("mode"), null);
    assert.equal(result.summaries.live.netQuote, 8);
    assert.equal(result.summaries.dry_run.netQuote, -4);
    assert.equal(result.summaries.testnet.netQuote, 0);
    assert.equal(result.orders[0].pnlQuote, null);
    assert.equal(result.trades[0].pnlQuote, -2);
    assert.equal(result.trades[0].pnlPercent, -20);
  });

  it("com um modo escolhido, não busca o resumo dos outros", async () => {
    const calls = [];
    const fetchImpl = async (url) => {
      calls.push(String(url));
      return json({ gains_quote: 1, losses_quote: 0, net_quote: 1, orders: [], trades: [] });
    };
    const result = await fetchDashboard("https://api.example.test", { mode: "testnet" }, { fetchImpl });
    const summaries = calls.filter((href) => href.includes("/summary"));
    assert.equal(summaries.length, 1);
    assert.equal(new URL(summaries[0]).searchParams.get("mode"), "testnet");
    assert.equal(result.summaries.live, null);
    assert.equal(result.summaries.testnet.netQuote, 1);
  });
});

describe("url e formato", () => {
  it("recusa endereço que não seja http(s) e não inventa host", () => {
    assert.equal(normalizeBaseUrl("  "), "");
    assert.equal(normalizeBaseUrl("https://api.example.test/base/"), "https://api.example.test/base");
    assert.throws(() => normalizeBaseUrl("javascript:alert(1)"), ApiError);
    const url = buildEndpointUrl("https://api.example.test", "/api/v1/orders", {
      mode: "dry_run",
      symbol: "BTCUSDT",
    });
    assert.equal(url.pathname, "/api/v1/orders");
    assert.equal(url.searchParams.get("mode"), "dry_run");
    assert.equal(url.searchParams.get("symbol"), "BTCUSDT");
  });

  it("manda from e to como início e fim do dia", () => {
    const from = new Date(dateInputToInstant("2026-12-09", "start"));
    const to = new Date(dateInputToInstant("2026-12-09", "end"));
    assert.equal(from.getFullYear(), 2026);
    assert.equal(from.getDate(), 9);
    assert.equal(from.getHours(), 0);
    assert.equal(to.getHours(), 23);
  });

  it("formata usdt e taxa de acerto em pt-BR", () => {
    assert.equal(formatQuoteMagnitude(10, { signed: "gain" }), "+10,00 USDT");
    assert.equal(formatQuoteMagnitude(4, { signed: "loss" }), "−4,00 USDT");
    assert.equal(formatQuoteMagnitude(-6), "−6,00 USDT");
    assert.equal(formatWinRate(0.5), "50,00%");
    assert.equal(formatWinRate(75), "75,00%");
    assert.equal(formatWinRate(null), null);
  });

  it("não grava token no site e usa a API publicada como padrão", () => {
    const config = readFileSync(new URL("../js/config.js", import.meta.url), "utf8");
    assert.match(config, /apiBaseUrl:\s*"https:\/\/bnc-trd-api\.vercel\.app"/);
    for (const file of ["js/config.js", "js/api.js", "js/app.js", "index.html"]) {
      const source = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
      assert.doesNotMatch(source, /BOT_REPORT_TOKEN|Authorization|Bearer [A-Za-z0-9]/);
    }
  });
});

describe("filtros aceitos pela API", () => {
  it("não coloca par parcial nem estratégia desconhecida na query", () => {
    const split = splitDashboardFilters(
      { mode: "paper", market: "SPOT", symbol: "btc", strategy: "ma", from: "", to: "" },
      ["ma_crossover", "rsi", "breakout"],
    );
    assert.equal(split.localOnly, true);
    assert.equal(split.api.symbol, "");
    assert.equal(split.api.strategy, "");
    assert.equal(split.api.market, "spot");
    assert.equal(split.api.mode, "all");
    assert.equal(split.display.symbol, "BTC");

    const ready = splitDashboardFilters(
      { mode: "live", market: "futures", symbol: "btcusdt", strategy: "MA_CROSSOVER" },
      ["ma_crossover"],
    );
    assert.equal(ready.localOnly, false);
    assert.equal(ready.api.symbol, "BTCUSDT");
    assert.equal(ready.api.strategy, "ma_crossover");
    assert.equal(ready.api.mode, "live");
    assert.equal(ready.api.market, "futures");
  });

  it("pede à API só o par completo e filtra o resto na lista já carregada", async () => {
    const calls = [];
    const fetchImpl = async (url) => {
      calls.push(String(url));
      const href = String(url);
      if (href.includes("/orders")) {
        return json({
          orders: [
            { type: "order", event_id: "a", mode: "live", market: "spot", symbol: "BTCUSDT", strategy: "ma_crossover", role: "entry" },
            { type: "order", event_id: "b", mode: "live", market: "spot", symbol: "ETHUSDT", strategy: "rsi", role: "entry" },
          ],
        });
      }
      if (href.includes("/trades")) return json({ trades: [] });
      return json({ gains_quote: "8", losses_quote: "0", net_quote: "8", closed_trades: 1, win_rate: 1 });
    };

    const result = await fetchDashboard(
      "https://bnc-trd-api.vercel.app",
      { mode: "live", symbol: "btc", strategy: "ma" },
      { fetchImpl, knownStrategies: ["ma_crossover", "rsi", "breakout"] },
    );
    const ordersUrl = calls.find((href) => href.includes("/orders"));
    assert.equal(new URL(ordersUrl).searchParams.get("symbol"), null);
    assert.equal(new URL(ordersUrl).searchParams.get("strategy"), null);
    assert.equal(new URL(ordersUrl).searchParams.get("mode"), "live");
    assert.equal(result.localOnly, true);
    assert.equal(result.orders.length, 2);

    const view = applyLocalFilters(result, result.display);
    assert.deepEqual(
      view.orders.map((order) => order.symbol),
      ["BTCUSDT"],
    );
    assert.equal(result.summaries.live.gainsQuote, 8);
  });

  it("traduz 400 da API para uma mensagem clara", async () => {
    const fetchImpl = async () => ({
      ok: false,
      status: 400,
      json: async () => ({ error: "Filtro symbol inválido." }),
    });
    const result = await fetchDashboard("https://bnc-trd-api.vercel.app", { symbol: "BTCUSDT" }, { fetchImpl });
    assert.match(result.errors.orders.message, /não aceitou o filtro/i);
    assert.match(result.errors.orders.message, /Filtro symbol inválido/);
    assert.equal(result.errors.orders.status, 400);
  });
});

function json(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  };
}
