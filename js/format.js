const quoteFormat = new Intl.NumberFormat("pt-BR", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const countFormat = new Intl.NumberFormat("pt-BR", {
  maximumFractionDigits: 0,
});

const flexibleFormat = new Intl.NumberFormat("pt-BR", {
  maximumFractionDigits: 8,
});

const percentFormat = new Intl.NumberFormat("pt-BR", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const timeFormat = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Sao_Paulo",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

const SIDES = {
  BUY: "Compra",
  SELL: "Venda",
  LONG: "Long",
  SHORT: "Short",
};

const POSITIONS = {
  LONG: "Long",
  SHORT: "Short",
  BOTH: "Mão única",
};

const ORDER_TYPES = {
  MARKET: "Mercado",
  LIMIT: "Limite",
  STOP: "Stop",
  STOP_MARKET: "Stop a mercado",
  STOP_LOSS: "Stop loss",
  TAKE_PROFIT: "Take profit",
  TAKE_PROFIT_MARKET: "Take profit a mercado",
  TRAILING_STOP_MARKET: "Stop móvel",
  LIMIT_MAKER: "Limite maker",
};

const STATUSES = {
  NEW: "Nova",
  PARTIALLY_FILLED: "Parcial",
  FILLED: "Executada",
  SIMULATED: "Simulada",
  REJECTED: "Recusada",
  UNKNOWN: "Incerta",
  CANCELED: "Cancelada",
  CANCELLED: "Cancelada",
  PENDING_CANCEL: "Cancelando",
  EXPIRED: "Expirada",
  EXPIRED_IN_MATCH: "Expirada",
  CLOSED: "Fechado",
};

const MARKETS = {
  spot: "Spot",
  futures: "Futuros",
};

const ROLES = {
  entry: "Entrada",
  exit: "Saída",
  stop: "Stop",
  flatten: "Zeragem",
};

const CLOSE_REASONS = {
  signal: "Estratégia",
  flatten: "Zeragem",
  exchange: "Sumiu na corretora",
};

const EXIT_SOURCES = {
  fill: "Preço da ordem",
  candle: "Fechamento do candle",
};

const MODES = {
  dry_run: "Simulado",
  testnet: "Testnet",
  live: "Ao vivo",
};

export function formatQuoteMagnitude(value, { signed = "auto" } = {}) {
  if (value == null || Number.isNaN(Number(value))) return "—";
  const number = Number(value);
  const magnitude = Math.abs(number);
  const digits = quoteFormat.format(magnitude);
  if (signed === "loss") {
    return magnitude === 0 ? `${digits} USDT` : `−${digits} USDT`;
  }
  if (signed === "gain") {
    return magnitude === 0 ? `${digits} USDT` : `+${digits} USDT`;
  }
  if (number > 0) return `+${digits} USDT`;
  if (number < 0) return `−${digits} USDT`;
  return `${digits} USDT`;
}

export function formatCount(value) {
  if (value == null || Number.isNaN(Number(value))) return "—";
  return countFormat.format(Number(value));
}

export function formatAmount(value) {
  if (value == null || Number.isNaN(Number(value))) return "—";
  return flexibleFormat.format(Number(value));
}

export function formatPrice(value) {
  if (value == null || Number(value) === 0) return "—";
  return formatAmount(value);
}

export function formatPercent(value) {
  if (value == null || Number.isNaN(Number(value))) return null;
  const number = Number(value);
  const digits = percentFormat.format(Math.abs(number));
  if (number > 0) return `+${digits}%`;
  if (number < 0) return `−${digits}%`;
  return `${digits}%`;
}

/**
 * win_rate até 1 (inclusive) é fração: 0,75 vira 75%.
 * Acima de 1, o número já está em percentual: 75 vira 75%.
 */
export function formatWinRate(value) {
  if (value == null || Number.isNaN(Number(value))) return null;
  const number = Number(value);
  const percent = Math.abs(number) <= 1 ? number * 100 : number;
  return `${percentFormat.format(percent)}%`;
}

export function formatTime(date) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return "—";
  return timeFormat.format(date);
}

export function formatMode(mode) {
  if (!mode) return "—";
  return MODES[mode] || String(mode);
}

export function formatMarket(market) {
  if (!market) return "—";
  const key = String(market).trim().toLowerCase();
  return MARKETS[key] || String(market);
}

export function formatSide(record) {
  const sideKey = String(record.side || "").trim().toUpperCase();
  const side = SIDES[sideKey] || (record.side ? String(record.side) : "");
  const positionKey = String(record.positionSide || "").trim().toUpperCase();
  const position = POSITIONS[positionKey] || "";

  if (side && position && positionKey !== "BOTH" && position !== side) {
    return `${side} · ${position}`;
  }
  if (side && positionKey === "BOTH") return `${side} · ${position}`;
  return side || position || "—";
}

export function formatRole(value) {
  if (!value) return "—";
  const key = String(value).trim().toLowerCase();
  return ROLES[key] || String(value);
}

export function formatCloseReason(value) {
  if (!value) return "—";
  const key = String(value).trim().toLowerCase();
  return CLOSE_REASONS[key] || String(value);
}

export function formatExitSource(value) {
  if (!value) return "—";
  const key = String(value).trim().toLowerCase();
  return EXIT_SOURCES[key] || String(value);
}

export function formatOrderType(value) {
  if (!value) return "—";
  const key = String(value).trim().toUpperCase();
  return ORDER_TYPES[key] || String(value);
}

export function formatStatus(value) {
  if (!value) return "—";
  const key = String(value).trim().toUpperCase();
  return STATUSES[key] || String(value);
}

export function toneForNumber(value) {
  if (value == null || Number(value) === 0) return "flat";
  return Number(value) > 0 ? "positive" : "negative";
}
