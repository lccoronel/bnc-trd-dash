/**
 * BNB das taxas: o saldo, a reserva que o bot repõe sozinho e cada transação
 * (reposição ou taxa de uma ordem). Só a conta, sem o DOM. Tudo vem do sinal
 * `bnb` do modo real.
 */
import { parseTime, toNumber } from "./api.js";
import { assetOf } from "./live.js";

/** Fora da linha do tempo padrão da API; o painel pede à parte. */
export const BNB_KIND = "bnb";
/** Módulos do pedido order_size que mudam a reserva. */
export const BNB_MIN = "bnb_min";
export const BNB_BUY = "bnb_buy";
/** Limites que a API e o bot aceitam, em reais. */
export const BNB_LIMITS = { [BNB_MIN]: { min: 1, max: 100 }, [BNB_BUY]: { min: 10, max: 200 } };

const text = (v) => (v == null ? "" : String(v));

function num(value) {
  const n = toNumber(value);
  return n == null || !Number.isFinite(n) ? null : n;
}

/** O número no fim do id (bnb-<hora>-<sequência>) desempata sinais do mesmo segundo. */
function seqOf(id) {
  const n = Number(text(id).split("-").at(-1));
  return Number.isFinite(n) ? n : 0;
}

/** Retrato da reserva no último sinal `bnb`. Nulo no bot que ainda não manda. */
export function bnbState(signals) {
  let latest = null;
  for (const s of signals || []) {
    if (s?.kind !== BNB_KIND) continue;
    const diff = latest ? (s.occurredAt?.getTime() ?? 0) - (latest.occurredAt?.getTime() ?? 0) : 1;
    if (diff > 0 || (diff === 0 && seqOf(s.id) > seqOf(latest.id))) latest = s;
  }
  if (!latest) return null;
  const d = latest.data || {};
  const burn = text(d.burn).toLowerCase();
  return {
    at: latest.occurredAt,
    checkedAt: parseTime(d.checked_at),
    enabled: d.enabled === true,
    burn: burn === "on" || burn === "off" ? burn : "unknown",
    burnWhy: text(d.burn_why),
    min: num(d.min_quote),
    buy: num(d.buy_quote),
    balance: num(d.balance_bnb),
    balanceQuote: num(d.balance_quote),
    price: num(d.price_quote),
    reserve: num(d.reserve_quote) ?? 0,
    topupsToday: num(d.topups_today) ?? 0,
    maxTopups: num(d.max_topups_day),
    feesBnb: num(d.fees_total_bnb) ?? 0,
    feesQuote: num(d.fees_total_quote) ?? 0,
    topupsQuote: num(d.topups_total_quote) ?? 0,
    note: text(d.note),
  };
}

/** Situação da taxa em BNB, para a etiqueta e o aviso no topo da aba. */
export function bnbStatus(b) {
  if (!b) return { id: "none", label: "Aguardando o bot", tone: "" };
  if (b.burn === "off") return { id: "off", label: "Taxa em BNB desligada na Binance", tone: "warn" };
  if (!b.enabled) return { id: "manual", label: "Reposição automática desligada", tone: "flat" };
  if (b.burn === "unknown") return { id: "unknown", label: "Taxa em BNB ainda não confirmada", tone: "flat" };
  if (b.balanceQuote != null && b.min != null && b.balanceQuote < b.min) return { id: "low", label: "BNB acabando", tone: "warn" };
  return { id: "on", label: "Taxas pagas em BNB", tone: "up" };
}

/** Todas as transações de BNB (reposições e taxas), sem repetir, da mais nova para a mais antiga. */
export function bnbTransactions(items) {
  const byId = new Map();
  for (const item of items || []) {
    const signal = item?.signal || (item?.kind === BNB_KIND ? item : null);
    if (!signal || signal.kind !== BNB_KIND || byId.has(signal.id)) continue;
    const t = signal.data?.tx;
    const type = text(t?.type).toLowerCase();
    if (type !== "fee" && type !== "topup") continue;
    const symbol = text(t.symbol).toUpperCase();
    byId.set(signal.id, {
      id: signal.id,
      type,
      at: parseTime(t.executed_at) ?? signal.occurredAt,
      module: text(t.module).toLowerCase(),
      symbol,
      coin: assetOf(symbol),
      side: text(t.side).toLowerCase(),
      orderId: text(t.order_id),
      quantity: num(t.quantity_bnb),
      value: num(t.value_quote),
      price: num(t.price_quote),
      order: num(t.order_quote),
      estimated: t.estimated === true,
    });
  }
  return [...byId.values()].sort((a, b) => (b.at?.getTime() ?? 0) - (a.at?.getTime() ?? 0) || seqOf(b.id) - seqOf(a.id));
}

const FEE_RATE = 0.001;
const NEAR_MS = 3 * 60 * 1000;

/**
 * Quanto uma venda da Maré devolveu em reais, já sem a taxa. O trade traz só a
 * quantidade e o preço; a taxa vem da lista de BNB (mesma moeda, mesmo valor,
 * quase a mesma hora) e, sem ela, é a de 0,1% que a Binance desconta em reais.
 */
export function mareReturned(trade, txs = []) {
  const qty = num(trade?.quantity);
  const price = num(trade?.exitPrice);
  if (qty == null || price == null) return null;
  const gross = qty * price;
  const at = trade.occurredAt?.getTime() ?? 0;
  const fee = txs.find((t) => t.type === "fee" && t.module === "mare" && t.side === "sell" && t.symbol === trade.symbol
    && t.value != null && Math.abs((t.at?.getTime() ?? 0) - at) <= NEAR_MS && t.order != null && Math.abs(t.order - gross) <= gross * 0.002);
  return gross - (fee ? fee.value : gross * FEE_RATE);
}

/**
 * Restinho parado de um módulo numa moeda: o que não coube num lote e espera a
 * próxima venda. Nulo quando não há.
 */
export function leftover(data, price = null) {
  const quantity = num(data?.residue_quantity);
  const cost = num(data?.residue_cost_quote) ?? 0;
  if (quantity == null || quantity <= 0) return null;
  const mark = num(price);
  return { quantity, cost, value: mark != null ? quantity * mark : null };
}

/** Limites do valor digitado: o mínimo fica abaixo da reposição, e a reposição cabe no teto por ordem. */
export function bnbSizeRange(module, b, maxOrder = null) {
  const limit = BNB_LIMITS[module];
  if (!limit) return null;
  return module === BNB_MIN
    ? { ...limit, below: b?.buy ?? null }
    : { min: limit.min, max: maxOrder != null ? Math.min(limit.max, maxOrder) : limit.max, above: b?.min ?? null };
}
