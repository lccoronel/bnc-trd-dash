import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { after, before, describe, test } from "node:test";

import { createExampleApi } from "../dev/example-api.mjs";
import { INTERVALS, band, bandPosition, klineUrls, markersFor, parseKlines, planFor, sma } from "../js/chart-math.js";
import { formatMoney, formatSignedPercent } from "../js/format.js";
import {
  assetOf,
  avisoRows,
  brakeState,
  fetchOverview,
  fetchTimeline,
  garimpoPocket,
  caixaState,
  garimpoPockets,
  garimpoTotals,
  garimpoTrades,
  mergeTimeline,
  newestTime,
  normalizeOverview,
  normalizeSignal,
  normalizeTimelineItem,
  quoteOf,
  signalsFor,
  staleness,
  topSummary,
  withoutCdi,
  unrealized,
} from "../js/live.js";
import { sampleCandles, sampleLive } from "../js/sample-live.js";

const T0 = new Date("2026-12-15T12:00:00Z");

function order(id, at, extra = {}) {
  return {
    kind: "order",
    id,
    occurred_at: at,
    symbol: "BTCBRL",
    market: "spot",
    mode: "dry_run",
    order: { client_order_id: id, symbol: "BTCBRL", market: "spot", mode: "dry_run", role: "entry", side: "BUY", position_side: "long", status: "FILLED", price: "500000", quantity: "0.006", occurred_at: at, ...extra },
  };
}

function trade(id, at, pnl) {
  return {
    kind: "trade",
    id,
    occurred_at: at,
    symbol: "BTCBRL",
    market: "spot",
    mode: "dry_run",
    trade: { symbol: "BTCBRL", market: "spot", mode: "dry_run", position_side: "long", entry_price: "500000", exit_price: "510000", quantity: "0.006", pnl_quote: String(pnl), close_reason: "signal", occurred_at: at },
  };
}

describe("moedas e sinais", () => {
  test("separa moeda e ativo do par", () => {
    assert.equal(quoteOf("BTCBRL"), "BRL");
    assert.equal(quoteOf("ETHUSDT"), "USDT");
    assert.equal(assetOf("SOLBRL"), "SOL");
    assert.equal(quoteOf("BRL"), "");
  });

  test("aceita só os três tipos de sinal e normaliza o par", () => {
    assert.equal(normalizeSignal({ kind: "outro", id: "x" }), null);
    const s = normalizeSignal({ kind: "Regime", signal_id: "r1", occurred_at: T0.toISOString(), symbol: "btcbrl", data: { state: "alta" } });
    assert.equal(s.kind, "regime");
    assert.equal(s.id, "r1");
    assert.equal(s.symbol, "BTCBRL");
    assert.deepEqual(s.data, { state: "alta" });
    assert.deepEqual(normalizeSignal({ kind: "cdi", data: [1, 2] }).data, {});
  });

  test("o sinal do par vence o sinal geral, e o mais novo vence o mais antigo", () => {
    const geral = normalizeSignal({ kind: "news_brake", id: "g", occurred_at: "2026-12-15T13:00:00Z", data: { action: "alert" } });
    const doPar = normalizeSignal({ kind: "news_brake", id: "p", occurred_at: "2026-12-15T10:00:00Z", symbol: "BTCBRL", data: { action: "block" } });
    const antigo = normalizeSignal({ kind: "regime", id: "r1", occurred_at: "2026-12-14T00:00:00Z", symbol: "BTCBRL", data: { state: "queda" } });
    const novo = normalizeSignal({ kind: "regime", id: "r2", occurred_at: "2026-12-15T00:00:00Z", symbol: "BTCBRL", data: { state: "alta" } });
    const outro = normalizeSignal({ kind: "cdi", id: "c", occurred_at: "2026-12-15T00:00:00Z", symbol: "ETHBRL", data: {} });
    const got = signalsFor([geral, doPar, antigo, novo, outro], "BTCBRL");
    assert.equal(got.news_brake.id, "p");
    assert.equal(got.regime.id, "r2");
    assert.equal(got.cdi, undefined);
    assert.equal(signalsFor([geral], "SOLBRL").news_brake.id, "g");
  });

  test("freio: bloqueio de verdade, só registro, alerta e liberado", () => {
    const sig = (data) => normalizeSignal({ kind: "news_brake", id: "f", occurred_at: T0.toISOString(), data });
    const later = new Date(T0.getTime() + 86_400_000).toISOString();
    assert.equal(brakeState(null).state, "none");
    assert.equal(brakeState(sig({ action: "block", enforced: true, until: later }), T0).state, "blocking");
    assert.equal(brakeState(sig({ action: "block", enforced: false }), T0).state, "would_block");
    assert.equal(brakeState(sig({ action: "alert" }), T0).state, "alert");
    assert.equal(brakeState(sig({ action: "release" }), T0).state, "released");
    assert.equal(brakeState(sig({ action: "block", enforced: true, until: "2026-12-01T00:00:00Z" }), T0).state, "released");
  });

  test("resultado aberto de comprado e de vendido", () => {
    assert.deepEqual(unrealized({ quantity: 2, entryPrice: 100, positionSide: "long" }, 110), { value: 20, pct: 10 });
    const short = unrealized({ quantity: 2, entryPrice: 100, positionSide: "short" }, 110);
    assert.equal(short.value, -20);
    assert.equal(short.pct, -10);
    assert.equal(unrealized({ quantity: 2, entryPrice: 100 }, null), null);
  });

  test("posição antiga: aberta antes do último início ou fora dos pares atuais", () => {
    const inst = { startedAt: new Date("2026-12-14T00:00:00Z"), symbols: ["BTCBRL"] };
    assert.equal(staleness({ symbol: "BTCBRL", since: new Date("2026-12-13T00:00:00Z"), mode: "dry_run" }, inst), "restarted");
    assert.equal(staleness({ symbol: "BTCBRL", since: new Date("2026-12-13T00:00:00Z"), mode: "live" }, inst), "restarted_check_exchange");
    assert.equal(staleness({ symbol: "DOGEBRL", since: new Date("2026-12-15T00:00:00Z") }, inst), "symbol_not_configured");
    assert.equal(staleness({ symbol: "BTCBRL", since: new Date("2026-12-15T00:00:00Z") }, inst), "");
    assert.equal(staleness({ symbol: "BTCBRL" }, null), "");
  });
});

describe("visão geral e linha do tempo", () => {
  test("lê a visão geral da API e não quebra com campos faltando", () => {
    const empty = normalizeOverview({});
    assert.equal(empty.mode, "dry_run");
    assert.equal(empty.online, false);
    assert.deepEqual(empty.positions, []);
    assert.equal(empty.totals.net, 0);
    assert.equal(empty.totals.winRate, null);

    const ov = normalizeOverview({
      mode: "dry_run",
      online: true,
      totals: { net_quote: "12.5", closed_trades: 2, winning_trades: 1, losing_trades: 1, gains_quote: "20", losses_quote: "-7.5", win_rate: 0.5 },
      positions: [{ symbol: "BTCBRL", market: "spot", position_side: "LONG", quantity: "0.006", entry_price: "500000", opened_at: T0.toISOString(), stale: true, stale_reason: "restarted" }],
      equity: [{ t: T0.toISOString(), symbol: "BTCBRL", pnl_quote: "12.5", cum_quote: "12.5" }],
      signals: [{ kind: "cdi", id: "c1", occurred_at: T0.toISOString(), symbol: "BTCBRL", data: { accrued_quote: "1.2" } }, { kind: "lixo" }],
    });
    assert.equal(ov.online, true);
    assert.equal(ov.totals.net, 12.5);
    assert.equal(ov.positions[0].positionSide, "long");
    assert.equal(ov.positions[0].stale, true);
    assert.equal(ov.positions[0].since.getTime(), T0.getTime());
    assert.equal(ov.equity[0].cum, 12.5);
    assert.equal(ov.signals.length, 1);
  });

  test("itens da linha do tempo: ordem, trade, sinal e lixo", () => {
    const o = normalizeTimelineItem(order("o1", T0.toISOString()));
    assert.equal(o.record.role, "entry");
    assert.equal(o.record.price, 500000);
    const t = normalizeTimelineItem(trade("t1", T0.toISOString(), 60));
    assert.equal(t.record.pnlQuote, 60);
    const s = normalizeTimelineItem({ kind: "regime", id: "r1", occurred_at: T0.toISOString(), symbol: "BTCBRL", data: { state: "alta" } });
    assert.equal(s.signal.data.state, "alta");
    assert.equal(normalizeTimelineItem({ kind: "order", id: "x" }), null);
    assert.equal(normalizeTimelineItem({ kind: "desconhecido", id: "x", occurred_at: T0.toISOString() }), null);
  });

  test("junta páginas sem repetir, do mais novo para o mais antigo, e respeita o limite", () => {
    const a = normalizeTimelineItem(order("a", "2026-12-15T10:00:00Z"));
    const b = normalizeTimelineItem(order("b", "2026-12-15T11:00:00Z"));
    const b2 = normalizeTimelineItem(order("b", "2026-12-15T11:00:00Z", { status: "CANCELED" }));
    const c = normalizeTimelineItem(order("c", "2026-12-15T11:00:00Z"));
    const merged = mergeTimeline([a, b], [b2, c]);
    assert.deepEqual(merged.map((i) => i.id), ["c", "b", "a"]);
    assert.equal(merged[1].record.status, "CANCELED");
    assert.deepEqual(mergeTimeline([a, b], [c], 2).map((i) => i.id), ["c", "b"]);
    assert.equal(newestTime(merged).toISOString(), "2026-12-15T11:00:00.000Z");
    assert.equal(newestTime([]), null);
  });

  test("os dados de exemplo passam pelas mesmas regras da tela", () => {
    const sample = sampleLive(T0);
    const ov = normalizeOverview(sample.overview);
    const items = sample.timeline.items.map(normalizeTimelineItem);
    assert.ok(items.every(Boolean));
    assert.deepEqual(ov.pairs.map((p) => p.symbol).sort(), ["BTCBRL", "ETHBRL", "SOLBRL"]);
    assert.ok(ov.signals.some((s) => s.kind === "regime"));
    assert.ok(ov.signals.some((s) => s.kind === "news_brake"));
    assert.ok(ov.signals.some((s) => s.kind === "cdi"));
    const trades = items.filter((i) => i.kind === "trade");
    const net = trades.reduce((sum, i) => sum + i.record.pnlQuote, 0);
    assert.ok(Math.abs(net - ov.totals.net) < 0.01, `soma ${net} e total ${ov.totals.net}`);
    assert.equal(ov.totals.closed, trades.length);
  });
});

describe("gráfico: velas, média e banda", () => {
  const candles = (closes) => closes.map((close, i) => ({ time: i * 86400, open: close, high: close, low: close, close, closed: true }));

  test("média só com velas fechadas", () => {
    const list = candles([1, 2, 3, 4, 5]);
    list.push({ time: 5 * 86400, open: 100, high: 100, low: 100, close: 100, closed: false });
    const ma = sma(list, 3);
    assert.deepEqual(ma.map((p) => p.value), [2, 3, 4]);
    assert.equal(ma.at(-1).time, 4 * 86400);
    assert.deepEqual(sma(candles([1, 2]), 3), []);
  });

  test("banda e zona do preço", () => {
    const b = band([{ time: 0, value: 100 }], 2);
    assert.equal(b.upper[0].value, 102);
    assert.equal(b.lower[0].value, 98);
    assert.equal(bandPosition(103, 100, 2).zone, "buy_zone");
    assert.equal(bandPosition(97, 100, 2).zone, "sell_zone");
    assert.equal(bandPosition(101, 100, 2).zone, "inside");
    assert.equal(bandPosition(101, 100, 2).distancePct, 1);
    assert.equal(bandPosition(NaN, 100, 2), null);
  });

  test("plano aprovado por moeda, com o sinal do bot por cima", () => {
    assert.deepEqual(planFor("BTCBRL"), { period: 100, bandPct: 2, fromBot: false });
    assert.equal(planFor("SOLBRL").period, 200);
    assert.equal(planFor("DOGEBRL").period, 100);
    const sig = { data: { strategy_ma_period: 150, band_pct: 3 } };
    assert.deepEqual(planFor("BTCBRL", sig), { period: 150, bandPct: 3, fromBot: true });
    assert.equal(planFor("BTCBRL", { data: { strategy_ma_period: -1 } }).period, 100);
  });

  test("futuros tentam a rota de futuros antes do spot", () => {
    const fut = klineUrls("ethusdt", "futures", "1h", 2000);
    assert.equal(fut.length, 2);
    assert.match(fut[0].url, /^https:\/\/fapi\.binance\.com\/fapi\/v1\/klines\?symbol=ETHUSDT&interval=1h&limit=1500$/);
    assert.match(fut[1].url, /^https:\/\/data-api\.binance\.vision\/api\/v3\/klines\?symbol=ETHUSDT&interval=1h&limit=1000$/);
    assert.equal(klineUrls("BTCBRL", "spot", "1d", 400).length, 1);
    assert.deepEqual(INTERVALS.map((i) => i.id), ["5m", "1h", "4h", "1d"]);
  });

  test("lê as velas da Binance e marca a vela ainda aberta", () => {
    const now = 1_000_000;
    const parsed = parseKlines(
      [
        [120000, "2", "3", "1", "2.5", "10", 179999],
        [60000, "1", "2", "0.5", "1.5", "10", 119999],
        [1200000, "3", "4", "2", "3.5", "10", 1259999],
        ["lixo"],
      ],
      now,
    );
    assert.deepEqual(parsed.map((c) => c.time), [60, 120, 1200]);
    assert.equal(parsed[0].close, 1.5);
    assert.equal(parsed[2].closed, false);
    assert.deepEqual(parseKlines({}), []);
  });

  test("marcadores: entrada aceita vira seta, trade vira bolinha, rejeitada some", () => {
    const items = [
      normalizeTimelineItem(order("o1", "2026-12-15T10:07:00Z")),
      normalizeTimelineItem(order("o2", "2026-12-15T10:08:00Z", { status: "REJECTED" })),
      normalizeTimelineItem(trade("t1", "2026-12-15T11:30:00Z", -5)),
      normalizeTimelineItem({ ...order("o3", "2026-12-15T09:00:00Z"), symbol: "ETHBRL" }),
    ];
    const marks = markersFor(items, "BTCBRL", 3_600_000);
    assert.equal(marks.length, 2);
    assert.equal(marks[0].shape, "arrowUp");
    assert.equal(marks[0].time, Date.parse("2026-12-15T10:00:00Z") / 1000);
    assert.equal(marks[1].shape, "circle");
    assert.equal(marks[1].text, "saída −");
  });

  test("velas de exemplo são determinísticas e têm a vela do dia aberta", () => {
    const a = sampleCandles("BTCBRL", "1d", T0);
    const b = sampleCandles("BTCBRL", "1d", T0);
    assert.deepEqual(a, b);
    assert.ok(a.length > 200);
    assert.equal(a.at(-1).closed, false);
    assert.ok(sampleCandles("SOLBRL", "5m", T0).length > 0);
  });
});

describe("formatos de dinheiro", () => {
  test("real com R$ e as outras moedas com o código", () => {
    assert.equal(formatMoney(1234.5, "BRL"), "R$ 1.234,50");
    assert.equal(formatMoney(-3, "BRL", { signed: true }), "−R$ 3,00");
    assert.equal(formatMoney(3, "USDT", { signed: true }), "+3,00 USDT");
    assert.equal(formatMoney(null, "BRL"), "—");
    assert.equal(formatSignedPercent(-1.5), "−1,5%");
  });
});

describe("API de exemplo com as rotas novas", () => {
  let server;
  let legacyServer;
  let base;
  let legacyBase;

  before(async () => {
    server = createExampleApi();
    legacyServer = createExampleApi({ legacy: true });
    await Promise.all([new Promise((r) => server.listen(0, "127.0.0.1", r)), new Promise((r) => legacyServer.listen(0, "127.0.0.1", r))]);
    base = `http://127.0.0.1:${server.address().port}`;
    legacyBase = `http://127.0.0.1:${legacyServer.address().port}`;
  });

  after(() => {
    server.close();
    legacyServer.close();
  });

  test("visão geral e linha do tempo paginada sem perder nem repetir", async () => {
    const { overview, timeline } = await fetchOverview(base);
    assert.equal(overview.source, "overview");
    assert.equal(timeline, null);
    assert.ok(overview.pairs.length >= 3);

    const seen = [];
    let page = await fetchTimeline(base, { limit: 7 });
    seen.push(...page.items.map((i) => i.id));
    while (page.nextBefore) {
      page = await fetchTimeline(base, { limit: 7, before: page.nextBefore, beforeId: page.nextBeforeId });
      seen.push(...page.items.map((i) => i.id));
    }
    const all = await fetchTimeline(base, { limit: 1000 });
    assert.equal(new Set(seen).size, seen.length);
    assert.deepEqual(seen, all.items.map((i) => i.id));

    const onlyTrades = await fetchTimeline(base, { kinds: ["trade"], limit: 1000 });
    assert.ok(onlyTrades.items.length > 0 && onlyTrades.items.every((i) => i.kind === "trade"));
    const newer = await fetchTimeline(base, { after: all.items[2].occurredAt, limit: 1000 });
    assert.ok(newer.items.every((i) => i.occurredAt > all.items[2].occurredAt));
  });

  test("API sem as rotas novas: monta a visão geral pelas rotas antigas", async () => {
    const result = await fetchOverview(legacyBase);
    assert.equal(result.overview.source, "legacy");
    assert.ok(Array.isArray(result.timeline));
    assert.ok(result.timeline.length > 0);
    assert.ok(result.timeline.every((i) => i.kind === "order" || i.kind === "trade"));
  });
});

describe("tela", () => {
  test("a página tem os lugares que o código preenche", async () => {
    const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
    const app = await readFile(new URL("../js/app.js", import.meta.url), "utf8");
    const ids = [...app.matchAll(/\$\("#([a-z-]+)"\)/g)].map((m) => m[1]);
    assert.ok(ids.length > 20);
    for (const id of ids) assert.match(html, new RegExp(`id="${id}"`), `falta #${id} no index.html`);
    const icons = [...new Set([...app.matchAll(/"(i-[a-z]+)"/g)].map((m) => m[1]))];
    for (const icon of icons) assert.match(html, new RegExp(`id="${icon}"`), `falta o ícone ${icon}`);
  });

  test("a biblioteca de gráficos vem com a licença e o crédito", async () => {
    const lib = await readFile(new URL("../js/vendor/lightweight-charts.mjs", import.meta.url), "utf8");
    const license = await readFile(new URL("../js/vendor/LICENSE-lightweight-charts.txt", import.meta.url), "utf8");
    const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
    assert.match(lib.slice(0, 600), /Apache License/);
    assert.match(license, /Apache License/);
    assert.match(html, /tradingview\.com/);
  });
});

describe("Garimpo", () => {
  const signal = (at, data, symbol = "BTCBRL") =>
    normalizeSignal({ id: `gar-${symbol}-${at}`, kind: "garimpo", occurred_at: at, symbol, data });
  const book = {
    action: "hold",
    candle_open: "2026-12-14T00:00:00Z",
    price: "400000",
    high: "600000",
    high_window_days: 90,
    drop_pct: "33.33",
    buy_below: "360000",
    trigger_drop_pct: "40",
    target_pct: "100",
    max_slices: 3,
    capital_quote: "3000",
    cash_quote: "2010.5",
    equity_quote: "3010.5",
    realized_pnl_quote: "0",
    cdi_total_quote: "10.5",
    fees_quote: "1",
    closed_slices: 0,
    brake_would_block: false,
    slices: [{ id: "2026-11-01-1", opened_at: "2026-11-01T00:00:00Z", day: "2026-11-01", price: "333000", quantity: "0.003", cost_quote: "1000", target_price: "666000" }],
    trades: [],
  };

  test("o sinal garimpo passa pela visão geral como os outros sinais", () => {
    const ov = normalizeOverview({ signals: [{ id: "g1", kind: "garimpo", occurred_at: T0.toISOString(), symbol: "btcbrl", data: book }] });
    assert.equal(ov.signals.length, 1);
    assert.equal(ov.signals[0].symbol, "BTCBRL");
    assert.equal(signalsFor(ov.signals, "BTCBRL").garimpo.id, "g1");
  });

  test("bolso: caixa, fatia a preço de hoje, quanto falta para o alvo e para a próxima compra", () => {
    const p = garimpoPocket(signal(T0.toISOString(), book), 450000, T0);
    assert.equal(p.capital, 3000);
    assert.equal(p.cash, 2010.5);
    assert.equal(p.slices.length, 1);
    const s = p.slices[0];
    assert.equal(s.value, 0.003 * 450000);
    assert.ok(Math.abs(s.gain - 350) < 1e-6);
    assert.ok(Math.abs(s.toTargetPct - 48) < 1e-9);
    assert.equal(s.daysOpen, 44);
    assert.ok(Math.abs(p.equity - (2010.5 + 1350)) < 1e-6);
    assert.ok(Math.abs(p.result - 360.5) < 1e-6);
    assert.equal(p.buyBelow, 360000);
    assert.ok(Math.abs(p.toBuyPct - -20) < 1e-9);
  });

  test("sem preço de hoje usa o fechamento do sinal; fatias cheias não mostram próxima compra", () => {
    const full = { ...book, buy_below: "0", slices: [book.slices[0], { ...book.slices[0], id: "b" }, { ...book.slices[0], id: "c" }] };
    const p = garimpoPocket(signal(T0.toISOString(), full), null, T0);
    assert.equal(p.price, 400000);
    assert.equal(p.buyBelow, null);
    assert.equal(p.toBuyPct, null);
  });

  test("um bolso por moeda, do último sinal, e soma por moeda de cotação", () => {
    const older = signal("2026-12-13T00:01:30Z", { ...book, cash_quote: "1" });
    const newer = signal("2026-12-14T00:01:30Z", book);
    const eth = signal("2026-12-14T00:01:30Z", { ...book, price: "15000", slices: [], cash_quote: "3000", capital_quote: "3000" }, "ETHBRL");
    const pockets = garimpoPockets([older, newer, eth], {}, T0);
    assert.deepEqual(pockets.map((p) => p.symbol), ["BTCBRL", "ETHBRL"]);
    assert.equal(pockets[0].cash, 2010.5);
    const [t] = garimpoTotals(pockets);
    assert.equal(t.quote, "BRL");
    assert.equal(t.capital, 6000);
    assert.equal(t.openSlices, 1);
  });

  test("compras e vendas vêm dos sinais da linha do tempo, sem repetir", () => {
    const buy = { side: "buy", slice_id: "s1", price: "100", quantity: "9.99", value_quote: "1000", fee_quote: "1" };
    const sell = { side: "sell", slice_id: "s1", price: "201", quantity: "9.99", value_quote: "2007.99", fee_quote: "2", pnl_quote: "1005.99", held_days: 120 };
    const items = [
      { kind: "garimpo", id: "a", occurred_at: "2026-01-02T00:01:00Z", symbol: "ETHBRL", data: { ...book, candle_open: "2026-01-01T00:00:00Z", trades: [buy] } },
      { kind: "garimpo", id: "a2", occurred_at: "2026-01-02T00:02:00Z", symbol: "ETHBRL", data: { ...book, trades: [buy] } },
      { kind: "garimpo", id: "b", occurred_at: "2026-05-02T00:01:00Z", symbol: "ETHBRL", data: { ...book, candle_open: "2026-05-01T00:00:00Z", trades: [sell] } },
    ].map(normalizeTimelineItem);
    const trades = garimpoTrades(items);
    assert.deepEqual(trades.map((t) => t.side), ["sell", "buy"]);
    assert.equal(trades[0].pnl, 1005.99);
    assert.equal(trades[0].heldDays, 120);
    assert.equal(trades[1].day, "2026-01-01");
    assert.equal(trades[1].pnl, null);
  });

  test("venda manual entra no dia em que foi feita, marcada como manual", () => {
    const buy = { side: "buy", slice_id: "s1", price: "8019", quantity: "0.1246", value_quote: "999", fee_quote: "1" };
    const sell = { side: "sell", slice_id: "s1", price: "8160", quantity: "0.1246", value_quote: "1015.7", fee_quote: "1.02", pnl_quote: "15.7", manual: true, executed_at: "2026-12-18T02:30:00Z" };
    const items = [
      { kind: "garimpo", id: "gar-ethbrl-20261215", occurred_at: "2026-12-16T00:01:00Z", symbol: "ETHBRL", mode: "dry_run", data: { ...book, candle_open: "2026-12-15T00:00:00Z", trades: [buy] } },
      { kind: "garimpo", id: "gar-ethbrl-m-cmd-1", occurred_at: "2026-12-18T02:30:00Z", symbol: "ETHBRL", mode: "dry_run", data: { ...book, candle_open: "2026-12-17T00:00:00Z", note: "venda manual pelo painel", trades: [sell] } },
    ].map(normalizeTimelineItem);
    const [s, b] = garimpoTrades(items);
    assert.equal(s.manual, true);
    assert.equal(s.day, "2026-12-17"); // 02:30 UTC ainda é dia 17 em Brasília
    assert.equal(s.at.toISOString(), "2026-12-18T02:30:00.000Z");
    assert.equal(b.manual, false);
    assert.equal(b.day, "2026-12-15");
    const [pocket] = garimpoPockets(items.map((i) => i.signal || i), {}, T0);
    assert.equal(pocket.mode, "dry_run");
    assert.equal(pocket.manualSellPrice, null);
    const withRef = normalizeTimelineItem({ kind: "garimpo", id: "z", occurred_at: "2026-12-18T03:00:00Z", symbol: "ETHBRL", mode: "dry_run", data: { ...book, manual_sell_price: "8160" } });
    assert.equal(garimpoPockets([withRef.signal || withRef], {}, T0)[0].manualSellPrice, 8160);
  });

  test("compra manual entra no dia em que foi feita e a fatia fica marcada", () => {
    const buy = { side: "buy", slice_id: "2026-12-23-2", price: "266482", quantity: "0.0014995", value_quote: "400", fee_quote: "0.4", manual: true, executed_at: "2026-12-23T23:30:00Z" };
    const slice = { id: "2026-12-23-2", opened_at: "2026-12-23T23:30:00Z", day: "2026-12-23", price: "266482", quantity: "0.0014995", cost_quote: "400", target_price: "532964", manual: true };
    const items = [
      { kind: "garimpo", id: "gar-btcbrl-m-cmd-2", occurred_at: "2026-12-23T23:30:00Z", symbol: "BTCBRL", mode: "dry_run", data: { ...book, candle_open: "2026-12-22T00:00:00Z", note: "compra manual pelo painel", slices: [slice], trades: [buy] } },
    ].map(normalizeTimelineItem);
    const [b] = garimpoTrades(items);
    assert.equal(b.manual, true);
    assert.equal(b.day, "2026-12-23");
    const [pocket] = garimpoPockets(items.map((i) => i.signal || i), {}, T0);
    assert.equal(pocket.slices[0].manual, true);
  });

  test("exemplo: BTC e ETH no caixa comum, SOL sem Garimpo, histórico fora da linha do tempo padrão", async () => {
    const sample = sampleLive(T0);
    const ov = normalizeOverview(sample.overview);
    const pockets = garimpoPockets(ov.signals, {}, T0);
    assert.deepEqual(pockets.map((p) => p.symbol), ["BTCBRL", "ETHBRL"]);
    const caixa = caixaState(ov.signals);
    assert.equal(caixa.capital, 2000);
    assert.equal(caixa.garimpoSlice, 400);
    assert.ok(Math.abs(caixa.cash + caixa.invested - 2000) < 0.01);
    for (const p of pockets) {
      assert.equal(p.capital, 0);
      assert.equal(p.shared, true);
      assert.equal(p.sliceQuote, 400);
      assert.ok(p.slices.every((s) => s.cost === 400));
      assert.ok(p.slices.length >= 1 && p.slices.length <= 3);
      assert.ok(Math.abs(p.equity - Number(sample.overview.signals.find((s) => s.kind === "garimpo" && s.symbol === p.symbol).data.equity_quote)) < 0.01);
    }
    const items = sample.timeline.items.map(normalizeTimelineItem).filter(Boolean);
    const trades = garimpoTrades(items);
    assert.ok(trades.some((t) => t.side === "sell" && t.pnl > 0));

    const server = createExampleApi();
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    try {
      const base = `http://127.0.0.1:${server.address().port}`;
      const plain = await fetchTimeline(base, { limit: 1000 });
      assert.ok(plain.items.every((i) => i.kind !== "garimpo"));
      const only = await fetchTimeline(base, { kinds: ["garimpo"], limit: 1000 });
      assert.ok(only.items.length > 0 && only.items.every((i) => i.kind === "garimpo"));
    } finally {
      server.close();
    }
  });
});

describe("resumo do topo com Maré e Garimpo", () => {
  const now = new Date("2026-12-21T19:00:00Z");
  const mare = { net: 12, closed: 3, winning: 2, todayNet: 5, todayClosed: 1, open: 1, openPnl: -2, priced: 1, lastEventAt: new Date("2026-12-20T10:00:00Z") };
  const pockets = [
    { symbol: "BTCBRL", realized: 100, closedSlices: 1, slices: [{ gain: -40 }] },
    { symbol: "ETHBRL", realized: 0, closedSlices: 0, slices: [{ gain: 15 }, { gain: null }] },
    { symbol: "BTCUSDT", realized: 999, closedSlices: 9, slices: [{ gain: 999 }] },
  ];
  const trades = [
    { side: "sell", symbol: "BTCBRL", day: "2026-12-21", pnl: 100, at: new Date("2026-12-21T15:00:00Z") },
    { side: "buy", symbol: "ETHBRL", day: "2026-12-15", pnl: null, at: new Date("2026-12-15T21:00:00Z") },
  ];

  test("soma os dois e guarda quanto vem de cada um, só na mesma moeda", () => {
    const s = topSummary({ mare, pockets, garimpoTrades: trades, quote: "BRL", now });
    assert.equal(s.hasGarimpo, true);
    assert.deepEqual(s.closed, { net: 112, mare: 12, garimpo: 100, farol: 0 });
    assert.deepEqual(s.today, { net: 105, closed: 2, mare: 5, garimpo: 100, farol: 0 });
    assert.equal(s.trades.count, 4);
    assert.equal(s.trades.garimpo, 1);
    assert.equal(s.trades.winPct, 75);
    assert.deepEqual(s.open, { count: 4, mare: 1, garimpo: 3, farol: 0, pnl: -27, priced: 3 });
    assert.equal(s.last.toISOString(), "2026-12-21T15:00:00.000Z");
    assert.equal(s.lastMare.toISOString(), "2026-12-20T10:00:00.000Z");
    assert.equal(s.lastGarimpo.toISOString(), "2026-12-21T15:00:00.000Z");
  });

  test("resultado do mês corrente soma só os dias deste mês (Brasília)", () => {
    const daily = [
      { day: "2026-11-30", totals: { net: 50, gains: 50, losses: 0, closed: 1 } },
      { day: "2026-12-02", totals: { net: -8, gains: 2, losses: 10, closed: 2 } },
      { day: "2026-12-21", totals: { net: 5, gains: 5, losses: 0, closed: 1 } },
    ];
    const gTrades = [
      ...trades,
      { side: "sell", symbol: "ETHBRL", day: "2026-11-28", pnl: 70, at: new Date("2026-11-28T21:00:00Z") },
      { side: "sell", symbol: "ETHBRL", day: "2026-12-03", pnl: -6, at: new Date("2026-12-03T21:00:00Z") },
    ];
    const s = topSummary({ mare: { ...mare, daily }, pockets, garimpoTrades: gTrades, quote: "BRL", now });
    assert.deepEqual(s.month, { key: "2026-12", net: 91, mare: -3, garimpo: 94, farol: 0, gains: 107, losses: 16, closed: 5 });
    // Às 23h30 de 30/11 em Brasília ainda é novembro, mesmo já sendo 1/12 em UTC.
    const late = topSummary({ mare: { ...mare, daily }, pockets, garimpoTrades: gTrades, quote: "BRL", now: new Date("2026-12-01T02:30:00Z") });
    assert.equal(late.month.key, "2026-11");
    assert.equal(late.month.net, 120);
  });

  test("separa os números de cada módulo", () => {
    const s = topSummary({ mare, pockets, garimpoTrades: trades, quote: "BRL", now });
    assert.deepEqual(s.modules.mare.trades, { count: 3, winning: 2, losing: 1, winPct: (2 / 3) * 100 });
    assert.deepEqual(s.modules.mare.open, { count: 1, pnl: -2, priced: 1 });
    assert.deepEqual(s.modules.garimpo.today, { net: 100, closed: 1 });
    assert.deepEqual(s.modules.garimpo.trades, { count: 1, winning: 1, losing: 0, winPct: 100 });
    assert.deepEqual(s.modules.garimpo.open, { count: 3, pnl: -25, priced: 2 });
    assert.equal(s.modules.garimpo.last.toISOString(), "2026-12-21T15:00:00.000Z");
  });

  test("sem todas as vendas no histórico, não inventa o acerto", () => {
    const s = topSummary({ mare, pockets, garimpoTrades: [], quote: "BRL", now });
    assert.equal(s.trades.winPct, null);
    assert.equal(s.today.garimpo, 0);
    assert.equal(s.last.toISOString(), "2026-12-20T10:00:00.000Z");
  });

  test("sem Garimpo, fica só a Maré", () => {
    const s = topSummary({ mare, pockets: [], garimpoTrades: [], quote: "BRL", now });
    assert.equal(s.hasGarimpo, false);
    assert.equal(s.closed.net, 12);
    assert.equal(s.trades.winPct.toFixed(1), "66.7");
  });
});

describe("Garimpo sem o CDI simulado", () => {
  test("tira o CDI do caixa, do total e do resultado", () => {
    const p = { symbol: "BTCBRL", capital: 3000, cash: 2010, equity: 3110, result: 110, resultPct: 110 / 30, cdi: 10, realized: 0, slices: [] };
    const out = withoutCdi(p);
    assert.equal(out.cash, 2000);
    assert.equal(out.equity, 3100);
    assert.equal(out.result, 100);
    assert.equal(out.cdi, 0);
    assert.equal(out.resultPct.toFixed(4), (100 / 30).toFixed(4));
    assert.equal(withoutCdi({ ...p, cdi: 0 }).equity, 3110);
  });
});

describe("sinal da Maré depois da venda manual", () => {
  test("o sinal mare chega à tela com a espera do cruzamento", () => {
    const ov = normalizeOverview({
      signals: [{ signal_id: "mare-btcbrl-m-cmd-1", kind: "mare", occurred_at: "2026-12-21T20:30:00Z", symbol: "BTCBRL",
        data: { action: "manual_sell", position: "cash", await_cross: true, price: "480000" } }],
    });
    const mare = ov.signals.find((s) => s.kind === "mare");
    assert.equal(mare?.symbol, "BTCBRL");
    assert.equal(mare.data.await_cross, true);
    assert.equal(mare.data.action, "manual_sell");
  });
});

describe("caixa comum", () => {
  const sig = (at, data) => normalizeTimelineItem({ kind: "caixa", id: `caixa-${at}`, occurred_at: at, symbol: "", mode: "dry_run", data }).signal;
  const base = {
    event: "buy", capital_quote: "2000", cash_quote: "1200", invested_quote: "800", mare_invested_quote: "300",
    garimpo_invested_quote: "500", realized_pnl_quote: "-12.5", cdi_total_quote: "0.4", mare_order_quote: "300",
    garimpo_slice_quote: "400", skipped_count: 2,
    last_skip: { at: "2026-12-22T00:00:12Z", module: "garimpo", symbol: "ETHBRL", needed_quote: "400", cash_quote: "200" },
    holds: [
      { module: "mare", symbol: "BTCBRL", cost_quote: "300" },
      { module: "garimpo", symbol: "BTCBRL", ref: "2026-12-15-1", cost_quote: "400" },
      { module: "garimpo", symbol: "ETHBRL", ref: "x", cost_quote: "100" },
    ],
  };

  test("lê o último caixa: dinheiro livre, aplicado por módulo, valores de compra e o último pulo", () => {
    const older = sig("2026-12-21T22:00:00Z", { ...base, cash_quote: "2000" });
    const c = caixaState([older, sig("2026-12-22T00:00:12Z", base)]);
    assert.equal(c.capital, 2000);
    assert.equal(c.cash, 1200);
    assert.equal(c.mareInvested, 300);
    assert.equal(c.garimpoInvested, 500);
    assert.equal(c.mareOrder, 300);
    assert.equal(c.garimpoSlice, 400);
    assert.equal(c.realized, -12.5);
    assert.equal(c.mareCount, 1);
    assert.equal(c.garimpoCount, 2);
    assert.equal(c.skipped, 2);
    assert.deepEqual([c.lastSkip.module, c.lastSkip.symbol, c.lastSkip.needed, c.lastSkip.cash], ["garimpo", "ETHBRL", 400, 200]);
  });

  test("sem sinal do caixa, ou sem valor, não há caixa comum", () => {
    assert.equal(caixaState([]), null);
    assert.equal(caixaState([sig("2026-12-22T00:00:12Z", { ...base, capital_quote: "0" })]), null);
  });

  test("bolso no caixa comum: resultado é o das fatias abertas, não de um capital próprio", () => {
    const g = normalizeTimelineItem({
      kind: "garimpo", id: "g", occurred_at: "2026-12-22T00:00:00Z", symbol: "BTCBRL", mode: "dry_run",
      data: {
        action: "hold", price: "300000", capital_quote: "0", cash_quote: "0", shared_cash: true, slice_quote: "400", max_slices: 3,
        slices: [{ id: "2026-12-15-1", opened_at: "2026-12-15T23:59:59Z", price: "256652", quantity: "0.0015569720867166434", cost_quote: "400" }],
      },
    }).signal;
    const [p] = garimpoPockets([g], { BTCBRL: 300000 });
    assert.equal(p.shared, true);
    assert.equal(p.sliceQuote, 400);
    assert.equal(p.cash, 0);
    assert.ok(Math.abs(p.equity - 0.0015569720867166434 * 300000) < 1e-6);
    assert.ok(Math.abs(p.result - (p.equity - 400)) < 1e-6);
    assert.ok(p.resultPct > 16 && p.resultPct < 17);
  });
});

describe("avisos do Garimpo", () => {
  test("lê o sinal garimpo_aviso e monta a lista do mais novo para o mais antigo", () => {
    const raw = (id, at, data) => ({ kind: "garimpo_aviso", id, occurred_at: at, symbol: "BTCBRL", mode: "dry_run", data });
    const items = [
      raw("a1", "2026-12-24T13:15:00Z", { type: "queda", level_pct: "-5", price: "255100", change_pct: "-5.1", ai_view: "esperar", ai_status: "ok", ai_reason: "A queda costuma seguir.", delivered: "telegram", text: "BTC caiu 5,1% desde a sua venda\nR$ 268.824 → R$ 255.100" }),
      raw("a2", "2026-12-24T14:00:00Z", { type: "botao", price: "255000", button_action: "buy", button_result: "Feito (simulado): comprei R$ 400,00 de BTC", delivered: "telegram" }),
      raw("a3", "2026-12-24T06:00:00Z", { type: "queda", level_pct: "-2", price: "263000", ai_status: "indisponivel", delivered: "guardado" }),
    ].map(normalizeTimelineItem);
    assert.ok(items.every(Boolean), "o kind garimpo_aviso precisa ser aceito");
    const rows = avisoRows(items);
    assert.deepEqual(rows.map((r) => r.id), ["a2", "a1", "a3"]);
    assert.equal(rows[1].title, "BTC caiu 5,1% desde a sua venda");
    assert.equal(rows[1].aiView, "esperar");
    assert.equal(rows[1].level, -5);
    assert.equal(rows[0].title, "Feito (simulado): comprei R$ 400,00 de BTC");
    assert.equal(rows[0].typeLabel, "Botão");
    assert.equal(rows[2].delivered, "Guardado para a manhã");
    assert.equal(rows[2].aiView, "");
  });

  test("o aviso da Maré perto da linha de compra tem o próprio rótulo", () => {
    const [item] = [{ kind: "garimpo_aviso", id: "m1", occurred_at: "2026-12-24T15:00:00Z", symbol: "ETHBRL", mode: "dry_run",
      data: { type: "mare_perto", level_pct: "5", price: "10900", reference_price: "11450", change_pct: "-4.8", ai_status: "desligada", delivered: "telegram",
        text: "ETH está a 4,8% de entrar na compra da Maré\nPreço agora: R$ 10.900,00." } }].map(normalizeTimelineItem);
    const [row] = avisoRows([item]);
    assert.equal(row.typeLabel, "Maré perto");
    assert.equal(row.title, "ETH está a 4,8% de entrar na compra da Maré");
    assert.equal(row.change, -4.8);
  });
});
