/**
 * Pedidos do painel para o bot: vender agora uma fatia aberta do Garimpo
 * (garimpo_sell), comprar agora uma fatia nova do Garimpo (garimpo_buy) ou
 * vender a posição aberta da Maré num par (mare_sell), ou comprar e vender no
 * Farol (farol_buy, farol_sell). O painel deixa o pedido na API; o bot pergunta à API a cada 15 s,
 * pega o pedido, compra ou vende no preço daquele momento e responde.
 *
 *   POST /api/v1/commands        (chave do painel; Idempotency-Key = id do pedido)
 *   GET  /api/v1/commands/{id}   (chave do painel)
 *
 * A chave do painel (COMMAND_TOKEN na Vercel) é digitada pelo dono e fica só
 * neste navegador. Nunca vai para o código nem para o link.
 */

export const COMMAND_KEY_STORAGE = "bnc-trd-dash.commandKey";
export const COMMANDS_PATH = "/api/v1/commands";
export const GARIMPO_SELL = "garimpo_sell";
export const GARIMPO_BUY = "garimpo_buy";
export const MARE_SELL = "mare_sell";
/** Comprar e vender no Farol: uma compra por moeda, então o pedido não tem fatia nem valor. */
export const FAROL_BUY = "farol_buy";
export const FAROL_SELL = "farol_sell";
export const ORDER_SIZE = "order_size";
/** Parar tudo e retomar do modo real. */
export const HALT = "halt";
export const RESUME = "resume";
/** Senha de leitura do modo real (READ_TOKEN na Vercel). Fica só neste navegador. */
export const READ_KEY_STORAGE = "bnc-trd-dash.readKey";
/** Para parar ou retomar, o dono digita esta palavra. */
export const HALT_CONFIRM_WORD = "PARAR";
export const RESUME_CONFIRM_WORD = "RETOMAR";
/** Menor valor de compra que a API aceita (o mínimo da Binance nos pares em reais). */
export const MIN_ORDER_QUOTE = 10;
/** Taxa por lado que o bot usa no Garimpo (0,1%). */
export const GARIMPO_FEE_RATE = 0.001;
/** No ao vivo, o dono digita esta palavra para confirmar a venda. */
export const LIVE_CONFIRM_WORD = "VENDER";
/** No ao vivo, o dono digita esta palavra para confirmar a compra. */
export const BUY_CONFIRM_WORD = "COMPRAR";
/** O pedido vence na API em 10 minutos; o painel espera um pouco mais. */
export const WAIT_LIMIT_MS = 11 * 60 * 1000;
export const WAIT_EVERY_MS = 3000;

const FINAL = new Set(["done", "failed", "expired"]);

export class CommandError extends Error {
  constructor(message, status = null) {
    super(message);
    this.name = "CommandError";
    this.status = status;
  }
}

/**
 * Quanto a venda daria a `price`, com a mesma conta do bot: valor bruto menos
 * 0,1% de taxa; o resultado é o líquido menos o que a fatia custou.
 */
export function estimateManualSale(slice, price, feeRate = GARIMPO_FEE_RATE) {
  const qty = Number(slice?.quantity);
  const cost = Number(slice?.cost);
  const px = Number(price);
  if (!Number.isFinite(qty) || qty <= 0 || !Number.isFinite(px) || px <= 0) return null;
  const gross = qty * px;
  const fee = gross * feeRate;
  const value = gross - fee;
  const pnl = Number.isFinite(cost) ? value - cost : null;
  return { price: px, gross, fee, value, pnl, pnlPct: pnl != null && cost ? (pnl / cost) * 100 : null };
}

/**
 * Quanto a venda da posição da Maré daria a `price`, com a mesma conta do bot:
 * valor bruto da venda e resultado com a taxa estimada de ida e volta (0,1% na
 * compra e 0,1% na venda).
 */
export function estimateMareSale(pos, price, feeRate = GARIMPO_FEE_RATE) {
  const qty = Number(pos?.quantity);
  const entry = Number(pos?.entryPrice);
  const px = Number(price);
  if (!Number.isFinite(qty) || qty <= 0 || !Number.isFinite(px) || px <= 0) return null;
  const value = qty * px;
  const hasEntry = Number.isFinite(entry) && entry > 0;
  const fee = feeRate * qty * (px + (hasEntry ? entry : 0));
  const pnl = hasEntry ? (px - entry) * qty - fee : null;
  const cost = hasEntry ? entry * qty : null;
  return { price: px, value, fee, pnl, pnlPct: pnl != null && cost ? (pnl / cost) * 100 : null };
}

/** Folga do Garimpo: 10% abaixo da fatia mais barata e da venda manual. */
export const GAP = 0.1;

/**
 * Onde a próxima compra entra depois da venda a `salePrice`, com a mesma conta
 * do bot: abaixo da queda de 40% da máxima, 10% abaixo da fatia mais barata
 * que fica e 10% abaixo do preço da venda manual (vale a menor venda manual
 * desde a última compra).
 */
export function rebuyAfterSale(pocket, sliceId, salePrice = pocket?.price) {
  if (!pocket || pocket.high == null) return null;
  const rest = (pocket.slices || []).filter((s) => s.id !== sliceId);
  const drop = (pocket.triggerDropPct ?? 40) / 100;
  let below = pocket.high * (1 - drop);
  if (rest.length) {
    const cheapest = Math.min(...rest.map((s) => s.price).filter((p) => p != null));
    if (Number.isFinite(cheapest)) below = Math.min(below, cheapest * (1 - GAP));
  }
  const refs = [salePrice, pocket.manualSellPrice].filter((p) => p != null && Number.isFinite(Number(p)) && Number(p) > 0).map(Number);
  const reference = refs.length ? Math.min(...refs) : null;
  if (reference != null) below = Math.min(below, reference * (1 - GAP));
  const price = pocket.price;
  return { below, reference, wouldBuy: price != null && price <= below };
}

/**
 * Quanto a compra manual de uma fatia de `value` daria a `price`, com a mesma
 * conta do bot: 0,1% de taxa sai do valor, o resto vira moeda, e a fatia vende
 * no alvo de +`targetPct`%.
 */
export function estimateManualBuy(value, price, { feeRate = GARIMPO_FEE_RATE, targetPct = 100 } = {}) {
  const v = Number(value);
  const px = Number(price);
  if (!Number.isFinite(v) || v <= 0 || !Number.isFinite(px) || px <= 0) return null;
  const fee = v * feeRate;
  return { price: px, value: v, fee, quantity: (v - fee) / px, target: px * (1 + targetPct / 100) };
}

/**
 * O que o dono precisa saber antes de comprar na mão: se pode (fatias cheias,
 * caixa sem dinheiro) e os avisos (preço acima de uma fatia aberta, freio de
 * notícias, trava da venda manual que a compra libera).
 */
export function manualBuyCheck(pocket, { price = pocket?.price, value = pocket?.sliceQuote, cash = null, travas = null } = {}) {
  const warnings = [];
  if (!pocket) return { ok: false, reason: "Não achei o bolso deste par.", warnings };
  const open = (pocket.slices || []).length;
  const max = pocket.maxSlices ?? 3;
  if (open >= max) return { ok: false, reason: `Já tem ${open} de ${max} fatias abertas: o Garimpo não compra mais neste par.`, warnings };
  const px = Number(price);
  if (!Number.isFinite(px) || px <= 0) return { ok: false, reason: "Ainda não tenho o preço de agora deste par.", warnings };
  const v = Number(value);
  if (cash != null && Number.isFinite(v) && v > 0 && Number(cash) + 1e-9 < v) {
    return { ok: false, reason: "O caixa comum não tem dinheiro para esta fatia.", warnings };
  }
  const blocked = realBuyBlock(travas, v);
  if (blocked) return { ok: false, reason: blocked, warnings };
  const prices = (pocket.slices || []).map((s) => Number(s.price)).filter((p) => Number.isFinite(p) && p > 0);
  if (prices.length) {
    const cheapest = Math.min(...prices);
    if (px > cheapest) warnings.push({ kind: "above", price: cheapest, pct: ((px - cheapest) / cheapest) * 100 });
  }
  if (pocket.brakeWouldBlock) warnings.push({ kind: "brake" });
  const sold = Number(pocket.manualSellPrice);
  if (Number.isFinite(sold) && sold > 0) warnings.push({ kind: "lock", price: sold, pct: ((px - sold) / sold) * 100 });
  return { ok: true, reason: "", warnings };
}

/**
 * No real, as travas que o bot mostrou no último sinal e que segurariam a
 * compra: parar tudo, perda do dia, teto por ordem e teto de compras do dia.
 * O bot confere de novo na hora; isto só evita mandar um pedido que já se sabe
 * que vai voltar. Vazio quando nada segura (ou sem travas, no simulado).
 */
export function realBuyBlock(travas, value, what = "A fatia") {
  if (!travas) return "";
  if (travas.paused) return "As compras reais estão paradas (Parar tudo). Use Retomar antes de comprar.";
  if (travas.lossLocked) return "A perda do dia chegou ao limite: as compras reais voltam amanhã.";
  const v = Number(value);
  if (!Number.isFinite(v) || v <= 0) return "";
  if (travas.maxOrder != null && v > travas.maxOrder + 0.005) {
    return `${what} de ${brl(v)} passa do teto por ordem de ${brl(travas.maxOrder)}.`;
  }
  if (travas.maxDailyBuy != null && (travas.bought ?? 0) + v > travas.maxDailyBuy + 0.005) {
    return `Esta compra passaria do teto de compras de hoje: já comprou ${brl(travas.bought ?? 0)} de ${brl(travas.maxDailyBuy)}.`;
  }
  return "";
}

/** Palavra que o dono digita no ao vivo para confirmar o pedido. */
export function confirmWordFor(kind) {
  return kind === GARIMPO_BUY || kind === FAROL_BUY ? BUY_CONFIRM_WORD : LIVE_CONFIRM_WORD;
}

function brl(v) {
  return `R$ ${Number(v).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function sellRequestBody({ kind = GARIMPO_SELL, mode, symbol, sliceId }) {
  if (kind === MARE_SELL) return { kind: MARE_SELL, mode, symbol, confirm: true };
  if (kind === GARIMPO_BUY) return { kind: GARIMPO_BUY, mode, symbol, confirm: true };
  if (kind === FAROL_BUY || kind === FAROL_SELL) return { kind, mode, symbol, confirm: true };
  return { kind: GARIMPO_SELL, mode, symbol, slice_id: sliceId, confirm: true };
}

/** Pedido que troca o valor de cada compra nova (mare ou garimpo) ou da reserva de BNB (bnb_min ou bnb_buy). */
export function orderSizeRequestBody({ mode, module, value }) {
  return { kind: ORDER_SIZE, mode, module, value_quote: Math.round(Number(value) * 100) / 100, confirm: true };
}

/**
 * Confere o valor digitado. Devolve o número ou uma mensagem de erro.
 * `max` é o valor do caixa comum. Na reserva de BNB, `range` traz os limites
 * dela e o outro valor, que tem de ficar acima ou abaixo deste.
 */
export function checkOrderSize(raw, max, range = null) {
  const t = String(raw ?? "").trim().replace(/^R\$\s*/i, "");
  // "1.250,50" (jeito brasileiro) ou "1250.5" (campo numérico do navegador).
  const value = Number(t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t);
  if (!t || !Number.isFinite(value)) return { error: "Digite um valor em reais." };
  if (range) {
    if (value < range.min) return { error: `O mínimo é ${brl(range.min)}.` };
    if (value > range.max) return { error: `O máximo é ${brl(range.max)}.` };
    if (range.below != null && value >= range.below) return { error: `Precisa ser menor que o valor de cada reposição (${brl(range.below)}).` };
    if (range.above != null && value <= range.above) return { error: `Precisa ser maior que o valor que dispara a reposição (${brl(range.above)}).` };
  }
  if (!range && value < MIN_ORDER_QUOTE) return { error: `O mínimo é R$ ${MIN_ORDER_QUOTE},00.` };
  if (max != null && value > max) return { error: "O valor passa do caixa comum." };
  return { value: Math.round(value * 100) / 100 };
}

/** Id do pedido: vai no Idempotency-Key, então reenviar não cria outro. */
export function newCommandId(cryptoImpl = globalThis.crypto) {
  if (cryptoImpl?.randomUUID) return `cmd-${cryptoImpl.randomUUID()}`;
  const bytes = new Uint8Array(16);
  cryptoImpl.getRandomValues(bytes);
  return `cmd-${[...bytes].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}

function commandsUrl(baseUrl, id = "") {
  const base = String(baseUrl || "").replace(/\/+$/, "");
  return `${base}${COMMANDS_PATH}${id ? `/${encodeURIComponent(id)}` : ""}`;
}

export function normalizeCommand(raw) {
  const c = raw?.command && typeof raw.command === "object" ? raw.command : raw;
  if (!c || typeof c !== "object") return null;
  const r = c.result && typeof c.result === "object" ? c.result : null;
  const n = (v) => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
  return {
    id: String(c.id ?? ""),
    kind: String(c.kind ?? ""),
    symbol: String(c.symbol ?? ""),
    sliceId: String(c.slice_id ?? ""),
    module: String(c.module ?? ""),
    valueQuote: n(c.value_quote),
    mode: String(c.mode ?? ""),
    status: String(c.status ?? ""),
    expiresAt: c.expires_at ? new Date(c.expires_at) : null,
    result: r && {
      status: String(r.status ?? ""),
      detail: String(r.detail ?? ""),
      price: n(r.price),
      quantity: n(r.quantity),
      value: n(r.value_quote),
      fee: n(r.fee_quote),
      pnl: n(r.pnl_quote),
      signalId: String(r.signal_id ?? ""),
    },
  };
}

function httpMessage(status, body) {
  if (status === 401) return "A chave do painel não confere. Confira a chave e tente de novo.";
  if (status === 409) return /^Já existe/.test(body?.error || "") ? body.error : "Já existe um pedido esperando o bot para isto.";
  if (status === 503) return "A API ainda não aceita pedidos do painel (falta a chave COMMAND_TOKEN na Vercel).";
  if (status === 404) return "A API publicada ainda não tem os pedidos do painel.";
  const fromApi = body && typeof body.error === "string" ? body.error : "";
  return fromApi || `A API respondeu ${status}.`;
}

async function call(fetchImpl, url, init) {
  let resp;
  try {
    resp = await fetchImpl(url, init);
  } catch (error) {
    if (error?.name === "AbortError") throw error;
    throw new CommandError("Não consegui falar com a API. Confira a internet e tente de novo.");
  }
  let body = null;
  try {
    body = await resp.json();
  } catch {
    body = null;
  }
  return { resp, body };
}

/**
 * Deixa o pedido na API. Devolve o pedido como a API guardou. Repetir com o
 * mesmo `id` devolve o mesmo pedido, sem criar outro.
 */
export async function postSellCommand(baseUrl, key, { id, kind, mode, symbol, sliceId }, { fetchImpl = fetch, signal } = {}) {
  const token = String(key || "").trim();
  if (!token) throw new CommandError("Falta a chave do painel.");
  const { resp, body } = await call(fetchImpl, commandsUrl(baseUrl), {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", "Idempotency-Key": id },
    body: JSON.stringify(sellRequestBody({ kind, mode, symbol, sliceId })),
    signal,
  });
  if (!resp.ok) throw new CommandError(httpMessage(resp.status, body), resp.status);
  const command = normalizeCommand(body);
  if (!command?.id) throw new CommandError("A API respondeu sem o pedido.");
  return command;
}

/** Deixa na API a troca do valor de compra. Mesmo `id`, mesmo pedido. */
export async function postOrderSizeCommand(baseUrl, key, { id, mode, module, value }, { fetchImpl = fetch, signal } = {}) {
  const token = String(key || "").trim();
  if (!token) throw new CommandError("Falta a chave do painel.");
  const { resp, body } = await call(fetchImpl, commandsUrl(baseUrl), {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", "Idempotency-Key": id },
    body: JSON.stringify(orderSizeRequestBody({ mode, module, value })),
    signal,
  });
  if (!resp.ok) throw new CommandError(httpMessage(resp.status, body), resp.status);
  const command = normalizeCommand(body);
  if (!command?.id) throw new CommandError("A API respondeu sem o pedido.");
  return command;
}

/** Deixa na API o parar tudo ou o retomar do modo real. Mesmo `id`, mesmo pedido. */
export async function postHaltCommand(baseUrl, key, { id, kind }, { fetchImpl = fetch, signal } = {}) {
  const token = String(key || "").trim();
  if (!token) throw new CommandError("Falta a chave do painel.");
  if (kind !== HALT && kind !== RESUME) throw new CommandError("Pedido desconhecido.");
  const { resp, body } = await call(fetchImpl, commandsUrl(baseUrl), {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", "Idempotency-Key": id },
    body: JSON.stringify({ kind, mode: "live", confirm: true }),
    signal,
  });
  if (!resp.ok) throw new CommandError(httpMessage(resp.status, body), resp.status);
  const command = normalizeCommand(body);
  if (!command?.id) throw new CommandError("A API respondeu sem o pedido.");
  return command;
}

export function readReadKey(storage = globalThis.localStorage) {
  try {
    return (storage?.getItem(READ_KEY_STORAGE) || "").trim();
  } catch {
    return "";
  }
}

export function writeReadKey(value, storage = globalThis.localStorage) {
  try {
    if (value) storage?.setItem(READ_KEY_STORAGE, value);
    else storage?.removeItem(READ_KEY_STORAGE);
    return true;
  } catch {
    return false;
  }
}

export async function fetchCommand(baseUrl, key, id, { fetchImpl = fetch, signal } = {}) {
  const { resp, body } = await call(fetchImpl, commandsUrl(baseUrl, id), {
    headers: { Authorization: `Bearer ${String(key || "").trim()}` },
    signal,
  });
  if (!resp.ok) throw new CommandError(httpMessage(resp.status, body), resp.status);
  return normalizeCommand(body);
}

export function isFinal(command) {
  return FINAL.has(command?.status);
}

/**
 * Espera o bot responder. `onUpdate` recebe cada leitura. Para quando o pedido
 * termina, vence ou o tempo acaba; falha de rede no meio não para a espera.
 */
export async function waitForCommand(baseUrl, key, id, { fetchImpl = fetch, signal, onUpdate = () => {}, every = WAIT_EVERY_MS, limit = WAIT_LIMIT_MS, sleep = defaultSleep, now = () => Date.now() } = {}) {
  const start = now();
  let last = null;
  while (now() - start <= limit) {
    try {
      last = await fetchCommand(baseUrl, key, id, { fetchImpl, signal });
      onUpdate(last);
      if (isFinal(last)) return last;
    } catch (error) {
      if (error?.name === "AbortError") throw error;
      if (error?.status === 401 || error?.status === 404) throw error;
    }
    await sleep(every, signal);
  }
  return last;
}

function defaultSleep(ms, signal) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(t);
      reject(new DOMException("Aborted", "AbortError"));
    }, { once: true });
  });
}

function isBuy(command) {
  return command.kind === GARIMPO_BUY || command.kind === FAROL_BUY;
}

/** Frase para o dono sobre onde o pedido está. */
export function commandStatusText(command) {
  if (command?.kind === HALT || command?.kind === RESUME) {
    const halt = command.kind === HALT;
    switch (command.status) {
      case "pending":
        return "Pedido na API. O bot pergunta a cada 15 segundos.";
      case "running":
        return halt ? "O bot pegou o pedido e está parando as compras." : "O bot pegou o pedido e está retomando as compras.";
      case "done":
        return command.result?.detail ? `Pronto: ${command.result.detail}.` : halt ? "Compras reais paradas." : "Compras reais retomadas.";
      case "failed":
        return command.result?.detail ? `O bot não fez: ${command.result.detail}.` : "O bot não fez o pedido.";
      case "expired":
        return "O bot real não pegou o pedido em 10 minutos. Confira se ele está no ar; no Telegram do modo real, /parar também para tudo.";
      default:
        return "Esperando a resposta do bot.";
    }
  }
  switch (command?.status) {
    case "pending":
      return "Pedido na API. O bot pergunta a cada 15 segundos.";
    case "running":
      if (isBuy(command)) return "O bot pegou o pedido e está comprando.";
      return command.kind === ORDER_SIZE ? "O bot pegou o pedido e está trocando o valor." : "O bot pegou o pedido e está vendendo.";
    case "done":
      if (command.kind === FAROL_BUY) return "Compra feita.";
      if (command.kind === FAROL_SELL) return "Compra do Farol vendida.";
      if (command.kind === GARIMPO_BUY) return "Fatia comprada.";
      return command.kind === ORDER_SIZE ? "Valor trocado." : command.kind === MARE_SELL ? "Posição vendida." : "Fatia vendida.";
    case "failed":
      if (command.kind === ORDER_SIZE) return command.result?.detail ? `O bot não trocou o valor: ${command.result.detail}.` : "O bot não trocou o valor.";
      if (isBuy(command)) return command.result?.detail ? `O bot não comprou: ${command.result.detail}.` : "O bot não comprou.";
      return command.result?.detail ? `O bot não vendeu: ${command.result.detail}.` : "O bot não vendeu.";
    case "expired":
      if (isBuy(command)) return "O bot não pegou o pedido em 10 minutos, então nada foi comprado. Confira se o bot está no ar.";
      return command.kind === ORDER_SIZE
        ? "O bot não pegou o pedido em 10 minutos, então o valor não mudou. Confira se o bot está no ar."
        : "O bot não pegou o pedido em 10 minutos, então nada foi vendido. Confira se o bot está no ar.";
    default:
      return "Esperando a resposta do bot.";
  }
}

export function needsConfirmWord(mode) {
  return mode === "live";
}

export function readCommandKey(storage = globalThis.localStorage) {
  try {
    return (storage?.getItem(COMMAND_KEY_STORAGE) || "").trim();
  } catch {
    return "";
  }
}

export function writeCommandKey(value, storage = globalThis.localStorage) {
  try {
    if (value) storage?.setItem(COMMAND_KEY_STORAGE, value);
    else storage?.removeItem(COMMAND_KEY_STORAGE);
    return true;
  } catch {
    return false;
  }
}
