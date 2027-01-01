import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { bnbSizeRange, bnbState, bnbStatus, bnbTransactions, leftover, mareReturned } from "../js/bnb.js";
import { checkOrderSize, orderSizeRequestBody } from "../js/commands.js";
import { farolTrades } from "../js/farol.js";
import { caixaState, garimpoPocket, garimpoTrades, normalizeOverview, normalizeTimelineItem } from "../js/live.js";
import { sampleLive } from "../js/sample-live.js";

const at = "2027-01-02T15:00:00Z";
const raw = (id, occurred, data) => ({ id, kind: "bnb", occurred_at: occurred, mode: "live", symbol: "", data });
const signal = (id, occurred, data) => normalizeTimelineItem(raw(id, occurred, data));
const base = { event: "status", enabled: true, burn: "on", min_quote: "5", buy_quote: "20", balance_bnb: "0.00498", balance_quote: "19.92", price_quote: "4000", checked_at: at, reserve_quote: "19.96", topups_today: 1, max_topups_day: 2, fees_total_bnb: "0.0000094", fees_total_quote: "0.037", topups_total_quote: "20" };
const fee = { type: "fee", module: "garimpo", symbol: "BTCBRL", side: "buy", order_id: "42", quantity_bnb: "0.0000094", value_quote: "0.0374", price_quote: "4000", order_quote: "49.92", executed_at: at };
const topup = { type: "topup", module: "bnb", symbol: "BNBBRL", side: "buy", order_id: "41", quantity_bnb: "0.004995", value_quote: "20", price_quote: "4000", executed_at: "2027-01-02T14:55:00Z" };

describe("BNB: saldo e situação", () => {
  test("o último sinal vale, e no mesmo segundo vale a maior sequência", () => {
    const list = [signal("bnb-x-9", at, { ...base, balance_quote: "1" }), signal("bnb-x-10", at, base), signal("bnb-x-8", at, { ...base, balance_quote: "2" })].map((i) => i.signal);
    const b = bnbState(list);
    assert.deepEqual([b.balance, b.balanceQuote, b.reserve, b.min, b.buy, b.topupsToday, b.feesQuote, b.topupsQuote], [0.00498, 19.92, 19.96, 5, 20, 1, 0.037, 20]);
    assert.equal(bnbState([]), null);
  });

  test("a etiqueta diz o que está acontecendo", () => {
    const of = (d) => bnbStatus(bnbState([signal("bnb-x-1", at, { ...base, ...d }).signal])).id;
    assert.equal(of({}), "on");
    assert.equal(of({ burn: "off" }), "off");
    assert.equal(of({ burn: "unknown" }), "unknown");
    assert.equal(of({ enabled: false }), "manual");
    assert.equal(of({ balance_quote: "4.99" }), "low");
    assert.equal(bnbStatus(null).id, "none");
  });
});

describe("BNB: transações", () => {
  const items = [
    signal("bnb-x-3", at, { ...base, event: "fee", tx: fee }),
    signal("bnb-x-2", "2027-01-02T14:55:00Z", { ...base, event: "topup", tx: topup }),
    signal("bnb-x-4", "2027-01-02T16:00:00Z", base),
    signal("bnb-x-3", at, { ...base, event: "fee", tx: fee }),
  ];

  test("taxas e reposições com módulo, moeda, data e reais, sem repetir", () => {
    const [f, t, ...rest] = bnbTransactions(items);
    assert.equal(rest.length, 0);
    assert.deepEqual([f.type, f.module, f.coin, f.side, f.value, f.order, f.at.toISOString()], ["fee", "garimpo", "BTC", "buy", 0.0374, 49.92, "2027-01-02T15:00:00.000Z"]);
    assert.deepEqual([t.type, t.module, t.coin, t.value, t.quantity], ["topup", "bnb", "BNB", 20, 0.004995]);
  });

  test("a visão geral guarda o sinal bnb e a parte do caixa", () => {
    const ov = normalizeOverview({ mode: "live", signals: [raw("bnb-x-1", at, base), { id: "c", kind: "caixa", occurred_at: at, symbol: "", data: { capital_quote: "2000", bnb_invested_quote: "19.96", holds: [] } }] });
    assert.equal(bnbState(ov.signals).buy, 20);
    assert.equal(caixaState(ov.signals).bnbInvested, 19.96);
  });
});

describe("quanto a venda devolveu e o restinho", () => {
  test("Maré: desconta a taxa em BNB da mesma venda ou, sem ela, 0,1%", () => {
    const trade = { symbol: "BTCBRL", quantity: "0.0014", exitPrice: "214000", occurredAt: new Date(at) };
    const tx = (over) => bnbTransactions([signal("bnb-x-1", at, { ...base, tx: { ...fee, module: "mare", side: "sell", order_quote: "299.6", value_quote: "0.2247", ...over } })]);
    assert.ok(Math.abs(mareReturned(trade, tx({})) - (299.6 - 0.2247)) < 1e-9);
    for (const other of [{ module: "farol" }, { side: "buy" }, { symbol: "ETHBRL" }, { order_quote: "50" }, { executed_at: "2027-01-02T14:00:00Z" }]) {
      assert.ok(Math.abs(mareReturned(trade, tx(other)) - 299.6 * 0.999) < 1e-9, JSON.stringify(other));
    }
    assert.equal(mareReturned({ quantity: null, exitPrice: "1" }), null);
  });

  test("Garimpo e Farol: o restinho vem separado do resultado", () => {
    const g = normalizeTimelineItem({ id: "g1", kind: "garimpo", occurred_at: at, symbol: "BTCBRL", data: { price: "500000", residue_quantity: "0.0000099", residue_cost_quote: "4.95", trades: [{ side: "sell", slice_id: "s", price: "500000", quantity: "0.00009", value_quote: "44.95", fee_quote: "0.045", pnl_quote: "-0.09", residue_quantity: "0.0000099", residue_cost_quote: "4.95" }] } });
    const [sale] = garimpoTrades([g]);
    assert.deepEqual([sale.value, sale.pnl, sale.residueQty, sale.residueCost], [44.95, -0.09, 0.0000099, 4.95]);
    const p = garimpoPocket(g.signal);
    assert.deepEqual([p.residueQty, p.residueCost, p.result], [0.0000099, 4.95, 0]);
    const f = (side) => normalizeTimelineItem({ id: `f-${side}`, kind: "farol", occurred_at: at, symbol: "BTCBRL", data: { residue_quantity: "0.000001", residue_cost_quote: "0.3", trade: { side, price: "300000", quantity: "0.0002", value_quote: "60", executed_at: at } } });
    assert.deepEqual(farolTrades([f("sell"), f("buy")]).map((t) => [t.side, t.residueQty]).sort(), [["buy", 0], ["sell", 0.000001]]);
  });

  test("sem restinho não aparece nada", () => {
    assert.equal(leftover({}), null);
    assert.equal(leftover({ residue_quantity: "0" }), null);
    assert.deepEqual(leftover({ residue_quantity: "0.5", residue_cost_quote: "2" }, 6), { quantity: 0.5, cost: 2, value: 3 });
  });
});

describe("BNB: troca de valores", () => {
  test("respeita os limites da API, o teto por ordem e o outro valor", () => {
    const b = { min: 5, buy: 20 };
    const min = bnbSizeRange("bnb_min", b, 400);
    const buy = bnbSizeRange("bnb_buy", b, 100);
    assert.deepEqual(checkOrderSize("8", 2000, min), { value: 8 });
    assert.match(checkOrderSize("0,5", 2000, min).error, /mínimo/);
    assert.match(checkOrderSize("20", 2000, min).error, /menor/);
    assert.deepEqual(checkOrderSize("50", 2000, buy), { value: 50 });
    assert.match(checkOrderSize("150", 2000, buy).error, /máximo é R\$ 100,00/);
    assert.match(checkOrderSize("12", 2000, bnbSizeRange("bnb_buy", { min: 15, buy: 20 })).error, /maior/);
    assert.equal(bnbSizeRange("mare", b), null);
    assert.deepEqual(orderSizeRequestBody({ mode: "live", module: "bnb_buy", value: 50 }), { kind: "order_size", mode: "live", module: "bnb_buy", value_quote: 50, confirm: true });
  });
});

test("o exemplo mostra saldo, reposição e taxas, e o caixa fecha", () => {
  const s = sampleLive();
  const ov = normalizeOverview(s.overview);
  const b = bnbState(ov.signals);
  const txs = bnbTransactions(s.timeline.items.map(normalizeTimelineItem));
  assert.equal(bnbStatus(b).id, "on");
  assert.equal(txs.filter((t) => t.type === "topup").length, 1);
  assert.ok(Math.abs(txs.filter((t) => t.type === "fee").reduce((n, t) => n + t.value, 0) - b.feesQuote) < 0.001);
  const c = caixaState(ov.signals);
  assert.ok(Math.abs(c.bnbInvested - b.reserve) < 0.02);
  assert.ok(Math.abs(c.cash + c.invested - c.capital) < 0.02);
});

test("a venda de 30/12 reenviada pelo bot troca a linha antiga", () => {
  const sale = { side: "sell", slice_id: "a-1", price: "513000", quantity: "0.00023", value_quote: "117.9", manual: true, executed_at: "2026-12-30T22:33:00Z" };
  const item = (id, occurred, action, trade) => normalizeTimelineItem({ id, kind: "garimpo", occurred_at: occurred, mode: "live", symbol: "BTCBRL", data: { action, candle_open: occurred, trades: [trade] } });
  const old = item("gar-old", "2026-12-30T22:33:00Z", "trade", { ...sale, pnl_quote: "-2.1" });
  const fixed = item("gar-new", "2027-01-02T23:59:59Z", "hold", { ...sale, pnl_quote: "2.78", residue_quantity: "0.00000976", residue_cost_quote: "4.88" });
  const rows = garimpoTrades([fixed, old]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].pnl, 2.78);
  assert.equal(rows[0].residueCost, 4.88);
  assert.equal(rows[0].day, "2026-12-30");
});
