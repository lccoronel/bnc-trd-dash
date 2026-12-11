/**
 * Único lugar que conhece os caminhos e os nomes dos campos da API.
 * A tela só enxerga o registro normalizado. Se o contrato mudar, ajuste aqui.
 *
 *   GET /api/v1/orders
 *   GET /api/v1/trades
 *   GET /api/v1/summary
 *   filtros: mode, market, symbol, strategy, from, to
 */

export const ENDPOINTS = {
  orders: "/api/v1/orders",
  trades: "/api/v1/trades",
  summary: "/api/v1/summary",
  status: "/api/v1/status",
};

/** Modos do bot. Os totais nunca somam um com o outro. */
export const REPORT_MODES = ["dry_run", "testnet", "live"];

const LIST_KEYS = ["orders", "trades", "items", "results", "records", "data"];
const SUMMARY_FIELDS = [
  "gains_quote",
  "losses_quote",
  "net_quote",
  "closed_trades",
  "winning_trades",
  "losing_trades",
  "win_rate",
];

export class ApiError extends Error {
  constructor(message, details = {}) {
    super(message);
    this.name = "ApiError";
    this.status = details.status ?? null;
    this.url = details.url ?? "";
    this.kind = details.kind ?? (details.status == null ? "network" : "http");
  }
}

export function normalizeBaseUrl(input) {
  const raw = String(input ?? "").trim();
  if (!raw) return "";

  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new ApiError("O endereço da API não é uma URL válida.");
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new ApiError("O endereço da API precisa começar com http:// ou https://.");
  }
  if (!url.hostname) {
    throw new ApiError("O endereço da API não tem um host.");
  }

  const path = url.pathname.replace(/\/+$/, "");
  return `${url.origin}${path === "/" ? "" : path}`;
}

/**
 * `from` e `to` do formulário (YYYY-MM-DD) viram instantes ISO-8601:
 * início e fim do dia no fuso do navegador.
 */
export function dateInputToInstant(value, bound) {
  const text = String(value ?? "").trim();
  if (!text) return "";
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!match) return "";
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date =
    bound === "end"
      ? new Date(year, month - 1, day, 23, 59, 59, 999)
      : new Date(year, month - 1, day, 0, 0, 0, 0);
  if (Number.isNaN(date.getTime())) return "";
  return date.toISOString();
}

export const SYMBOL_PATTERN = /^[A-Z0-9]{5,20}$/;
export const STRATEGY_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

export function filterParams(filters = {}) {
  const params = {};
  const entries = [
    ["mode", filters.mode],
    ["market", filters.market],
    ["symbol", filters.symbol],
    ["strategy", filters.strategy],
    ["from", filters.from],
    ["to", filters.to],
  ];

  for (const [key, value] of entries) {
    const text = String(value ?? "").trim();
    if (!text || text === "all") continue;
    params[key] = text;
  }
  return params;
}

export function normalizeSymbolInput(value) {
  return String(value ?? "")
    .trim()
    .toUpperCase()
    .replace(/\s+/g, "");
}

export function isCompleteSymbol(value) {
  return SYMBOL_PATTERN.test(normalizeSymbolInput(value));
}

/** A API só compara estratégia por igualdade. Prefixo válido no formato não conta. */
export function canonicalStrategy(value, knownStrategies = []) {
  const text = String(value ?? "").trim();
  if (!text || !STRATEGY_PATTERN.test(text)) return "";
  const found = knownStrategies.find((name) => String(name).trim().toLowerCase() === text.toLowerCase());
  return found ? String(found).trim() : "";
}

function acceptedMode(value) {
  const mode = String(value ?? "").trim();
  if (mode === "dry_run" || mode === "testnet" || mode === "live") return mode;
  return "all";
}

function acceptedMarket(value) {
  const market = String(value ?? "").trim().toLowerCase();
  if (market === "spot" || market === "futures") return market;
  return "";
}

/**
 * Separa o que pode ir na query do que fica só na tela.
 * Par parcial e estratégia que não é um nome já visto não entram na API.
 */
export function splitDashboardFilters(filters = {}, knownStrategies = []) {
  const api = {
    mode: acceptedMode(filters.mode),
    market: acceptedMarket(filters.market),
    symbol: "",
    strategy: "",
    from: filters.from || "",
    to: filters.to || "",
  };
  const display = { ...api, symbol: "", strategy: "" };
  let localOnly = false;

  const symbol = normalizeSymbolInput(filters.symbol);
  if (symbol) {
    display.symbol = symbol;
    if (isCompleteSymbol(symbol)) api.symbol = symbol;
    else localOnly = true;
  }

  const strategy = String(filters.strategy ?? "").trim();
  if (strategy) {
    display.strategy = strategy;
    const canonical = canonicalStrategy(strategy, knownStrategies);
    if (canonical) api.strategy = canonical;
    else localOnly = true;
  }

  return { api, display, localOnly };
}

export function apiFilterKey(filters = {}) {
  const params = filterParams(filters);
  return JSON.stringify(
    Object.keys(params)
      .sort()
      .map((key) => [key, params[key]]),
  );
}

export function applyLocalFilters(result, filters = {}) {
  return {
    ...result,
    orders: (result?.orders || []).filter((record) => matchesFilters(record, filters)),
    trades: (result?.trades || []).filter((record) => matchesFilters(record, filters)),
  };
}

export function buildEndpointUrl(baseUrl, endpointPath, filters = {}) {
  const base = normalizeBaseUrl(baseUrl);
  if (!base) throw new ApiError("Informe o endereço da API.");
  const url = new URL(`${base}${endpointPath}`);
  for (const [key, value] of Object.entries(filterParams(filters))) {
    url.searchParams.set(key, value);
  }
  return url;
}

export function toNumber(value) {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string") return null;
  const text = value.trim().replace(/\s/g, "");
  if (!text) return null;

  let normalized = text;
  if (text.includes(",") && text.includes(".")) {
    normalized = text.replace(/\./g, "").replace(",", ".");
  } else if (text.includes(",")) {
    normalized = text.replace(",", ".");
  }

  const number = Number(normalized);
  return Number.isFinite(number) ? number : null;
}

export function parseTime(value) {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value === "number" && Number.isFinite(value)) {
    const millis = Math.abs(value) < 1e12 ? value * 1000 : value;
    const date = new Date(millis);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  if (typeof value === "string" && value.trim()) {
    const numeric = Number(value.trim());
    if (value.trim() !== "" && Number.isFinite(numeric) && /^-?\d+(\.\d+)?$/.test(value.trim())) {
      return parseTime(numeric);
    }
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  return null;
}

export function effectiveMode(raw) {
  const simulated = raw?.simulated === true || raw?.simulated === "true" || raw?.simulated === 1;
  if (simulated) return "dry_run";

  const mode = String(raw?.mode ?? "").trim().toLowerCase().replace(/-/g, "_");
  if (mode === "dry_run" || mode === "paper") return "dry_run";
  if (mode === "testnet") return "testnet";
  if (mode === "live") return "live";
  return mode;
}

export function tradeDirection(raw) {
  const position = String(raw?.position_side ?? raw?.positionSide ?? "")
    .trim()
    .toUpperCase();
  if (position === "LONG") return "long";
  if (position === "SHORT") return "short";

  const side = String(raw?.side ?? "").trim().toUpperCase();
  if (side === "LONG") return "long";
  if (side === "SHORT") return "short";
  return null;
}

/**
 * Percentual do trade quando entrada e saída existem.
 * LONG: (saída - entrada) / entrada. SHORT: o inverso.
 * Sem o lado da posição, o sinal de pnl_quote escolhe qual dos dois usar.
 * Sem lado e sem PnL, o percentual fica de fora — não chutamos compra.
 */
export function pnlPercent(raw) {
  const entry = toNumber(raw?.entry_price ?? raw?.entryPrice);
  const exit = toNumber(raw?.exit_price ?? raw?.exitPrice);
  if (entry == null || exit == null || entry === 0) return null;

  const longPct = ((exit - entry) / entry) * 100;
  const shortPct = ((entry - exit) / entry) * 100;
  const direction = tradeDirection(raw);
  if (direction === "long") return longPct;
  if (direction === "short") return shortPct;

  const pnl = toNumber(raw?.pnl_quote ?? raw?.pnlQuote);
  if (pnl == null || pnl === 0) return null;
  if (pnl > 0) return longPct >= 0 ? longPct : shortPct;
  return longPct <= 0 ? longPct : shortPct;
}

function text(value) {
  return value == null ? "" : String(value);
}

function toBool(value) {
  if (value === true || value === "true" || value === 1) return true;
  if (value === false || value === "false" || value === 0) return false;
  return null;
}

function baseRecord(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  return {
    id: text(raw.event_id),
    schemaVersion: toNumber(raw.schema_version),
    type: text(raw.type),
    occurredAt: parseTime(raw.occurred_at),
    mode: effectiveMode(raw),
    market: text(raw.market),
    symbol: text(raw.symbol),
    strategy: text(raw.strategy),
    side: text(raw.side),
    positionSide: text(raw.position_side),
    role: text(raw.role),
    orderType: text(raw.order_type),
    status: text(raw.status),
    quantity: toNumber(raw.quantity),
    price: toNumber(raw.price),
    stopPrice: toNumber(raw.stop_price),
    simulated: toBool(raw.simulated) === true,
    reduceOnly: toBool(raw.reduce_only) === true,
    closePosition: toBool(raw.close_position) === true,
    clientOrderId: text(raw.client_order_id),
    exchangeOrderId: text(raw.exchange_order_id),
    entryClientOrderId: text(raw.entry_client_order_id),
    exitClientOrderId: text(raw.exit_client_order_id),
  };
}

/** Ordem não tem resultado. Um pnl_quote que vier no JSON é ignorado. */
export function normalizeOrder(raw) {
  const record = baseRecord(raw);
  if (!record) return null;
  return {
    ...record,
    kind: "order",
    entryPrice: null,
    exitPrice: null,
    pnlQuote: null,
    pnlPercent: null,
    feesIncluded: null,
    approximate: null,
    closeReason: "",
    exitPriceSource: "",
  };
}

/** Trade fechado (`type: "trade"`). Positivo em pnl_quote é ganho; negativo é perda. */
export function normalizeTrade(raw) {
  const record = baseRecord(raw);
  if (!record) return null;
  return {
    ...record,
    kind: "trade",
    entryPrice: toNumber(raw.entry_price),
    exitPrice: toNumber(raw.exit_price),
    pnlQuote: toNumber(raw.pnl_quote),
    pnlPercent: pnlPercent(raw),
    feesIncluded: toBool(raw.fees_included),
    approximate: toBool(raw.approximate),
    closeReason: text(raw.close_reason),
    exitPriceSource: text(raw.exit_price_source),
  };
}

export function unwrapList(payload) {
  if (Array.isArray(payload)) return payload;
  if (!payload || typeof payload !== "object") return [];

  for (const key of LIST_KEYS) {
    if (Array.isArray(payload[key])) return payload[key];
  }

  const data = payload.data;
  if (Array.isArray(data)) return data;
  if (data && typeof data === "object") {
    for (const key of LIST_KEYS) {
      if (Array.isArray(data[key])) return data[key];
    }
  }
  return [];
}

export function isExamplePayload(payload) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return false;
  if (payload.example === true) return true;
  return Boolean(payload.data && typeof payload.data === "object" && payload.data.example === true);
}

function hasSummaryField(value) {
  return Boolean(value && typeof value === "object" && SUMMARY_FIELDS.some((key) => value[key] != null));
}

function pickSummarySource(payload) {
  if (hasSummaryField(payload)) return payload;
  if (hasSummaryField(payload?.summary)) return payload.summary;
  if (hasSummaryField(payload?.data)) return payload.data;
  if (hasSummaryField(payload?.data?.summary)) return payload.data.summary;
  return null;
}

export function emptySummary() {
  return {
    gainsQuote: null,
    lossesQuote: null,
    netQuote: null,
    closedTrades: null,
    winningTrades: null,
    losingTrades: null,
    winRate: null,
    derived: false,
  };
}

export function summaryHasNumbers(summary) {
  if (!summary) return false;
  return ["gainsQuote", "lossesQuote", "netQuote", "closedTrades", "winningTrades", "losingTrades", "winRate"].some(
    (key) => summary[key] != null,
  );
}

export function normalizeSummary(payload) {
  const source = pickSummarySource(payload);
  if (!source) return emptySummary();

  const losses = toNumber(source.losses_quote);
  return {
    gainsQuote: toNumber(source.gains_quote),
    lossesQuote: losses == null ? null : Math.abs(losses),
    netQuote: toNumber(source.net_quote),
    closedTrades: toNumber(source.closed_trades),
    winningTrades: toNumber(source.winning_trades),
    losingTrades: toNumber(source.losing_trades),
    winRate: toNumber(source.win_rate),
    derived: false,
  };
}

export function deriveSummary(trades) {
  let gains = 0;
  let losses = 0;
  let wins = 0;
  let lossesCount = 0;

  for (const trade of trades) {
    const pnl = trade?.pnlQuote;
    if (pnl == null) continue;
    if (pnl > 0) {
      gains += pnl;
      wins += 1;
    } else if (pnl < 0) {
      losses += Math.abs(pnl);
      lossesCount += 1;
    }
  }

  const decided = wins + lossesCount;
  return {
    gainsQuote: gains,
    lossesQuote: losses,
    netQuote: gains - losses,
    closedTrades: trades.length,
    winningTrades: wins,
    losingTrades: lossesCount,
    winRate: decided === 0 ? null : wins / decided,
    derived: true,
  };
}

export function matchesFilters(record, filters = {}) {
  if (!record) return false;

  const mode = String(filters.mode ?? "").trim();
  if (mode && mode !== "all" && record.mode !== mode) return false;

  if (!sameText(record.market, filters.market, true)) return false;
  if (!containsText(record.symbol, filters.symbol)) return false;
  if (!containsText(record.strategy, filters.strategy)) return false;

  const from = filters.from ? new Date(filters.from) : null;
  const to = filters.to ? new Date(filters.to) : null;
  const hasRange = (from && !Number.isNaN(from.getTime())) || (to && !Number.isNaN(to.getTime()));
  if (hasRange && !record.occurredAt) return false;
  if (from && !Number.isNaN(from.getTime()) && record.occurredAt < from) return false;
  if (to && !Number.isNaN(to.getTime()) && record.occurredAt > to) return false;
  return true;
}

function sameText(value, query, exact) {
  const expected = String(query ?? "").trim().toLowerCase();
  if (!expected) return true;
  const current = String(value ?? "").trim().toLowerCase();
  return exact ? current === expected : current.includes(expected);
}

function containsText(value, query) {
  return sameText(value, query, false);
}

export function sortByNewest(records) {
  return [...records].sort((left, right) => {
    const leftTime = left.occurredAt?.getTime() ?? Number.NEGATIVE_INFINITY;
    const rightTime = right.occurredAt?.getTime() ?? Number.NEGATIVE_INFINITY;
    return rightTime - leftTime;
  });
}

const SUMMARY_MODE_PT = {
  dry_run: "simulado",
  testnet: "testnet",
  live: "ao vivo",
};

function endpointWhere(url) {
  let parsed;
  try {
    parsed = new URL(String(url));
  } catch {
    return { name: "a API", path: String(url || "") };
  }
  const path = parsed.pathname || "/";
  if (path.endsWith("/orders")) return { name: "Ordens", path };
  if (path.endsWith("/trades")) return { name: "Trades", path };
  if (path.endsWith("/status")) return { name: "Status do bot", path };
  if (path.endsWith("/summary")) {
    const mode = parsed.searchParams.get("mode");
    const label = SUMMARY_MODE_PT[mode] || mode;
    return { name: label ? `Totais ${label}` : "Totais", path };
  }
  return { name: "a API", path };
}

function httpError(status, url, detail) {
  const where = endpointWhere(url);
  const place = `${where.name} (GET ${where.path})`;
  if (status === 400) {
    const friendly = `Em ${place}, a API não aceitou o filtro. O par precisa estar completo, como BTCUSDT, o mercado só pode ser spot ou futuros, e a estratégia tem de ser um nome conhecido.`;
    return new ApiError(detail ? `${friendly} (${detail})` : friendly, { status, url, kind: "http" });
  }
  if (status === 404) {
    return new ApiError(
      `A API não encontrou ${place}: erro 404. Confira a URL base, sem o sufixo /api/v1.`,
      { status, url, kind: "http" },
    );
  }
  if (status === 401 || status === 403) {
    return new ApiError(
      `A API recusou a leitura de ${place}. Este painel não envia token; o acesso de leitura precisa estar liberado.`,
      { status, url, kind: "http" },
    );
  }
  return new ApiError(`A API respondeu com erro ${status} em ${place}.`, { status, url, kind: "http" });
}

function networkError(url) {
  const where = endpointWhere(url);
  return new ApiError(
    `Não deu para obter ${where.name} (GET ${where.path}). A conexão falhou antes de uma resposta HTTP. Confira a rede e o endereço. Não é um erro que a API tenha respondido.`,
    { url: String(url), kind: "network" },
  );
}

async function errorDetail(response) {
  try {
    const payload = await response.json();
    if (typeof payload?.error === "string" && payload.error.trim()) return payload.error.trim();
  } catch {
    return "";
  }
  return "";
}

/**
 * Uma falha de rede (sem resposta HTTP) tenta de novo uma vez.
 * Erro HTTP não repete: a API já respondeu.
 */
async function fetchJson(url, fetchImpl, signal) {
  let failedNetwork = false;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await fetchImpl(url, {
        method: "GET",
        headers: { Accept: "application/json" },
        credentials: "omit",
        cache: "no-store",
        signal,
      });

      if (!response.ok) {
        const detail = await errorDetail(response);
        return { ok: false, error: httpError(response.status, String(url), detail) };
      }

      try {
        const payload = await response.json();
        return { ok: true, payload };
      } catch {
        const where = endpointWhere(url);
        return {
          ok: false,
          error: new ApiError(
            `A API respondeu em ${where.name} (GET ${where.path}), mas o conteúdo não é JSON.`,
            { status: response.status, url: String(url), kind: "http" },
          ),
        };
      }
    } catch (error) {
      if (error?.name === "AbortError") throw error;
      failedNetwork = true;
      if (attempt === 0 && !signal?.aborted) continue;
      break;
    }
  }
  if (failedNetwork) return { ok: false, error: networkError(url) };
  return { ok: false, error: networkError(url) };
}

/** Preço público da Binance, sem login. Testnet usa a rede de testes. */
export function publicTickerUrl(symbol, market, mode) {
  const sym = normalizeSymbolInput(symbol);
  if (!SYMBOL_PATTERN.test(sym)) return "";
  const futures = String(market || "").trim().toLowerCase() === "futures";
  const testnet = mode === "testnet";
  if (testnet) {
    const base = futures
      ? "https://testnet.binancefuture.com/fapi/v1/ticker/price"
      : "https://testnet.binance.vision/api/v3/ticker/price";
    return `${base}?symbol=${encodeURIComponent(sym)}`;
  }
  const base = futures
    ? "https://fapi.binance.com/fapi/v1/ticker/price"
    : "https://api.binance.com/api/v3/ticker/price";
  return `${base}?symbol=${encodeURIComponent(sym)}`;
}

export function markFromTicker(payload) {
  return toNumber(payload?.price);
}

function textList(value) {
  if (Array.isArray(value)) return value.map((item) => text(item).trim()).filter(Boolean);
  if (typeof value === "string") {
    return value
      .split(/[,\s]+/)
      .map((item) => item.trim())
      .filter(Boolean);
  }
  return [];
}

export function normalizeInstance(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const online = typeof raw.online === "boolean" ? raw.online : null;
  return {
    instance: text(raw.instance).trim(),
    version: text(raw.version).trim(),
    commit: text(raw.commit).trim(),
    builtAt: parseTime(raw.built_at),
    startedAt: parseTime(raw.started_at),
    mode: effectiveMode(raw),
    configSource: text(raw.config_source).trim(),
    configName: text(raw.config_name).trim(),
    symbols: textList(raw.symbols),
    sentAt: parseTime(raw.sent_at),
    lastSeen: parseTime(raw.last_seen ?? raw.sent_at),
    online,
    uptimeSeconds: toNumber(raw.uptime_seconds),
  };
}

export function normalizeStatus(payload) {
  const source = Array.isArray(payload?.instances)
    ? payload.instances
    : Array.isArray(payload?.data?.instances)
      ? payload.data.instances
      : [];
  return {
    serverTime: parseTime(payload?.server_time ?? payload?.data?.server_time),
    instances: source.map(normalizeInstance).filter(Boolean),
  };
}

export function modesForTotals(filters = {}) {
  const mode = String(filters.mode ?? "").trim();
  if (!mode || mode === "all") return [...REPORT_MODES];
  return [mode];
}

function asModeMap(value) {
  if (!value) return null;
  if (Array.isArray(value)) {
    const out = {};
    for (const item of value) {
      if (!item || typeof item !== "object") continue;
      const mode = String(item.mode ?? "").trim().toLowerCase().replace(/-/g, "_");
      if (!REPORT_MODES.includes(mode) || !hasSummaryField(item)) continue;
      out[mode] = normalizeSummary(item);
    }
    return Object.keys(out).length ? out : null;
  }
  if (typeof value !== "object") return null;
  const out = {};
  for (const mode of REPORT_MODES) {
    if (hasSummaryField(value[mode])) out[mode] = normalizeSummary(value[mode]);
  }
  return Object.keys(out).length ? out : null;
}

/** Aceita o resumo plano ou um mapa por mode, se a API passar a devolver os dois. */
export function summaryForMode(payload, mode) {
  const nested = [payload?.by_mode, payload?.modes, payload?.data?.by_mode, payload?.data?.modes];
  for (const candidate of nested) {
    const map = asModeMap(candidate);
    if (map?.[mode]) return map[mode];
  }
  const root = asModeMap(payload);
  if (root?.[mode]) return root[mode];
  return normalizeSummary(payload);
}

function finishList(outcome, filters, normalize) {
  if (!outcome.ok) return [];
  const records = unwrapList(outcome.payload).map(normalize).filter(Boolean);
  return sortByNewest(records.filter((record) => matchesFilters(record, filters)));
}

export async function fetchDashboard(baseUrl, filters = {}, options = {}) {
  const fetchImpl = options.fetchImpl ?? fetch;
  const signal = options.signal;
  const split = splitDashboardFilters(filters, options.knownStrategies ?? []);
  const query = split.api;
  const modes = modesForTotals(query);
  const ordersUrl = buildEndpointUrl(baseUrl, ENDPOINTS.orders, query);
  const tradesUrl = buildEndpointUrl(baseUrl, ENDPOINTS.trades, query);
  const statusUrl = buildEndpointUrl(baseUrl, ENDPOINTS.status, {});

  const [ordersOutcome, tradesOutcome, statusOutcome, ...summaryOutcomes] = await Promise.all([
    fetchJson(ordersUrl, fetchImpl, signal),
    fetchJson(tradesUrl, fetchImpl, signal),
    fetchJson(statusUrl, fetchImpl, signal),
    ...modes.map(async (mode) => {
      const url = buildEndpointUrl(baseUrl, ENDPOINTS.summary, { ...query, mode });
      const outcome = await fetchJson(url, fetchImpl, signal);
      return { mode, outcome };
    }),
  ]);

  const summaries = {};
  const summaryErrors = {};
  for (const mode of REPORT_MODES) {
    summaries[mode] = null;
    summaryErrors[mode] = null;
  }
  for (const { mode, outcome } of summaryOutcomes) {
    if (!outcome.ok) {
      summaryErrors[mode] = outcome.error;
      continue;
    }
    summaries[mode] = summaryForMode(outcome.payload, mode);
  }

  const example = [ordersOutcome, tradesOutcome, statusOutcome, ...summaryOutcomes.map((item) => item.outcome)].some(
    (outcome) => outcome.ok && isExamplePayload(outcome.payload),
  );

  return {
    example,
    modes,
    orders: finishList(ordersOutcome, query, normalizeOrder),
    trades: finishList(tradesOutcome, query, normalizeTrade),
    summaries,
    status: statusOutcome.ok ? normalizeStatus(statusOutcome.payload) : null,
    statusError: statusOutcome.ok ? null : statusOutcome.error,
    localOnly: split.localOnly,
    apiFilters: query,
    display: split.display,
    errors: {
      orders: ordersOutcome.ok ? null : ordersOutcome.error,
      trades: tradesOutcome.ok ? null : tradesOutcome.error,
      summaries: summaryErrors,
    },
  };
}
