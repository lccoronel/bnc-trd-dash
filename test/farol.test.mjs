import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, test } from "node:test";

import { createExampleApi } from "../dev/example-api.mjs";
import { FAROL_BUY, FAROL_SELL, commandStatusText, confirmWordFor, postSellCommand } from "../js/commands.js";
import { FAROL_AVISO_KIND, FAROL_KIND, farolBuyCheck, farolCoin, farolCoins, farolMoney, farolSale, farolTrades, netPrice } from "../js/farol.js";
import { avisoRows, caixaState, fetchTimeline, normalizeOverview, normalizeSignal, normalizeTimelineItem, topSummary } from "../js/live.js";
import { sampleLive } from "../js/sample-live.js";

const near = (a, b, tol = 0.01) => assert.ok(Math.abs(a - b) <= tol, `${a} devia ser perto de ${b}`);

const RULE = {
  total_quote: "200", budget_quote: "66.66", rise_levels: ["1.5", "2", "5", "7", "9"], drop_levels: ["3", "5", "7", "10"],
  target_pct: "10", stop_pct: "10", fee_rate: "0.001", sma_period: 50, frozen: false, downtrend: false,
};
// Compra de R$ 66 em BTC a 300.000, com a taxa na moeda, como o bot manda.
const POSITION = { id: "f1", opened_at: "2026-12-29T13:00:00Z", price: "300000", quantity: "0.00021978", cost_quote: "66", target_price: "330660.99", stop_price: "270000" };
const signal = (data, { symbol = "BTCBRL", at = "2026-12-29T13:00:00Z", id = `farol-${symbol}-${at}` } = {}) =>
  normalizeSignal({ id, kind: FAROL_KIND, occurred_at: at, mode: "live", symbol, data: { ...RULE, ...data } });
const openCoin = (price, extra = {}) => farolCoin(signal({ used_quote: "66", price: "300000", position: POSITION, next_pct: "1.5", next_price: "305110.46", ...extra }), price);
const idleCoin = (price, extra = {}) => farolCoin(signal({ used_quote: "0", price: "300000", peak_price: "300000", peak_at: "2026-12-29T13:00:00Z", next_pct: "3", next_price: "291000", ...extra }), price);

describe("Farol: a conta", () => {
  test("lucro líquido desconta as duas taxas, com o preço de agora", () => {
    near(openCoin(300000).netPct, -0.2, 0.001);
    near(openCoin(330660.99).netPct, 10, 0.001);
    near(openCoin(330660.99).pnl, 6.6, 0.001);
    assert.ok(openCoin(330000).netPct < 10, "10% de alta no preço ainda não é 10% líquido");
    near((netPrice(100, 10, 0.001) / 100 - 1) * 100, 10.22, 0.01);
    // Sem o preço de agora vale o último que o bot mandou.
    near(openCoin(null).netPct, -0.2, 0.001);
  });

  test("próximo aviso: nível de lucro, venda sozinha no alvo ou queda", () => {
    assert.deepEqual(openCoin(301000).next, { pct: 1.5, price: 305110.46, kind: "rise" });
    assert.equal(openCoin(328000, { next_pct: "10", next_price: "330660.99" }).next.kind, "target");
    assert.equal(idleCoin(295000).next.kind, "drop");
    assert.equal(idleCoin(260000, { next_pct: "0", next_price: "0" }).next, null);
  });

  test("queda conta do pico e não fica negativa quando o preço passa dele", () => {
    near(idleCoin(291000).dropPct, 3);
    assert.equal(idleCoin(310000).dropPct, 0);
    assert.equal(openCoin(200000).dropPct, null);
  });

  test("quanto dos R$ 200 está em uso, com a sobra do lote", () => {
    const coins = farolCoins([
      signal({ used_quote: "66", position: POSITION }),
      signal({ used_quote: "5.5", residue_quantity: "0.0005", residue_cost_quote: "5.5", peak_price: "11000" }, { symbol: "ETHBRL" }),
      signal({ used_quote: "0" }, { symbol: "SOLBRL" }),
    ], { BTCBRL: 300000, ETHBRL: 11000, SOLBRL: 500 });
    const m = farolMoney(coins);
    assert.deepEqual([m.total, m.used, m.free, m.residue], [200, 71.5, 128.5, 5.5]);
    near(m.usedPct, 35.75);
    assert.equal(coins[1].buyValue, 61.16);
    near(coins[1].residueValue, 5.5);
    assert.equal(farolMoney([]), null);
  });

  test("vale o último sinal de cada moeda", () => {
    const coins = farolCoins([
      signal({ used_quote: "0" }, { at: "2026-12-29T15:00:00Z" }),
      signal({ used_quote: "66", position: POSITION }, { at: "2026-12-29T13:00:00Z" }),
    ]);
    assert.equal(coins.length, 1);
    assert.equal(coins[0].position, null);
  });

  test("a venda estimada é a mesma conta do bot", () => {
    const s = farolSale({ quantity: 0.00021978, cost: 66 }, 310000, 0.001);
    near(s.value, 0.00021978 * 310000 * 0.999, 1e-9);
    near(s.pnl, s.value - 66, 1e-9);
    assert.equal(farolSale(null, 1, 0.001), null);
    assert.equal(farolSale({ quantity: 1, cost: 1 }, null, 0.001), null);
  });
});

describe("Farol: comprar e vender", () => {
  const travas = { paused: false, lossLocked: false, bought: 0, maxOrder: 400, maxDailyBuy: 800 };

  test("a compra é segurada antes do pedido quando já se sabe que volta", () => {
    assert.equal(farolBuyCheck(idleCoin(295000), { cash: 1000, travas }).ok, true);
    assert.match(farolBuyCheck(openCoin(300000), { cash: 1000, travas }).reason, /já tem uma compra aberta/);
    assert.match(farolBuyCheck(idleCoin(295000), { cash: 50, travas }).reason, /caixa comum/);
    assert.match(farolBuyCheck(idleCoin(295000, { frozen: true }), { cash: 1000 }).reason, /parado/);
    assert.match(farolBuyCheck(idleCoin(295000), { cash: 1000, travas: { ...travas, paused: true } }).reason, /Parar tudo/);
    assert.match(farolBuyCheck(idleCoin(295000), { cash: 1000, travas: { ...travas, bought: 780 } }).reason, /teto de compras de hoje/);
    assert.equal(farolBuyCheck(null).ok, false);
  });

  test("os pedidos vão sem fatia e sem valor, com a palavra certa no real", async () => {
    const bodies = [];
    const fetchImpl = async (url, init) => {
      bodies.push(JSON.parse(init.body));
      return { ok: true, status: 201, json: async () => ({ id: "cmd-1", kind: bodies.at(-1).kind, status: "pending" }) };
    };
    for (const kind of [FAROL_BUY, FAROL_SELL]) await postSellCommand("https://api.exemplo", "chave", { id: "cmd-1", kind, mode: "live", symbol: "BTCBRL", sliceId: "" }, { fetchImpl });
    assert.deepEqual(bodies, [
      { kind: "farol_buy", mode: "live", symbol: "BTCBRL", confirm: true },
      { kind: "farol_sell", mode: "live", symbol: "BTCBRL", confirm: true },
    ]);
    assert.equal(confirmWordFor(FAROL_BUY), "COMPRAR");
    assert.equal(confirmWordFor(FAROL_SELL), "VENDER");
  });

  test("as frases do pedido falam de compra ou de venda", () => {
    assert.match(commandStatusText({ kind: FAROL_BUY, status: "running" }), /comprando/);
    assert.match(commandStatusText({ kind: FAROL_BUY, status: "expired" }), /nada foi comprado/);
    assert.match(commandStatusText({ kind: FAROL_BUY, status: "failed", result: { detail: "sem caixa" } }), /não comprou: sem caixa/);
    assert.match(commandStatusText({ kind: FAROL_SELL, status: "running" }), /vendendo/);
    assert.match(commandStatusText({ kind: FAROL_SELL, status: "expired" }), /nada foi vendido/);
  });
});

describe("Farol: histórico, resumo e caixa", () => {
  const item = (id, at, trade, symbol = "BTCBRL") => normalizeTimelineItem({ kind: FAROL_KIND, id, occurred_at: at, symbol, mode: "live", data: { ...RULE, action: trade?.side || "check", trade } });
  const sell = { side: "sell", position_id: "f1", reason: "target", price: "331000", quantity: "0.00021", value_quote: "69.44", fee_quote: "0.07", pnl_quote: "6.38", net_pct: "10.1", executed_at: "2026-12-30T01:00:00Z" };
  const items = [
    item("a", "2026-12-29T13:00:00Z", { side: "buy", position_id: "f1", reason: "manual", price: "300000", quantity: "0.00021978", value_quote: "66", fee_quote: "0.066", executed_at: "2026-12-29T13:00:00Z" }),
    item("b", "2026-12-29T14:00:00Z", undefined),
    item("c", "2026-12-30T01:00:00Z", sell),
    item("c", "2026-12-30T01:00:00Z", sell),
  ];

  test("só compras e vendas, sem repetir, com o dia de Brasília", () => {
    const t = farolTrades(items);
    assert.deepEqual(t.map((x) => x.side), ["sell", "buy"]);
    assert.equal(t[0].day, "2026-12-29");
    assert.equal(t[0].reason, "target");
    assert.equal(t[1].pnl, null);
  });

  test("entra no resumo do topo junto com a Maré", () => {
    const farol = [openCoin(330660.99), farolCoin(signal({ realized_pnl_quote: "6.38", closed_count: 1 }, { symbol: "ETHBRL" }), 10000)];
    const s = topSummary({ mare: { net: 10, closed: 1, winning: 1 }, farol, farolTrades: farolTrades(items), quote: "BRL", now: new Date("2026-12-30T02:00:00Z") });
    assert.equal(s.hasFarol, true);
    near(s.closed.net, 16.38);
    near(s.today.net, 6.38);
    near(s.month.farol, 6.38);
    assert.deepEqual([s.trades.count, s.trades.farol, s.trades.winPct], [2, 1, 100]);
    assert.deepEqual([s.open.count, s.open.farol], [1, 1]);
    near(s.open.pnl, 6.6);
    assert.equal(s.lastFarol.toISOString(), "2026-12-30T01:00:00.000Z");
  });

  test("bot sem o Farol: nada muda no resumo nem no caixa", () => {
    const s = topSummary({ mare: { net: 10, closed: 1, winning: 1 }, quote: "BRL" });
    assert.equal(s.hasFarol, false);
    assert.equal(s.closed.net, 10);
    const caixa = (data) => caixaState([normalizeSignal({ id: "x", kind: "caixa", occurred_at: "2026-12-29T13:00:00Z", data: { capital_quote: "2000", cash_quote: "1934", ...data } })]);
    assert.equal(caixa({}).farolInvested, null);
    const c = caixa({ farol_invested_quote: "66", holds: [{ module: "farol", symbol: "BTCBRL", ref: "f1", cost_quote: "66" }] });
    assert.deepEqual([c.farolInvested, c.farolCount], [66, 1]);
  });

  test("os avisos do Farol ficam separados dos do Garimpo", () => {
    const aviso = (id, kind, data) => normalizeTimelineItem({ kind, id, occurred_at: "2026-12-29T13:00:00Z", symbol: "BTCBRL", data });
    const list = [aviso("1", FAROL_AVISO_KIND, { type: "stop", downtrend: true, text: "Farol vendeu BTC no stop de -10%\nPreço" }), aviso("2", "garimpo_aviso", { type: "queda" })];
    const rows = avisoRows(list, FAROL_AVISO_KIND);
    assert.equal(rows.length, 1);
    assert.deepEqual([rows[0].typeLabel, rows[0].title, rows[0].downtrend], ["Stop", "Farol vendeu BTC no stop de -10%", true]);
    assert.equal(avisoRows(list).length, 1);
  });
});

describe("Farol: exemplo e tela", () => {
  test("o exemplo traz uma compra aberta, dentro dos R$ 200, e fecha com o caixa", () => {
    const ov = normalizeOverview(sampleLive().overview);
    const coins = farolCoins(ov.signals);
    assert.deepEqual(coins.map((c) => c.symbol), ["BTCBRL", "ETHBRL", "SOLBRL"]);
    assert.equal(coins.filter((c) => c.position).length, 1);
    const m = farolMoney(coins);
    assert.ok(m.used <= m.total && m.total === 200);
    near(caixaState(ov.signals).farolInvested, m.used);
  });

  test("a API de exemplo só manda o Farol quando o painel pede", async (t) => {
    const server = createExampleApi();
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    t.after(() => server.close());
    const base = `http://127.0.0.1:${server.address().port}`;
    const all = await fetchTimeline(base, { limit: 1000 });
    assert.equal(all.items.some((i) => i.kind.startsWith("farol")), false);
    const mine = await fetchTimeline(base, { kinds: [FAROL_KIND], limit: 1000 });
    assert.ok(mine.items.length > 0 && mine.items.every((i) => i.kind === FAROL_KIND));
  });

  test("a página tem a aba do Farol com o conteúdo escondido até o bot mandar o livro", async () => {
    const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
    assert.match(html, /id="farol-conteudo" hidden/);
    const app = await readFile(new URL("../js/app.js", import.meta.url), "utf8");
    assert.match(app, /"data-farol-buy"/);
    assert.match(app, /"data-farol-sell"/);
  });
});
