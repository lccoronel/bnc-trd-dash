/**
 * Farol: compras curtas, uma por moeda, com alvo e stop que vendem sozinhos.
 * Aqui fica só a conta, sem o DOM. O livro de cada moeda vem inteiro no último
 * sinal `farol`; o lucro líquido é refeito com o preço de agora.
 */
import { parseTime, toNumber } from "./api.js";
import { realBuyBlock } from "./commands.js";
import { brasiliaDayKey } from "./explain.js";

/** Fora da linha do tempo padrão da API; o painel pede à parte. */
export const FAROL_KIND = "farol";
export const FAROL_AVISO_KIND = "farol_aviso";

const text = (v) => (v == null ? "" : String(v));

function num(value) {
  const n = toNumber(value);
  return n == null || !Number.isFinite(n) ? null : n;
}

const positive = (v) => {
  const n = num(v);
  return n != null && n > 0 ? n : null;
};

const levels = (v) => (Array.isArray(v) ? v.map(num).filter((n) => n != null) : []);

/** Quanto entraria vendendo tudo a `price`, já sem a taxa da venda. */
export function farolSale(position, price, feeRate) {
  const px = positive(price);
  if (!position?.quantity || px == null) return null;
  const gross = position.quantity * px;
  const fee = gross * feeRate;
  const value = gross - fee;
  const pnl = value - position.cost;
  return { price: px, gross, fee, value, pnl, pct: position.cost ? (pnl / position.cost) * 100 : null };
}

/** Uma moeda do Farol a partir do último sinal dela e do preço de agora. */
export function farolCoin(signal, price = null) {
  if (!signal || signal.kind !== FAROL_KIND) return null;
  const d = signal.data || {};
  const feeRate = num(d.fee_rate) ?? 0.001;
  const mark = positive(price) ?? positive(d.price);
  const raw = d.position && typeof d.position === "object" ? d.position : null;
  const position = raw && {
    id: text(raw.id),
    openedAt: parseTime(raw.opened_at),
    price: num(raw.price),
    quantity: num(raw.quantity) ?? 0,
    cost: num(raw.cost_quote) ?? 0,
    target: num(raw.target_price),
    stop: num(raw.stop_price),
  };
  const sale = position ? farolSale(position, mark, feeRate) : null;
  const peak = position ? null : positive(d.peak_price);
  const targetPct = num(d.target_pct);
  const nextPct = positive(d.next_pct);
  const residueCost = num(d.residue_cost_quote) ?? 0;
  const residueQty = num(d.residue_quantity) ?? 0;
  const budget = num(d.budget_quote) ?? 0;
  return {
    symbol: signal.symbol,
    mode: signal.mode || "",
    at: signal.occurredAt,
    price: mark,
    feeRate,
    total: num(d.total_quote) ?? 0,
    budget,
    used: num(d.used_quote) ?? 0,
    // A sobra do lote conta no dinheiro da moeda: a próxima compra gasta o resto.
    buyValue: Math.max(0, Math.floor((budget - residueCost) * 100 + 1e-6) / 100),
    residueCost,
    residueQty,
    residueValue: mark != null ? residueQty * mark : null,
    riseLevels: levels(d.rise_levels),
    dropLevels: levels(d.drop_levels),
    targetPct,
    stopPct: num(d.stop_pct),
    position,
    netPct: sale?.pct ?? null,
    pnl: sale?.pnl ?? null,
    peak,
    peakAt: peak != null ? parseTime(d.peak_at) : null,
    dropPct: peak != null && mark != null ? Math.max(0, (1 - mark / peak) * 100) : null,
    lastSellPrice: positive(d.last_sell_price),
    lastSellAt: parseTime(d.last_sell_at),
    // No próximo nível: aviso, ou a venda sozinha quando ele já é o alvo.
    next: nextPct == null ? null : {
      pct: nextPct,
      price: positive(d.next_price),
      kind: !position ? "drop" : targetPct != null && nextPct >= targetPct ? "target" : "rise",
    },
    downtrend: d.downtrend === true,
    smaPeriod: num(d.sma_period),
    frozen: d.frozen === true,
    frozenWhy: text(d.frozen_why),
    realized: num(d.realized_pnl_quote) ?? 0,
    fees: num(d.fees_quote) ?? 0,
    closed: num(d.closed_count) ?? 0,
  };
}

/** Uma entrada por moeda, do último sinal de cada uma. `prices` é { SYMBOL: preço }. */
export function farolCoins(signals, prices = {}) {
  const latest = new Map();
  for (const s of signals || []) {
    if (s?.kind !== FAROL_KIND || !s.symbol) continue;
    const current = latest.get(s.symbol);
    if (!current || s.occurredAt > current.occurredAt) latest.set(s.symbol, s);
  }
  return [...latest.values()]
    .map((s) => farolCoin(s, prices[s.symbol]))
    .filter(Boolean)
    .sort((a, b) => a.symbol.localeCompare(b.symbol));
}

/** O dinheiro do Farol somando as moedas: quanto está em uso do total. */
export function farolMoney(coins) {
  const list = coins || [];
  if (!list.length) return null;
  const newest = list.reduce((a, b) => ((b.at?.getTime() ?? 0) > (a.at?.getTime() ?? 0) ? b : a));
  const used = list.reduce((s, c) => s + c.used, 0);
  const total = newest.total;
  return {
    total,
    used,
    free: Math.max(0, total - used),
    usedPct: total > 0 ? Math.min(100, (used / total) * 100) : 0,
    residue: list.reduce((s, c) => s + c.residueCost, 0),
  };
}

/** Compras e vendas do Farol dos sinais `farol`, sem repetir, da mais nova para a mais antiga. */
export function farolTrades(items) {
  const byId = new Map();
  for (const item of items || []) {
    const signal = item?.signal || (item?.kind === FAROL_KIND ? item : null);
    if (!signal || signal.kind !== FAROL_KIND || byId.has(signal.id)) continue;
    const t = signal.data?.trade;
    const side = text(t?.side).toLowerCase();
    if (side !== "buy" && side !== "sell") continue;
    const at = parseTime(t.executed_at) ?? signal.occurredAt;
    byId.set(signal.id, {
      key: signal.id,
      symbol: signal.symbol,
      side,
      positionId: text(t.position_id),
      reason: text(t.reason).toLowerCase(),
      at,
      day: at ? brasiliaDayKey(at) : "",
      price: num(t.price),
      quantity: num(t.quantity),
      value: num(t.value_quote),
      fee: num(t.fee_quote),
      pnl: side === "sell" ? num(t.pnl_quote) ?? 0 : null,
      pct: side === "sell" ? num(t.net_pct) : null,
      // O livro do sinal já é o de depois da ordem: o que sobrou da venda fica guardado.
      residueQty: side === "sell" ? num(signal.data?.residue_quantity) ?? 0 : 0,
      residueCost: side === "sell" ? num(signal.data?.residue_cost_quote) ?? 0 : 0,
    });
  }
  return [...byId.values()].sort((a, b) => (b.at?.getTime() ?? 0) - (a.at?.getTime() ?? 0) || b.key.localeCompare(a.key));
}

/**
 * Se dá para comprar agora, pelo que o painel sabe. O bot confere tudo de novo;
 * isto só evita mandar um pedido que já se sabe que vai voltar.
 */
export function farolBuyCheck(coin, { cash = null, travas = null } = {}) {
  if (!coin) return { ok: false, reason: "Não achei esta moeda no Farol." };
  if (coin.position) return { ok: false, reason: "O Farol já tem uma compra aberta desta moeda." };
  if (coin.frozen) return { ok: false, reason: "O Farol está parado nesta moeda até a conta ser conferida." };
  if (coin.price == null) return { ok: false, reason: "Ainda não tenho o preço de agora deste par." };
  if (coin.buyValue <= 0) return { ok: false, reason: "O dinheiro do Farol nesta moeda já está em uso." };
  if (cash != null && cash + 1e-9 < coin.buyValue) return { ok: false, reason: "O caixa comum não tem dinheiro para esta compra." };
  const blocked = realBuyBlock(travas, coin.buyValue, "A compra");
  return blocked ? { ok: false, reason: blocked } : { ok: true, reason: "" };
}

/** Preço em que uma compra a `price` chega a `pct`% de lucro líquido das duas taxas. */
export function netPrice(price, pct, feeRate) {
  return (price * (1 + pct / 100)) / (1 - feeRate) ** 2;
}
