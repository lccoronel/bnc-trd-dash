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
  take_profit: "Alvo",
  flatten: "Zeragem",
};

const CLOSE_REASONS = {
  signal: "Sinal da estratégia",
  stop: "Stop",
  take_profit: "Alvo (take profit)",
  manual: "Venda manual (painel)",
  flatten: "Zeragem",
  exchange: "Sumiu na corretora",
};

const EXIT_SOURCES = {
  fill: "Preço da ordem",
  candle: "Fechamento da vela",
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

/** Percentual sem sinal, para distâncias ("1,00% acima"). */
export function formatAbsPercent(value) {
  if (value == null || Number.isNaN(Number(value))) return null;
  return `${percentFormat.format(Math.abs(Number(value)))}%`;
}

/** Preço em pt-BR. De 1 para cima, dois decimais: 1455,4 vira 1.455,40. */
export function formatPlainPrice(value) {
  if (value == null || Number.isNaN(Number(value)) || Number(value) === 0) return "—";
  const number = Number(value);
  const abs = Math.abs(number);
  const digits = abs >= 1 ? 2 : 6;
  return new Intl.NumberFormat("pt-BR", {
    minimumFractionDigits: Math.min(2, digits),
    maximumFractionDigits: digits,
  }).format(number);
}

/** USDT sem sinal de ganho ou perda. Serve para tamanho de posição. */
export function formatQuotePlain(value) {
  if (value == null || Number.isNaN(Number(value))) return "—";
  return `${quoteFormat.format(Math.abs(Number(value)))} USDT`;
}

/**
 * Duração curta: 110 minutos viram "1h50".
 * Menos de 45 segundos fica "menos de 1 min".
 */
export function formatDuration(ms) {
  if (ms == null || !Number.isFinite(ms) || ms < 0) return null;
  if (ms < 45_000) return "menos de 1 min";
  const totalMinutes = Math.round(ms / 60_000);
  if (totalMinutes < 60) return totalMinutes === 1 ? "1 min" : `${totalMinutes} min`;
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours < 48) return minutes === 0 ? `${hours}h` : `${hours}h${String(minutes).padStart(2, "0")}`;
  const days = Math.floor(hours / 24);
  const remHours = hours % 24;
  return remHours ? `${days}d ${remHours}h` : `${days}d`;
}

/** "há 40 s", "há 3 min", "há 2 h". Abaixo de 5 segundos, "agora". */
export function formatAgo(date, now = new Date()) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return "—";
  const seconds = Math.floor((now.getTime() - date.getTime()) / 1000);
  if (seconds < 5) return "agora";
  if (seconds < 60) return `há ${seconds} s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `há ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `há ${hours} h`;
  const days = Math.floor(hours / 24);
  return `há ${days} d`;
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

const moneyFormat = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Valor com a moeda do par: "R$ 1.234,56" para BRL, "12,30 USDT" para as outras. Sinal opcional. */
export function formatMoney(value, quote = "USDT", { signed = false } = {}) {
  if (value == null || !Number.isFinite(Number(value))) return "—";
  const number = Number(value);
  const digits = moneyFormat.format(Math.abs(number));
  const sign = number < 0 ? "−" : signed && number > 0 ? "+" : "";
  if (quote === "BRL") return `${sign}R$ ${digits}`;
  return `${sign}${digits} ${quote || "USDT"}`;
}

/** Preço com casas que fazem sentido para o tamanho do número. */
export function formatQuotePrice(value) {
  if (value == null || !Number.isFinite(Number(value))) return "—";
  const n = Math.abs(Number(value));
  const digits = n >= 1000 ? 2 : n >= 1 ? 3 : 6;
  return new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: digits }).format(Number(value));
}

export function formatSignedPercent(value) {
  if (value == null || !Number.isFinite(Number(value))) return "—";
  const n = Number(value);
  const text = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 2 }).format(Math.abs(n));
  return `${n < 0 ? "−" : n > 0 ? "+" : ""}${text}%`;
}
