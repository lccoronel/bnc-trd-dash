import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { createExampleApi } from "../dev/example-api.mjs";
import {
  ApiError,
  applyLocalFilters,
  buildEndpointUrl,
  dateInputToInstant,
  deriveSummary,
  fetchDashboard,
  normalizeBaseUrl,
  normalizeInstance,
  normalizeOrder,
  normalizeStatus,
  normalizeTrade,
  publicTickerUrl,
  splitDashboardFilters,
  summaryForMode,
} from "../js/api.js";
import {
  GLOSSARY,
  brasiliaDayKey,
  commitUrl,
  describeDay,
  describeOpenPosition,
  describeTrade,
  deriveOpenPositions,
  entryOrderForTrade,
  isInstanceOnline,
  shortCommit,
  versionLabel,
} from "../js/explain.js";
import { formatAgo, formatDuration, formatQuoteMagnitude, formatTime, formatWinRate } from "../js/format.js";
import { sampleOrders, sampleStatus, sampleSummary, sampleTrades } from "../js/sample-data.js";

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
    const solPnl = (57.4 - 57) * (50 / 57);
    assert.ok(Math.abs(dry.gainsQuote - (10 + solPnl)) < 1e-9);
    assert.ok(Math.abs(dry.lossesQuote - 4.45) < 1e-9);
    assert.ok(Math.abs(dry.netQuote - (10 + solPnl - 4.45)) < 1e-9);
    assert.equal(dry.closedTrades, 5);
    assert.equal(dry.winningTrades, 2);
    assert.equal(dry.losingTrades, 2);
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

describe("frase do trade", () => {
  const orders = sampleOrders().map(normalizeOrder);
  const trades = sampleTrades().map(normalizeTrade);

  it("conta o stop do ETH em uma frase, com duração e os dois percentuais", () => {
    const trade = trades.find((item) => item.id === "exemplo-trade-eth-stop");
    const story = describeTrade(trade, entryOrderForTrade(orders, trade));
    assert.equal(
      story.lead,
      "Apostou na alta do ETH (comprado/long) a 1.455,40 e saiu a 1.443,76 porque bateu o stop (a proteção contra perda).",
    );
    assert.equal(story.resultQuote, "−0,45 USDT");
    assert.equal(story.resultPercent, "−0,90%");
    assert.equal(story.duration, "Durou 1h50.");
    assert.match(story.priceMove, /−0,80%/);
    assert.match(story.feeNote, /taxa estimada/);
    assert.equal(story.tone, "negative");
  });

  it("explica o short como aposta na queda e não usa ordem que não seja entrada para a duração", () => {
    const short = trades.find((item) => item.id === "exemplo-trade-2");
    const story = describeTrade(short, entryOrderForTrade(orders, short));
    assert.match(story.lead, /Apostou na queda do BTC \(vendido\/short\)/);
    assert.match(story.lead, /zerou na hora/);

    const live = trades.find((item) => item.id === "exemplo-trade-5");
    assert.equal(entryOrderForTrade(orders, live), null);
    assert.equal(describeTrade(live, entryOrderForTrade(orders, live)).duration, null);
  });

  it("mede 1h50 e omite duração negativa", () => {
    assert.equal(formatDuration(110 * 60 * 1000), "1h50");
    assert.equal(formatDuration(20 * 1000), "menos de 1 min");
    assert.equal(formatDuration(-1), null);
  });
});

describe("posições abertas", () => {
  const orders = sampleOrders().map(normalizeOrder);
  const trades = sampleTrades().map(normalizeTrade);

  it("mostra a entrada sem saída, com stop e alvo, e esconde a que já fechou", () => {
    const open = deriveOpenPositions(orders, trades);
    assert.equal(open.length, 1);
    assert.equal(open[0].symbol, "ETHUSDT");
    assert.equal(open[0].clientOrderId, undefined);
    assert.equal(open[0].entry.clientOrderId, "exemplo-aberta-entrada");
    const story = describeOpenPosition(open[0]);
    assert.match(story.lead, /Está comprado em ETH \(apostou na alta\)/);
    assert.match(story.lead, /14:20/);
    assert.match(story.lead, /horário de Brasília/);
    assert.match(story.lead, /1\.442,00/);
    assert.match(story.stopSentence, /1\.427,58/);
    assert.match(story.stopSentence, /1,00% abaixo da entrada/);
    assert.match(story.targetSentence, /1\.470,84/);
    assert.match(story.targetSentence, /2,00% acima da entrada/);
  });

  it("não trata o stop colocado junto da entrada como saída, e fecha se houver exit ou trade", () => {
    const entry = normalizeOrder({
      type: "order",
      role: "entry",
      mode: "dry_run",
      market: "futures",
      symbol: "SOLUSDT",
      strategy: "rsi",
      position_side: "short",
      status: "SIMULATED",
      price: 57,
      quantity: 1,
      occurred_at: "2026-12-11T12:00:00Z",
      client_order_id: "ent-1",
    });
    const stop = normalizeOrder({
      type: "order",
      role: "stop",
      mode: "dry_run",
      market: "futures",
      symbol: "SOLUSDT",
      strategy: "rsi",
      position_side: "short",
      status: "SIMULATED",
      price: 57,
      stop_price: 58,
      occurred_at: "2026-12-11T12:00:01Z",
      client_order_id: "stp-1",
    });
    assert.equal(deriveOpenPositions([entry, stop], []).length, 1);
    const story = describeOpenPosition(deriveOpenPositions([entry, stop], [])[0]);
    assert.match(story.lead, /apostou na queda/);
    assert.match(story.stopSentence, /acima da entrada/);

    const exit = normalizeOrder({
      type: "order",
      role: "exit",
      mode: "dry_run",
      market: "futures",
      symbol: "SOLUSDT",
      strategy: "rsi",
      position_side: "short",
      status: "SIMULATED",
      price: 56,
      occurred_at: "2026-12-11T13:00:00Z",
      client_order_id: "sai-1",
    });
    assert.equal(deriveOpenPositions([entry, stop, exit], []).length, 0);

    const closed = normalizeTrade({
      type: "trade",
      mode: "dry_run",
      market: "futures",
      symbol: "SOLUSDT",
      strategy: "rsi",
      position_side: "short",
      entry_client_order_id: "ent-1",
      pnl_quote: 1,
      occurred_at: "2026-12-11T13:00:00Z",
    });
    assert.equal(deriveOpenPositions([entry, stop], [closed]).length, 0);

    const rejected = normalizeOrder({
      type: "order",
      role: "entry",
      mode: "dry_run",
      market: "futures",
      symbol: "SOLUSDT",
      strategy: "rsi",
      position_side: "short",
      status: "rejected",
      price: 57,
      occurred_at: "2026-12-11T12:30:00Z",
      client_order_id: "ent-2",
    });
    assert.equal(deriveOpenPositions([rejected], []).length, 0);
  });
});

describe("resumo do dia", () => {
  it("separa o dia de Brasília e aponta o stop como maior peso", () => {
    const trades = sampleTrades().map(normalizeTrade).filter((trade) => trade.mode === "dry_run");
    const story = describeDay(trades, {
      now: new Date("2026-12-11T18:00:00Z"),
      scope: "today",
      modeLabel: "simulado",
    });
    assert.match(story.lead, /Hoje, no modo simulado, o bot fechou 2 operações: 1 deu lucro e 1 deu prejuízo/);
    assert.match(story.weight, /stop \(a proteção contra perda\)/);
    assert.match(story.pairs.join(" "), /ETH/);
    assert.match(story.pairs.join(" "), /SOL/);
    assert.equal(story.hours[11].count, 1);
    assert.equal(story.hours[13].count, 1);
    assert.equal(story.hours[10].count, 0);
    assert.equal(brasiliaDayKey(new Date("2026-12-11T02:30:00Z")), "2026-12-10");
    assert.equal(brasiliaDayKey(new Date("2026-12-11T03:30:00Z")), "2026-12-11");
  });
});

describe("status e horário", () => {
  it("formata horário de Brasília e o visto por último", () => {
    assert.match(formatTime(new Date("2026-12-11T17:10:00Z")), /14:10/);
    assert.match(formatTime(new Date("2026-12-11T17:10:00Z")), /11\/12\/2026/);
    const now = new Date("2026-12-11T18:00:40Z");
    assert.equal(formatAgo(new Date("2026-12-11T18:00:00Z"), now), "há 40 s");
  });

  it("confia no online da API e, se faltar, usa os 3 minutos", () => {
    const now = new Date("2026-12-11T18:00:00Z");
    const recent = normalizeInstance({ last_seen: "2026-12-11T17:59:20Z", instance: "mac-mini" });
    const stale = normalizeInstance({ last_seen: "2026-12-11T17:00:00Z" });
    const forced = normalizeInstance({ last_seen: "2026-12-11T17:59:20Z", online: false });
    assert.equal(recent.online, null);
    assert.equal(isInstanceOnline(recent, now), true);
    assert.equal(isInstanceOnline(stale, now), false);
    assert.equal(isInstanceOnline(forced, now), false);
    assert.equal(shortCommit(sampleStatus(now).instances[0].commit), "a1b2c3d");
    assert.equal(commitUrl("a1b2c3d4e5f67890"), "https://github.com/lccoronel/bnc-trd/commit/a1b2c3d4e5f67890");
    assert.equal(commitUrl("main"), "");
  });

  it("mostra a tag da imagem no topo e deixa o commit no texto de passar o mouse", () => {
    const full = "acc490f0123456789abcdef0123456789abcdef0";
    const tagged = versionLabel({ version: "v0.1.3", commit: full });
    assert.equal(tagged.label, "v0.1.3");
    assert.equal(tagged.title, "Imagem v0.1.3 · commit acc490f");
    assert.equal(tagged.url, `https://github.com/lccoronel/bnc-trd/commit/${full}`);
    assert.equal(versionLabel({ version: "1.2.3", commit: "" }).label, "v1.2.3");
    assert.equal(versionLabel({ version: "1.2.3", commit: "" }).url, "");
    const old = versionLabel({ version: "acc490f", commit: full });
    assert.equal(old.label, "acc490f");
    assert.equal(old.title, "Commit acc490f");
    assert.deepEqual(versionLabel({ version: "dev", commit: "dev" }), { label: "dev", title: "", url: "" });
    assert.equal(versionLabel({}).label, "versão ?");
  });

  it("não derruba ordens nem trades se o status vier 404 ou vazio", async () => {
    const missing = await fetchDashboard(
      "https://bnc-trd-api.vercel.app",
      {},
      {
        fetchImpl: async (url) => {
          const href = String(url);
          if (href.includes("/status")) return { ok: false, status: 404, json: async () => ({ error: "ausente" }) };
          if (href.includes("/orders")) return json({ orders: [{ type: "order", role: "entry", event_id: "o", mode: "live" }] });
          if (href.includes("/trades")) return json({ trades: [] });
          return json({ gains_quote: 1, losses_quote: 0, net_quote: 1 });
        },
      },
    );
    assert.equal(missing.status, null);
    assert.equal(missing.statusError.status, 404);
    assert.equal(missing.orders.length, 1);
    assert.equal(missing.errors.orders, null);

    const empty = await fetchDashboard(
      "https://bnc-trd-api.vercel.app",
      {},
      {
        fetchImpl: async (url) => {
          if (String(url).includes("/status")) return json({ instances: [], server_time: "2026-12-11T18:00:00Z" });
          if (String(url).includes("/orders")) return json({ orders: [] });
          if (String(url).includes("/trades")) return json({ trades: [] });
          return json({ gains_quote: 0, losses_quote: 0, net_quote: 0 });
        },
      },
    );
    assert.equal(empty.statusError, null);
    assert.deepEqual(normalizeStatus(empty.status ? { instances: empty.status.instances } : {}).instances, []);
    assert.equal(empty.status.instances.length, 0);
  });
});

describe("erro de rede", () => {
  it("tenta uma vez de novo e não culpa CORS", async () => {
    let tradesCalls = 0;
    const result = await fetchDashboard(
      "https://bnc-trd-api.vercel.app",
      {},
      {
        fetchImpl: async (url) => {
          const href = String(url);
          if (href.includes("/trades")) {
            tradesCalls += 1;
            throw new TypeError("Failed to fetch");
          }
          if (href.includes("/orders")) return json({ orders: [] });
          if (href.includes("/status")) return json({ instances: [] });
          return json({ gains_quote: 0, losses_quote: 0, net_quote: 0 });
        },
      },
    );
    assert.equal(tradesCalls, 2);
    assert.match(result.errors.trades.message, /Trades \(GET \/api\/v1\/trades\)/);
    assert.match(result.errors.trades.message, /antes de uma resposta HTTP/);
    assert.doesNotMatch(result.errors.trades.message, /CORS/);
    assert.equal(result.errors.trades.kind, "network");
    assert.equal(result.errors.orders, null);
  });

  it("não repete quando a API responde HTTP e diz qual caminho", async () => {
    let tradesCalls = 0;
    const result = await fetchDashboard(
      "https://bnc-trd-api.vercel.app",
      {},
      {
        fetchImpl: async (url) => {
          const href = String(url);
          if (href.includes("/trades")) {
            tradesCalls += 1;
            return { ok: false, status: 500, json: async () => ({}) };
          }
          if (href.includes("/orders")) return json({ orders: [] });
          if (href.includes("/status")) return json({ instances: [] });
          return json({ gains_quote: 0, losses_quote: 0, net_quote: 0 });
        },
      },
    );
    assert.equal(tradesCalls, 1);
    assert.match(result.errors.trades.message, /erro 500/);
    assert.match(result.errors.trades.message, /Trades \(GET \/api\/v1\/trades\)/);
    assert.doesNotMatch(result.errors.trades.message, /conexão falhou/);
    assert.equal(result.errors.trades.kind, "http");
  });

  it("escolhe o ticker público sem login", () => {
    assert.match(publicTickerUrl("ETHUSDT", "futures", "dry_run"), /fapi\.binance\.com\/fapi\/v1\/ticker\/price\?symbol=ETHUSDT/);
    assert.match(publicTickerUrl("btcusdt", "spot", "live"), /api\.binance\.com\/api\/v3\/ticker\/price\?symbol=BTCUSDT/);
    assert.match(publicTickerUrl("ETHUSDT", "futures", "testnet"), /testnet\.binancefuture\.com/);
    assert.equal(publicTickerUrl("btc", "spot", "live"), "");
  });
});

describe("glossário e API de exemplo", () => {
  it("explica os termos que o Lucas encontra na tela", () => {
    const blob = GLOSSARY.map((item) => `${item.term} ${item.text}`).join("\n");
    for (const word of ["Long", "Short", "Spot", "Futuros", "Alavancagem", "Stop", "Take profit", "Sinal", "ATR", "Vela", "RSI", "médias", "dry_run", "Taxa"]) {
      assert.match(blob, new RegExp(word, "i"));
    }
  });

  it("serve status de exemplo e lista vazia", async () => {
    const server = createExampleApi();
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address();
    try {
      const response = await fetch(`http://127.0.0.1:${port}/api/v1/status`);
      const body = await response.json();
      assert.equal(response.status, 200);
      assert.equal(body.instances[0].instance, "mac-mini");
      assert.equal(body.instances[0].online, true);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }

    const emptyServer = createExampleApi({ empty: true });
    await new Promise((resolve) => emptyServer.listen(0, "127.0.0.1", resolve));
    const emptyPort = emptyServer.address().port;
    try {
      const response = await fetch(`http://127.0.0.1:${emptyPort}/api/v1/status`);
      const body = await response.json();
      assert.deepEqual(body.instances, []);
    } finally {
      await new Promise((resolve) => emptyServer.close(resolve));
    }
  });
});

function json(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  };
}
