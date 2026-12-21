/**
 * Velas, média longa e banda do gráfico de preço, sem o DOM.
 *
 * As velas vêm da API pública da Binance, sem login. A média e a banda são
 * calculadas aqui, com o mesmo período e a mesma margem do plano aprovado
 * (BTC e ETH 100 dias, SOL 200 dias, banda de 2%). Um sinal "regime" do bot
 * com strategy_ma_period ou band_pct substitui esses valores.
 */
import { assetOf } from "./live.js";

export const INTERVALS = [
  { id: "5m", label: "5 min", ms: 5 * 60 * 1000, limit: 288 },
  { id: "1h", label: "1 hora", ms: 60 * 60 * 1000, limit: 336 },
  { id: "4h", label: "4 horas", ms: 4 * 60 * 60 * 1000, limit: 360 },
  { id: "1d", label: "1 dia", ms: 24 * 60 * 60 * 1000, limit: 1000 },
];

export const PLAN_DEFAULTS = {
  BTC: { period: 100, bandPct: 2 },
  ETH: { period: 100, bandPct: 2 },
  SOL: { period: 200, bandPct: 2 },
};
const FALLBACK_PLAN = { period: 100, bandPct: 2 };

/** Período da média e margem da banda do par, com o sinal do bot por cima do plano. */
export function planFor(symbol, regimeSignal) {
  const base = PLAN_DEFAULTS[assetOf(symbol)] || FALLBACK_PLAN;
  const d = regimeSignal?.data || {};
  const period = Number(d.strategy_ma_period);
  const band = Number(d.band_pct);
  return {
    period: Number.isInteger(period) && period > 1 && period <= 1000 ? period : base.period,
    bandPct: Number.isFinite(band) && band >= 0 && band <= 50 ? band : base.bandPct,
    fromBot: Boolean(d.strategy_ma_period || d.band_pct),
  };
}

/** Endereços públicos de velas. Futuros primeiro; o spot serve de reserva com o mesmo par. */
export function klineUrls(symbol, market, interval, limit) {
  const sym = encodeURIComponent(String(symbol || "").toUpperCase());
  const spot = `https://data-api.binance.vision/api/v3/klines?symbol=${sym}&interval=${interval}&limit=${Math.min(limit, 1000)}`;
  if (String(market).toLowerCase() === "futures") {
    return [
      { url: `https://fapi.binance.com/fapi/v1/klines?symbol=${sym}&interval=${interval}&limit=${Math.min(limit, 1500)}`, source: "futures" },
      { url: spot, source: "spot" },
    ];
  }
  return [{ url: spot, source: "spot" }];
}

/** Velas da Binance: [abertura, open, high, low, close, volume, fechamento, ...]. */
export function parseKlines(payload, now = Date.now()) {
  if (!Array.isArray(payload)) return [];
  const out = [];
  for (const row of payload) {
    if (!Array.isArray(row) || row.length < 7) continue;
    const openTime = Number(row[0]);
    const candle = {
      time: Math.floor(openTime / 1000),
      open: Number(row[1]),
      high: Number(row[2]),
      low: Number(row[3]),
      close: Number(row[4]),
      volume: Number(row[5]),
      closed: Number(row[6]) < now,
    };
    if ([candle.time, candle.open, candle.high, candle.low, candle.close].every(Number.isFinite)) out.push(candle);
  }
  return out.sort((a, b) => a.time - b.time);
}

export async function fetchKlines(symbol, market, interval, { fetchImpl = fetch, signal, limit } = {}) {
  const spec = INTERVALS.find((i) => i.id === interval) || INTERVALS[3];
  let lastError = null;
  for (const { url, source } of klineUrls(symbol, market, spec.id, limit || spec.limit)) {
    try {
      const response = await fetchImpl(url, { signal });
      if (!response.ok) {
        lastError = new Error(`A Binance respondeu ${response.status}.`);
        continue;
      }
      const candles = parseKlines(await response.json());
      if (candles.length) return { candles, source };
    } catch (error) {
      if (error?.name === "AbortError") throw error;
      lastError = error;
    }
  }
  throw lastError || new Error("A Binance não devolveu velas.");
}

/** Média simples das velas fechadas. A vela ainda aberta não entra, como no bot. */
export function sma(candles, period) {
  const out = [];
  let sum = 0;
  const closed = candles.filter((c) => c.closed !== false);
  for (let i = 0; i < closed.length; i++) {
    sum += closed[i].close;
    if (i >= period) sum -= closed[i - period].close;
    if (i >= period - 1) out.push({ time: closed[i].time, value: sum / period });
  }
  return out;
}

export function band(maSeries, pct) {
  const k = pct / 100;
  return {
    upper: maSeries.map((p) => ({ time: p.time, value: p.value * (1 + k) })),
    lower: maSeries.map((p) => ({ time: p.time, value: p.value * (1 - k) })),
  };
}

/**
 * Onde o preço está em relação à banda da média diária.
 * buy_zone: fechou acima da banda (o plano compra); sell_zone: abaixo (o plano vende);
 * inside: dentro da banda, o plano não muda nada.
 */
export function bandPosition(price, ma, pct) {
  if (!Number.isFinite(price) || !Number.isFinite(ma) || ma <= 0) return null;
  const upper = ma * (1 + pct / 100);
  const lower = ma * (1 - pct / 100);
  const distancePct = ((price - ma) / ma) * 100;
  let zone = "inside";
  if (price > upper) zone = "buy_zone";
  else if (price < lower) zone = "sell_zone";
  return { zone, upper, lower, ma, distancePct, toUpperPct: ((upper - price) / price) * 100, toLowerPct: ((lower - price) / price) * 100 };
}

export const ZONE_TEXT = {
  buy_zone: "Acima da banda: pelo plano, fica comprado",
  sell_zone: "Abaixo da banda: pelo plano, fica de fora",
  inside: "Dentro da banda: pelo plano, nada muda",
};

/** Bolinhas de compra e venda no gráfico a partir da linha do tempo. As cores vêm da paleta do painel. */
export function markersFor(items, symbol, intervalMs, colors = { gain: "#34d399", loss: "#fb7185" }) {
  const out = [];
  for (const item of items || []) {
    if (item.symbol !== symbol || !item.record) continue;
    const r = item.record;
    const at = Math.floor(item.occurredAt.getTime() / 1000);
    const bucket = Math.floor(at / (intervalMs / 1000)) * (intervalMs / 1000);
    if (item.kind === "order" && r.role === "entry" && !/reject|cancel|expired/i.test(r.status)) {
      const short = r.positionSide === "short";
      out.push({ time: bucket, position: short ? "aboveBar" : "belowBar", color: colors.gain, shape: short ? "arrowDown" : "arrowUp", text: short ? "venda" : "compra", id: item.id });
    } else if (item.kind === "trade") {
      const win = (r.pnlQuote ?? 0) >= 0;
      out.push({ time: bucket, position: "aboveBar", color: win ? colors.gain : colors.loss, shape: "circle", text: win ? "saída +" : "saída −", id: item.id });
    }
  }
  // O gráfico exige os marcadores em ordem de tempo.
  return out.sort((a, b) => a.time - b.time);
}
