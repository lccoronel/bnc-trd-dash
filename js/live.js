/**
 * Dados do painel em tempo real, sem o DOM.
 *
 * A tela abre com GET /api/v1/overview e depois busca só o que chegou com
 * GET /api/v1/timeline?after=…. Se a API ainda não tiver essas rotas (404),
 * o painel monta a mesma visão com as rotas antigas (ordens, trades, resumo
 * e status), para o merge do painel não depender do merge da API.
 */
import {
  ApiError,
  REPORT_MODES,
  deriveSummary,
  fetchDashboard,
  normalizeBaseUrl,
  normalizeInstance,
  normalizeOrder,
  normalizeSummary,
  normalizeTrade,
  parseTime,
  toNumber,
} from "./api.js";
import { brasiliaDayKey, deriveOpenPositions, isInstanceOnline } from "./explain.js";

export const LIVE_ENDPOINTS = {
  overview: "/api/v1/overview",
  timeline: "/api/v1/timeline",
};

export const SIGNAL_KINDS = ["regime", "news_brake", "cdi", "garimpo", "mare", "caixa", "garimpo_aviso", "farol", "farol_aviso", "bnb"];
/** O Garimpo fica fora da linha do tempo padrão da API; o painel pede à parte. */
export const GARIMPO_KIND = "garimpo";
export const CAIXA_KIND = "caixa";
/** Sinal das travas do modo real: parar tudo e as contas do dia. Fica fora da linha do tempo. */
export const TRAVAS_KIND = "travas";
export const AVISO_KIND = "garimpo_aviso";
export const EVENT_KINDS = ["order", "trade"];
export const TIMELINE_LIMIT = 200;
export const MAX_TIMELINE_ITEMS = 1000;

const QUOTES = ["USDT", "USDC", "FDUSD", "BRL", "BUSD", "TUSD", "BTC", "ETH"];

/** Moeda de cotação do par: BTCBRL → BRL, ETHUSDT → USDT. */
export function quoteOf(symbol) {
  const sym = String(symbol || "").toUpperCase();
  for (const quote of QUOTES) {
    if (sym.length > quote.length && sym.endsWith(quote)) return quote;
  }
  return "";
}

export function assetOf(symbol) {
  const sym = String(symbol || "").toUpperCase();
  const quote = quoteOf(sym);
  return quote ? sym.slice(0, -quote.length) : sym;
}

function text(value) {
  return value == null ? "" : String(value);
}

function totalsOf(raw) {
  const summary = normalizeSummary(raw && typeof raw === "object" ? raw : {});
  return {
    gains: summary.gainsQuote ?? 0,
    losses: summary.lossesQuote ?? 0,
    net: summary.netQuote ?? 0,
    closed: summary.closedTrades ?? 0,
    winning: summary.winningTrades ?? 0,
    losing: summary.losingTrades ?? 0,
    winRate: summary.closedTrades ? summary.winRate : null,
  };
}

function totalsFromSummary(summary) {
  if (!summary) return totalsOf({});
  return {
    gains: summary.gainsQuote ?? 0,
    losses: summary.lossesQuote ?? 0,
    net: summary.netQuote ?? 0,
    closed: summary.closedTrades ?? 0,
    winning: summary.winningTrades ?? 0,
    losing: summary.losingTrades ?? 0,
    winRate: summary.closedTrades ? summary.winRate : null,
  };
}

export function normalizeSignal(raw) {
  if (!raw || typeof raw !== "object") return null;
  const kind = text(raw.kind).toLowerCase();
  if (!SIGNAL_KINDS.includes(kind) && kind !== TRAVAS_KIND) return null;
  const data = raw.data && typeof raw.data === "object" && !Array.isArray(raw.data) ? raw.data : {};
  return {
    id: text(raw.id ?? raw.signal_id),
    kind,
    occurredAt: parseTime(raw.occurred_at),
    symbol: text(raw.symbol).toUpperCase(),
    mode: text(raw.mode),
    data,
  };
}

function normalizePosition(raw) {
  if (!raw || typeof raw !== "object") return null;
  return {
    symbol: text(raw.symbol),
    market: text(raw.market),
    strategy: text(raw.strategy),
    positionSide: text(raw.position_side).toLowerCase(),
    status: text(raw.status),
    quantity: toNumber(raw.quantity),
    entryPrice: toNumber(raw.entry_price),
    stopPrice: toNumber(raw.stop_price),
    since: parseTime(raw.opened_at),
    entryEventId: text(raw.entry_event_id),
    stale: raw.stale === true,
    staleReason: text(raw.stale_reason),
  };
}

function normalizePair(raw) {
  if (!raw || typeof raw !== "object") return null;
  return {
    symbol: text(raw.symbol),
    market: text(raw.market),
    strategy: text(raw.strategy),
    totals: totalsOf(raw.totals),
    best: toNumber(raw.best_quote),
    worst: toNumber(raw.worst_quote),
    lastTradeAt: parseTime(raw.last_trade_at),
    lastPnl: toNumber(raw.last_pnl_quote),
    open: raw.open === true,
  };
}

/** Converte a resposta de /api/v1/overview para o formato da tela. */
export function normalizeOverview(payload) {
  const p = payload && typeof payload === "object" ? payload : {};
  const instances = Array.isArray(p.instances) ? p.instances.map(normalizeInstance).filter(Boolean) : [];
  const instance = normalizeInstance(p.instance);
  return {
    source: "overview",
    serverTime: parseTime(p.server_time),
    mode: text(p.mode) || "dry_run",
    instance,
    online: p.online === true,
    instances,
    lastEventAt: parseTime(p.last_event_at),
    totals: totalsOf(p.totals),
    today: totalsOf(p.today),
    positions: (p.positions || []).map(normalizePosition).filter(Boolean),
    pairs: (p.pairs || []).map(normalizePair).filter(Boolean),
    reasons: (p.reasons || []).map((r) => ({ reason: text(r?.reason), totals: totalsOf(r?.totals) })),
    daily: (p.daily || []).map((d) => ({ day: text(d?.day), totals: totalsOf(d?.totals) })).filter((d) => d.day),
    equity: (p.equity || [])
      .map((e) => ({ t: parseTime(e?.t), symbol: text(e?.symbol), pnl: toNumber(e?.pnl_quote), cum: toNumber(e?.cum_quote) }))
      .filter((e) => e.t && e.cum != null),
    signals: (p.signals || []).map(normalizeSignal).filter(Boolean),
  };
}

/** Um item da linha do tempo: ordem, trade ou sinal. */
export function normalizeTimelineItem(raw) {
  if (!raw || typeof raw !== "object") return null;
  const kind = text(raw.kind).toLowerCase();
  const base = { kind, id: text(raw.id), occurredAt: parseTime(raw.occurred_at), symbol: text(raw.symbol), market: text(raw.market), mode: text(raw.mode) };
  if (!base.id || !base.occurredAt) return null;
  if (kind === "order" && raw.order) return { ...base, record: normalizeOrder({ ...raw.order, type: "order" }) };
  if (kind === "trade" && raw.trade) return { ...base, record: normalizeTrade({ ...raw.trade, type: "trade" }) };
  if (SIGNAL_KINDS.includes(kind)) {
    const signal = normalizeSignal({ ...raw, kind });
    return signal ? { ...base, signal } : null;
  }
  return null;
}

function itemOrder(left, right) {
  const diff = right.occurredAt.getTime() - left.occurredAt.getTime();
  if (diff !== 0) return diff;
  return left.id < right.id ? 1 : left.id > right.id ? -1 : 0;
}

/** Junta duas listas da linha do tempo sem repetir, do mais novo para o mais antigo. */
export function mergeTimeline(current, incoming, max = MAX_TIMELINE_ITEMS) {
  const byId = new Map();
  for (const item of [...(current || []), ...(incoming || [])]) {
    if (item?.id) byId.set(item.id, item);
  }
  return [...byId.values()].sort(itemOrder).slice(0, max);
}

/** Itens que vieram depois do mais novo que a tela já tem. */
export function newestTime(items) {
  let best = null;
  for (const item of items || []) {
    if (item?.occurredAt && (!best || item.occurredAt > best)) best = item.occurredAt;
  }
  return best;
}

export function liveUrl(baseUrl, path, params = {}) {
  const base = normalizeBaseUrl(baseUrl);
  if (!base) throw new ApiError("Endereço da API inválido.", { kind: "config" });
  const url = new URL(base + path);
  for (const [key, value] of Object.entries(params)) {
    if (value == null || value === "") continue;
    url.searchParams.set(key, value instanceof Date ? value.toISOString() : String(value));
  }
  return url.toString();
}

async function getJson(url, fetchImpl, signal, readKey = "") {
  let response;
  const headers = { Accept: "application/json" };
  if (readKey) headers.Authorization = `Bearer ${readKey}`;
  try {
    response = await fetchImpl(url, { signal, headers, cache: "no-store" });
  } catch (error) {
    if (error?.name === "AbortError") throw error;
    throw new ApiError("A conexão com a API falhou antes de uma resposta. Confira a rede e o endereço.", { url, kind: "network" });
  }
  if (!response.ok) {
    let detail = "";
    try {
      const body = await response.json();
      if (typeof body?.error === "string") detail = body.error;
    } catch {
      detail = "";
    }
    const message =
      response.status === 401 && readKey !== undefined && /mode=live/.test(url)
        ? "O modo real pede a senha de leitura do painel."
        : response.status === 404
        ? "A API não tem esta rota (erro 404)."
        : `A API respondeu com erro ${response.status}${detail ? `: ${detail}` : "."}`;
    throw new ApiError(message, { status: response.status, url, kind: "http" });
  }
  try {
    return await response.json();
  } catch {
    throw new ApiError("A API respondeu algo que não é JSON.", { url, kind: "parse" });
  }
}

/**
 * Busca a visão geral. Com 404 em /overview, cai nas rotas antigas e devolve
 * a mesma estrutura com source "legacy" e a linha do tempo já montada.
 */
export async function fetchOverview(baseUrl, { mode = "", fetchImpl = fetch, signal, now = new Date(), readKey = "" } = {}) {
  const url = liveUrl(baseUrl, LIVE_ENDPOINTS.overview, { mode });
  try {
    // A senha vai no modo real e no automático: sem modo, a API escolhe o bot
    // mais recente e só pode escolher o real quando recebe a senha. Senha
    // errada no automático não dá erro: a API só deixa o real de fora.
    const key = mode === "live" || !mode ? readKey : "";
    return { overview: normalizeOverview(await getJson(url, fetchImpl, signal, key)), timeline: null };
  } catch (error) {
    if (error?.status !== 404) throw error;
  }
  const legacy = await fetchDashboard(baseUrl, { mode: mode || "" }, { fetchImpl, signal });
  const failure = legacy.errors.orders || legacy.errors.trades;
  if (failure && !legacy.orders.length && !legacy.trades.length) throw failure;
  return overviewFromLegacy(legacy, { mode, now });
}

export async function fetchTimeline(baseUrl, { mode = "", after = null, before = null, beforeId = "", symbol = "", kinds = [], limit = TIMELINE_LIMIT, fetchImpl = fetch, signal, readKey = "" } = {}) {
  const url = liveUrl(baseUrl, LIVE_ENDPOINTS.timeline, {
    mode,
    after,
    before,
    before_id: before ? beforeId : "",
    symbol,
    kinds: kinds.length ? kinds.join(",") : "",
    limit,
  });
  const payload = await getJson(url, fetchImpl, signal, mode === "live" ? readKey : "");
  return {
    items: (payload?.items || []).map(normalizeTimelineItem).filter(Boolean),
    nextBefore: parseTime(payload?.next_before),
    nextBeforeId: text(payload?.next_before_id),
    serverTime: parseTime(payload?.server_time),
  };
}

function chooseLegacyMode(status, requested) {
  if (requested) return requested;
  const instances = status?.instances || [];
  let best = null;
  for (const inst of instances) {
    if (!best || (inst.lastSeen && inst.lastSeen > best.lastSeen)) best = inst;
  }
  return best?.mode && REPORT_MODES.includes(best.mode) ? best.mode : "dry_run";
}

/** Monta a visão geral a partir das rotas antigas. Mesmas regras da API nova. */
export function overviewFromLegacy(legacy, { mode = "", now = new Date() } = {}) {
  const chosen = chooseLegacyMode(legacy.status, mode);
  const orders = legacy.orders.filter((o) => o.mode === chosen);
  const trades = legacy.trades.filter((t) => t.mode === chosen);
  const instances = legacy.status?.instances || [];
  const instance =
    instances.filter((i) => i.mode === chosen).sort((a, b) => (b.lastSeen?.getTime() ?? 0) - (a.lastSeen?.getTime() ?? 0))[0] || null;
  const asc = [...trades].filter((t) => t.occurredAt).sort((a, b) => a.occurredAt - b.occurredAt);
  const built = buildFromTrades(asc, now);
  const summary = legacy.summaries?.[chosen];
  const positions = deriveOpenPositions(orders, trades).map((pos) => {
    const stale = staleness(pos, instance);
    return {
      symbol: pos.symbol,
      market: pos.market,
      strategy: pos.strategy,
      positionSide: pos.positionSide || "",
      status: pos.status,
      quantity: pos.quantity,
      entryPrice: pos.entryPrice,
      stopPrice: pos.stopPrice,
      since: pos.since,
      entryEventId: pos.entry?.id || "",
      stale: Boolean(stale),
      staleReason: stale,
    };
  });
  const pairs = buildPairs(asc, positions, instance);
  const timeline = mergeTimeline(
    [],
    [...orders, ...trades]
      .filter((r) => r.id && r.occurredAt)
      .map((r) => ({ kind: r.kind, id: r.id, occurredAt: r.occurredAt, symbol: r.symbol, market: r.market, mode: r.mode, record: r })),
  );
  return {
    overview: {
      source: "legacy",
      serverTime: legacy.status?.serverTime || now,
      mode: chosen,
      instance,
      online: instance ? isInstanceOnline(instance, now) : false,
      instances,
      lastEventAt: timeline[0]?.occurredAt || null,
      totals: summary && summary.closedTrades != null ? totalsFromSummary(summary) : totalsFromSummary(deriveSummary(trades)),
      today: built.today,
      positions,
      pairs,
      reasons: built.reasons,
      daily: built.daily,
      equity: built.equity,
      signals: [],
    },
    timeline,
  };
}

function addTo(totals, pnl) {
  totals.closed += 1;
  totals.net += pnl;
  if (pnl > 0) {
    totals.gains += pnl;
    totals.winning += 1;
  } else if (pnl < 0) {
    totals.losses += -pnl;
    totals.losing += 1;
  }
  totals.winRate = totals.closed ? totals.winning / totals.closed : null;
}

function emptyTotals() {
  return { gains: 0, losses: 0, net: 0, closed: 0, winning: 0, losing: 0, winRate: null };
}

const REASON_ORDER = ["stop", "take_profit", "signal", "flatten", "exchange"];

function buildFromTrades(asc, now) {
  const today = brasiliaDayKey(now);
  const todayTotals = emptyTotals();
  const days = new Map();
  const reasons = new Map();
  const equity = [];
  let cum = 0;
  for (const trade of asc) {
    const pnl = trade.pnlQuote ?? 0;
    const day = brasiliaDayKey(trade.occurredAt);
    if (day === today) addTo(todayTotals, pnl);
    if (!days.has(day)) days.set(day, emptyTotals());
    addTo(days.get(day), pnl);
    const reason = trade.closeReason || "";
    if (!reasons.has(reason)) reasons.set(reason, emptyTotals());
    addTo(reasons.get(reason), pnl);
    cum += pnl;
    equity.push({ t: trade.occurredAt, symbol: trade.symbol, pnl, cum });
  }
  const reasonList = [];
  for (const r of REASON_ORDER) {
    if (reasons.has(r)) {
      reasonList.push({ reason: r, totals: reasons.get(r) });
      reasons.delete(r);
    }
  }
  for (const r of [...reasons.keys()].sort()) reasonList.push({ reason: r, totals: reasons.get(r) });
  return {
    today: todayTotals,
    daily: [...days.entries()].slice(-120).map(([day, totals]) => ({ day, totals })),
    reasons: reasonList,
    equity: equity.slice(-3000),
  };
}

function buildPairs(asc, positions, instance) {
  const pairs = new Map();
  const get = (market, symbol, strategy) => {
    const key = `${market}|${symbol}`;
    if (!pairs.has(key)) {
      pairs.set(key, { symbol, market, strategy: strategy || "", totals: emptyTotals(), best: null, worst: null, lastTradeAt: null, lastPnl: null, open: false });
    }
    return pairs.get(key);
  };
  for (const trade of asc) {
    const pair = get(trade.market, trade.symbol, trade.strategy);
    const pnl = trade.pnlQuote ?? 0;
    addTo(pair.totals, pnl);
    if (trade.strategy) pair.strategy = trade.strategy;
    pair.best = pair.best == null ? pnl : Math.max(pair.best, pnl);
    pair.worst = pair.worst == null ? pnl : Math.min(pair.worst, pnl);
    pair.lastTradeAt = trade.occurredAt;
    pair.lastPnl = pnl;
  }
  for (const pos of positions) {
    const pair = get(pos.market, pos.symbol, pos.strategy);
    if (!pos.stale) pair.open = true;
  }
  for (const sym of instance?.symbols || []) {
    if (![...pairs.values()].some((p) => p.symbol === sym)) get("", sym, "");
  }
  const active = new Set(instance?.symbols || []);
  return [...pairs.values()].sort((a, b) => {
    if (active.has(a.symbol) !== active.has(b.symbol)) return active.has(a.symbol) ? -1 : 1;
    const ta = a.lastTradeAt?.getTime() ?? 0;
    const tb = b.lastTradeAt?.getTime() ?? 0;
    if (ta !== tb) return tb - ta;
    return a.symbol.localeCompare(b.symbol) || a.market.localeCompare(b.market);
  });
}

/** Mesma regra da API: posição aberta antes do último início do bot talvez não exista mais. */
export function staleness(position, instance) {
  if (!instance) return "";
  const since = position.since instanceof Date ? position.since : null;
  if (instance.startedAt && since && since < instance.startedAt) {
    return position.mode === "dry_run" || !position.mode ? "restarted" : "restarted_check_exchange";
  }
  if (instance.symbols?.length && !instance.symbols.includes(position.symbol)) return "symbol_not_configured";
  return "";
}

export const STALE_TEXT = {
  restarted: "O bot reiniciou depois desta entrada. No simulado a posição fica só na memória, então ela provavelmente sumiu sem trade.",
  restarted_check_exchange: "O bot reiniciou depois desta entrada. Confira na corretora se a posição ainda existe.",
  symbol_not_configured: "O bot não negocia mais este par na configuração atual. É uma entrada antiga que ficou sem saída registrada.",
};

/** Último sinal de cada tipo por par. Sinal sem par (freio geral) vale para todos. */
export function signalsFor(signals, symbol) {
  const out = {};
  for (const s of signals || []) {
    if (s.symbol && s.symbol !== symbol) continue;
    const current = out[s.kind];
    if (!current || (s.symbol && !current.symbol) || ((s.symbol || "") === (current.symbol || "") && s.occurredAt > current.occurredAt)) {
      out[s.kind] = s;
    }
  }
  return out;
}

export const REGIME_TEXT = {
  alta: { label: "Alta", tone: "up", text: "preço acima da média de 200 dias, com média subindo" },
  lateral: { label: "Lateral", tone: "flat", text: "sem direção clara (ADX baixo ou média de lado)" },
  queda: { label: "Queda", tone: "down", text: "preço abaixo da média de 200 dias, com média caindo" },
};

/**
 * Estado do freio de notícias para um par. O freio só bloqueia compra nova.
 * enforced false quer dizer que o freio ainda só registra (fase de teste).
 */
export function brakeState(signal, now = new Date()) {
  if (!signal || signal.kind !== "news_brake") return { state: "none" };
  const d = signal.data || {};
  const until = parseTime(d.until);
  if (d.action === "release" || (until && until <= now)) return { state: "released", signal };
  if (d.action === "block") return { state: d.enforced === true ? "blocking" : "would_block", until, signal };
  return { state: "alert", until, signal };
}

/** Lucro ou prejuízo aberto de uma posição a um preço. */
export function unrealized(position, price) {
  if (price == null || position?.quantity == null || position?.entryPrice == null) return null;
  const qty = Number(position?.quantity);
  const entry = Number(position?.entryPrice);
  const mark = Number(price);
  if (!Number.isFinite(qty) || !Number.isFinite(entry) || !Number.isFinite(mark) || entry === 0) return null;
  const sign = position.positionSide === "short" ? -1 : 1;
  const value = (mark - entry) * qty * sign;
  return { value, pct: ((mark - entry) / entry) * 100 * sign };
}

/* ---------- Garimpo (módulo de quedas, separado da Maré) ---------- */

const DAY_MS = 24 * 60 * 60 * 1000;

function num(value) {
  const n = toNumber(value);
  return n == null || !Number.isFinite(n) ? null : n;
}

/**
 * Bolso do Garimpo de uma moeda a partir do último sinal `garimpo`.
 * Com `price` (preço de agora), refaz o valor das fatias; sem ele, usa o
 * fechamento que o bot mandou. O caixa já inclui o CDI que o bot creditou.
 */
export function garimpoPocket(signal, price = null, now = new Date()) {
  if (!signal || signal.kind !== GARIMPO_KIND) return null;
  const d = signal.data || {};
  const close = num(d.price);
  const mark = num(price) ?? close;
  const capital = num(d.capital_quote) ?? 0;
  const cash = num(d.cash_quote) ?? 0;
  const slices = (Array.isArray(d.slices) ? d.slices : [])
    .map((raw) => {
      const qty = num(raw?.quantity) ?? 0;
      const cost = num(raw?.cost_quote) ?? 0;
      const entry = num(raw?.price);
      const target = num(raw?.target_price);
      const openedAt = parseTime(raw?.opened_at);
      const value = mark != null ? qty * mark : null;
      return {
        id: text(raw?.id),
        day: text(raw?.day),
        // Fatia comprada pelo painel, fora da regra de queda.
        manual: raw?.manual === true,
        openedAt,
        price: entry,
        quantity: qty,
        cost,
        target,
        value,
        gain: value != null ? value - cost : null,
        gainPct: value != null && cost ? ((value - cost) / cost) * 100 : null,
        toTargetPct: target != null && mark ? ((target - mark) / mark) * 100 : null,
        daysOpen: openedAt ? Math.max(0, Math.floor((now.getTime() - openedAt.getTime()) / DAY_MS)) : null,
      };
    })
    .sort((a, b) => (a.openedAt?.getTime() ?? 0) - (b.openedAt?.getTime() ?? 0));
  const held = slices.reduce((sum, s) => sum + (s.value ?? s.cost), 0);
  const equity = mark != null ? cash + held : num(d.equity_quote) ?? cash;
  // Com o caixa comum o bolso não tem dinheiro próprio: o resultado é o das fatias abertas.
  const shared = d.shared_cash === true;
  const openCost = slices.reduce((sum, s) => sum + s.cost, 0);
  const base = shared ? openCost : capital;
  const buyBelow = num(d.buy_below);
  const maxSlices = num(d.max_slices) ?? 3;
  return {
    symbol: signal.symbol,
    mode: signal.mode || "",
    at: signal.occurredAt,
    candleOpen: parseTime(d.candle_open),
    action: text(d.action),
    note: text(d.note),
    price: mark,
    close,
    high: num(d.high),
    highWindowDays: num(d.high_window_days),
    dropPct: num(d.drop_pct),
    triggerDropPct: num(d.trigger_drop_pct),
    targetPct: num(d.target_pct),
    buyBelow: buyBelow && slices.length < maxSlices ? buyBelow : null,
    // Preço da venda manual desde a última compra: a próxima fatia só entra 10% abaixo.
    manualSellPrice: num(d.manual_sell_price),
    toBuyPct: buyBelow && mark && slices.length < maxSlices ? ((buyBelow - mark) / mark) * 100 : null,
    maxSlices,
    capital,
    cash,
    equity,
    shared,
    sliceQuote: num(d.slice_quote),
    openCost,
    result: equity - base,
    resultPct: base ? ((equity - base) / base) * 100 : null,
    realized: num(d.realized_pnl_quote) ?? 0,
    cdi: num(d.cdi_total_quote) ?? 0,
    fees: num(d.fees_quote) ?? 0,
    closedSlices: num(d.closed_slices) ?? 0,
    brakeWouldBlock: d.brake_would_block === true,
    // O que não coube num lote nas vendas: fica à parte, fora do resultado, e sai na próxima venda.
    residueQty: num(d.residue_quantity) ?? 0,
    residueCost: num(d.residue_cost_quote) ?? 0,
    slices,
  };
}

/**
 * Travas do modo real, do último sinal `travas`: se as compras estão paradas,
 * por quê, e o que foi comprado e o resultado do dia contra os tetos. Nulo sem
 * sinal (simulado ou bot antigo).
 */
export function travasState(signals) {
  let latest = null;
  for (const s of signals || []) {
    if (s?.kind !== TRAVAS_KIND) continue;
    if (!latest || (s.occurredAt?.getTime() ?? 0) > (latest.occurredAt?.getTime() ?? 0)) latest = s;
  }
  if (!latest) return null;
  const d = latest.data || {};
  return {
    at: latest.occurredAt,
    paused: d.paused === true,
    pausedWhy: text(d.paused_why),
    pausedBy: text(d.paused_by),
    pausedAt: parseTime(d.paused_at),
    day: text(d.day),
    bought: num(d.bought_today_quote) ?? 0,
    realized: num(d.realized_today_quote) ?? 0,
    orders: Number.isFinite(Number(d.orders_today)) ? Number(d.orders_today) : 0,
    maxOrder: num(d.max_order_quote),
    maxDailyBuy: num(d.max_daily_buy_quote),
    dailyLoss: num(d.daily_loss_limit_quote),
    lossLocked: d.loss_locked === true,
    account: accountState(d.account),
  };
}

/**
 * Saldo da conta spot que o bot real leu na Binance, dentro do sinal `travas`.
 * Nulo em bot antigo ou sem leitura.
 */
export function accountState(a) {
  if (!a || typeof a !== "object") return null;
  const free = num(a.free_quote);
  if (free == null) return null;
  return {
    quote: text(a.quote_asset) || "BRL",
    free,
    locked: num(a.locked_quote) ?? 0,
    total: num(a.total_quote) ?? free,
    unpriced: Number.isFinite(Number(a.unpriced_assets)) ? Number(a.unpriced_assets) : 0,
    at: parseTime(a.checked_at),
    assets: (Array.isArray(a.assets) ? a.assets : [])
      .map((x) => ({ asset: text(x?.asset), quantity: num(x?.quantity), value: x?.priced ? num(x?.value_quote) : null }))
      .filter((x) => x.asset),
  };
}

/**
 * Caixa comum que a Maré, o Garimpo e o Farol dividem, do último sinal `caixa`. Nulo
 * quando o bot não manda o caixa (caixa comum desligado ou bot antigo).
 */
export function caixaState(signals) {
  let latest = null;
  for (const s of signals || []) {
    if (s?.kind !== CAIXA_KIND) continue;
    if (!latest || (s.occurredAt?.getTime() ?? 0) > (latest.occurredAt?.getTime() ?? 0)) latest = s;
  }
  if (!latest) return null;
  const d = latest.data || {};
  const capital = num(d.capital_quote);
  if (capital == null || capital <= 0) return null;
  const holds = (Array.isArray(d.holds) ? d.holds : []).map((h) => ({
    module: text(h?.module),
    symbol: text(h?.symbol).toUpperCase(),
    ref: text(h?.ref),
    cost: num(h?.cost_quote) ?? 0,
    at: parseTime(h?.at),
  }));
  const skip = d.last_skip && typeof d.last_skip === "object" ? d.last_skip : null;
  return {
    at: latest.occurredAt,
    mode: latest.mode || "",
    event: text(d.event),
    note: text(d.note),
    capital,
    cash: num(d.cash_quote) ?? 0,
    invested: num(d.invested_quote) ?? holds.reduce((s, h) => s + h.cost, 0),
    mareInvested: num(d.mare_invested_quote) ?? 0,
    garimpoInvested: num(d.garimpo_invested_quote) ?? 0,
    // Nulo no bot sem o Farol.
    farolInvested: num(d.farol_invested_quote),
    // Reserva de BNB para as taxas: também sai do caixa. Nulo no bot sem ela.
    bnbInvested: num(d.bnb_invested_quote),
    realized: num(d.realized_pnl_quote) ?? 0,
    cdi: num(d.cdi_total_quote) ?? 0,
    mareOrder: num(d.mare_order_quote),
    garimpoSlice: num(d.garimpo_slice_quote),
    startedAt: parseTime(d.started_at),
    skipped: num(d.skipped_count) ?? 0,
    lastSkip: skip && {
      at: parseTime(skip.at),
      module: text(skip.module),
      symbol: text(skip.symbol).toUpperCase(),
      needed: num(skip.needed_quote),
      cash: num(skip.cash_quote),
    },
    holds,
    mareCount: holds.filter((h) => h.module === "mare").length,
    garimpoCount: holds.filter((h) => h.module === "garimpo").length,
    farolCount: holds.filter((h) => h.module === "farol").length,
  };
}

/** Um bolso por moeda, do último sinal de cada uma. `prices` é { SYMBOL: preço }. */
export function garimpoPockets(signals, prices = {}, now = new Date()) {
  const latest = new Map();
  for (const s of signals || []) {
    if (s?.kind !== GARIMPO_KIND || !s.symbol) continue;
    const current = latest.get(s.symbol);
    if (!current || s.occurredAt > current.occurredAt) latest.set(s.symbol, s);
  }
  return [...latest.values()]
    .map((s) => garimpoPocket(s, prices[s.symbol], now))
    .filter(Boolean)
    .sort((a, b) => a.symbol.localeCompare(b.symbol));
}

/**
 * Bolso sem o CDI simulado: tira do caixa, do total e do resultado o que o
 * CDI creditou. Usado enquanto o CDI do Garimpo for só simulado.
 */
export function withoutCdi(p) {
  if (!p || !p.cdi) return p;
  const cash = p.cash - p.cdi;
  const equity = p.equity - p.cdi;
  return {
    ...p,
    cash,
    equity,
    result: equity - p.capital,
    resultPct: p.capital ? ((equity - p.capital) / p.capital) * 100 : null,
    cdi: 0,
  };
}

/** Soma dos bolsos. Moedas de cotação diferentes não se somam: devolve uma soma por moeda. */
export function garimpoTotals(pockets) {
  const byQuote = new Map();
  for (const p of pockets || []) {
    const q = quoteOf(p.symbol) || "BRL";
    if (!byQuote.has(q)) byQuote.set(q, { quote: q, capital: 0, equity: 0, cash: 0, realized: 0, cdi: 0, fees: 0, openSlices: 0, closedSlices: 0, pairs: 0 });
    const t = byQuote.get(q);
    t.capital += p.capital;
    t.equity += p.equity;
    t.cash += p.cash;
    t.realized += p.realized;
    t.cdi += p.cdi;
    t.fees += p.fees;
    t.openSlices += p.slices.length;
    t.closedSlices += p.closedSlices;
    t.pairs += 1;
  }
  return [...byQuote.values()].map((t) => ({ ...t, result: t.equity - t.capital, resultPct: t.capital ? ((t.equity - t.capital) / t.capital) * 100 : null }));
}

/**
 * Compras e vendas do Garimpo tiradas dos sinais da linha do tempo
 * (kinds=garimpo), sem repetir, da mais nova para a mais antiga.
 */
export function garimpoTrades(items) {
  const byKey = new Map();
  for (const item of items || []) {
    const signal = item?.signal || (item?.kind === GARIMPO_KIND ? item : null);
    if (!signal || signal.kind !== GARIMPO_KIND) continue;
    const d = signal.data || {};
    for (const raw of Array.isArray(d.trades) ? d.trades : []) {
      const side = text(raw?.side).toLowerCase();
      if (side !== "buy" && side !== "sell") continue;
      const sliceId = text(raw?.slice_id);
      const key = `${signal.symbol}|${sliceId}|${side}`;
      if (byKey.has(key)) continue;
      // Compra ou venda manual pelo painel: o dia é o da operação, não o da última vela.
      const manual = raw?.manual === true;
      const executedAt = parseTime(raw?.executed_at);
      byKey.set(key, {
        key,
        symbol: signal.symbol,
        side,
        sliceId,
        manual,
        at: executedAt ?? signal.occurredAt,
        day: manual && executedAt ? brasiliaDayKey(executedAt) : text(d.candle_open).slice(0, 10),
        price: num(raw?.price),
        quantity: num(raw?.quantity),
        value: num(raw?.value_quote),
        fee: num(raw?.fee_quote),
        pnl: side === "sell" ? num(raw?.pnl_quote) ?? 0 : null,
        heldDays: num(raw?.held_days),
        residueQty: num(raw?.residue_quantity) ?? 0,
        residueCost: num(raw?.residue_cost_quote) ?? 0,
      });
    }
  }
  return [...byKey.values()].sort((a, b) => (b.at?.getTime() ?? 0) - (a.at?.getTime() ?? 0) || b.key.localeCompare(a.key));
}

/**
 * Resumo do topo do painel: Maré e Garimpo somados, com quanto vem de cada um.
 * Só soma o Garimpo na mesma moeda de cotação da Maré.
 *
 * - Resultado fechado: trades fechados da Maré + lucro já vendido do Garimpo (sem o CDI do caixa).
 * - Mês: o mesmo resultado fechado, só do mês corrente (Brasília). A Maré vem do daily
 *   do overview; o Garimpo, das vendas de fatia do histórico com dia neste mês.
 * - Hoje: resultado da Maré hoje + vendas de fatia do Garimpo com dia de hoje (Brasília).
 * - Trades fechados: trades da Maré + fatias vendidas do Garimpo.
 * - Posições abertas: posições da Maré + fatias abertas do Garimpo, com o resultado aberto a preço de hoje.
 * - Última atividade: a mais recente entre a Maré e as compras e vendas do Garimpo.
 * - O Farol (`farol`, de farolCoins, e `farolTrades`) entra igual ao Garimpo: cada compra vendida é um trade.
 */
export function topSummary({ mare = {}, pockets = [], garimpoTrades: gTrades = [], farol = [], farolTrades: fTrades = [], quote = "BRL", now = new Date() } = {}) {
  const mine = (pockets || []).filter((p) => (quoteOf(p.symbol) || "BRL") === quote);
  const has = mine.length > 0;
  const today = brasiliaDayKey(now);
  const sells = (gTrades || []).filter((t) => t.side === "sell" && (quoteOf(t.symbol) || "BRL") === quote);
  const sellsToday = sells.filter((t) => t.day === today);
  const month = today.slice(0, 7);
  const sellsMonth = sells.filter((t) => String(t.day || "").startsWith(month));
  const mareMonth = { net: 0, gains: 0, losses: 0, closed: 0 };
  for (const d of mare.daily || []) {
    if (!String(d.day || "").startsWith(month)) continue;
    mareMonth.net += d.totals?.net || 0;
    mareMonth.gains += d.totals?.gains || 0;
    mareMonth.losses += d.totals?.losses || 0;
    mareMonth.closed += d.totals?.closed || 0;
  }
  const gMonth = sellsMonth.reduce((s, t) => s + (t.pnl || 0), 0);

  const g = {
    realized: mine.reduce((s, p) => s + (p.realized || 0), 0),
    closed: mine.reduce((s, p) => s + (p.closedSlices || 0), 0),
    open: mine.reduce((s, p) => s + p.slices.length, 0),
    openPnl: 0,
    priced: 0,
    todayNet: sellsToday.reduce((s, t) => s + (t.pnl || 0), 0),
    todayClosed: sellsToday.length,
  };
  for (const p of mine) {
    for (const s of p.slices) {
      if (s.gain == null) continue;
      g.openPnl += s.gain;
      g.priced += 1;
    }
  }

  const coins = (farol || []).filter((c) => (quoteOf(c.symbol) || "BRL") === quote);
  const fSells = (fTrades || []).filter((t) => t.side === "sell" && (quoteOf(t.symbol) || "BRL") === quote);
  const fMonthSells = fSells.filter((t) => String(t.day || "").startsWith(month));
  const fTodaySells = fSells.filter((t) => t.day === today);
  const net = (list) => list.reduce((s, t) => s + (t.pnl || 0), 0);
  const openCoins = coins.filter((c) => c.position);
  const pricedCoins = openCoins.filter((c) => c.pnl != null);
  const f = {
    realized: coins.reduce((s, c) => s + (c.realized || 0), 0),
    closed: coins.reduce((s, c) => s + (c.closed || 0), 0),
    open: openCoins.length,
    openPnl: pricedCoins.reduce((s, c) => s + c.pnl, 0),
    priced: pricedCoins.length,
    month: net(fMonthSells),
    today: net(fTodaySells),
  };

  const m = {
    net: mare.net || 0,
    closed: mare.closed || 0,
    winning: mare.winning || 0,
    todayNet: mare.todayNet || 0,
    todayClosed: mare.todayClosed || 0,
    open: mare.open || 0,
    openPnl: mare.openPnl || 0,
    priced: mare.priced || 0,
  };

  // Acerto só quando o histórico do Garimpo e do Farol traz todas as vendas; senão não dá para contar.
  const closed = m.closed + g.closed + f.closed;
  let winPct = null;
  // Uma venda do Farol que sai em partes conta mais de uma venda e um só fechamento.
  const fComplete = fSells.length === f.closed;
  if (closed && (!has || sells.length === g.closed) && fComplete) {
    winPct = ((m.winning + [...sells, ...fSells].filter((t) => (t.pnl || 0) > 0).length) / closed) * 100;
  }

  const valid = (d) => d instanceof Date && !Number.isNaN(d.getTime());
  const newest = (list) => {
    const ok = list.filter(valid);
    return ok.length ? new Date(Math.max(...ok.map((d) => d.getTime()))) : null;
  };
  const lastMare = newest([mare.lastEventAt]);
  const lastGarimpo = newest((gTrades || []).map((t) => t.at));
  const lastFarol = newest((fTrades || []).map((t) => t.at));
  const last = newest([lastMare, lastGarimpo, lastFarol]);

  // Números de cada módulo sozinho, para os cards de resumo de cada seção.
  const fWins = fSells.filter((t) => (t.pnl || 0) > 0).length;
  const gWins = sells.filter((t) => (t.pnl || 0) > 0).length;
  const modules = {
    mare: {
      month: { net: mareMonth.net, closed: mareMonth.closed },
      today: { net: m.todayNet, closed: m.todayClosed },
      trades: { count: m.closed, winning: m.winning, losing: m.closed - m.winning, winPct: m.closed ? (m.winning / m.closed) * 100 : null },
      open: { count: m.open, pnl: m.openPnl, priced: m.priced },
      last: lastMare,
    },
    garimpo: {
      month: { net: gMonth, closed: sellsMonth.length },
      today: { net: g.todayNet, closed: g.todayClosed },
      trades: {
        count: g.closed,
        winning: sells.length === g.closed ? gWins : null,
        losing: sells.length === g.closed ? g.closed - gWins : null,
        winPct: g.closed && sells.length === g.closed ? (gWins / g.closed) * 100 : null,
      },
      open: { count: g.open, pnl: g.openPnl, priced: g.priced },
      last: lastGarimpo,
    },
    farol: {
      month: { net: f.month, closed: fMonthSells.length },
      today: { net: f.today, closed: fTodaySells.length },
      trades: {
        count: f.closed,
        winning: fComplete ? fWins : null,
        losing: fComplete ? f.closed - fWins : null,
        winPct: f.closed && fComplete ? (fWins / f.closed) * 100 : null,
      },
      open: { count: f.open, pnl: f.openPnl, priced: f.priced },
      last: lastFarol,
    },
  };

  return {
    hasGarimpo: has,
    hasFarol: coins.length > 0,
    modules,
    closed: { net: m.net + g.realized + f.realized, mare: m.net, garimpo: g.realized, farol: f.realized },
    month: {
      key: month,
      net: mareMonth.net + gMonth + f.month,
      mare: mareMonth.net,
      garimpo: gMonth,
      farol: f.month,
      gains: mareMonth.gains + [...sellsMonth, ...fMonthSells].reduce((s, t) => s + Math.max(t.pnl || 0, 0), 0),
      losses: mareMonth.losses + [...sellsMonth, ...fMonthSells].reduce((s, t) => s + Math.max(-(t.pnl || 0), 0), 0),
      closed: mareMonth.closed + sellsMonth.length + fMonthSells.length,
    },
    today: { net: m.todayNet + g.todayNet + f.today, closed: m.todayClosed + g.todayClosed + fTodaySells.length, mare: m.todayNet, garimpo: g.todayNet, farol: f.today },
    trades: { count: closed, mare: m.closed, garimpo: g.closed, farol: f.closed, winPct },
    open: { count: m.open + g.open + f.open, mare: m.open, garimpo: g.open, farol: f.open, pnl: m.openPnl + g.openPnl + f.openPnl, priced: m.priced + g.priced + f.priced },
    last,
    lastMare,
    lastGarimpo,
    lastFarol,
  };
}

const AVISO_TYPES = {
  queda: "Queda",
  alta: "Alta",
  compra_auto: "Compra",
  venda_auto: "Venda",
  resumo: "Resumo da manhã",
  botao: "Botão",
  mare_perto: "Maré perto",
  stop: "Stop",
};

const AVISO_DELIVERED = {
  telegram: "Telegram",
  guardado: "Guardado para a manhã",
  log: "Só no log (sem Telegram)",
  falhou: "Não saiu no Telegram",
};

/**
 * Avisos que o bot mandou (sinal `garimpo_aviso`: os do Garimpo e o da Maré
 * perto da linha de compra, tipo `mare_perto`), do mais novo
 * para o mais antigo. Com `kind` farol_aviso, os do Farol. O título é a primeira linha do texto da mensagem.
 */
export function avisoRows(items, kind = AVISO_KIND) {
  const rows = [];
  const seen = new Set();
  for (const item of items || []) {
    const signal = item?.signal || (item?.kind === kind ? item : null);
    if (!signal || signal.kind !== kind || seen.has(signal.id)) continue;
    seen.add(signal.id);
    const d = signal.data || {};
    const type = text(d.type).toLowerCase();
    const body = text(d.text);
    const title = body ? body.split("\n")[0] : AVISO_TYPES[type] || "Aviso";
    rows.push({
      id: signal.id,
      at: signal.occurredAt,
      symbol: signal.symbol,
      type,
      typeLabel: AVISO_TYPES[type] || type || "Aviso",
      title: type === "botao" ? text(d.button_result) || title : title,
      level: num(d.level_pct),
      price: num(d.price),
      change: num(d.change_pct),
      pnl: num(d.pnl_quote),
      downtrend: d.downtrend === true,
      aiView: text(d.ai_view).toLowerCase(),
      aiReason: text(d.ai_reason),
      aiStatus: text(d.ai_status).toLowerCase(),
      delivered: AVISO_DELIVERED[text(d.delivered).toLowerCase()] || text(d.delivered),
    });
  }
  return rows.sort((a, b) => (b.at?.getTime() ?? 0) - (a.at?.getTime() ?? 0));
}

/** Separa os avisos por aba: os da Maré vêm no mesmo sinal dos do Garimpo, com tipo começando em `mare`. */
export function splitAvisos(rows) {
  const isMare = (r) => r.type.startsWith("mare");
  return { mare: rows.filter(isMare), garimpo: rows.filter((r) => !isMare(r)) };
}
