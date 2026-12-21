/**
 * Frases em português claro, sem o DOM.
 * A tela só monta o HTML. Os testes cobrem o texto aqui.
 */
import {
  formatAbsPercent,
  formatAgo,
  formatCount,
  formatDuration,
  formatPercent,
  formatPlainPrice,
  formatQuoteMagnitude,
  formatQuotePlain,
  formatTime,
  toneForNumber,
} from "./format.js";

export const BRASILIA = "America/Sao_Paulo";
export const ONLINE_WINDOW_MS = 3 * 60 * 1000;

const QUOTES = ["USDT", "USDC", "FDUSD", "BUSD", "TUSD"];

const BECAUSE = {
  stop: "porque bateu o stop (a proteção contra perda)",
  take_profit: "porque chegou no alvo (o take profit, o ponto de lucro combinado)",
  signal: "porque a estratégia pediu a saída (um sinal, não foi o stop nem o alvo)",
  manual: "porque você pediu a venda no painel (venda manual)",
  flatten: "porque o bot zerou na hora (a proteção contra perda não entrou)",
  exchange: "porque a posição sumiu na corretora (em geral o stop executou lá)",
};

const REASON_NAME = {
  stop: "stop (proteção contra perda)",
  take_profit: "alvo de lucro (take profit)",
  signal: "sinal da estratégia",
  manual: "venda manual pelo painel",
  flatten: "zeragem de emergência",
  exchange: "sumiu na corretora",
};

const REASON_WEIGHT = {
  stop: "o stop (a proteção contra perda)",
  take_profit: "o alvo de lucro (take profit)",
  signal: "a saída pedida pela estratégia (o sinal)",
  manual: "a venda manual que você pediu no painel",
  flatten: "a zeragem de emergência",
  exchange: "a posição que sumiu na corretora",
};

const REASON_ORDER = ["stop", "take_profit", "signal", "manual", "flatten", "exchange"];

const DEAD_STATUS = new Set(["REJECTED", "CANCELED", "CANCELLED", "EXPIRED", "EXPIRED_IN_MATCH"]);
const CONFIRMED_STATUS = new Set(["FILLED", "SIMULATED", "PARTIALLY_FILLED", "CLOSED"]);

export const GLOSSARY = [
  {
    term: "Long (comprado)",
    text: "Apostar na alta. O bot compra agora esperando vender mais caro. Se o preço sobe, ganha. Se cai, perde.",
  },
  {
    term: "Short (vendido)",
    text: "Apostar na queda. Em futuros o bot vende primeiro e lucra se o preço cair. Se o preço sobe, perde.",
  },
  {
    term: "Spot",
    text: "Mercado à vista. O bot compra e vende o próprio ativo, sem alavancagem. Não é um contrato.",
  },
  {
    term: "Futuros",
    text: "Contrato sobre o preço. Dá para apostar na queda sem ter a moeda. Aqui a posição fica perto de 50 USDT, com alavancagem 2x.",
  },
  {
    term: "Alavancagem",
    text: "Aumenta o tamanho da posição em relação ao dinheiro separado. Com 2x, cerca de 25 USDT de margem sustentam cerca de 50 USDT de posição. O resultado em USDT segue os 50. O dinheiro preso é menor, então o sobe-e-desce pesa mais nele.",
  },
  {
    term: "Stop",
    text: "Proteção contra perda. Se o preço vai contra a aposta até esse ponto, a operação fecha sozinha. O bot coloca o stop perto de 1,5 vez o ATR, sem passar de 2% nem ficar mais curto que 0,5%.",
  },
  {
    term: "Take profit",
    text: "Alvo de lucro. Se o preço anda a favor até esse ponto, a operação fecha no ganho. Fica perto de 2 vezes o ATR, também entre 0,5% e 2%.",
  },
  {
    term: "Sinal",
    text: "A estratégia pediu para entrar ou sair por conta própria. Não foi o stop nem o alvo.",
  },
  {
    term: "ATR",
    text: "Average True Range: a oscilação típica recente do preço. Vela nervosa aumenta o ATR; mercado parado diminui. O stop e o alvo usam essa medida para não ficarem nem colados nem longe demais.",
  },
  {
    term: "Vela",
    text: "Cada intervalo do gráfico, também chamado de candle. O bot olha a vela que acabou de fechar. Depois de um stop, espera 3 velas antes de entrar de novo naquele par.",
  },
  {
    term: "RSI",
    text: "Termômetro de 0 a 100. Alto sugere que o preço subiu forte demais. Baixo, que caiu forte demais. A estratégia rsi usa isso como pista de entrada e de saída.",
  },
  {
    term: "Cruzamento de médias",
    text: "A média curta do preço cruza a média longa. Cruzar para cima sugere alta; para baixo, queda. É a estratégia ma_crossover.",
  },
  {
    term: "Rompimento (breakout)",
    text: "O preço sai de uma faixa em que estava preso. A estratégia entra na direção desse rompimento.",
  },
  {
    term: "Simulado (dry_run)",
    text: "O bot finge as ordens e não manda dinheiro para a Binance. Serve para ver a estratégia sem risco. Quando a taxa entra no número, é só uma estimativa.",
  },
  {
    term: "Testnet",
    text: "Rede de testes da Binance, com dinheiro de mentira. A ordem existe lá, mas não é a conta real.",
  },
  {
    term: "Ao vivo",
    text: "Dinheiro real na Binance. Um prejuízo aqui sai da conta de verdade.",
  },
  {
    term: "Taxa",
    text: "A corretora cobra para executar a ordem. O painel é aproximado. No simulado a estimativa de taxa já pode estar descontada do resultado. Em testnet e ao vivo o número não inclui a taxa, nem o funding.",
  },
  {
    term: "Maré",
    text: "Nome da estratégia principal do bot: a média longa diária com a banda de 2%. Fica comprada na tendência de alta e sai quando o preço cai abaixo da banda.",
  },
  {
    term: "Garimpo",
    text: "Módulo de quedas que roda junto com a Maré, com dinheiro e posições próprios. Quando o preço fica 40% abaixo da máxima de 90 dias, compra 1/3 do bolso, até 3 fatias, e vende cada fatia quando ela dobra (+100%). As vendas e o stop da Maré nunca mexem no Garimpo.",
  },
  {
    term: "Fatia (Garimpo)",
    text: "Cada compra do Garimpo. Tem o próprio preço de compra e o próprio alvo, o dobro desse preço. Uma fatia nova só entra pelo menos 10% abaixo da fatia mais barata.",
  },
  {
    term: "Bolso (Garimpo)",
    text: "O dinheiro do Garimpo em uma moeda: o caixa parado, que rende CDI simulado, mais as fatias abertas a preço de hoje.",
  },
  {
    term: "Média longa diária",
    text: "Média do preço de fechamento dos últimos dias (100 para BTC e ETH, 200 para SOL no plano). O plano fica comprado quando o preço fecha acima dela e fica de fora quando fecha abaixo.",
  },
  {
    term: "Banda",
    text: "Margem de 2% em volta da média longa. O plano só compra quando o preço fecha acima da média mais 2% e só vende quando fecha abaixo da média menos 2%. Dentro da banda nada muda, para não comprar e vender toda hora em mercado de lado.",
  },
  {
    term: "Estado do mercado",
    text: "Alta, lateral ou queda, calculado uma vez por dia com o preço contra a média de 200 dias, a inclinação dessa média e o ADX. Serve para comparar o resultado em cada fase. Aparece quando o bot começar a mandar.",
  },
  {
    term: "ADX",
    text: "Mede a força da tendência, não a direção. Abaixo de uns 20, o mercado está sem rumo (lateral).",
  },
  {
    term: "Freio de notícias",
    text: "A IA local lê notícias e marca as graves (rede ou governo sempre; corretora, stablecoin ou app só a partir de 100 milhões de dólares). O freio só impede compras novas e solta depois de 3 dias sem notícia grave. No começo ele só registra, sem bloquear.",
  },
  {
    term: "CDI simulado",
    text: "Quanto o dinheiro parado de cada par renderia no CDI enquanto o bot está fora do mercado. É uma conta à parte, não entra no resultado dos trades.",
  },
  {
    term: "Posição possivelmente antiga",
    text: "Entrada sem saída registrada de antes do último início do bot, ou de um par que o bot não negocia mais. No simulado a posição fica só na memória do bot, então um reinício a apaga sem gravar trade.",
  },
];

export function assetFromSymbol(symbol) {
  const text = String(symbol || "").trim().toUpperCase();
  if (!text) return "";
  const quote = QUOTES.find((item) => text.endsWith(item) && text.length > item.length);
  return quote ? text.slice(0, -quote.length) : text;
}

export function marketTip(market) {
  const key = String(market || "").trim().toLowerCase();
  if (key === "spot") return "Spot é o mercado à vista: compra e venda do próprio ativo, sem alavancagem.";
  if (key === "futures") {
    return "Futuros é um contrato sobre o preço. Dá para apostar na queda, e a posição usa alavancagem 2x.";
  }
  return "Mercado em que a operação aconteceu.";
}

export function strategyTip(strategy) {
  const key = String(strategy || "").trim().toLowerCase();
  if (key === "rsi") {
    return "RSI é um termômetro de força do preço. Alto sugere subida forte demais; baixo, queda forte demais.";
  }
  if (key === "ma_crossover") {
    return "Cruzamento de médias: a média curta do preço cruza a média longa. O bot lê isso como mudança de direção.";
  }
  if (key === "breakout") {
    return "Rompimento: o preço sai de uma faixa em que estava preso e o bot entra nessa direção.";
  }
  if (!key) return "O bot não informou o nome da regra que decidiu a entrada e a saída.";
  return `Regra com o nome ${strategy}. É ela que decide quando entrar e quando sair.`;
}

export function modeTip(mode) {
  if (mode === "dry_run") return "Simulado: o bot finge a ordem. Não manda dinheiro para a Binance.";
  if (mode === "testnet") return "Testnet: ordem na rede de testes da Binance, com dinheiro de mentira.";
  if (mode === "live") return "Ao vivo: dinheiro real na Binance.";
  return "Modo em que o bot executou a operação.";
}

export function brasiliaParts(date) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: BRASILIA,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const out = {};
  for (const part of parts) {
    if (part.type !== "literal") out[part.type] = part.value;
  }
  if (out.hour === "24") out.hour = "00";
  return out;
}

export function brasiliaDayKey(date) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return "";
  const parts = brasiliaParts(date);
  if (!parts.year || !parts.month || !parts.day) return "";
  return `${parts.year}-${parts.month}-${parts.day}`;
}

export function brasiliaHour(date) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return null;
  const hour = Number(brasiliaParts(date).hour);
  return Number.isFinite(hour) ? hour % 24 : null;
}

export function positionReturnPercent(trade) {
  const entry = Number(trade?.entryPrice);
  const qty = Number(trade?.quantity);
  const pnl = Number(trade?.pnlQuote);
  if (!Number.isFinite(entry) || !Number.isFinite(qty) || !Number.isFinite(pnl)) return null;
  if (entry === 0 || qty === 0) return null;
  return (pnl / Math.abs(entry * qty)) * 100;
}

function hasPrice(value) {
  return value != null && Number.isFinite(Number(value)) && Number(value) !== 0;
}

function positionSideOf(record) {
  const side = String(record?.positionSide || "").trim().toLowerCase();
  if (side === "long" || side === "short") return side;
  const orderSide = String(record?.side || "").trim().toUpperCase();
  if (orderSide === "LONG") return "long";
  if (orderSide === "SHORT") return "short";
  return "";
}

function because(reason) {
  const key = String(reason || "").trim().toLowerCase();
  if (BECAUSE[key]) return BECAUSE[key];
  if (key) return "por um motivo que o painel não reconhece";
  return "e o bot não disse o motivo da saída";
}

export function entryOrderForTrade(orders, trade) {
  const id = String(trade?.entryClientOrderId || "").trim();
  if (!id) return null;
  return (
    (orders || []).find(
      (order) => order.clientOrderId === id && String(order.role || "").toLowerCase() === "entry",
    ) || null
  );
}

export function describeTrade(trade, entryOrder) {
  const side = positionSideOf(trade);
  const asset = assetFromSymbol(trade?.symbol);
  const ofAsset = asset ? `do ${asset}` : "do par";
  let bet = `Fechou uma operação ${ofAsset}`;
  if (side === "long") bet = `Apostou na alta ${ofAsset} (comprado/long)`;
  if (side === "short") bet = `Apostou na queda ${ofAsset} (vendido/short)`;

  const entryText = hasPrice(trade?.entryPrice) ? formatPlainPrice(trade.entryPrice) : "";
  const exitText = hasPrice(trade?.exitPrice) ? formatPlainPrice(trade.exitPrice) : "";
  const why = because(trade?.closeReason);
  const lead = entryText && exitText ? `${bet} a ${entryText} e saiu a ${exitText} ${why}.` : `${bet} ${why}.`;

  const onPosition = positionReturnPercent(trade);
  const onPrice = trade?.pnlPercent ?? null;
  const shown = onPosition != null ? onPosition : onPrice;
  let priceMove = null;
  let feeNote = null;
  if (onPosition != null && onPrice != null && Math.abs(onPosition - onPrice) >= 0.05) {
    const formatted = formatPercent(onPrice);
    if (formatted) priceMove = `O preço andou ${formatted}.`;
    if (trade?.feesIncluded === true) {
      feeNote = "A diferença entre os dois percentuais é a taxa estimada, que já entrou no valor em USDT.";
    }
  }

  let duration = null;
  const entryAt = entryOrder?.occurredAt;
  const exitAt = trade?.occurredAt;
  if (
    entryOrder &&
    String(entryOrder.role || "").toLowerCase() === "entry" &&
    entryAt instanceof Date &&
    exitAt instanceof Date
  ) {
    const text = formatDuration(exitAt.getTime() - entryAt.getTime());
    if (text) duration = `Durou ${text}.`;
  }

  const quote = formatQuoteMagnitude(trade?.pnlQuote);
  const percent = shown != null ? formatPercent(shown) : null;
  return {
    lead,
    resultQuote: quote,
    resultPercent: percent,
    priceMove,
    feeNote,
    flatNote: trade?.pnlQuote === 0 ? "Não foi lucro nem prejuízo." : null,
    tone: toneForNumber(trade?.pnlQuote),
    duration,
  };
}

function timeOf(record) {
  const date = record?.occurredAt;
  return date instanceof Date && !Number.isNaN(date.getTime()) ? date.getTime() : null;
}

function roleOf(order) {
  return String(order?.role || "").trim().toLowerCase();
}

function isRejected(order) {
  return DEAD_STATUS.has(String(order?.status || "").trim().toUpperCase());
}

function positionKey(record) {
  return [
    record?.mode || "",
    String(record?.market || "").trim().toLowerCase(),
    record?.symbol || "",
    record?.strategy || "",
    positionSideOf(record),
  ].join("|");
}

function confirmedEntry(order) {
  const status = String(order?.status || "").trim().toUpperCase();
  if (!status) return true;
  return CONFIRMED_STATUS.has(status);
}

/**
 * Posição aberta: a entrada mais recente daquele par, mercado, modo,
 * estratégia e lado, sem trade nem ordem de saída depois dela.
 * O stop colocado junto da entrada é a proteção, não o fechamento.
 */
export function deriveOpenPositions(orders, trades) {
  const list = orders || [];
  const closedIds = new Set(
    (trades || []).map((trade) => String(trade.entryClientOrderId || "").trim()).filter(Boolean),
  );
  const groups = new Map();
  for (const order of list) {
    if (roleOf(order) !== "entry" || isRejected(order)) continue;
    const key = positionKey(order);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(order);
  }

  const open = [];
  for (const [key, entries] of groups) {
    const latest = [...entries].sort((left, right) => (timeOf(left) ?? 0) - (timeOf(right) ?? 0)).at(-1);
    if (!latest) continue;
    const entryId = String(latest.clientOrderId || "").trim();
    if (entryId && closedIds.has(entryId)) continue;
    const entryAt = timeOf(latest);
    if (entryAt != null && closedByLaterExit(latest, list, entryAt)) continue;
    const protection = protectionPrices(latest, list, entryAt);
    open.push({
      key,
      symbol: latest.symbol,
      market: latest.market,
      mode: latest.mode,
      strategy: latest.strategy,
      positionSide: positionSideOf(latest),
      quantity: latest.quantity,
      entryPrice: hasPrice(latest.price) ? latest.price : null,
      since: latest.occurredAt instanceof Date ? latest.occurredAt : null,
      stopPrice: protection.stopPrice,
      targetPrice: protection.targetPrice,
      status: latest.status,
      confirmed: confirmedEntry(latest),
      entry: latest,
    });
  }

  return open.sort((left, right) => (timeOf(right.entry) ?? 0) - (timeOf(left.entry) ?? 0));
}

function closedByLaterExit(entry, orders, entryAt) {
  return orders.some((order) => {
    if (positionKey(order) !== positionKey(entry)) return false;
    if (isRejected(order)) return false;
    const role = roleOf(order);
    const at = timeOf(order);
    if (at == null || at < entryAt + 2000) return false;
    if (role === "exit" || role === "flatten") return true;
    return role === "take_profit" && at >= entryAt + 2 * 60 * 1000;
  });
}

function protectionPrices(entry, orders, entryAt) {
  let stopPrice = null;
  let targetPrice = null;
  if (entryAt == null) return { stopPrice, targetPrice };
  const start = entryAt - 1000;
  const end = entryAt + 2 * 60 * 1000;
  for (const order of orders) {
    if (positionKey(order) !== positionKey(entry) || isRejected(order)) continue;
    const at = timeOf(order);
    if (at == null || at < start || at > end) continue;
    const role = roleOf(order);
    const type = String(order.orderType || "").toUpperCase();
    if ((role === "stop" || type.includes("STOP")) && order.stopPrice != null) {
      stopPrice = order.stopPrice;
    }
    if (role === "take_profit" || type.includes("TAKE_PROFIT")) {
      const price = hasPrice(order.price) ? order.price : order.stopPrice;
      if (price != null) targetPrice = price;
    }
  }
  return { stopPrice, targetPrice };
}

function relativeToEntry(entry, other) {
  if (!hasPrice(entry) || other == null || !Number.isFinite(Number(other)) || Number(entry) === 0) return null;
  const pct = ((Number(other) - Number(entry)) / Number(entry)) * 100;
  const abs = formatAbsPercent(pct);
  if (!abs) return null;
  if (Math.abs(pct) < 0.005) return `${abs} no mesmo nível da entrada`;
  return `${abs} ${pct > 0 ? "acima" : "abaixo"} da entrada`;
}

export function describeOpenPosition(position) {
  const asset = assetFromSymbol(position?.symbol) || "o par";
  const side = position?.positionSide;
  const when = position?.since ? `${formatTime(position.since)} (horário de Brasília)` : "";
  const price = hasPrice(position?.entryPrice) ? formatPlainPrice(position.entryPrice) : "";

  let lead;
  if (!position?.confirmed) {
    const verb = side === "short" ? "uma venda" : "uma compra";
    lead = `O bot pediu ${verb} de ${asset} e ainda espera a confirmação.`;
  } else if (side === "short") {
    lead = `Está vendido em ${asset} (apostou na queda)`;
  } else if (side === "long") {
    lead = `Está comprado em ${asset} (apostou na alta)`;
  } else {
    lead = `Tem uma posição aberta em ${asset}`;
  }
  if (position?.confirmed && when) lead += ` desde ${when}`;
  if (position?.confirmed && price) lead += `, a ${price}`;
  if (position?.confirmed) lead += ".";

  const stopDistance = relativeToEntry(position?.entryPrice, position?.stopPrice);
  const stopSentence =
    position?.stopPrice != null && stopDistance
      ? `O stop, a proteção contra perda, está em ${formatPlainPrice(position.stopPrice)} (${stopDistance}). Se o preço chegar lá, a operação fecha para limitar o prejuízo.`
      : "O bot não informou o preço do stop nesta lista.";

  const targetDistance = relativeToEntry(position?.entryPrice, position?.targetPrice);
  const targetSentence =
    position?.targetPrice != null && targetDistance
      ? `O alvo de lucro está em ${formatPlainPrice(position.targetPrice)} (${targetDistance}). Se o preço chegar lá, a operação fecha no ganho.`
      : "O preço do alvo não veio nas ordens. Quando o bot manda, ele fica perto de 2 vezes o ATR, entre 0,5% e 2%.";

  return { lead, stopSentence, targetSentence };
}

export function describePositionSize(position) {
  if (String(position?.market || "").toLowerCase() !== "futures") return null;
  const notional =
    hasPrice(position.entryPrice) && position.quantity != null && Number.isFinite(Number(position.quantity))
      ? Math.abs(Number(position.entryPrice) * Number(position.quantity))
      : null;
  if (notional) {
    return `O tamanho é cerca de ${formatQuotePlain(notional)}. Em futuros a alavancagem é 2x: o dinheiro separado fica perto da metade, e o resultado em USDT segue o tamanho inteiro.`;
  }
  return "Em futuros a alavancagem é 2x, numa posição que costuma ficar perto de 50 USDT.";
}

export function unrealizedQuote(position, mark) {
  const price = Number(mark);
  const entry = Number(position?.entryPrice);
  const qty = Number(position?.quantity);
  if (!Number.isFinite(price) || !Number.isFinite(entry) || !Number.isFinite(qty) || entry === 0 || qty === 0) {
    return null;
  }
  if (position.positionSide === "short") return (entry - price) * qty;
  if (position.positionSide === "long") return (price - entry) * qty;
  return null;
}

export function describeUnrealized(position, mark) {
  const pnl = unrealizedQuote(position, mark);
  if (pnl == null || !hasPrice(mark)) return null;
  const entry = Number(position.entryPrice);
  const diff = position.positionSide === "short" ? entry - Number(mark) : Number(mark) - entry;
  const pct = (diff / entry) * 100;
  const percent = formatPercent(pct);
  const quote = formatQuoteMagnitude(pnl);
  const extra = percent ? ` (${percent} no preço)` : "";
  return {
    tone: toneForNumber(pnl),
    text: `O preço agora na Binance está em ${formatPlainPrice(mark)}. Se fechasse neste instante, daria cerca de ${quote}${extra}. Ainda não é lucro nem prejuízo de verdade: a operação segue aberta.`,
  };
}

function reasonKey(trade) {
  const key = String(trade?.closeReason || "").trim().toLowerCase();
  return REASON_NAME[key] ? key : "other";
}

function countPhrase(count, one, many) {
  return `${formatCount(count)} ${count === 1 ? one : many}`;
}

export function describeDay(trades, { now = new Date(), scope = "today", modeLabel = "" } = {}) {
  const day = brasiliaDayKey(now);
  const rows = (trades || []).filter((trade) => {
    if (scope === "today") return trade?.occurredAt && brasiliaDayKey(trade.occurredAt) === day;
    return true;
  });
  const where = modeLabel ? `, no modo ${modeLabel},` : "";
  const title = scope === "today" ? "Hoje" : "Neste recorte";
  const hours = Array.from({ length: 24 }, (_, hour) => ({
    hour,
    label: `${hour}h`,
    count: 0,
    net: 0,
    netKnown: false,
  }));

  if (rows.length === 0) {
    return {
      empty: true,
      lead: `${title}${where} o bot não fechou nenhuma operação.`,
      weight: null,
      pairs: [],
      reasons: [],
      hours,
      hourCaption:
        scope === "today"
          ? "Ao longo de hoje, hora a hora (horário de Brasília)."
          : "Hora do dia em que as operações fecharam (horário de Brasília).",
    };
  }

  let wins = 0;
  let losses = 0;
  let flats = 0;
  for (const trade of rows) {
    if (trade.pnlQuote == null) continue;
    if (trade.pnlQuote > 0) wins += 1;
    else if (trade.pnlQuote < 0) losses += 1;
    else flats += 1;
  }

  const closed = rows.length;
  let lead;
  if (closed === 1) {
    if (wins === 1) lead = `${title}${where} o bot fechou 1 operação e ela deu lucro.`;
    else if (losses === 1) lead = `${title}${where} o bot fechou 1 operação e ela deu prejuízo.`;
    else if (flats === 1) lead = `${title}${where} o bot fechou 1 operação e ela ficou no zero: não foi lucro nem prejuízo.`;
    else lead = `${title}${where} o bot fechou 1 operação.`;
  } else {
    const bits = [];
    if (wins) bits.push(wins === 1 ? "1 deu lucro" : `${formatCount(wins)} deram lucro`);
    if (losses) bits.push(losses === 1 ? "1 deu prejuízo" : `${formatCount(losses)} deram prejuízo`);
    if (!bits.length) bits.push("nenhuma teve lucro nem prejuízo informados");
    lead = `${title}${where} o bot fechou ${countPhrase(closed, "operação", "operações")}: ${bits.join(" e ")}.`;
    if (flats) {
      lead += flats === 1 ? " 1 ficou no zero." : ` ${formatCount(flats)} ficaram no zero.`;
    }
  }

  const byReason = new Map();
  const bySymbol = new Map();
  for (const trade of rows) {
    const reason = reasonKey(trade);
    if (!byReason.has(reason)) byReason.set(reason, { count: 0, lossCount: 0, loss: 0, net: 0, netKnown: false });
    const bucket = byReason.get(reason);
    bucket.count += 1;
    if (trade.pnlQuote != null) {
      bucket.net += trade.pnlQuote;
      bucket.netKnown = true;
      if (trade.pnlQuote < 0) {
        bucket.loss += Math.abs(trade.pnlQuote);
        bucket.lossCount += 1;
      }
    }

    const symbol = trade.symbol || "Par não informado";
    if (!bySymbol.has(symbol)) bySymbol.set(symbol, { count: 0, wins: 0, losses: 0, net: 0, netKnown: false });
    const pair = bySymbol.get(symbol);
    pair.count += 1;
    if (trade.pnlQuote != null) {
      pair.net += trade.pnlQuote;
      pair.netKnown = true;
      if (trade.pnlQuote > 0) pair.wins += 1;
      else if (trade.pnlQuote < 0) pair.losses += 1;
    }

    const hour = trade.occurredAt ? brasiliaHour(trade.occurredAt) : null;
    if (hour != null) {
      hours[hour].count += 1;
      if (trade.pnlQuote != null) {
        hours[hour].net += trade.pnlQuote;
        hours[hour].netKnown = true;
      }
    }
  }

  let weight = null;
  const ranked = [...byReason.entries()].filter(([key]) => key !== "other" && byReason.get(key).loss > 0);
  ranked.sort((left, right) => {
    if (right[1].loss !== left[1].loss) return right[1].loss - left[1].loss;
    if (right[1].count !== left[1].count) return right[1].count - left[1].count;
    return REASON_ORDER.indexOf(left[0]) - REASON_ORDER.indexOf(right[0]);
  });
  if (ranked.length) {
    const [key, bucket] = ranked[0];
    const name = REASON_WEIGHT[key] || "esse motivo";
    weight = `O maior peso no prejuízo foi ${name}: ${countPhrase(bucket.lossCount, "fechamento", "fechamentos")}, somando ${formatQuoteMagnitude(-bucket.loss)}.`;
  } else if (losses === 0 && wins > 0) {
    const common = [...byReason.entries()].sort((left, right) => right[1].count - left[1].count)[0];
    const name = REASON_WEIGHT[common[0]] || "um motivo sem nome";
    weight = `Nenhuma deu prejuízo. O motivo de saída mais comum foi ${name}.`;
  }

  const pairs = [...bySymbol.entries()]
    .sort((left, right) => right[1].count - left[1].count || left[0].localeCompare(right[0], "pt-BR"))
    .map(([symbol, bucket]) => {
      const name = assetFromSymbol(symbol) || symbol;
      const score = [];
      if (bucket.wins) score.push(bucket.wins === 1 ? "1 com lucro" : `${formatCount(bucket.wins)} com lucro`);
      if (bucket.losses) score.push(bucket.losses === 1 ? "1 com prejuízo" : `${formatCount(bucket.losses)} com prejuízo`);
      const net = bucket.netKnown ? `, líquido ${formatQuoteMagnitude(bucket.net)}` : "";
      const middle = score.length ? `, ${score.join(" e ")}` : "";
      return `${name}: ${countPhrase(bucket.count, "operação", "operações")}${middle}${net}.`;
    });

  const reasons = [...byReason.entries()]
    .sort((left, right) => right[1].count - left[1].count)
    .map(([key, bucket]) => {
      const name = REASON_NAME[key] || "outro motivo";
      const net = bucket.netKnown ? `, líquido ${formatQuoteMagnitude(bucket.net)}` : "";
      return `${name}: ${countPhrase(bucket.count, "fechamento", "fechamentos")}${net}.`;
    });

  return {
    empty: false,
    lead,
    weight,
    pairs,
    reasons,
    hours,
    hourCaption:
      scope === "today"
        ? "Ao longo de hoje, hora a hora (horário de Brasília)."
        : "Hora do dia em que as operações fecharam (horário de Brasília).",
  };
}

export function isInstanceOnline(instance, now = new Date()) {
  if (!instance) return false;
  if (typeof instance.online === "boolean") return instance.online;
  const seen = instance.lastSeen || instance.sentAt;
  if (!(seen instanceof Date) || Number.isNaN(seen.getTime())) return false;
  const age = now.getTime() - seen.getTime();
  return age <= ONLINE_WINDOW_MS && age >= -2 * 60 * 1000;
}

export function describeLastSeen(instance, now = new Date()) {
  const seen = instance?.lastSeen || instance?.sentAt;
  if (!(seen instanceof Date) || Number.isNaN(seen.getTime())) return "o bot não informou a última vez que falou";
  return `${formatAgo(seen, now)} (${formatTime(seen)}, horário de Brasília)`;
}

const COMMIT_PATTERN = /^[0-9a-f]{7,40}$/i;

export function shortCommit(commit) {
  const text = String(commit || "").trim();
  if (!COMMIT_PATTERN.test(text)) return "";
  return text.slice(0, 7);
}

export function commitUrl(commit) {
  const text = String(commit || "").trim();
  if (!COMMIT_PATTERN.test(text)) return "";
  return `https://github.com/lccoronel/bnc-trd/commit/${text}`;
}

const TAG_PATTERN = /^v?\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

// O que o topo mostra da versão do bot. Com tag vX.Y.Z, mostra a tag e deixa o
// commit no texto de passar o mouse. Bot antigo, que só manda o sha, segue com o hash.
export function versionLabel(instance) {
  const version = String(instance?.version || "").trim();
  const commit = String(instance?.commit || "").trim();
  const short = shortCommit(commit) || shortCommit(version);
  const url = commitUrl(commit) || commitUrl(version);
  if (TAG_PATTERN.test(version)) {
    const tag = version.startsWith("v") ? version : `v${version}`;
    return { label: tag, title: short ? `Imagem ${tag} · commit ${short}` : `Imagem ${tag}`, url };
  }
  if (short) return { label: short, title: `Commit ${short}`, url };
  return { label: version || "versão ?", title: "", url: "" };
}
