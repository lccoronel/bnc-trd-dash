/**
 * Tela do painel em tempo real. Toda conta fica em live.js e chart-math.js;
 * aqui só se busca, guarda o estado e monta o HTML.
 */
import { normalizeBaseUrl } from "./api.js";
import { INTERVALS, ZONE_TEXT, bandPosition, band, fetchKlines, markersFor, planFor, sma } from "./chart-math.js";
import { GLOSSARY, brasiliaDayKey, versionLabel } from "./explain.js";
import {
  formatAgo,
  formatCloseReason,
  formatCount,
  formatDuration,
  formatMarket,
  formatMode,
  formatMoney,
  formatQuotePrice,
  formatRole,
  formatSignedPercent,
  formatStatus,
  formatWinRate,
} from "./format.js";
import {
  GARIMPO_KIND,
  REGIME_TEXT,
  STALE_TEXT,
  assetOf,
  brakeState,
  fetchOverview,
  fetchTimeline,
  garimpoPockets,
  topSummary,
  withoutCdi,
  garimpoTrades,
  mergeTimeline,
  newestTime,
  normalizeOverview,
  normalizeTimelineItem,
  quoteOf,
  signalsFor,
  unrealized,
} from "./live.js";
import { sampleCandles, sampleLive } from "./sample-live.js";
import {
  LIVE_CONFIRM_WORD,
  commandStatusText,
  estimateManualSale,
  needsConfirmWord,
  newCommandId,
  postSellCommand,
  readCommandKey,
  rebuyAfterSale,
  waitForCommand,
  writeCommandKey,
} from "./commands.js";

const STORAGE_KEY = "bnc-trd-dash.apiBaseUrl";
const REFRESH_MS = 15_000;
const PRICE_EVERY = 4; // velas diárias de todos os pares a cada 4 atualizações (~1 min)
const DAILY_LIMIT = 400;

const $ = (sel) => document.querySelector(sel);
const els = {
  status: $("#status-bot"),
  modo: $("#modo"),
  atualizar: $("#botao-atualizar"),
  contagem: $("#contagem"),
  config: $("#botao-config"),
  avisos: $("#avisos"),
  kpis: $("#kpis"),
  pares: $("#pares"),
  garimpoResumo: $("#garimpo-resumo"),
  mareResumo: $("#mare-resumo"),
  garimpoBolsos: $("#garimpo-bolsos"),
  garimpoTransacoes: $("#garimpo-transacoes"),
  mareTransacoes: $("#mare-transacoes"),
  paresGrafico: $("#pares-grafico"),
  intervalos: $("#intervalos"),
  grafico: $("#grafico-preco"),
  graficoVazio: $("#grafico-vazio"),
  legenda: $("#legenda-preco"),
  curva: $("#grafico-curva"),
  dias: $("#grafico-dias"),
  motivos: $("#motivos"),
  porPar: $("#por-par"),
  filtroLinha: $("#filtro-linha"),
  linha: $("#linha"),
  maisLinha: $("#mais-linha"),
  tabela: $("#tabela-trades"),
  filtroParTabela: $("#filtro-par-tabela"),
  notaTabela: $("#nota-tabela"),
  glossario: $("#lista-glossario"),
  conexao: $("#conexao"),
  formApi: $("#form-api"),
  apiUrl: $("#api-url"),
  erroUrl: $("#erro-url"),
  fonte: $("#fonte-atual"),
  esquecer: $("#botao-esquecer"),
  exemplo: $("#botao-exemplo"),
  venda: $("#venda-manual"),
  vendaTitulo: $("#venda-titulo"),
  vendaResumo: $("#venda-resumo"),
  vendaRegra: $("#venda-regra"),
  vendaChaveCampo: $("#venda-chave-campo"),
  vendaChave: $("#venda-chave"),
  vendaLembrar: $("#venda-lembrar"),
  vendaPalavraCampo: $("#venda-palavra-campo"),
  vendaPalavra: $("#venda-palavra"),
  vendaEstado: $("#venda-estado"),
  vendaErro: $("#venda-erro"),
  vendaConfirmar: $("#venda-confirmar"),
  vendaFechar: $("#venda-fechar"),
  vendaEsquecerChave: $("#venda-esquecer-chave"),
};

const state = {
  apiBaseUrl: "",
  urlOrigin: "none",
  example: false,
  mode: "",
  overview: null,
  timeline: [],
  garimpoTimeline: [], // sinais do Garimpo: a API só manda quando pedido com kinds=garimpo
  cursor: { before: null, beforeId: "", done: true },
  freshIds: new Set(),
  error: null,
  legacy: false,
  busy: false,
  polls: 0,
  nextAt: 0,
  lastOk: null,
  selected: "",
  interval: "1d",
  tlFilter: "",
  tableSort: { key: "time", dir: "desc" },
  tableSymbol: "",
  daily: new Map(), // "SYMBOL|market" → { candles, source }
  chartCandles: null,
  chartSource: "",
  chartError: "",
  controller: null,
  pockets: [], // bolsos do Garimpo como estão na tela, para o botão de venda
  sale: null, // venda manual aberta no diálogo: { id, symbol, sliceId, mode, sent, done, controller }
};

const charts = { lib: null, price: null, equity: null, days: null };

function boot() {
  const initial = resolveInitialUrl();
  state.apiBaseUrl = initial.url;
  state.urlOrigin = initial.origin;
  els.apiUrl.value = initial.url;
  state.example = new URLSearchParams(location.search).get("exemplo") === "1" || !initial.url;

  els.formApi.addEventListener("submit", onSaveUrl);
  els.esquecer.addEventListener("click", forgetUrl);
  els.exemplo.addEventListener("click", () => setExample(!state.example));
  els.atualizar.addEventListener("click", () => poll(true));
  els.config.addEventListener("click", () => {
    els.conexao.open = true;
    els.conexao.scrollIntoView({ behavior: "smooth", block: "start" });
  });
  els.modo.addEventListener("change", () => {
    state.mode = els.modo.value;
    resetData();
    poll(true);
  });
  els.filtroLinha.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-kind]");
    if (!button) return;
    state.tlFilter = button.dataset.kind;
    for (const b of els.filtroLinha.querySelectorAll("button")) b.setAttribute("aria-pressed", String(b === button));
    renderTimeline();
  });
  els.maisLinha.addEventListener("click", loadOlder);
  els.garimpoBolsos.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-sell-slice]");
    if (button) openSale(button.dataset.sellSymbol, button.dataset.sellSlice);
  });
  els.vendaConfirmar.addEventListener("click", confirmSale);
  els.vendaFechar.addEventListener("click", () => els.venda.close());
  els.vendaEsquecerChave.addEventListener("click", () => {
    writeCommandKey("");
    els.vendaChave.value = "";
    renderSaleKey();
  });
  els.venda.addEventListener("close", closeSale);
  els.tabela.querySelector("thead").addEventListener("click", (event) => {
    const button = event.target.closest("button[data-sort]");
    if (!button) return;
    const key = button.dataset.sort;
    state.tableSort = { key, dir: state.tableSort.key === key && state.tableSort.dir === "desc" ? "asc" : "desc" };
    renderTable();
  });
  els.filtroParTabela.addEventListener("change", () => {
    state.tableSymbol = els.filtroParTabela.value;
    renderTable();
  });
  els.pares.addEventListener("click", (event) => {
    const card = event.target.closest("[data-symbol]");
    if (!card || event.target.closest("a")) return;
    selectPair(card.dataset.symbol);
    document.querySelector("#secao-grafico").scrollIntoView({ behavior: "smooth", block: "start" });
  });
  els.pares.addEventListener("keydown", (event) => {
    const card = event.target.closest("[data-symbol]");
    if (!card || (event.key !== "Enter" && event.key !== " ")) return;
    event.preventDefault();
    selectPair(card.dataset.symbol);
  });
  els.paresGrafico.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-symbol]");
    if (button) selectPair(button.dataset.symbol);
  });
  els.intervalos.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-interval]");
    if (!button) return;
    state.interval = button.dataset.interval;
    renderIntervals();
    loadChart();
  });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && Date.now() >= state.nextAt) poll(false);
  });

  renderGlossary();
  renderSource();
  renderIntervals();
  setInterval(tick, 1000);
  poll(true);
}

/* ---------- endereço da API ---------- */

function resolveInitialUrl() {
  const fromQuery = new URLSearchParams(location.search).get("api");
  if (fromQuery && fromQuery.trim()) return { url: fromQuery.trim(), origin: "query" };
  const stored = readStorage();
  if (stored) return { url: stored, origin: "browser" };
  const configured = String(window.DASHBOARD_CONFIG?.apiBaseUrl ?? "").trim();
  if (configured) return { url: configured, origin: "file" };
  return { url: "", origin: "none" };
}

function readStorage() {
  try {
    return (localStorage.getItem(STORAGE_KEY) || "").trim();
  } catch {
    return "";
  }
}

function writeStorage(value) {
  try {
    if (value) localStorage.setItem(STORAGE_KEY, value);
    else localStorage.removeItem(STORAGE_KEY);
    return true;
  } catch {
    return false;
  }
}

function onSaveUrl(event) {
  event.preventDefault();
  const raw = els.apiUrl.value.trim();
  els.erroUrl.hidden = true;
  if (!normalizeBaseUrl(raw)) {
    els.erroUrl.textContent = "Informe a URL base da API, começando com https://.";
    els.erroUrl.hidden = false;
    return;
  }
  state.apiBaseUrl = raw;
  state.urlOrigin = "browser";
  if (!writeStorage(raw)) {
    els.erroUrl.textContent = "Não deu para guardar no navegador. O endereço vale só até recarregar a página.";
    els.erroUrl.hidden = false;
  }
  setExample(false);
}

function forgetUrl() {
  writeStorage("");
  const configured = String(window.DASHBOARD_CONFIG?.apiBaseUrl ?? "").trim();
  state.apiBaseUrl = configured;
  state.urlOrigin = configured ? "file" : "none";
  els.apiUrl.value = configured;
  setExample(!configured);
}

function setExample(on) {
  state.example = on;
  resetData();
  renderSource();
  poll(true);
}

function resetData() {
  state.controller?.abort();
  state.overview = null;
  state.timeline = [];
  state.garimpoTimeline = [];
  state.cursor = { before: null, beforeId: "", done: true };
  state.freshIds.clear();
  state.error = null;
  state.polls = 0;
  state.daily.clear();
  state.chartCandles = null;
}

function renderSource() {
  const where = {
    query: "Endereço vindo do link (?api=).",
    browser: "Endereço salvo neste navegador.",
    file: "Endereço padrão do painel (js/config.js).",
    none: "Nenhum endereço configurado.",
  }[state.urlOrigin];
  els.fonte.textContent = state.apiBaseUrl ? `${where} ${state.apiBaseUrl}` : where;
  els.exemplo.setAttribute("aria-pressed", String(state.example));
  els.exemplo.textContent = state.example ? "Sair dos dados de exemplo" : "Ver dados de exemplo";
}

/* ---------- ciclo de atualização ---------- */

function tick() {
  if (document.hidden) return;
  const left = Math.max(0, Math.ceil((state.nextAt - Date.now()) / 1000));
  els.contagem.textContent = state.busy ? "…" : `${left}s`;
  if (!state.busy && state.nextAt && Date.now() >= state.nextAt) poll(false);
  // As idades ("há 40 s") andam sozinhas, sem buscar de novo.
  if (state.overview && Date.now() % 5000 < 1000) renderStatus();
}

async function poll(force) {
  if (state.busy && !force) return;
  state.controller?.abort();
  const controller = new AbortController();
  state.controller = controller;
  state.busy = true;
  els.atualizar.dataset.busy = "true";
  try {
    if (state.example) loadExample();
    else await loadLive(controller.signal);
    state.error = null;
    state.lastOk = new Date();
    const pricesDue = state.polls % PRICE_EVERY === 0;
    state.polls += 1;
    renderAll();
    if (pricesDue) await loadDaily(controller.signal);
    await loadChart({ quiet: true });
  } catch (error) {
    if (error?.name === "AbortError") return;
    state.error = error;
    renderNotices();
    if (!state.overview) renderEmpty();
  } finally {
    if (state.controller === controller) {
      state.busy = false;
      els.atualizar.dataset.busy = "false";
      state.nextAt = Date.now() + REFRESH_MS;
    }
  }
}

function loadExample() {
  if (state.overview?.example) return;
  const sample = sampleLive(new Date());
  state.overview = { ...normalizeOverview(sample.overview), example: true };
  const items = sample.timeline.items.map(normalizeTimelineItem).filter(Boolean);
  state.timeline = items.filter((i) => i.kind !== GARIMPO_KIND);
  state.garimpoTimeline = items.filter((i) => i.kind === GARIMPO_KIND);
  state.cursor = { before: null, beforeId: "", done: true };
  state.legacy = false;
}

async function loadLive(signal) {
  if (!state.apiBaseUrl) throw new Error("Configure o endereço da API em Conexão com a API.");
  const first = !state.overview;
  const result = await fetchOverview(state.apiBaseUrl, { mode: state.mode, signal });
  const previousIds = new Set(state.timeline.map((i) => i.id));
  state.overview = result.overview;
  state.legacy = result.overview.source === "legacy";
  if (state.legacy) {
    state.timeline = result.timeline;
    state.cursor = { before: null, beforeId: "", done: true };
  } else if (first || !state.timeline.length) {
    const page = await fetchTimeline(state.apiBaseUrl, { mode: state.overview.mode, limit: 1000, signal });
    state.timeline = page.items;
    state.cursor = { before: page.nextBefore, beforeId: page.nextBeforeId, done: !page.nextBefore };
  } else {
    const after = newestTime(state.timeline);
    const page = await fetchTimeline(state.apiBaseUrl, { mode: state.overview.mode, after, limit: 200, signal });
    state.timeline = mergeTimeline(state.timeline, page.items, 5000);
  }
  state.freshIds = first ? new Set() : new Set(state.timeline.filter((i) => !previousIds.has(i.id)).map((i) => i.id));
  if (!state.legacy) await loadGarimpo(signal);
}

/**
 * Histórico do Garimpo, à parte da linha do tempo principal. Se a API ainda
 * não conhece o kind garimpo, o painel segue sem o histórico.
 */
async function loadGarimpo(signal) {
  const hasPockets = state.overview.signals.some((s) => s.kind === GARIMPO_KIND);
  if (!hasPockets && !state.garimpoTimeline.length) return;
  try {
    const after = newestTime(state.garimpoTimeline);
    const page = await fetchTimeline(state.apiBaseUrl, { mode: state.overview.mode, kinds: [GARIMPO_KIND], after, limit: after ? 200 : 1000, signal });
    state.garimpoTimeline = mergeTimeline(state.garimpoTimeline, page.items, 5000);
  } catch (error) {
    if (error?.name === "AbortError") throw error;
  }
}

async function loadOlder() {
  if (state.cursor.done || state.example || state.legacy) return;
  els.maisLinha.disabled = true;
  try {
    const page = await fetchTimeline(state.apiBaseUrl, {
      mode: state.overview?.mode,
      before: state.cursor.before,
      beforeId: state.cursor.beforeId,
      limit: 500,
    });
    state.timeline = mergeTimeline(state.timeline, page.items, 20000);
    state.cursor = { before: page.nextBefore, beforeId: page.nextBeforeId, done: !page.nextBefore };
    renderTimeline();
    renderTable();
  } catch (error) {
    state.error = error;
    renderNotices();
  } finally {
    els.maisLinha.disabled = false;
  }
}

/* ---------- preços ---------- */

function pairList() {
  const ov = state.overview;
  if (!ov) return [];
  const seen = new Set();
  const out = [];
  for (const p of ov.pairs) {
    if (!p.symbol || seen.has(p.symbol)) continue;
    seen.add(p.symbol);
    const pos = ov.positions.find((x) => x.symbol === p.symbol && !x.stale) || ov.positions.find((x) => x.symbol === p.symbol);
    out.push({ ...p, market: p.market || pos?.market || defaultMarket(), position: pos || null });
  }
  return out;
}

function defaultMarket() {
  const markets = (state.overview?.pairs || []).map((p) => p.market).filter(Boolean);
  return markets[0] || "spot";
}

function isActive(symbol) {
  const symbols = state.overview?.instance?.symbols || [];
  return !symbols.length || symbols.includes(symbol);
}

async function loadDaily(signal) {
  const pairs = pairList().filter((p) => isActive(p.symbol) || p.position);
  await Promise.all(
    pairs.map(async (p) => {
      const key = `${p.symbol}|${p.market}`;
      try {
        const data = state.example
          ? { candles: sampleCandles(p.symbol, "1d"), source: "exemplo" }
          : await fetchKlines(p.symbol, p.market, "1d", { signal, limit: DAILY_LIMIT });
        state.daily.set(key, data);
      } catch (error) {
        if (error?.name === "AbortError") throw error;
      }
    }),
  );
  renderPairs();
  renderKpis();
  renderGarimpo();
}

function dailyFor(pair) {
  return state.daily.get(`${pair.symbol}|${pair.market}`) || null;
}

function lastPrice(pair) {
  const sameChart = state.selected === pair.symbol && state.chartCandles?.length ? state.chartCandles.at(-1).close : null;
  if (sameChart != null) return sameChart;
  return dailyFor(pair)?.candles.at(-1)?.close ?? null;
}

function bandInfo(pair) {
  const daily = dailyFor(pair);
  if (!daily) return null;
  const sig = signalsFor(state.overview.signals, pair.symbol).regime;
  const plan = planFor(pair.symbol, sig);
  const ma = sma(daily.candles, plan.period);
  if (!ma.length) return { plan, missing: true };
  const price = lastPrice(pair);
  const lastClosed = daily.candles.filter((c) => c.closed !== false).at(-1);
  return { plan, ma: ma.at(-1).value, price, close: lastClosed?.close, position: bandPosition(lastClosed?.close, ma.at(-1).value, plan.bandPct), live: bandPosition(price, ma.at(-1).value, plan.bandPct) };
}

/* ---------- desenho ---------- */

function renderAll() {
  renderStatus();
  renderNotices();
  renderKpis();
  renderPairs();
  renderGarimpo();
  renderChartTabs();
  renderPerformance();
  renderTimeline();
  renderTable();
}

function renderEmpty() {
  els.kpis.replaceChildren();
  els.pares.replaceChildren(el("p", { class: "waiting" }, "Sem dados ainda."));
}

function renderStatus() {
  const ov = state.overview;
  if (!ov) return;
  const now = new Date();
  const inst = ov.instance;
  const nodes = [];
  if (!inst) {
    nodes.push(el("span", { class: "pill pill-wait" }, [el("span", { class: "dot" }), "Bot sem sinal de vida"]));
  } else if (ov.online) {
    nodes.push(el("span", { class: "pill pill-on" }, [el("span", { class: "dot" }), "Bot no ar"]));
  } else {
    nodes.push(el("span", { class: "pill pill-off" }, [el("span", { class: "dot" }), `Bot parado · último sinal ${formatAgo(inst.lastSeen, now)}`]));
  }
  nodes.push(chip(formatMode(ov.mode), "chip-accent", "i-cpu"));
  if (inst) {
    const v = versionLabel(inst);
    nodes.push(v.url ? el("span", { class: "chip", title: v.title || null }, [el("a", { href: v.url, target: "_blank", rel: "noopener" }, v.label)]) : chip(v.label, "", "", v.title));
    if (ov.online && inst.startedAt) nodes.push(chip(`rodando ${formatDuration(now - inst.startedAt) || "agora"}`, "", "i-clock"));
    if (ov.online) nodes.push(chip(`último sinal ${formatAgo(inst.lastSeen, now)}`, "", "i-pulse"));
  }
  els.status.replaceChildren(...nodes);
  if (els.modo.value !== state.mode) els.modo.value = state.mode;
}

function renderNotices() {
  const out = [];
  const ov = state.overview;
  if (state.example) {
    out.push(notice("info", "i-info", "Dados de exemplo", "Inventados para mostrar a tela, inclusive estado do mercado, freio de notícias e CDI, que o bot ainda não manda. Não são operações do bot.", state.apiBaseUrl ? ["Ver dados reais", () => setExample(false)] : null));
  }
  if (state.error) {
    const when = state.lastOk ? ` Os números abaixo são de ${formatAgo(state.lastOk)}.` : "";
    out.push(notice("danger", "i-alert", "Não deu para atualizar", `${state.error.message || state.error}${when}`, ["Tentar de novo", () => poll(true)]));
  }
  if (ov && state.legacy) {
    out.push(notice("info", "i-info", "Modo compatível", "A API publicada ainda não tem as rotas novas, então o painel monta tudo com as rotas antigas. Os sinais de mercado, freio e CDI aparecem depois do deploy da API nova."));
  }
  if (ov && ov.instance && !ov.online && !state.example) {
    out.push(notice("warn", "i-alert", "O bot não está mandando sinal de vida", `O último heartbeat chegou ${formatAgo(ov.instance.lastSeen)}. Sem o bot no ar não entram ordens novas${ov.mode === "dry_run" ? ", e no simulado as posições abertas somem quando ele reinicia" : ""}.`));
  }
  const stale = ov?.positions.filter((p) => p.stale) || [];
  if (stale.length) {
    out.push(notice("warn", "i-alert", `${stale.length === 1 ? "Uma posição" : `${stale.length} posições`} talvez não exista mais`, `${stale.map((p) => p.symbol).join(", ")}: ${STALE_TEXT[stale[0].staleReason] || "entrada antiga sem saída registrada."} Elas ficam fora do resultado aberto.`));
  }
  for (const pair of pairList()) {
    const brake = brakeState(signalsFor(ov.signals, pair.symbol).news_brake);
    if (brake.state === "blocking" || brake.state === "would_block") {
      const d = brake.signal.data;
      const what = brake.state === "blocking" ? "bloqueia compras novas" : "bloquearia compras novas (ainda só registra)";
      out.push(notice(brake.state === "blocking" ? "danger" : "warn", "i-brake", `Freio de notícias em ${pair.symbol}: ${what}`, `${d.headline || "Notícia grave"}${d.source ? ` (${d.source})` : ""}${brake.until ? `. Solta ${formatWhen(brake.until)} se não vier outra notícia grave.` : "."}`));
    }
  }
  els.avisos.replaceChildren(...out);
}

function notice(tone, icon, title, text, action) {
  const children = [svg(icon), el("div", {}, [el("strong", {}, title), el("p", {}, text)])];
  if (action) {
    const button = el("button", { type: "button", class: "button button-ghost" }, action[0]);
    button.addEventListener("click", action[1]);
    children.push(button);
  }
  return el("div", { class: `notice notice-${tone}`, role: tone === "danger" ? "alert" : null }, children);
}

function mainQuote() {
  const quotes = new Set(pairList().map((p) => quoteOf(p.symbol)).filter(Boolean));
  return quotes.size === 1 ? [...quotes][0] : "USDT";
}

function renderKpis() {
  const ov = state.overview;
  if (!ov) return;
  const t = ov.totals;
  const open = ov.positions.filter((p) => !p.stale);
  let openPnl = 0;
  let priced = 0;
  for (const pos of open) {
    const pair = pairList().find((p) => p.symbol === pos.symbol);
    const u = pair ? unrealized(pos, lastPrice(pair)) : null;
    if (u) {
      openPnl += u.value;
      priced += 1;
    }
  }
  const pockets = state.legacy ? [] : shownPockets(ov.signals);
  const hasMarePairs = pairList().some((p) => quoteOf(p.symbol));
  const q = hasMarePairs || !pockets.length ? mainQuote() : quoteOf(pockets[0].symbol) || "BRL";
  const sum = topSummary({
    mare: { net: t.net, closed: t.closed, winning: t.winning, daily: ov.daily, todayNet: ov.today.net, todayClosed: ov.today.closed, open: open.length, openPnl, priced, lastEventAt: ov.lastEventAt },
    pockets,
    garimpoTrades: garimpoTrades(state.garimpoTimeline),
    quote: q,
  });

  // O primeiro card é só do mês corrente, no horário de Brasília.
  const mo = sum.month;
  const monthName = monthLabel(mo.key);
  renderModuleKpis(sum, q, monthName);
  const monthTitle = `Trades fechados de ${monthName}, do dia 1 até agora (horário de Brasília). Desde o começo: ${formatMoney(sum.closed.net, q, { signed: true })}.`;

  if (!sum.hasGarimpo) {
    els.kpis.replaceChildren(
      kpi("i-wave", monthName, formatMoney(mo.net, q, { signed: true }), tone(mo.net), mo.closed ? `${formatMoney(mo.gains, q)} ganhos · ${formatMoney(mo.losses, q)} perdas` : `Nenhum trade fechado em ${monthName}`, null, "", monthTitle),
      kpi("i-clock", "Hoje", formatMoney(ov.today.net, q, { signed: true }), tone(ov.today.net), ov.today.closed ? `${formatCount(ov.today.closed)} trades fechados hoje` : "Nenhum trade fechado hoje"),
      kpi("i-check", "Trades fechados", formatCount(t.closed), "", t.closed ? `${formatWinRate(t.winRate) || "—"} de acerto · ${t.winning} ganhos, ${t.losing} perdas` : "Ainda sem trade fechado"),
      kpi("i-entry", "Posições abertas", formatCount(open.length), "", open.length ? (priced ? `Resultado aberto ${formatMoney(openPnl, q, { signed: true })}` : "Buscando preço…") : "Nenhuma posição aberta", null, priced ? tone(openPnl) : ""),
      kpi("i-pulse", "Última atividade", ov.lastEventAt ? formatAgo(ov.lastEventAt) : "—", "", ov.lastEventAt ? formatWhen(ov.lastEventAt) : "Nada gravado ainda"),
    );
    return;
  }

  // Maré e Garimpo juntos. A linha de baixo de cada card diz quanto vem de cada um.
  const money = (v) => formatMoney(v, q, { signed: true });
  const d = sum.today;
  const tr = sum.trades;
  const op = sum.open;
  // Resultado aberto em etiqueta ao lado do número: verde no lucro, vermelho no prejuízo.
  const openChip = !op.count
    ? null
    : op.priced
      ? el("span", { class: `chip chip-win ${op.pnl > 0 ? "chip-up" : op.pnl < 0 ? "chip-down" : ""}`, title: "Quanto ganharia ou perderia vendendo tudo o que está aberto pelo preço de hoje" }, `${op.pnl > 0 ? "ganhando" : op.pnl < 0 ? "perdendo" : "empatado"} ${formatMoney(Math.abs(op.pnl), q)}`)
      : el("span", { class: "chip chip-win", title: "Buscando o preço de hoje" }, "buscando preço");
  els.kpis.replaceChildren(
    kpi("i-wave", monthName, money(mo.net), tone(mo.net), el("span", { class: "kpi-split" }, [moduleChip("Maré", mo.mare, money), moduleChip("Garimpo", mo.garimpo, money)]), null, "", `${monthTitle} Maré: trades fechados. Garimpo: fatias vendidas no mês, sem o CDI do caixa.`),
    kpi("i-clock", "Hoje", money(d.net), tone(d.net), el("span", { class: "kpi-split" }, [moduleChip("Maré", d.mare, money), moduleChip("Garimpo", d.garimpo, money)]), null, "", "Trades da Maré fechados hoje e fatias do Garimpo vendidas hoje (horário de Brasília)."),
    kpi("i-check", "Trades fechados", [formatCount(tr.count), winChip(tr.winPct)], "with-chip", el("span", { class: "kpi-split" }, [countChip("Maré", tr.mare), countChip("Garimpo", tr.garimpo)]), null, "", "No Garimpo, cada fatia vendida conta como um trade fechado. O acerto conta os trades e as vendas que fecharam no lucro."),
    kpi("i-entry", "Posições abertas", [formatCount(op.count), openChip], "with-chip", el("span", { class: "kpi-split" }, [countChip("Maré", op.mare, "posição aberta", "posições abertas"), countChip("Garimpo", op.garimpo, "fatia aberta", "fatias abertas")]), null, "", "No Garimpo, cada fatia comprada conta como uma posição. O resultado aberto usa o preço de hoje."),
    kpi("i-pulse", "Última atividade", sum.last ? formatAgo(sum.last) : "—", "", el("span", { class: "kpi-split" }, [whenChip("Maré", sum.lastMare), whenChip("Garimpo", sum.lastGarimpo)]), null, "", "O número grande é a mais recente das duas. Maré: última ordem ou trade. Garimpo: última compra ou venda de fatia."),
  );
}

/** Etiqueta com o total de um módulo: verde se positivo, vermelha se negativo, neutra no zero. */
// "M" para a Maré e "G" para o Garimpo; o nome inteiro fica no texto de passar o mouse.
function moduleChip(name, value, money) {
  const cls = value > 0 ? "chip-up" : value < 0 ? "chip-down" : "";
  return el("span", { class: `chip ${cls}`, title: `${name} ${money(value)}` }, el("span", { class: "chip-text" }, [el("span", { class: "chip-initial" }, name[0]), ` ${money(value)}`]));
}

/** Quantidade de trades de um módulo, em etiqueta neutra ("M 9"). */
function countChip(name, count, one = "trade fechado", many = "trades fechados") {
  return el("span", { class: "chip", title: `${name}: ${formatCount(count)} ${count === 1 ? one : many}` }, el("span", { class: "chip-text" }, [el("span", { class: "chip-initial" }, name[0]), ` ${formatCount(count)}`]));
}

/** Última atividade de um módulo, em etiqueta neutra ("M há 2 h"). */
function whenChip(name, at) {
  return el("span", { class: "chip", title: at ? `${name}: ${formatWhen(at)}` : `${name}: nada gravado ainda` }, el("span", { class: "chip-text" }, [el("span", { class: "chip-initial" }, name[0]), ` ${at ? formatAgo(at) : "—"}`]));
}

/** Acerto ao lado do número: verde de 50% para cima, vermelho abaixo. */
function winChip(pct) {
  if (pct == null) return null;
  return el("span", { class: `chip chip-win ${pct >= 50 ? "chip-up" : "chip-down"}`, title: "Acerto: trades e vendas de fatia que fecharam no lucro" }, `${formatWinRate(pct / 100) || "—"} acerto`);
}

// Símbolo de cada moeda no círculo do card. Moeda sem símbolo conhecido fica com as iniciais.
const COIN_SYMBOLS = { BTC: "₿", ETH: "Ξ", SOL: "◎" };

function coinBadge(symbol) {
  const asset = assetOf(symbol);
  const glyph = COIN_SYMBOLS[asset];
  return el("span", { class: `coin${glyph ? " coin-glyph" : ""}`, "data-asset": asset, title: asset }, glyph || asset.slice(0, 4));
}

// O bot só simula o CDI (nada é aplicado). Os cards de CDI aparecem só quando
// o rendimento for de verdade: na Maré, quando o sinal disser simulated: false.
function cdiIsReal(d) {
  return Boolean(d) && d.simulated === false;
}
// O Garimpo não manda essa marca; enquanto for simulado, o CDI dele fica escondido.
const GARIMPO_CDI_REAL = false;

/** Bolsos do Garimpo como o painel mostra: sem o CDI enquanto ele for só simulado. */
function shownPockets(signals) {
  const pockets = garimpoPockets(signals, garimpoPrices());
  return GARIMPO_CDI_REAL ? pockets : pockets.map(withoutCdi);
}

const MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

/** "2026-12" vira "dezembro". */
function monthLabel(key) {
  const m = Number(String(key || "").slice(5, 7));
  return MONTHS[m - 1] || "este mês";
}

function kpi(icon, label, value, valueTone, detail, bar = null, detailTone = "", title = "") {
  const kids = [el("span", { class: "kpi-label" }, [svg(icon), label]), el("span", { class: `kpi-value ${valueTone}` }, value), el("span", { class: `kpi-detail ${detailTone}` }, detail)];
  if (bar != null) kids.push(el("span", { class: "kpi-bar", "aria-hidden": "true" }, el("span", { style: `width:${bar.toFixed(1)}%` })));
  return el("div", { class: "kpi", title: title || null }, kids);
}

function renderPairs() {
  const ov = state.overview;
  if (!ov) return;
  const pairs = pairList();
  if (!pairs.length) {
    els.pares.replaceChildren(el("p", { class: "waiting" }, "O bot ainda não informou pares nem gravou operações."));
    return;
  }
  if (!state.selected || !pairs.some((p) => p.symbol === state.selected)) state.selected = pairs[0].symbol;
  els.pares.replaceChildren(...pairs.map(pairCard));
  els.mareTransacoes.replaceChildren(transactionTable(mareRows(), "Nenhuma compra ou venda da Maré ainda."));
}

function pairCard(pair) {
  const ov = state.overview;
  const q = quoteOf(pair.symbol);
  const sigs = signalsFor(ov.signals, pair.symbol);
  const price = lastPrice(pair);
  const daily = dailyFor(pair);
  const prevClose = daily?.candles.filter((c) => c.closed !== false).at(-1)?.close;
  const change = price != null && prevClose ? ((price - prevClose) / prevClose) * 100 : null;
  const active = isActive(pair.symbol);
  const pos = pair.position;

  const head = el("div", { class: "pair-head" }, [
    coinBadge(pair.symbol),
    el("span", { class: "pair-name", title: [formatMarket(pair.market), pair.strategy].filter(Boolean).join(" · ") || null }, [el("strong", {}, pair.symbol)]),
    // Variação desde o fechamento do último candle diário (21h de Brasília), em etiqueta à esquerda do preço.
    el("span", { class: "pair-price pair-price-row" }, [
      change != null
        ? el("span", { class: `chip chip-day ${change > 0 ? "chip-up" : change < 0 ? "chip-down" : ""}`, title: "Variação desde o fechamento do último candle diário (21h, horário de Brasília)" }, formatSignedPercent(change))
        : daily ? null : el("span", { class: "faint" }, "buscando preço"),
      el("strong", {}, price != null ? formatQuotePrice(price) : "—"),
    ]),
  ]);

  const chips = [];
  const regime = sigs.regime ? REGIME_TEXT[sigs.regime.data.state] : null;
  chips.push(regime ? chip(`Mercado: ${regime.label}`, `chip-${regime.tone}`, "i-wave", `${regime.text}. Atualizado ${formatAgo(sigs.regime.occurredAt)}.`) : chip("Mercado: aguardando o bot", "", "i-wave", "O bot ainda não manda o estado do mercado (alta, lateral ou queda)."));
  const brake = brakeState(sigs.news_brake);
  if (brake.state === "blocking") chips.push(chip("Freio: bloqueando compras", "chip-down", "i-brake"));
  else if (brake.state === "would_block") chips.push(chip("Freio: só registrando", "chip-warn", "i-brake", "Bloquearia compras novas, mas o freio ainda está em teste e só registra."));
  else if (brake.state === "alert") chips.push(chip("Freio: alerta", "chip-warn", "i-brake"));
  else if (brake.state === "released") chips.push(chip("Freio: liberado", "chip-up", "i-brake"));
  else chips.push(chip("Freio: sem alerta", "", "i-brake", "Nenhuma notícia grave registrada para este par."));
  if (!active) chips.push(chip("Fora da configuração atual", "chip-warn", "i-info"));

  const blocks = [];
  const info = active ? bandInfo(pair) : null;
  if (pos) blocks.push(openPositionBlock(pos, price, q, info));
  const last = lastTradeFor(pair.symbol);
  if (!pos && last) blocks.push(lastTradeBlock(last, q));
  if (!pos) {
    blocks.push(el("div", { class: "pair-block" }, [el("div", { class: "pair-block-title" }, [svg("i-shield"), "Fora do mercado"]), el("span", { class: "faint" }, active ? "Sem posição aberta. O bot espera o sinal de entrada." : "Sem posição aberta.")]));
  }

  if (info?.position) {
    const p = info.position;
    const x = Math.max(3, Math.min(97, 50 + (p.distancePct / Math.max(info.plan.bandPct, 0.1)) * 17));
    const zoneText = ZONE_TEXT[p.zone];
    blocks.push(
      el("div", { class: "pair-block" }, [
        el("div", { class: "pair-block-title" }, [svg("i-wave"), `Média de ${info.plan.period} dias ± ${String(info.plan.bandPct).replace(".", ",")}%`, el("span", { class: "right" }, formatSignedPercent(p.distancePct))]),
        el("div", { class: "band-meter", role: "img", "aria-label": `Fechamento ${formatSignedPercent(p.distancePct)} da média` }, el("i", { style: `left:${x}%` })),
        el("div", { class: "band-labels" }, [el("span", {}, `venda < ${formatQuotePrice(p.lower)}`), el("span", {}, `média ${formatQuotePrice(p.ma)}`), el("span", {}, `compra > ${formatQuotePrice(p.upper)}`)]),
        el("span", { class: "faint" }, `${zoneText} (último fechamento diário).${info.plan.fromBot ? "" : " Período e banda do plano aprovado."}`),
      ]),
    );
  } else if (active && info?.missing) {
    blocks.push(el("div", { class: "pair-block" }, [el("span", { class: "waiting" }, `Velas diárias insuficientes para a média de ${info.plan.period} dias.`)]));
  }

  const t = pair.totals;
  blocks.push(
    el("div", { class: "pair-block" }, [
      el("div", { class: "pair-block-title" }, [svg("i-check"), "Resultado fechado", el("span", { class: `right ${tone(t.net)}` }, t.closed ? formatMoney(t.net, q, { signed: true }) : "—")]),
      ...(t.closed ? closedStats(t, pair, q) : [el("span", { class: "faint" }, "Nenhum trade fechado neste par.")]),
    ]),
  );

  // CDI só aparece quando for rendimento de verdade. Hoje o bot só simula, então fica escondido.
  const cdi = sigs.cdi?.data;
  if (cdiIsReal(cdi)) blocks.push(
    el("div", { class: "pair-block" }, [
      el("div", { class: "pair-block-title" }, [svg("i-coins"), "CDI", el("span", { class: "right gain" }, cdi?.accrued_quote != null ? formatMoney(cdi.accrued_quote, cdi.quote || q, { signed: true }) : "")]),
      el("span", { class: "faint" }, `${cdi?.idle_quote != null ? `${formatMoney(cdi.idle_quote, cdi.quote || q)} parados` : ""}${cdi?.annual_rate_pct ? ` · ${String(cdi.annual_rate_pct).replace(".", ",")}% ao ano` : ""} · conta à parte, fora do resultado dos trades.`),
    ]),
  );

  return el("article", { class: `pair${pos?.stale ? " stale" : ""}`, "data-symbol": pair.symbol, "data-selected": String(state.selected === pair.symbol), tabindex: "0", title: "Ver no gráfico" }, [head, el("div", { class: "pair-chips" }, chips), ...blocks]);
}

/* ---------- resumo de cada módulo ---------- */

/**
 * O mesmo conjunto de cards do topo, com os números de um módulo só:
 * mês, hoje, trades fechados, posições abertas e última atividade.
 */
function moduleKpis(m, q, monthName, kind) {
  const money = (v) => formatMoney(v, q, { signed: true });
  const garimpo = kind === "garimpo";
  const count = (n, one, many) => `${formatCount(n)} ${n === 1 ? one : many}`;
  const closedWord = garimpo ? ["venda", "vendas"] : ["trade fechado", "trades fechados"];
  const openChip = !m.open.count
    ? null
    : m.open.priced
      ? el("span", { class: `chip chip-win ${m.open.pnl > 0 ? "chip-up" : m.open.pnl < 0 ? "chip-down" : ""}`, title: "Quanto ganharia ou perderia vendendo tudo o que está aberto pelo preço de hoje" }, `${m.open.pnl > 0 ? "ganhando" : m.open.pnl < 0 ? "perdendo" : "empatado"} ${formatMoney(Math.abs(m.open.pnl), q)}`)
      : el("span", { class: "chip chip-win", title: "Buscando o preço de hoje" }, "buscando preço");
  const t = m.trades;
  return [
    kpi("i-wave", monthName, money(m.month.net), tone(m.month.net), m.month.closed ? `${count(m.month.closed, ...closedWord)} no mês` : `Nada fechado em ${monthName}`),
    kpi("i-clock", "Hoje", money(m.today.net), tone(m.today.net), m.today.closed ? `${count(m.today.closed, ...closedWord)} hoje` : "Nada fechado hoje"),
    kpi("i-check", garimpo ? "Fatias vendidas" : "Trades fechados", [formatCount(t.count), winChip(t.winPct)], "with-chip", t.count ? (t.winning != null ? `${formatCount(t.winning)} no lucro · ${formatCount(t.losing)} no prejuízo` : "Histórico incompleto para o acerto") : garimpo ? "Nenhuma fatia vendida ainda" : "Ainda sem trade fechado"),
    kpi("i-entry", garimpo ? "Fatias abertas" : "Posições abertas", [formatCount(m.open.count), openChip], "with-chip", m.open.count ? "Resultado a preço de hoje" : garimpo ? "Nenhuma fatia aberta" : "Nenhuma posição aberta"),
    kpi("i-pulse", "Última atividade", m.last ? formatAgo(m.last) : "—", "", m.last ? formatWhen(m.last) : "Nada gravado ainda"),
  ];
}

function renderModuleKpis(sum, q, monthName) {
  els.mareResumo.replaceChildren(...moduleKpis(sum.modules.mare, q, monthName, "mare"));
  els.garimpoResumo.replaceChildren(...(sum.hasGarimpo ? moduleKpis(sum.modules.garimpo, q, monthName, "garimpo") : []));
}

/* ---------- Garimpo ---------- */

function garimpoPrices() {
  const prices = {};
  for (const [key, data] of state.daily) {
    const [symbol, market] = key.split("|");
    if (market !== "spot" && prices[symbol] != null) continue;
    const close = data?.candles?.at(-1)?.close;
    if (close != null) prices[symbol] = close;
  }
  return prices;
}

function renderGarimpo() {
  const ov = state.overview;
  if (!ov) return;
  const pockets = shownPockets(ov.signals);
  if (!pockets.length) {
    els.garimpoResumo.replaceChildren();
    els.garimpoBolsos.replaceChildren(el("p", { class: "waiting" }, state.legacy ? "Este modo da API não mostra o Garimpo." : "O bot ainda não mandou o Garimpo. Os bolsos aparecem depois da primeira vela diária com o módulo ligado."));
    els.garimpoTransacoes.replaceChildren();
    return;
  }
  state.pockets = pockets;
  els.garimpoBolsos.replaceChildren(...pockets.map(pocketCard));
  const trades = garimpoTrades(state.garimpoTimeline).slice(0, 200);
  els.garimpoTransacoes.replaceChildren(transactionTable(garimpoRows(trades, pockets), "Nenhuma compra ou venda do Garimpo ainda."));
}

function pocketCard(p) {
  const q = quoteOf(p.symbol);
  const head = el("div", { class: "pair-head" }, [
    coinBadge(p.symbol),
    el("span", { class: "pair-name" }, [el("strong", {}, p.symbol), el("span", {}, `Garimpo · começou com ${formatMoney(p.capital, q)}`)]),
    el("span", { class: "pair-price" }, [
      el("strong", {}, formatMoney(p.equity, q)),
      el("span", { class: tone(p.result) }, p.resultPct != null ? `${formatSignedPercent(p.resultPct)} no bolso` : ""),
    ]),
  ]);

  const chips = [chip(`Fatias: ${p.slices.length} de ${p.maxSlices}`, p.slices.length ? "chip-accent" : "", "i-coins")];
  if (p.buyBelow != null) {
    chips.push(chip(`Compra abaixo de ${formatQuotePrice(p.buyBelow)}`, "chip-flat", "i-entry", p.toBuyPct != null ? `O preço precisa cair ${plainPercent(p.toBuyPct)} para a próxima compra (${p.triggerDropPct ?? 40}% abaixo da máxima de ${p.highWindowDays ?? 90} dias).` : ""));
  } else if (p.slices.length >= p.maxSlices) {
    chips.push(chip("Fatias cheias: sem compra nova", "chip-warn", "i-info"));
  }
  if (p.manualSellPrice != null) chips.push(chip(`Venda manual a ${formatQuotePrice(p.manualSellPrice)}`, "chip-flat", "i-check", "Depois de uma venda pelo painel, a próxima fatia só entra 10% abaixo do preço dessa venda."));
  if (p.brakeWouldBlock) chips.push(chip("Freio: bloquearia compra", "chip-warn", "i-brake", "O freio de notícias seguraria uma compra nova do Garimpo. Vendas nunca são seguradas."));
  if (p.dropPct != null && p.high != null) chips.push(chip(`${formatSignedPercent(-p.dropPct)} da máxima`, "", "i-wave", `Máxima de ${p.highWindowDays ?? 90} dias: ${formatQuotePrice(p.high)}.`));

  const blocks = p.slices.map((s) =>
    el("div", { class: "pair-block" }, [
      el("div", { class: "pair-block-title" }, [svg("i-entry"), `Fatia de ${s.day ? formatDay(s.day) : "—"}`, el("span", { class: `right ${tone(s.gain)}` }, s.gain != null ? `${formatMoney(s.gain, q, { signed: true })} (${formatSignedPercent(s.gainPct)})` : "")]),
      factList([
        ["Comprou a", formatQuotePrice(s.price)],
        ["Vende a", formatQuotePrice(s.target)],
        ["Valor hoje", s.value != null ? formatMoney(s.value, q) : "—"],
        ["Aberta há", s.daysOpen != null ? `${formatCount(s.daysOpen)} ${s.daysOpen === 1 ? "dia" : "dias"}` : "—"],
      ]),
      el("span", { class: "faint" }, s.toTargetPct != null ? (s.toTargetPct > 0 ? `Falta subir ${plainPercent(s.toTargetPct)} para o alvo de +${p.targetPct ?? 100}%.` : "No alvo: vende no fechamento do dia.") : ""),
      s.id && !state.legacy
        ? el("button", { type: "button", class: "button button-ghost button-small", "data-sell-symbol": p.symbol, "data-sell-slice": s.id }, "Vender agora")
        : null,
    ]),
  );
  if (!p.slices.length) {
    blocks.push(el("div", { class: "pair-block" }, [el("div", { class: "pair-block-title" }, [svg("i-shield"), "Sem fatia aberta"]), el("span", { class: "faint" }, `Esperando o preço cair ${p.triggerDropPct ?? 40}% da máxima de ${p.highWindowDays ?? 90} dias.`)]));
  }
  blocks.push(
    el("div", { class: "pair-block" }, [
      el("div", { class: "pair-block-title" }, [svg("i-coins"), "Caixa do bolso", el("span", { class: "right" }, formatMoney(p.cash, q))]),
      el("span", { class: "faint" }, `Lucro vendido ${formatMoney(p.realized, q, { signed: true })}${GARIMPO_CDI_REAL ? ` · CDI ${formatMoney(p.cdi, q, { signed: true })}` : ""} · taxas ${formatMoney(p.fees, q)}${p.at ? ` · atualizado ${formatAgo(p.at)}` : ""}`),
    ]),
  );
  return el("article", { class: "pair pocket", "data-symbol": p.symbol }, [head, el("div", { class: "pair-chips" }, chips), ...blocks]);
}

/* ---------- tabela de compras e vendas de cada módulo ---------- */

const TX_HEAD = ["Data", "Par", "Tipo", "Preço", "Quantidade", "Valor", "Resultado", "Detalhe"];

/**
 * Uma linha por compra ou venda: quando, par, tipo, preço, quantidade, valor em
 * reais, resultado (na venda, ou a preço de hoje se ainda aberta) e detalhe.
 */
function transactionTable(rows, empty) {
  const head = el("thead", {}, el("tr", {}, TX_HEAD.map((h, i) => el("th", { scope: "col", class: i >= 3 && i <= 6 ? "num" : null }, h))));
  const body = rows.slice(0, 300).map((r) => {
    const q = quoteOf(r.symbol);
    const sell = r.side === "sell";
    const result = r.pnl != null
      ? el("span", { class: tone(r.pnl) }, `${formatMoney(r.pnl, q, { signed: true })}${r.pct != null ? ` (${formatSignedPercent(r.pct)})` : ""}`)
      : "—";
    return el("tr", { class: r.open ? "tx-open" : null }, [
      el("td", { class: "mono" }, r.at ? formatWhen(r.at) : "—"),
      el("td", {}, r.symbol),
      el("td", {}, el("span", { class: `chip chip-side ${sell ? "chip-flat" : "chip-accent"}` }, sell ? "Venda" : r.open ? "Compra · aberta" : "Compra")),
      el("td", { class: "num" }, r.price != null ? formatQuotePrice(r.price) : "—"),
      el("td", { class: "num" }, formatQty(r.qty)),
      el("td", { class: "num" }, r.value != null ? formatMoney(r.value, q) : "—"),
      el("td", { class: "num" }, result),
      el("td", { class: "faint" }, r.detail || ""),
    ]);
  });
  if (!body.length) body.push(el("tr", {}, el("td", { colspan: String(TX_HEAD.length), class: "faint" }, empty)));
  return el("div", { class: "table-wrap tx-wrap" }, el("table", { class: "trades tx" }, [head, el("tbody", {}, body)]));
}

/** Compras e vendas da Maré a partir dos trades fechados, das ordens de entrada e das posições abertas. */
function mareRows() {
  const entries = new Map();
  for (const item of state.timeline) {
    if (item.kind === "order" && String(item.record?.role || "").toLowerCase() === "entry" && item.record.clientOrderId) entries.set(item.record.clientOrderId, item.record);
  }
  const rows = [];
  const used = new Set();
  for (const item of state.timeline) {
    if (item.kind !== "trade") continue;
    const t = item.record;
    const short = String(t.positionSide || "").toLowerCase() === "short";
    const entry = t.entryClientOrderId ? entries.get(t.entryClientOrderId) : null;
    if (entry) used.add(entry.clientOrderId);
    const dur = entry?.occurredAt && t.occurredAt ? formatDuration(t.occurredAt - entry.occurredAt) : "";
    rows.push({
      at: t.occurredAt, symbol: t.symbol, side: short ? "buy" : "sell", price: t.exitPrice, qty: t.quantity,
      value: t.exitPrice != null && t.quantity != null ? t.exitPrice * t.quantity : null,
      pnl: t.pnlQuote, pct: t.pnlPercent,
      detail: [formatCloseReason(t.closeReason), dur && `ficou ${dur}`].filter((x) => x && x !== "—").join(" · "),
    });
    rows.push({
      at: entry?.occurredAt ?? null, symbol: t.symbol, side: short ? "sell" : "buy", price: t.entryPrice, qty: t.quantity,
      value: t.entryPrice != null && t.quantity != null ? t.entryPrice * t.quantity : null,
      pnl: null, pct: null, detail: entry?.stopPrice != null ? `stop ${formatQuotePrice(entry.stopPrice)}` : "",
    });
  }
  for (const pos of state.overview?.positions || []) {
    if (pos.stale) continue;
    const pair = pairList().find((p) => p.symbol === pos.symbol);
    const u = pair ? unrealized(pos, lastPrice(pair)) : null;
    rows.push({
      at: pos.since, symbol: pos.symbol, side: pos.positionSide === "short" ? "sell" : "buy", open: true,
      price: pos.entryPrice, qty: pos.quantity, value: pos.entryPrice != null && pos.quantity != null ? pos.entryPrice * pos.quantity : null,
      pnl: u ? u.value : null, pct: u ? u.pct : null,
      detail: pos.stopPrice != null ? `stop ${formatQuotePrice(pos.stopPrice)}` : "",
    });
  }
  return rows.sort((a, b) => (b.at?.getTime() ?? 0) - (a.at?.getTime() ?? 0));
}

/** Compras e vendas do Garimpo; a compra de uma fatia ainda aberta mostra o resultado a preço de hoje. */
function garimpoRows(trades, pockets) {
  const openSlices = new Map();
  for (const p of pockets || []) for (const s of p.slices) if (s.id) openSlices.set(`${p.symbol}|${s.id}`, s);
  return trades.map((t) => {
    const sell = t.side === "sell";
    const open = !sell ? openSlices.get(`${t.symbol}|${t.sliceId}`) : null;
    const cost = sell && t.value != null && t.pnl != null ? t.value - t.pnl - (t.fee ?? 0) : null;
    return {
      at: t.at, symbol: t.symbol, side: t.side, open: Boolean(open), price: t.price, qty: t.quantity, value: t.value,
      pnl: sell ? t.pnl : open?.gain ?? null,
      pct: sell ? (cost ? (t.pnl / cost) * 100 : null) : open?.gainPct ?? null,
      detail: [
        sell && t.manual ? "venda manual" : sell ? "alvo de +100%" : "",
        sell && t.heldDays != null ? `fatia ficou ${formatCount(t.heldDays)} dias` : "",
        t.fee != null ? `taxa ${formatMoney(t.fee, quoteOf(t.symbol))}` : "",
      ].filter(Boolean).join(" · "),
    };
  });
}

/* ---------- venda manual de uma fatia do Garimpo ---------- */

function findSlice(symbol, sliceId) {
  const pocket = state.pockets.find((p) => p.symbol === symbol);
  const slice = pocket?.slices.find((s) => s.id === sliceId);
  return pocket && slice ? { pocket, slice } : null;
}

function saleMode(pocket) {
  return pocket.mode || state.overview?.mode || "dry_run";
}

function openSale(symbol, sliceId) {
  const found = findSlice(symbol, sliceId);
  if (!found) return;
  const { pocket, slice } = found;
  const mode = saleMode(pocket);
  if (state.sale?.symbol !== symbol || state.sale?.sliceId !== sliceId || state.sale?.done) {
    // Um id por fatia enquanto o diálogo não termina: apertar de novo não cria outro pedido.
    state.sale = { id: newCommandId(), symbol, sliceId, mode, sent: false, done: false, controller: null };
  }
  const q = quoteOf(symbol);
  const est = estimateManualSale(slice, pocket.price);
  const live = mode === "live";
  els.vendaTitulo.textContent = `Vender agora a fatia de ${slice.day ? formatDay(slice.day) : "—"} · ${symbol}`;
  els.vendaResumo.replaceChildren(
    factList([
      ["Modo", live ? "Dinheiro real" : formatMode(mode)],
      ["Comprou a", formatQuotePrice(slice.price)],
      ["Preço agora", est ? formatQuotePrice(est.price) : "—"],
      ["Entra no caixa", est ? formatMoney(est.value, q) : "—"],
      ["Resultado", est?.pnl != null ? `${formatMoney(est.pnl, q, { signed: true })} (${formatSignedPercent(est.pnlPct)})` : "—"],
      ["Taxa (0,1%)", est ? formatMoney(est.fee, q) : "—"],
    ]),
    el("p", { class: "hint" }, `É uma estimativa com o preço desta tela. O bot vende só esta fatia, no preço do momento em que pegar o pedido (até 15 segundos depois).${live ? "" : " Simulado: nenhuma ordem vai para a Binance."}`),
  );
  const rebuy = rebuyAfterSale(pocket, sliceId);
  els.vendaRegra.className = rebuy?.wouldBuy ? "hint warn-text" : "hint";
  els.vendaRegra.textContent = rebuy
    ? `Depois da venda, o Garimpo só compra uma fatia nova de ${symbol} se o preço fechar o dia abaixo de ${formatQuotePrice(rebuy.below)}, pelo menos 10% abaixo do preço da venda.`
    : "Depois da venda, a próxima fatia só entra 10% abaixo do preço da venda.";
  els.vendaPalavraCampo.hidden = !needsConfirmWord(mode);
  els.vendaPalavra.value = "";
  els.vendaConfirmar.textContent = live ? "Vender com dinheiro real" : "Vender fatia (simulado)";
  els.vendaConfirmar.disabled = state.example;
  els.vendaFechar.textContent = "Cancelar";
  setSaleError(state.example ? "Estes são dados de exemplo: a venda só funciona com a API de verdade." : "");
  els.vendaEstado.textContent = state.sale.sent ? "Este pedido já foi enviado. Confirmar de novo só pergunta pelo mesmo pedido." : "";
  renderSaleKey();
  els.venda.showModal();
}

function renderSaleKey() {
  const saved = readCommandKey();
  els.vendaChaveCampo.hidden = Boolean(saved);
  els.vendaEsquecerChave.hidden = !saved;
}

function setSaleError(message) {
  els.vendaErro.textContent = message;
  els.vendaErro.hidden = !message;
}

async function confirmSale() {
  const sale = state.sale;
  if (!sale || sale.done || state.example) return;
  setSaleError("");
  const key = readCommandKey() || els.vendaChave.value.trim();
  if (!key) {
    setSaleError("Digite a chave do painel.");
    els.vendaChave.focus();
    return;
  }
  if (needsConfirmWord(sale.mode) && els.vendaPalavra.value.trim().toUpperCase() !== LIVE_CONFIRM_WORD) {
    setSaleError(`Digite ${LIVE_CONFIRM_WORD} para confirmar.`);
    els.vendaPalavra.focus();
    return;
  }
  sale.controller?.abort();
  const controller = new AbortController();
  sale.controller = controller;
  els.vendaConfirmar.disabled = true;
  els.vendaEstado.textContent = "Enviando o pedido…";
  try {
    const sent = await postSellCommand(state.apiBaseUrl, key, { id: sale.id, mode: sale.mode, symbol: sale.symbol, sliceId: sale.sliceId }, { signal: controller.signal });
    sale.sent = true;
    if (!readCommandKey() && els.vendaLembrar.checked) writeCommandKey(key);
    els.vendaEstado.textContent = commandStatusText(sent);
    const final = await waitForCommand(state.apiBaseUrl, key, sale.id, {
      signal: controller.signal,
      onUpdate: (c) => (els.vendaEstado.textContent = commandStatusText(c)),
    });
    finishSale(sale, final);
  } catch (error) {
    if (error?.name === "AbortError") return;
    if (error?.status === 401) {
      writeCommandKey("");
      renderSaleKey();
    }
    setSaleError(error?.message || "Não deu para enviar o pedido.");
    els.vendaEstado.textContent = sale.sent ? "O pedido pode estar na API. Confirmar de novo só pergunta pelo mesmo pedido." : "";
    els.vendaConfirmar.disabled = false;
  }
}

function finishSale(sale, command) {
  if (!command || !["done", "failed", "expired"].includes(command.status)) {
    els.vendaEstado.textContent = "O bot ainda não respondeu. A tela mostra a venda quando ela acontecer.";
    els.vendaConfirmar.disabled = false;
    return;
  }
  sale.done = true;
  els.vendaFechar.textContent = "Fechar";
  const r = command.result;
  const q = quoteOf(sale.symbol);
  if (command.status === "done" && r) {
    els.vendaEstado.textContent = `Fatia vendida a ${formatQuotePrice(r.price)}. Entraram ${formatMoney(r.value, q)} no caixa, com resultado de ${formatMoney(r.pnl, q, { signed: true })}.`;
  } else {
    els.vendaEstado.textContent = commandStatusText(command);
  }
  poll(true);
}

function closeSale() {
  const sale = state.sale;
  if (!sale) return;
  // Fechar o diálogo só para de esperar aqui: o pedido enviado continua na API.
  sale.controller?.abort();
  sale.controller = null;
  if (sale.done) state.sale = null;
  els.vendaChave.value = "";
  els.vendaPalavra.value = "";
}

function plainPercent(value) {
  return formatSignedPercent(Math.abs(value)).replace("+", "");
}

function formatDay(day) {
  const [y, m, d] = String(day).slice(0, 10).split("-");
  return y && m && d ? `${d}/${m}/${y.slice(2)}` : String(day);
}

/* ---------- posição da Maré: aberta e última fechada ---------- */

function formatQty(v) {
  return v != null ? String(+Number(v).toFixed(8)).replace(".", ",") : "—";
}

/** Resultado em etiqueta à direita do título: "+R$ 322,90 · +10,76%", verde ou vermelho. */
function resultChip(value, pct, q) {
  const cls = value > 0 ? "chip-up" : value < 0 ? "chip-down" : "";
  const text = `${formatMoney(value, q, { signed: true })}${pct != null ? ` · ${formatSignedPercent(pct)}` : ""}`;
  return el("span", { class: `chip pos-result ${cls}`, title: value > 0 ? "Lucro" : value < 0 ? "Prejuízo" : "Empatado" }, text);
}

function sideChip(text, cls) {
  return el("span", { class: `chip chip-side ${cls}` }, text);
}

/** Posição aberta: o que comprou, por quanto vende, lucro agora, stop, quantidade e quando comprou. */
function openPositionBlock(pos, price, q, info) {
  const short = pos.positionSide === "short";
  const u = unrealized(pos, price);
  const value = pos.entryPrice != null && pos.quantity != null ? pos.entryPrice * pos.quantity : null;
  // A Maré sai no fechamento diário que cruza a banda da média (ou no stop).
  const exit = info?.position ? (short ? info.position.upper : info.position.lower) : null;
  const profit = u && !pos.stale ? resultChip(u.value, u.pct, q) : null;
  const now = u && !pos.stale && value != null ? value + u.value : null;
  // Quanto um preço fica acima ou abaixo da entrada, do ponto de vista da posição.
  const vsEntry = (level) => {
    if (level == null || !pos.entryPrice) return "";
    const pct = ((level - pos.entryPrice) / pos.entryPrice) * 100 * (short ? -1 : 1);
    return ` (${formatSignedPercent(pct)})`;
  };
  const facts = [
    [short ? "Vendeu a" : "Comprou a", formatQuotePrice(pos.entryPrice)],
    [short ? "Valor da venda" : "Valor pago", value != null ? formatMoney(value, q) : "—"],
    ["Quantidade", formatQty(pos.quantity)],
    ["Valendo agora", now != null ? formatMoney(now, q) : "—"],
    [short ? "Recompra se fechar acima de" : "Vende se fechar abaixo de", exit != null ? `${formatQuotePrice(exit)}${vsEntry(exit)}` : "—"],
    ["Stop", pos.stopPrice != null ? `${formatQuotePrice(pos.stopPrice)}${vsEntry(pos.stopPrice)}` : "—"],
    [short ? "Vendeu em" : "Comprou em", pos.since ? formatWhen(pos.since) : "—"],
  ];
  const kids = [
    el("div", { class: "pair-block-title pos-title" }, [sideChip(short ? "Venda (short)" : "Compra", short ? "chip-down" : "chip-up"), el("span", { class: "pos-label" }, "Aberta"), profit]),
    factList(facts),
  ];
  if (pos.stale) kids.push(el("span", { class: "stale-note" }, [svg("i-alert"), STALE_TEXT[pos.staleReason] || "Talvez não exista mais."]));
  const hint = `Não há preço-alvo: a Maré vende no fechamento diário (21h de Brasília) que ficar abaixo do nível de venda${pos.stopPrice != null ? ", ou antes, se o preço tocar o stop" : ""}. O nível sobe junto com a média. Entre parênteses, a distância do preço de compra.`;
  return el("div", { class: `pair-block${pos.stale ? " stale" : ""}`, title: hint }, kids);
}

/** Último trade fechado do par, com a ordem de entrada para saber quando comprou e o stop. */
function lastTradeFor(symbol) {
  let trade = null;
  for (const item of state.timeline) {
    if (item.kind !== "trade" || item.record?.symbol !== symbol) continue;
    if (!trade || (item.record.occurredAt?.getTime() ?? 0) > (trade.occurredAt?.getTime() ?? 0)) trade = item.record;
  }
  if (!trade) return null;
  let entry = null;
  if (trade.entryClientOrderId) {
    for (const item of state.timeline) {
      if (item.kind === "order" && item.record?.clientOrderId === trade.entryClientOrderId) entry = item.record;
    }
  }
  return { trade, entry };
}

function lastTradeBlock({ trade, entry }, q) {
  const short = String(trade.positionSide || "").toLowerCase() === "short";
  const pnl = trade.pnlQuote;
  const facts = [
    [short ? "Vendeu a" : "Comprou a", formatQuotePrice(trade.entryPrice)],
    [short ? "Recomprou a" : "Vendeu a", formatQuotePrice(trade.exitPrice)],
    ["Stop", entry?.stopPrice != null ? formatQuotePrice(entry.stopPrice) : "—"],
    ["Quantidade", formatQty(trade.quantity)],
    [short ? "Vendeu em" : "Comprou em", entry?.occurredAt ? formatWhen(entry.occurredAt) : "—"],
    [short ? "Recomprou em" : "Vendeu em", trade.occurredAt ? formatWhen(trade.occurredAt) : "—"],
  ];
  return el("div", { class: "pair-block" }, [
    el("div", { class: "pair-block-title pos-title" }, [
      sideChip(short ? "Recompra" : "Venda", "chip-flat"),
      el("span", { class: "pos-label" }, "Última"),
      pnl != null ? resultChip(pnl, trade.pnlPercent, q) : null,
    ]),
    factList(facts),
  ]);
}

/**
 * Resultado fechado do par: uma faixa com três números (trades, acerto, último)
 * e, embaixo, o pior e o melhor trade nas pontas de uma barra.
 */
function closedStats(t, pair, q) {
  const stat = (value, label, cls = "") => el("div", { class: "stat" }, [el("strong", { class: cls }, value), el("span", {}, label)]);
  const win = t.winRate != null ? t.winRate * 100 : null;
  const strip = el("div", { class: "stat-strip" }, [
    stat(formatCount(t.closed), t.closed === 1 ? "trade" : "trades"),
    stat(formatWinRate(t.winRate) || "—", "acerto", win == null ? "" : win >= 50 ? "gain" : "loss"),
    stat(pair.lastTradeAt ? formatAgo(pair.lastTradeAt).replace(/^há /, "") : "—", "desde o último"),
  ]);
  const worst = pair.worst ?? 0;
  const best = pair.best ?? 0;
  const span = Math.abs(worst) + Math.abs(best) || 1;
  const lossW = (Math.abs(Math.min(worst, 0)) / span) * 100;
  const gainW = (Math.max(best, 0) / span) * 100;
  const range = el("div", { class: "range" }, [
    el("div", { class: "range-ends" }, [
      el("span", {}, [el("small", {}, "pior"), el("b", { class: tone(worst) }, formatMoney(worst, q, { signed: true }))]),
      el("span", {}, [el("small", {}, "melhor"), el("b", { class: tone(best) }, formatMoney(best, q, { signed: true }))]),
    ]),
    el("div", { class: "range-bar", "aria-hidden": "true" }, [
      el("i", { class: "loss-part", style: `width:${lossW.toFixed(1)}%` }),
      el("i", { class: "gain-part", style: `width:${gainW.toFixed(1)}%` }),
    ]),
  ]);
  return [strip, range];
}

function factList(facts) {
  return el("dl", { class: "facts" }, facts.map(([k, v]) => el("div", {}, [el("dt", {}, k), el("dd", {}, v)])));
}

/* ---------- gráfico de preço ---------- */

function selectPair(symbol) {
  state.selected = symbol;
  for (const card of els.pares.querySelectorAll("[data-symbol]")) card.dataset.selected = String(card.dataset.symbol === symbol);
  renderChartTabs();
  state.chartCandles = null;
  loadChart();
}

function renderChartTabs() {
  const pairs = pairList();
  els.paresGrafico.replaceChildren(...pairs.map((p) => el("button", { type: "button", "data-symbol": p.symbol, "aria-pressed": String(p.symbol === state.selected) }, p.symbol)));
}

function renderIntervals() {
  els.intervalos.replaceChildren(...INTERVALS.map((i) => el("button", { type: "button", "data-interval": i.id, "aria-pressed": String(i.id === state.interval) }, i.label)));
}

/** Cores da paleta, lidas das variáveis de css/styles.css, para os gráficos seguirem o tema. */
function paletteColors() {
  const css = getComputedStyle(document.documentElement);
  const get = (name, fallback) => css.getPropertyValue(name).trim() || fallback;
  return {
    text: get("--text", "#f4f4f7"),
    muted: get("--muted", "#bdbdc9"),
    accent: get("--accent", "#a78bfa"),
    gain: get("--gain", "#34d399"),
    loss: get("--loss", "#fb7185"),
    info: get("--info", "#60a5fa"),
  };
}

/** "#rrggbb" + opacidade → "rgba(...)", formato que a biblioteca de gráficos entende. */
function withAlpha(hex, a) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

async function ensureCharts() {
  if (charts.lib) return charts.lib;
  charts.lib = await import("./vendor/lightweight-charts.mjs");
  return charts.lib;
}

function baseChartOptions(LW, extra = {}) {
  const c = paletteColors();
  return {
    autoSize: true,
    layout: { background: { type: LW.ColorType.Solid, color: "transparent" }, textColor: c.muted, fontFamily: "IBM Plex Mono, monospace", fontSize: 11 },
    grid: { vertLines: { color: withAlpha(c.text, 0.05) }, horzLines: { color: withAlpha(c.text, 0.05) } },
    rightPriceScale: { borderColor: withAlpha(c.text, 0.14) },
    timeScale: { borderColor: withAlpha(c.text, 0.14), timeVisible: true, secondsVisible: false },
    localization: { locale: "pt-BR" },
    crosshair: { mode: LW.CrosshairMode.Normal },
    ...extra,
  };
}

const BRT = 3 * 3600; // Brasília é UTC−3 o ano todo desde 2019.

async function loadChart({ quiet = false } = {}) {
  const pair = pairList().find((p) => p.symbol === state.selected);
  if (!pair) return;
  const spec = INTERVALS.find((i) => i.id === state.interval);
  try {
    if (state.example) {
      state.chartCandles = sampleCandles(pair.symbol, spec.id);
      state.chartSource = "exemplo";
    } else {
      const data = await fetchKlines(pair.symbol, pair.market, spec.id, { signal: state.controller?.signal });
      state.chartCandles = data.candles;
      state.chartSource = data.source;
    }
    if (spec.id === "1d") state.daily.set(`${pair.symbol}|${pair.market}`, { candles: state.chartCandles, source: state.chartSource });
    state.chartError = "";
  } catch (error) {
    if (error?.name === "AbortError") return;
    state.chartError = "Não deu para buscar as velas na Binance agora.";
    if (!quiet) state.chartCandles = null;
  }
  await drawPriceChart(pair, spec);
  if (!quiet) renderPairs();
}

async function drawPriceChart(pair, spec) {
  const pc = paletteColors();
  const candles = state.chartCandles;
  if (!candles?.length) {
    els.graficoVazio.textContent = state.chartError || "Carregando velas…";
    els.graficoVazio.hidden = false;
    return;
  }
  els.graficoVazio.hidden = true;
  const LW = await ensureCharts();
  if (!charts.price) {
    const chart = LW.createChart(els.grafico, baseChartOptions(LW));
    charts.price = {
      chart,
      candles: chart.addSeries(LW.CandlestickSeries, { upColor: pc.gain, downColor: pc.loss, borderVisible: false, wickUpColor: pc.gain, wickDownColor: pc.loss }),
      ma: chart.addSeries(LW.LineSeries, { color: pc.accent, lineWidth: 2, priceLineVisible: false, crosshairMarkerVisible: false, title: "média" }),
      upper: chart.addSeries(LW.LineSeries, { color: withAlpha(pc.gain, 0.75), lineWidth: 1, lineStyle: LW.LineStyle.Dashed, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false }),
      lower: chart.addSeries(LW.LineSeries, { color: withAlpha(pc.loss, 0.75), lineWidth: 1, lineStyle: LW.LineStyle.Dashed, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false }),
      lines: [],
      key: "",
    };
    charts.price.markers = LW.createSeriesMarkers(charts.price.candles, []);
  }
  const c = charts.price;
  const shift = spec.id === "1d" ? 0 : -BRT;
  c.candles.setData(candles.map((k) => ({ time: k.time + shift, open: k.open, high: k.high, low: k.low, close: k.close })));

  const sig = signalsFor(state.overview.signals, pair.symbol).regime;
  const plan = planFor(pair.symbol, sig);
  const daily = spec.id === "1d" ? candles : dailyFor(pair)?.candles;
  const ma = daily ? sma(daily, plan.period) : [];
  const legend = [];
  for (const line of c.lines) c.candles.removePriceLine(line);
  c.lines = [];
  if (spec.id === "1d" && ma.length) {
    const b = band(ma, plan.bandPct);
    c.ma.setData(ma);
    c.upper.setData(b.upper);
    c.lower.setData(b.lower);
    legend.push(swatchItem(pc.accent, `Média de ${plan.period} dias`), swatchItem(withAlpha(pc.gain, 0.9), `Compra acima de +${plan.bandPct}%`, true), swatchItem(withAlpha(pc.loss, 0.9), `Venda abaixo de −${plan.bandPct}%`, true));
  } else {
    c.ma.setData([]);
    c.upper.setData([]);
    c.lower.setData([]);
    if (ma.length) {
      const m = ma.at(-1).value;
      c.lines.push(c.candles.createPriceLine({ price: m, color: pc.accent, lineWidth: 2, lineStyle: 0, title: `média ${plan.period}d` }));
      c.lines.push(c.candles.createPriceLine({ price: m * (1 + plan.bandPct / 100), color: withAlpha(pc.gain, 0.8), lineWidth: 1, lineStyle: 2, title: "compra" }));
      c.lines.push(c.candles.createPriceLine({ price: m * (1 - plan.bandPct / 100), color: withAlpha(pc.loss, 0.8), lineWidth: 1, lineStyle: 2, title: "venda" }));
      legend.push(swatchItem(pc.accent, `Média de ${plan.period} dias do último fechamento diário, como linha fixa`), swatchItem(withAlpha(pc.gain, 0.9), "Banda de compra e venda", true));
    }
  }
  const pos = pair.position;
  if (pos && !pos.stale) {
    if (pos.entryPrice) c.lines.push(c.candles.createPriceLine({ price: pos.entryPrice, color: pc.info, lineWidth: 1, lineStyle: 1, title: "entrada" }));
    if (pos.stopPrice) c.lines.push(c.candles.createPriceLine({ price: pos.stopPrice, color: pc.loss, lineWidth: 1, lineStyle: 1, title: "stop" }));
    legend.push(swatchItem(pc.info, "Entrada da posição aberta", true), swatchItem(pc.loss, "Stop", true));
  }
  const first = candles[0].time;
  const markers = markersFor(state.timeline, pair.symbol, spec.ms, { gain: pc.gain, loss: pc.loss })
    .filter((m) => m.time >= first)
    .map((m) => ({ ...m, time: m.time + shift }));
  c.markers.setMarkers(markers);
  if (markers.length) legend.push(dotItem(pc.gain, "Entrada / saída com ganho"), dotItem(pc.loss, "Saída com perda"));
  const source = state.chartSource === "spot" && pair.market === "futures" ? "Velas do spot, porque os futuros não responderam." : state.chartSource === "exemplo" ? "Velas de exemplo." : `Velas de ${spec.label} da Binance.`;
  legend.push(el("li", { class: "faint" }, `${source}${spec.id === "1d" ? " Dias em UTC, como na Binance." : " Horário de Brasília."}`));
  els.legenda.replaceChildren(...legend);

  const key = `${pair.symbol}|${spec.id}`;
  if (c.key !== key) {
    c.key = key;
    const visible = spec.id === "1d" ? 240 : 160;
    const to = candles.length + 3;
    c.chart.timeScale().setVisibleLogicalRange({ from: Math.max(0, to - visible), to });
  }
}

function swatchItem(color, label, dashed = false) {
  return el("li", {}, [el("span", { class: `swatch${dashed ? " dashed" : ""}`, style: `border-color:${color}` }), label]);
}

function dotItem(color, label) {
  return el("li", {}, [el("span", { class: "swatch dot", style: `background:${color}` }), label]);
}

/* ---------- desempenho ---------- */

async function renderPerformance() {
  const pc = paletteColors();
  const ov = state.overview;
  const q = mainQuote();
  renderBars(els.motivos, ov.reasons.map((r) => ({ label: formatCloseReason(r.reason) === "—" ? "Sem motivo" : formatCloseReason(r.reason), icon: reasonIcon(r.reason), totals: r.totals })), q);
  renderBars(els.porPar, ov.pairs.filter((p) => p.totals.closed).map((p) => ({ label: `${p.symbol}${p.market ? ` · ${formatMarket(p.market)}` : ""}`, icon: "i-coins", totals: p.totals })), q);

  const LW = await ensureCharts();
  if (!charts.equity) {
    const chart = LW.createChart(els.curva, baseChartOptions(LW, { handleScroll: false, handleScale: false }));
    charts.equity = { chart, series: chart.addSeries(LW.BaselineSeries, { baseValue: { type: "price", price: 0 }, topLineColor: pc.gain, topFillColor1: withAlpha(pc.gain, 0.28), topFillColor2: withAlpha(pc.gain, 0.02), bottomLineColor: pc.loss, bottomFillColor1: withAlpha(pc.loss, 0.02), bottomFillColor2: withAlpha(pc.loss, 0.28), lineWidth: 2, priceLineVisible: false }) };
  }
  if (!charts.days) {
    const chart = LW.createChart(els.dias, baseChartOptions(LW, { handleScroll: false, handleScale: false, timeScale: { borderColor: withAlpha(paletteColors().text, 0.14), timeVisible: false } }));
    charts.days = { chart, series: chart.addSeries(LW.HistogramSeries, { priceLineVisible: false, lastValueVisible: false }) };
  }
  let last = -Infinity;
  const points = [];
  for (const e of ov.equity) {
    let t = Math.floor(e.t.getTime() / 1000) - BRT;
    if (t <= last) t = last + 1;
    last = t;
    points.push({ time: t, value: e.cum });
  }
  charts.equity.series.setData(points);
  charts.equity.chart.timeScale().fitContent();
  charts.days.series.setData(ov.daily.map((d) => ({ time: d.day, value: d.totals.net, color: d.totals.net >= 0 ? withAlpha(pc.gain, 0.85) : withAlpha(pc.loss, 0.85) })));
  charts.days.chart.timeScale().fitContent();
}

function reasonIcon(reason) {
  return { stop: "i-shield", take_profit: "i-flag", signal: "i-wave", flatten: "i-x", exchange: "i-alert" }[reason] || "i-info";
}

function renderBars(container, rows, q) {
  if (!rows.length) {
    container.replaceChildren(el("p", { class: "waiting" }, "Nenhum trade fechado ainda."));
    return;
  }
  const max = Math.max(...rows.map((r) => Math.abs(r.totals.net)), 1e-9);
  container.replaceChildren(
    ...rows.map((r) => {
      const w = (Math.abs(r.totals.net) / max) * 50;
      const positive = r.totals.net >= 0;
      return el("div", { class: "bar-row" }, [
        el("span", { class: "label" }, [svg(r.icon), el("span", {}, [r.label, el("small", {}, `${r.totals.closed} trades · ${formatWinRate(r.totals.winRate) || "—"} acerto`)])]),
        el("span", { class: "bar-track", "aria-hidden": "true" }, [el("span", { class: "axis" }), el("span", { style: `${positive ? "left:50%" : `left:${50 - w}%`};width:${w}%;background:${positive ? "var(--gain)" : "var(--loss)"}` })]),
        el("span", { class: `value ${tone(r.totals.net)}` }, formatMoney(r.totals.net, q, { signed: true })),
      ]);
    }),
  );
}

/* ---------- linha do tempo ---------- */

function renderTimeline() {
  const items = state.timeline.filter((i) => {
    // CDI simulado fica fora da linha do tempo; só aparece se for rendimento de verdade.
    if (i.kind === "cdi" && !cdiIsReal(i.signal?.data)) return false;
    if (!state.tlFilter) return true;
    if (state.tlFilter === "signal") return Boolean(i.signal);
    return i.kind === state.tlFilter;
  });
  const shown = items.slice(0, 300);
  const out = [];
  let day = "";
  for (const item of shown) {
    const key = brasiliaDayKey(item.occurredAt);
    if (key !== day) {
      day = key;
      out.push(el("li", { class: "tl-day" }, dayLabel(item.occurredAt)));
    }
    out.push(timelineRow(item));
  }
  if (!out.length) out.push(el("li", { class: "tl-empty" }, "Nada por aqui ainda."));
  els.linha.replaceChildren(...out);
  els.maisLinha.hidden = state.cursor.done || state.example || state.legacy;
}

function timelineRow(item) {
  const d = describeItem(item);
  return el("li", { class: `tl${state.freshIds.has(item.id) ? " fresh" : ""}` }, [
    el("span", { class: `tl-icon ${d.tone}` }, svg(d.icon)),
    el("div", { class: "tl-body" }, [el("div", { class: "tl-title" }, d.title), d.text ? el("div", { class: "tl-text" }, d.text) : null]),
    el("time", { class: "tl-time", datetime: item.occurredAt.toISOString() }, clock(item.occurredAt)),
  ]);
}

/** Frase de cada item da linha do tempo. */
function describeItem(item) {
  const q = quoteOf(item.symbol);
  if (item.signal) {
    const d = item.signal.data;
    const where = item.symbol || "todos os pares";
    if (item.kind === "regime") {
      const r = REGIME_TEXT[d.state] || { label: d.state, tone: "flat" };
      const parts = [d.price && `preço ${formatQuotePrice(d.price)}`, d.ma_long && `média ${d.ma_long_period || 200}d ${formatQuotePrice(d.ma_long)}`, d.ma_slope_pct != null && `inclinação ${formatSignedPercent(d.ma_slope_pct)}`, d.adx && `ADX ${String(d.adx).replace(".", ",")}`].filter(Boolean);
      return { icon: "i-wave", tone: r.tone === "up" ? "up" : r.tone === "down" ? "down" : "info", title: `Mercado em ${r.label.toLowerCase()} · ${where}`, text: parts.join(" · ") };
    }
    if (item.kind === "news_brake") {
      const action = { alert: "Alerta de notícia", block: d.enforced ? "Freio bloqueou compras novas" : "Freio bloquearia compras novas (só registro)", release: "Freio liberado" }[d.action] || "Freio de notícias";
      const text = [d.headline, d.source && `fonte: ${d.source}`, d.target && `alvo: ${d.target}`, d.value_usd && `US$ ${Number(d.value_usd).toLocaleString("pt-BR")}`, d.reason].filter(Boolean).join(" · ");
      return { icon: "i-brake", tone: d.action === "release" ? "up" : d.enforced && d.action === "block" ? "down" : "warn", title: `${action} · ${where}`, text };
    }
    if (item.kind === GARIMPO_KIND) {
      const n = (d.trades || []).length;
      return { icon: "i-coins", tone: "accent", title: `Garimpo · ${where}`, text: n ? `${n} ${n === 1 ? "operação" : "operações"} no dia` : "sem compra nem venda no dia" };
    }
    const cq = d.quote || q;
    return { icon: "i-coins", tone: "accent", title: `CDI simulado · ${where}`, text: [d.idle_quote != null && `${formatMoney(d.idle_quote, cq)} parados`, d.yield_quote != null && `renderam ${formatMoney(d.yield_quote, cq)}`, d.accrued_quote != null && `acumulado ${formatMoney(d.accrued_quote, cq)}`, d.annual_rate_pct && `${String(d.annual_rate_pct).replace(".", ",")}% ao ano`].filter(Boolean).join(" · ") };
  }
  const r = item.record;
  if (item.kind === "trade") {
    const pnl = r.pnlQuote ?? 0;
    return {
      icon: pnl >= 0 ? "i-check" : "i-x",
      tone: pnl >= 0 ? "up" : "down",
      title: `Trade fechado · ${r.symbol} ${formatMoney(pnl, q, { signed: true })}`,
      text: [`${r.positionSide === "short" ? "Vendido" : "Comprado"} a ${formatQuotePrice(r.entryPrice)}, saiu a ${formatQuotePrice(r.exitPrice)}${r.pnlPercent != null ? ` (${formatSignedPercent(r.pnlPercent)})` : ""}`, formatCloseReason(r.closeReason), r.strategy].filter((x) => x && x !== "—").join(" · "),
    };
  }
  const dead = /reject|cancel|expired/i.test(r.status);
  const role = String(r.role || "").toLowerCase();
  const sim = r.simulated || r.mode === "dry_run" ? " simulada" : "";
  let title = `${formatRole(role)} · ${r.symbol}`;
  let icon = "i-info";
  let t = "info";
  let text = [];
  if (role === "entry") {
    const short = r.positionSide === "short";
    title = `${short ? "Venda" : "Compra"}${sim} · ${r.symbol}`;
    icon = short ? "i-exit" : "i-entry";
    t = "up";
    text.push(`${r.quantity != null ? `${String(+r.quantity.toFixed(8)).replace(".", ",")} a ` : ""}${formatQuotePrice(r.price)}`);
  } else if (role === "stop") {
    title = `Stop colocado · ${r.symbol}`;
    icon = "i-shield";
    t = "warn";
    text.push(`em ${formatQuotePrice(r.stopPrice ?? r.price)}`);
  } else if (role === "take_profit") {
    title = `Alvo colocado · ${r.symbol}`;
    icon = "i-flag";
    t = "accent";
    text.push(`em ${formatQuotePrice(r.price ?? r.stopPrice)}`);
  } else if (role === "exit" || role === "flatten") {
    title = `${role === "flatten" ? "Zeragem" : "Saída"}${sim} · ${r.symbol}`;
    icon = "i-exit";
    t = "info";
    if (r.price) text.push(`a ${formatQuotePrice(r.price)}`);
  }
  if (dead) {
    t = "down";
    text.unshift(formatStatus(r.status));
  }
  if (r.strategy) text.push(r.strategy);
  if (r.market) text.push(formatMarket(r.market));
  return { icon, tone: t, title, text: text.join(" · ") };
}

/* ---------- tabela de trades ---------- */

function renderTable() {
  const orders = new Map();
  for (const item of state.timeline) {
    if (item.kind === "order" && item.record?.clientOrderId) orders.set(item.record.clientOrderId, item.record);
  }
  const all = state.timeline.filter((i) => i.kind === "trade").map((i) => {
    const r = i.record;
    const entry = r.entryClientOrderId ? orders.get(r.entryClientOrderId) : null;
    return { ...r, duration: entry?.occurredAt ? r.occurredAt - entry.occurredAt : null };
  });
  const symbols = [...new Set(all.map((r) => r.symbol))].sort();
  const current = els.filtroParTabela.value;
  els.filtroParTabela.replaceChildren(el("option", { value: "" }, "Todos"), ...symbols.map((s) => el("option", { value: s }, s)));
  els.filtroParTabela.value = symbols.includes(current) ? current : "";
  state.tableSymbol = els.filtroParTabela.value;

  const rows = all.filter((r) => !state.tableSymbol || r.symbol === state.tableSymbol);
  const { key, dir } = state.tableSort;
  const val = (r) => ({ time: r.occurredAt?.getTime() ?? 0, symbol: r.symbol, pnl: r.pnlQuote ?? 0, pct: r.pnlPercent ?? 0, duration: r.duration ?? -1 })[key];
  rows.sort((a, b) => {
    const x = val(a);
    const y = val(b);
    const c = typeof x === "string" ? x.localeCompare(y) : x - y;
    return dir === "asc" ? c : -c;
  });
  for (const b of els.tabela.querySelectorAll("th button")) b.dataset.dir = b.dataset.sort === key ? dir : "";

  const body = rows.slice(0, 500).map((r) => {
    const q = quoteOf(r.symbol);
    return el("tr", {}, [
      el("td", { class: "mono" }, formatWhen(r.occurredAt)),
      el("td", {}, r.symbol),
      el("td", {}, r.positionSide === "short" ? "Vendido" : "Comprado"),
      el("td", { class: "num" }, formatQuotePrice(r.entryPrice)),
      el("td", { class: "num" }, formatQuotePrice(r.exitPrice)),
      el("td", { class: `num ${tone(r.pnlQuote)}` }, formatMoney(r.pnlQuote, q, { signed: true })),
      el("td", { class: `num ${tone(r.pnlPercent)}` }, formatSignedPercent(r.pnlPercent)),
      el("td", {}, formatCloseReason(r.closeReason)),
      el("td", { class: "num" }, r.duration != null ? formatDuration(r.duration) || "—" : "—"),
    ]);
  });
  if (!body.length) body.push(el("tr", {}, el("td", { colspan: "9", class: "faint" }, "Nenhum trade fechado.")));
  els.tabela.querySelector("tbody").replaceChildren(...body);
  const more = state.cursor.done ? "" : " Há trades mais antigos: use Carregar mais antigos na linha do tempo.";
  els.notaTabela.textContent = `${rows.length} trades${rows.length > 500 ? ", mostrando os 500 primeiros da ordem escolhida" : ""}. Resultado com a estimativa de taxa quando o bot a inclui.${more}`;
}

/* ---------- glossário e utilidades ---------- */

function renderGlossary() {
  els.glossario.replaceChildren(...GLOSSARY.map((g) => el("div", {}, [el("dt", {}, g.term), el("dd", {}, g.text)])));
}

const clockFormat = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });
const whenFormat = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const dayFormat = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", weekday: "long", day: "2-digit", month: "long" });

function clock(date) {
  return clockFormat.format(date);
}

function formatWhen(date) {
  return date instanceof Date && !Number.isNaN(date.getTime()) ? whenFormat.format(date) : "—";
}

function dayLabel(date) {
  const key = brasiliaDayKey(date);
  const today = brasiliaDayKey(new Date());
  const yesterday = brasiliaDayKey(new Date(Date.now() - 86_400_000));
  if (key === today) return "Hoje";
  if (key === yesterday) return "Ontem";
  return dayFormat.format(date);
}

function tone(value) {
  if (value == null || !Number.isFinite(Number(value)) || Number(value) === 0) return "";
  return Number(value) > 0 ? "gain" : "loss";
}

function chip(text, cls = "", icon = "", title = "") {
  return el("span", { class: `chip ${cls}`, title: title || null }, [icon ? svg(icon) : null, text]);
}

function svg(id) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  node.setAttribute("class", "icon");
  node.setAttribute("aria-hidden", "true");
  const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
  use.setAttribute("href", `#${id}`);
  node.append(use);
  return node;
}

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value == null || value === false) continue;
    if (key === "class") node.className = value;
    else node.setAttribute(key, String(value));
  }
  const list = Array.isArray(children) ? children : [children];
  for (const child of list) {
    if (child == null || child === false || child === "") continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

// Por último, depois de todas as constantes do módulo existirem.
boot();
