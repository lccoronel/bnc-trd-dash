/**
 * Exemplo para o botão "Ver dados de exemplo" do painel em tempo real.
 * Tudo aqui é inventado: velas geradas com sorteio fixo e trades feitos
 * aplicando o plano (média longa diária, banda de 2%, R$ 3.000 por par) a
 * essas velas. Mostra também os sinais que o bot ainda não manda (estado do
 * mercado, freio de notícias e CDI), para a tela já ter onde mostrá-los.
 * O Garimpo (módulo de quedas) tem bolsos inventados em BTC e ETH, com
 * fatias abertas e uma já vendida, separados da Maré. O Farol tem uma compra
 * aberta em BTC, uma venda no alvo em ETH e nada aberto em SOL. O BNB tem uma
 * reposição e a taxa de algumas ordens.
 */
import { band, sma, PLAN_DEFAULTS } from "./chart-math.js";
import { brasiliaDayKey } from "./explain.js";

const DAY = 24 * 60 * 60 * 1000;
const PAIRS = [
  { symbol: "BTCBRL", start: 380000, vol: 0.026, drift: 0.0012, seed: 83 },
  { symbol: "ETHBRL", start: 14500, vol: 0.034, drift: 0.0004, seed: 89 },
  { symbol: "SOLBRL", start: 620, vol: 0.045, drift: -0.0006, seed: 97 },
];
const PER_PAIR = 300;
const STOP = 0.25;
const FEE = 0.001;

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

function gauss(rand) {
  const u = Math.max(rand(), 1e-9);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand());
}

function dayStart(now) {
  const d = new Date(now);
  d.setUTCHours(0, 0, 0, 0);
  return d.getTime();
}

export function sampleCandles(symbol, intervalId = "1d", now = new Date()) {
  const pair = PAIRS.find((p) => p.symbol === symbol) || PAIRS[0];
  const days = 420;
  const rand = rng(pair.seed);
  const today = dayStart(now);
  const daily = [];
  let price = pair.start;
  for (let i = days - 1; i >= 0; i--) {
    const regime = Math.sin((days - i) / 55) * 0.004;
    const change = pair.drift + regime + pair.vol * gauss(rand);
    const open = price;
    const close = Math.max(open * (1 + change), 0.01);
    const high = Math.max(open, close) * (1 + Math.abs(gauss(rand)) * pair.vol * 0.35);
    const low = Math.min(open, close) * (1 - Math.abs(gauss(rand)) * pair.vol * 0.35);
    const time = (today - i * DAY) / 1000;
    daily.push({ time, open, high, low, close, volume: 100 + rand() * 50, closed: i > 0 });
    price = close;
  }
  if (intervalId === "1d") return daily;
  const spec = { "5m": 5 * 60, "1h": 3600, "4h": 4 * 3600 }[intervalId] || 3600;
  const count = { "5m": 288, "1h": 336, "4h": 360 }[intervalId] || 336;
  const intraRand = rng(pair.seed * 7 + spec);
  const end = Math.floor(now.getTime() / 1000 / spec) * spec;
  const out = [];
  let p = daily.at(-1).close / (1 + pair.vol * 0.4);
  const step = (pair.vol / Math.sqrt((24 * 3600) / spec)) * 0.9;
  for (let i = count - 1; i >= 0; i--) {
    const open = p;
    const close = open * (1 + step * gauss(intraRand) + 0.00005);
    out.push({
      time: end - i * spec,
      open,
      high: Math.max(open, close) * (1 + Math.abs(gauss(intraRand)) * step * 0.4),
      low: Math.min(open, close) * (1 - Math.abs(gauss(intraRand)) * step * 0.4),
      close,
      volume: 10,
      closed: i > 0,
    });
    p = close;
  }
  // A última vela termina no preço do dia, para os dois gráficos baterem.
  const last = out.at(-1);
  last.close = daily.at(-1).close;
  last.high = Math.max(last.high, last.close);
  last.low = Math.min(last.low, last.close);
  return out;
}

function iso(seconds) {
  return new Date(seconds * 1000).toISOString();
}

/** Aplica o plano às velas de exemplo e devolve ordens e trades no contrato do bot. */
function simulate(symbol, now) {
  const asset = symbol.replace(/BRL$/, "");
  const plan = PLAN_DEFAULTS[asset];
  const candles = sampleCandles(symbol, "1d", now);
  const ma = sma(candles, plan.period);
  const { upper, lower } = band(ma, plan.bandPct);
  const events = [];
  let position = null;
  let n = 0;
  for (let i = 0; i < ma.length; i++) {
    const c = candles.find((x) => x.time === ma[i].time);
    if (!c || !c.closed) continue;
    const at = c.time + 24 * 3600 + 60;
    if (at * 1000 > now.getTime()) continue;
    const id = `${asset.toLowerCase()}-${++n}`;
    if (!position && c.close > upper[i].value) {
      const qty = PER_PAIR / c.close;
      position = { qty, price: c.close, at, client: `exemplo-${id}-e`, stop: c.close * (1 - STOP) };
      events.push(order(`exemplo-ordem-${id}`, symbol, "entry", "BUY", at, qty, c.close, position.client));
      events.push(order(`exemplo-stop-${id}`, symbol, "stop", "SELL", at, qty, position.stop, `exemplo-${id}-s`, true));
    } else if (position && (c.close < lower[i].value || c.low <= position.stop)) {
      const hitStop = c.low <= position.stop;
      const exit = hitStop ? position.stop : c.close;
      const pnl = (exit - position.price) * position.qty - (exit + position.price) * position.qty * FEE;
      events.push(order(`exemplo-saida-${id}`, symbol, "exit", "SELL", at, position.qty, exit, `exemplo-${id}-x`));
      events.push(trade(`exemplo-trade-${id}`, symbol, at, position, exit, pnl, hitStop ? "stop" : "signal"));
      position = null;
    }
  }
  return { events, position, candles, ma, plan };
}

function order(id, symbol, role, side, at, qty, price, client, isStop = false) {
  return {
    event_id: id,
    schema_version: 1,
    type: "order",
    occurred_at: iso(at),
    mode: "live",
    market: "spot",
    symbol,
    strategy: "media-longa-diaria",
    role,
    side,
    position_side: "long",
    order_type: isStop ? "STOP_LOSS" : "MARKET",
    status: "SIMULATED",
    quantity: qty.toFixed(8),
    price: isStop ? null : price.toFixed(2),
    stop_price: isStop ? price.toFixed(2) : null,
    client_order_id: client,
    simulated: true,
  };
}

function trade(id, symbol, at, position, exit, pnl, reason) {
  return {
    event_id: id,
    schema_version: 1,
    type: "trade",
    occurred_at: iso(at),
    mode: "live",
    market: "spot",
    symbol,
    strategy: "media-longa-diaria",
    position_side: "long",
    quantity: position.qty.toFixed(8),
    entry_price: position.price.toFixed(2),
    exit_price: exit.toFixed(2),
    pnl_quote: pnl.toFixed(2),
    fees_included: true,
    approximate: true,
    close_reason: reason,
    exit_price_source: "candle",
    entry_client_order_id: position.client,
  };
}

function totalsOf(pnls) {
  let gains = 0;
  let losses = 0;
  let win = 0;
  let lose = 0;
  for (const p of pnls) {
    if (p > 0) {
      gains += p;
      win++;
    } else if (p < 0) {
      losses -= p;
      lose++;
    }
  }
  return {
    gains_quote: gains.toFixed(2),
    losses_quote: losses.toFixed(2),
    net_quote: (gains - losses).toFixed(2),
    closed_trades: pnls.length,
    winning_trades: win,
    losing_trades: lose,
    win_rate: pnls.length ? win / pnls.length : 0,
  };
}

function regimeFor(sim, symbol) {
  const closed = sim.candles.filter((c) => c.closed);
  const last = closed.at(-1);
  const ma200 = sma(sim.candles, 200);
  const m = ma200.at(-1)?.value;
  const before = ma200.at(-21)?.value;
  const slope = m && before ? ((m - before) / before) * 100 : 0;
  const strat = sim.ma.at(-1).value;
  let state = "lateral";
  if (last.close > m && slope > 1) state = "alta";
  else if (last.close < m && slope < -1) state = "queda";
  return {
    id: `exemplo-regime-${symbol}`,
    kind: "regime",
    occurred_at: iso(last.time + 24 * 3600 + 120),
    symbol,
    data: {
      state,
      price: last.close.toFixed(2),
      ma_long: m.toFixed(2),
      ma_long_period: 200,
      ma_slope_pct: slope.toFixed(2),
      adx: (14 + Math.abs(slope) * 3).toFixed(1),
      strategy_ma: strat.toFixed(2),
      strategy_ma_period: sim.plan.period,
      band_pct: sim.plan.bandPct,
      timeframe: "1d",
    },
  };
}

// Caixa comum de exemplo: a Maré e o Garimpo dividem R$ 2.000, R$ 400 por fatia.
const CAIXA_CAPITAL = 2000;
const GARIMPO_SLICE = 400;
const GARIMPO_PLAN = [
  {
    symbol: "BTCBRL",
    highFactor: 1.32,
    cdi: 61.2,
    slices: [{ ago: 140, factor: 0.78 }],
    closed: [],
  },
  {
    symbol: "ETHBRL",
    highFactor: 1.48,
    cdi: 34.8,
    slices: [
      { ago: 60, factor: 1.05 },
      { ago: 25, factor: 0.92 },
    ],
    closed: [{ ago: 300, factor: 0.45, soldAgo: 190 }],
  },
];

function garimpoDay(now, ago) {
  return new Date(dayStart(now) - ago * DAY);
}

function ymd(date) {
  return date.toISOString().slice(0, 10).replace(/-/g, "");
}

/**
 * Bolsos de exemplo do Garimpo: o último sinal de cada moeda (para a visão
 * geral) e um sinal por dia em que houve compra ou venda (para o histórico).
 */
export function sampleGarimpo(now = new Date()) {
  const latest = [];
  const history = [];
  const holds = [];
  let realizedAll = 0;
  for (const plan of GARIMPO_PLAN) {
    const candles = sampleCandles(plan.symbol, "1d", now);
    const last = candles.filter((c) => c.closed).at(-1).close;
    const fee = 0.001;
    const buy = (ago, factor, cost) => {
      const opened = garimpoDay(now, ago);
      const price = last * factor;
      const quantity = (cost * (1 - fee)) / price;
      return { id: `${opened.toISOString().slice(0, 10)}-1`, opened, price, quantity, cost, target: price * 2, fee: cost * fee };
    };
    let cash = 0;
    let realized = 0;
    let fees = 0;
    let closedSlices = 0;
    let residueQty = 0;
    let residueCost = 0;
    const events = [];
    for (const c of plan.closed) {
      const slice = buy(c.ago, c.factor, GARIMPO_SLICE);
      const soldAt = garimpoDay(now, c.soldAgo);
      const sellPrice = slice.target * 1.01;
      // A venda anda em lotes: o que não coube fica guardado com o custo dele.
      const sold = Math.floor(slice.quantity * 1e4) / 1e4;
      residueQty += slice.quantity - sold;
      const leftCost = (slice.cost * (slice.quantity - sold)) / slice.quantity;
      residueCost += leftCost;
      const sellFee = sold * sellPrice * fee;
      const value = sold * sellPrice - sellFee;
      const pnl = value - (slice.cost - leftCost);
      fees += slice.fee + sellFee;
      realized += pnl;
      cash += pnl;
      closedSlices += 1;
      events.push({ at: slice.opened, trade: { side: "buy", slice_id: slice.id, price: slice.price.toFixed(2), quantity: slice.quantity.toFixed(8), value_quote: slice.cost.toFixed(2), fee_quote: slice.fee.toFixed(2) } });
      events.push({ at: soldAt, trade: { side: "sell", slice_id: slice.id, price: sellPrice.toFixed(2), quantity: sold.toFixed(8), residue_quantity: (slice.quantity - sold).toFixed(8), residue_cost_quote: leftCost.toFixed(4), value_quote: value.toFixed(2), fee_quote: sellFee.toFixed(2), pnl_quote: pnl.toFixed(2), held_days: c.ago - c.soldAgo } });
    }
    const open = [];
    for (const o of plan.slices) {
      const slice = buy(o.ago, o.factor, GARIMPO_SLICE);
      fees += slice.fee;
      open.push(slice);
      events.push({ at: slice.opened, trade: { side: "buy", slice_id: slice.id, price: slice.price.toFixed(2), quantity: slice.quantity.toFixed(8), value_quote: slice.cost.toFixed(2), fee_quote: slice.fee.toFixed(2) } });
    }
    // Com o caixa comum o bolso não guarda dinheiro: o que a venda rende vai para o caixa.
    cash = 0;
    const high = last * plan.highFactor;
    const equity = cash + open.reduce((sum, s) => sum + s.quantity * last, 0);
    const base = (at, action, trades) => ({
      id: `exemplo-gar-${plan.symbol.toLowerCase()}-${ymd(at)}`,
      kind: "garimpo",
      occurred_at: new Date(at.getTime() + DAY + 90 * 1000).toISOString(),
      symbol: plan.symbol,
      mode: "live",
      data: {
        action,
        candle_open: at.toISOString(),
        capital_quote: "0",
        shared_cash: true,
        slice_quote: GARIMPO_SLICE.toFixed(2),
        trigger_drop_pct: "40",
        target_pct: "100",
        max_slices: 3,
        high_window_days: 90,
        trades,
      },
    });
    const lastDay = garimpoDay(now, 1);
    latest.push({
      ...base(lastDay, "hold", []),
      data: {
        ...base(lastDay, "hold", []).data,
        seq: 400,
        price: last.toFixed(2),
        high: high.toFixed(2),
        drop_pct: ((1 - last / high) * 100).toFixed(2),
        buy_below: open.length < 3 ? (high * 0.6).toFixed(2) : "0",
        cash_quote: cash.toFixed(2),
        equity_quote: equity.toFixed(2),
        realized_pnl_quote: realized.toFixed(2),
        cdi_total_quote: "0",
        fees_quote: fees.toFixed(2),
        closed_slices: closedSlices,
        ...(residueQty > 0 ? { residue_quantity: residueQty.toFixed(8), residue_cost_quote: residueCost.toFixed(4) } : {}),
        brake_would_block: false,
        slices: open.map((s) => ({
          id: s.id,
          opened_at: s.opened.toISOString(),
          day: s.opened.toISOString().slice(0, 10),
          price: s.price.toFixed(2),
          quantity: s.quantity.toFixed(8),
          cost_quote: s.cost.toFixed(2),
          target_price: s.target.toFixed(2),
        })),
      },
    });
    for (const e of events) history.push(base(e.at, "trade", [e.trade]));
    holds.push(...open.map((s) => ({ module: "garimpo", symbol: plan.symbol, ref: s.id, cost_quote: s.cost.toFixed(2), at: s.opened.toISOString() })));
    realizedAll += realized;
  }
  history.push(...latest);
  history.sort((a, b) => b.occurred_at.localeCompare(a.occurred_at) || (a.id < b.id ? 1 : -1));
  return { signals: latest, timeline: history, holds, realized: realizedAll };
}

/** Farol de exemplo: os livros e os avisos, no formato que a API devolve. */
export function sampleFarol(now = new Date()) {
  const at = (hoursAgo) => new Date(now.getTime() - hoursAgo * 3600 * 1000).toISOString();
  const budget = 66.66;
  const mark = Object.fromEntries(PAIRS.map((p) => [p.symbol, sampleCandles(p.symbol, "1d", now).at(-1).close]));
  const net = (price, pct) => (price * (1 + pct / 100)) / (1 - FEE) ** 2;
  const rule = {
    total_quote: "200", budget_quote: String(budget), rise_levels: ["1.5", "2", "5", "7", "9"], drop_levels: ["3", "5", "7", "10"],
    target_pct: "10", stop_pct: "10", fee_rate: "0.001", sma_period: 50, frozen: false,
  };
  const signal = (symbol, seq, hoursAgo, data) => ({
    id: `farol-${symbol.toLowerCase()}-exemplo-${seq}`, kind: "farol", occurred_at: at(hoursAgo), symbol, mode: "live", data: { ...rule, seq, ...data },
  });
  const buy = (id, price, hoursAgo) => ({ side: "buy", position_id: id, reason: "manual", price: price.toFixed(2), quantity: ((budget * (1 - FEE)) / price).toFixed(8), value_quote: String(budget), fee_quote: (budget * FEE).toFixed(4), executed_at: at(hoursAgo) });

  const btc = mark.BTCBRL / 1.031;
  const position = (hoursAgo) => ({
    id: "f1", opened_at: at(hoursAgo), price: btc.toFixed(2), quantity: ((budget * (1 - FEE)) / btc).toFixed(8), cost_quote: String(budget),
    target_price: net(btc, 10).toFixed(2), stop_price: (btc * 0.9).toFixed(2),
  });
  const ethBuy = mark.ETHBRL * 0.94;
  const ethSell = net(ethBuy, 10.1);
  const pnl = budget * 0.101;
  const btcOpen = { price: btc.toFixed(2), used_quote: String(budget), position: position(20), downtrend: false, realized_pnl_quote: "0", fees_quote: "0.07", closed_count: 0 };
  const latest = [
    signal("BTCBRL", 3, 1, { ...btcOpen, action: "level", fired_pct: "2", next_pct: "5", next_price: net(btc, 5).toFixed(2) }),
    signal("ETHBRL", 3, 2, {
      action: "level", price: mark.ETHBRL.toFixed(2), used_quote: "0", peak_price: ethSell.toFixed(2), peak_at: at(30), last_sell_price: ethSell.toFixed(2), last_sell_at: at(30),
      fired_pct: "7", next_pct: "10", next_price: (ethSell * 0.9).toFixed(2), downtrend: false, realized_pnl_quote: pnl.toFixed(2), fees_quote: "0.14", closed_count: 1,
    }),
    signal("SOLBRL", 1, 3, {
      action: "check", price: mark.SOLBRL.toFixed(2), used_quote: "0", peak_price: (mark.SOLBRL * 1.018).toFixed(2), peak_at: at(9),
      next_pct: "3", next_price: (mark.SOLBRL * 1.018 * 0.97).toFixed(2), downtrend: true, realized_pnl_quote: "0", fees_quote: "0", closed_count: 0,
    }),
  ];
  const past = [
    signal("BTCBRL", 1, 20, { ...btcOpen, action: "buy", trade: buy("f1", btc, 20) }),
    signal("ETHBRL", 1, 90, { action: "buy", used_quote: String(budget), trade: buy("f1", ethBuy, 90) }),
    signal("ETHBRL", 2, 30, { action: "sell", used_quote: "0", trade: { side: "sell", position_id: "f1", reason: "target", price: ethSell.toFixed(2), quantity: ((budget * (1 - FEE)) / ethBuy).toFixed(8), value_quote: (budget + pnl).toFixed(2), fee_quote: "0.0734", pnl_quote: pnl.toFixed(2), net_pct: "10.1", executed_at: at(30) } }),
  ];
  const aviso = (symbol, seq, hoursAgo, data) => ({ kind: "farol_aviso", id: `aviso-${symbol.toLowerCase()}-farol-${seq}`, occurred_at: at(hoursAgo), mode: "live", symbol, data: { delivered: "telegram", downtrend: false, ...data } });
  const avisos = [
    aviso("BTCBRL", 1, 1, { type: "alta", level_pct: "2", price: (btc * 1.024).toFixed(2), change_pct: "2.2", ai_status: "ok", ai_view: "segurar", ai_reason: "O lucro ainda é pequeno e o alvo de 10% segue valendo.", text: "Farol: BTC com +2,2% líquido" }),
    aviso("ETHBRL", 1, 2, { type: "queda", level_pct: "-7", price: mark.ETHBRL.toFixed(2), change_pct: "-7", ai_status: "ok", ai_view: "esperar", ai_reason: "A queda segue e não há sinal de virada.", text: "Farol: ETH caiu 7% desde o pico" }),
    aviso("ETHBRL", 2, 30, { type: "venda_auto", price: ethSell.toFixed(2), pnl_quote: pnl.toFixed(2), change_pct: "10.1", text: "Farol vendeu ETH no alvo de +10%" }),
    aviso("SOLBRL", 1, 50, { type: "queda", level_pct: "-3", price: mark.SOLBRL.toFixed(2), change_pct: "-3.1", downtrend: true, ai_status: "indisponivel", text: "Farol: SOL caiu 3,1% desde o pico" }),
  ];
  return { signals: latest, timeline: [...latest, ...past, ...avisos], holds: [{ module: "farol", symbol: "BTCBRL", ref: "f1", cost_quote: String(budget), at: at(20) }], realized: pnl };
}

/** Reserva de BNB de exemplo: uma reposição e a taxa das ordens dos três módulos. */
export function sampleBnb(now = new Date()) {
  const price = 3480;
  const rate = 0.00075;
  const txs = [
    { hours: 90, module: "farol", symbol: "ETHBRL", side: "buy", order: 66.66 },
    { hours: 52, type: "topup", module: "bnb", symbol: "BNBBRL", side: "buy", order: 20 },
    { hours: 30, module: "farol", symbol: "ETHBRL", side: "sell", order: 73.39 },
    { hours: 26, module: "mare", symbol: "BTCBRL", side: "buy", order: 299.4 },
    { hours: 20, module: "farol", symbol: "BTCBRL", side: "buy", order: 66.66 },
    { hours: 6, module: "garimpo", symbol: "ETHBRL", side: "buy", order: 398.7 },
  ];
  let feesBnb = 0;
  let fees = 0;
  let topups = 0;
  let balance = 0.0021;
  const signal = (seq, at, data) => ({
    id: `bnb-exemplo-${seq}`, kind: "bnb", occurred_at: at, symbol: "", mode: "live",
    data: {
      enabled: true, burn: "on", min_quote: "5", buy_quote: "20", balance_bnb: balance.toFixed(8), balance_quote: (balance * price).toFixed(2), price_quote: String(price), checked_at: at,
      reserve_quote: topups ? (topups - fees).toFixed(2) : "0", topups_today: 0, max_topups_day: 2, fees_total_bnb: feesBnb.toFixed(8), fees_total_quote: fees.toFixed(4), topups_total_quote: topups.toFixed(2), ...data,
    },
  });
  const timeline = txs.map((t, i) => {
    const at = new Date(now.getTime() - t.hours * 3600 * 1000).toISOString();
    const topup = t.type === "topup";
    const value = topup ? t.order : t.order * rate;
    const quantity = value / price;
    if (topup) {
      topups += value;
      balance += quantity;
    } else {
      fees += value;
      feesBnb += quantity;
      balance -= quantity;
    }
    const tx = { type: topup ? "topup" : "fee", module: t.module, symbol: t.symbol, side: t.side, order_id: `exemplo-${i + 1}`, quantity_bnb: quantity.toFixed(8), value_quote: value.toFixed(4), price_quote: String(price), order_quote: String(t.order), executed_at: at };
    return signal(i + 1, at, { event: tx.type, tx });
  });
  const latest = signal(txs.length + 1, new Date(now.getTime() - 4 * 60 * 1000).toISOString(), { event: "status" });
  return { signals: [latest], timeline: [latest, ...timeline], reserve: topups - fees };
}

/** Visão geral e linha do tempo de exemplo, no formato das rotas novas. */
export function sampleLive(now = new Date()) {
  const sims = PAIRS.map((p) => ({ symbol: p.symbol, ...simulate(p.symbol, now) }));
  const all = sims.flatMap((s) => s.events).sort((a, b) => a.occurred_at.localeCompare(b.occurred_at));
  const trades = all.filter((e) => e.type === "trade");
  const today = brasiliaDayKey(now);
  const started = new Date(now.getTime() - 26 * 60 * 60 * 1000);
  const seen = new Date(now.getTime() - 35 * 1000);

  let cum = 0;
  const equity = trades.map((t) => {
    cum += Number(t.pnl_quote);
    return { t: t.occurred_at, symbol: t.symbol, pnl_quote: t.pnl_quote, cum_quote: cum.toFixed(2) };
  });
  const daysMap = new Map();
  const reasonsMap = new Map();
  for (const t of trades) {
    const day = brasiliaDayKey(new Date(t.occurred_at));
    if (!daysMap.has(day)) daysMap.set(day, []);
    daysMap.get(day).push(Number(t.pnl_quote));
    if (!reasonsMap.has(t.close_reason)) reasonsMap.set(t.close_reason, []);
    reasonsMap.get(t.close_reason).push(Number(t.pnl_quote));
  }

  const positions = [];
  const pairs = sims.map((s) => {
    const pnls = s.events.filter((e) => e.type === "trade").map((e) => Number(e.pnl_quote));
    const lastTrade = s.events.filter((e) => e.type === "trade").at(-1);
    if (s.position) {
      positions.push({
        symbol: s.symbol,
        market: "spot",
        strategy: "media-longa-diaria",
        position_side: "long",
        status: "SIMULATED",
        quantity: s.position.qty.toFixed(8),
        entry_price: s.position.price.toFixed(2),
        stop_price: s.position.stop.toFixed(2),
        opened_at: iso(s.position.at),
        entry_event_id: `exemplo-ordem-${s.position.client}`,
        stale: false,
      });
    }
    return {
      symbol: s.symbol,
      market: "spot",
      strategy: "media-longa-diaria",
      totals: totalsOf(pnls),
      best_quote: pnls.length ? Math.max(...pnls).toFixed(2) : undefined,
      worst_quote: pnls.length ? Math.min(...pnls).toFixed(2) : undefined,
      last_trade_at: lastTrade?.occurred_at,
      last_pnl_quote: lastTrade?.pnl_quote,
      open: Boolean(s.position),
    };
  });

  const signals = sims.map((s) => regimeFor(s, s.symbol));
  const brakeAt = new Date(now.getTime() - 5 * 60 * 60 * 1000);
  signals.push({
    id: "exemplo-freio-1",
    kind: "news_brake",
    occurred_at: brakeAt.toISOString(),
    symbol: "SOLBRL",
    data: {
      action: "block",
      enforced: false,
      target: "rede",
      headline: "Exemplo: rede da Solana fica parada por algumas horas",
      source: "Exemplo",
      until: new Date(brakeAt.getTime() + 3 * DAY).toISOString(),
      reason: "Notícia de rede conta sempre, sem valor mínimo.",
    },
  });
  for (const s of sims) {
    const idle = s.position ? 0 : PER_PAIR;
    signals.push({
      id: `exemplo-cdi-${s.symbol}`,
      kind: "cdi",
      occurred_at: new Date(now.getTime() - 3 * 60 * 60 * 1000).toISOString(),
      symbol: s.symbol,
      data: {
        quote: "BRL",
        idle_quote: idle.toFixed(2),
        yield_quote: (idle * 0.0004).toFixed(2),
        accrued_quote: (s.symbol === "SOLBRL" ? 61.4 : s.symbol === "ETHBRL" ? 38.2 : 22.7).toFixed(2),
        annual_rate_pct: "14.9",
        days: 1,
      },
    });
  }

  // Exemplo de par vendido na mão pelo painel: a Maré espera um novo cruzamento.
  const sold = sims.find((s) => !s.position);
  if (sold) {
    signals.push({
      id: `exemplo-mare-${sold.symbol}-manual`,
      kind: "mare",
      occurred_at: new Date(now.getTime() - 2 * 60 * 60 * 1000).toISOString(),
      symbol: sold.symbol,
      data: { action: "manual_sell", signal: "none", position: "cash", await_cross: true, price: "1", residue_quantity: "0.00006", residue_cost_quote: "0.71", note: "Exemplo: venda manual pelo painel" },
    });
  }

  const garimpo = sampleGarimpo(now);
  signals.push(...garimpo.signals);
  // Caixa comum: o que está aberto nos dois módulos sai dos R$ 2.000.
  const mareHolds = sims
    .filter((s) => s.position)
    .map((s) => ({ module: "mare", symbol: s.symbol, cost_quote: (s.position.qty * s.position.price).toFixed(2), at: new Date(s.position.at * 1000).toISOString() }));
  const farol = sampleFarol(now);
  signals.push(...farol.signals);
  const bnb = sampleBnb(now);
  signals.push(...bnb.signals);
  const bnbHolds = [{ module: "bnb", symbol: "BNBBRL", ref: "reserva", cost_quote: bnb.reserve.toFixed(2), at: new Date(now.getTime() - 52 * 3600 * 1000).toISOString() }];
  const holds = [...mareHolds, ...garimpo.holds, ...farol.holds, ...bnbHolds];
  const sum = (list) => list.reduce((t, h) => t + Number(h.cost_quote), 0);
  const invested = sum(holds);
  signals.push({
    id: "exemplo-caixa-1",
    kind: "caixa",
    occurred_at: new Date(now.getTime() - 40 * 60 * 1000).toISOString(),
    symbol: "",
    mode: "live",
    data: {
      event: "skip",
      capital_quote: CAIXA_CAPITAL.toFixed(2),
      cash_quote: (CAIXA_CAPITAL - invested).toFixed(2),
      invested_quote: invested.toFixed(2),
      mare_invested_quote: sum(mareHolds).toFixed(2),
      garimpo_invested_quote: sum(garimpo.holds).toFixed(2),
      farol_invested_quote: sum(farol.holds).toFixed(2),
      bnb_invested_quote: sum(bnbHolds).toFixed(2),
      realized_pnl_quote: (garimpo.realized + farol.realized).toFixed(2),
      cdi_total_quote: "0.84",
      mare_order_quote: PER_PAIR.toFixed(2),
      garimpo_slice_quote: GARIMPO_SLICE.toFixed(2),
      skipped_count: 1,
      last_skip: { at: new Date(now.getTime() - 40 * 60 * 1000).toISOString(), module: "garimpo", symbol: "ETHBRL", needed_quote: GARIMPO_SLICE.toFixed(2), cash_quote: "200.00" },
      holds,
      note: "Exemplo de compra pulada por falta de caixa",
    },
  });

  // Travas do modo real e saldo da conta, que a faixa do topo mostra em todas as abas.
  signals.push({
    id: "exemplo-travas-1",
    kind: "travas",
    occurred_at: new Date(now.getTime() - 60 * 1000).toISOString(),
    symbol: "",
    mode: "live",
    data: {
      paused: false, day: today, bought_today_quote: "0", realized_today_quote: "0", orders_today: 0,
      max_order_quote: "500.00", max_daily_buy_quote: "800.00", daily_loss_limit_quote: "300.00", loss_locked: false,
      account: { quote_asset: "BRL", free_quote: "2209.98", locked_quote: "0", total_quote: "3127.40", unpriced_assets: 0, checked_at: new Date(now.getTime() - 3 * 60 * 1000).toISOString(), assets: [] },
    },
  });

  const overview = {
    example: true,
    server_time: now.toISOString(),
    mode: "live",
    online: true,
    instance: {
      instance: "mac-mini",
      version: "v0.1.0",
      commit: "a1b2c3d4e5f67890",
      started_at: started.toISOString(),
      mode: "live",
      config_source: "arquivo",
      config_name: "plano-media-longa.yaml",
      symbols: PAIRS.map((p) => p.symbol),
      sent_at: seen.toISOString(),
      last_seen: seen.toISOString(),
      online: true,
      uptime_seconds: 26 * 3600,
    },
    instances: [],
    last_event_at: all.at(-1)?.occurred_at,
    totals: totalsOf(trades.map((t) => Number(t.pnl_quote))),
    today: totalsOf(trades.filter((t) => brasiliaDayKey(new Date(t.occurred_at)) === today).map((t) => Number(t.pnl_quote))),
    positions,
    pairs,
    reasons: [...reasonsMap.entries()].map(([reason, pnls]) => ({ reason, totals: totalsOf(pnls) })),
    daily: [...daysMap.entries()].map(([day, pnls]) => ({ day, totals: totalsOf(pnls) })),
    equity,
    signals,
  };

  const timeline = [
    ...all.map((e) => ({
      kind: e.type,
      id: e.event_id,
      occurred_at: e.occurred_at,
      mode: e.mode,
      symbol: e.symbol,
      market: e.market,
      [e.type]: e,
    })),
    ...signals.filter((s) => !["garimpo", "mare", "farol", "travas", "bnb"].includes(s.kind)).map((s) => ({ ...s, mode: "live" })),
    ...garimpo.timeline,
    ...farol.timeline,
    ...bnb.timeline,
    ...sampleAvisos(now),
  ].sort((a, b) => b.occurred_at.localeCompare(a.occurred_at) || (a.id < b.id ? 1 : -1));

  return { overview, timeline: { items: timeline, server_time: now.toISOString() } };
}

/** Avisos do Garimpo e da Maré de exemplo, como o bot manda no Telegram. */
function sampleAvisos(now) {
  const at = (hoursAgo) => new Date(now.getTime() - hoursAgo * 3600 * 1000).toISOString();
  return [
    {
      kind: "garimpo_aviso", id: "aviso-btcbrl-exemplo-1", occurred_at: at(5), mode: "live", symbol: "BTCBRL",
      data: { type: "queda", level_pct: "-3", price: "260700", reference_price: "268824", change_pct: "-3.02", ai_status: "ok", ai_view: "esperar",
        ai_reason: "A queda ainda está longe da compra automática e o histórico mostra que costuma seguir.", delivered: "telegram",
        text: "BTC caiu 3% desde a sua venda de 22/12\nR$ 268.824 → R$ 260.700." },
    },
    {
      kind: "garimpo_aviso", id: "aviso-ethbrl-exemplo-1", occurred_at: at(2), mode: "live", symbol: "ETHBRL",
      data: { type: "queda", level_pct: "-2", price: "8480", reference_price: "8653.25", change_pct: "-2", ai_status: "indisponivel", delivered: "telegram",
        text: "ETH caiu 2% desde a sua venda de 22/12\nR$ 8.653,25 → R$ 8.480,00." },
    },
    {
      kind: "garimpo_aviso", id: "aviso-solbrl-exemplo-mare", occurred_at: at(9), mode: "live", symbol: "SOLBRL",
      data: { type: "mare_perto", ai_status: "ok", ai_view: "esperar", ai_reason: "O preço ainda não fechou acima da linha.", delivered: "telegram",
        text: "SOL está a 1,5% da linha de compra da Maré" },
    },
  ];
}
