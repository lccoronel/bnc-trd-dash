/**
 * Tela do painel em tempo real. Toda conta fica em live.js e chart-math.js;
 * aqui só se busca, guarda o estado e monta o HTML.
 */
import { normalizeBaseUrl } from "./api.js";
import { INTERVALS, ZONE_TEXT, bandPosition, band, fetchKlines, markersFor, planFor, sma } from "./chart-math.js";
import { brasiliaDayKey, versionLabel } from "./explain.js";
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
  caixaState,
  travasState,
  fetchOverview,
  fetchTimeline,
  garimpoPockets,
  topSummary,
  withoutCdi,
  garimpoTrades,
  AVISO_KIND,
  avisoRows,
  splitAvisos,
  mergeTimeline,
  newestTime,
  normalizeOverview,
  normalizeTimelineItem,
  quoteOf,
  signalsFor,
  unrealized,
} from "./live.js";
import { BNB_BUY, BNB_KIND, BNB_MIN, bnbSizeRange, bnbState, bnbStatus, bnbTransactions, leftover, mareReturned } from "./bnb.js";
import { FAROL_AVISO_KIND, FAROL_KIND, farolBuyCheck, farolCoins, farolMoney, farolSale, farolTrades, netPrice } from "./farol.js";
import { sampleCandles, sampleLive } from "./sample-live.js";
import { DEFAULT_TAB, TABS, buyingState, tabBadges, tabFromHash, tabFromKey } from "./tabs.js";
import {
  HALT,
  HALT_CONFIRM_WORD,
  RESUME,
  RESUME_CONFIRM_WORD,
  postHaltCommand,
  readReadKey,
  writeReadKey,
  LIVE_CONFIRM_WORD,
  confirmWordFor,
  FAROL_BUY,
  FAROL_SELL,
  GARIMPO_BUY,
  MARE_SELL,
  MIN_ORDER_QUOTE,
  checkOrderSize,
  commandStatusText,
  estimateManualBuy,
  estimateManualSale,
  estimateMareSale,
  needsConfirmWord,
  newCommandId,
  postOrderSizeCommand,
  manualBuyCheck,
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
  garimpoAvisos: $("#garimpo-avisos"),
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
  maisLinha: $("#mais-linha"),
  tabela: $("#tabela-trades"),
  filtroParTabela: $("#filtro-par-tabela"),
  notaTabela: $("#nota-tabela"),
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
  vendaPalavraRotulo: $("#venda-palavra-rotulo"),
  vendaPalavra: $("#venda-palavra"),
  vendaEstado: $("#venda-estado"),
  vendaErro: $("#venda-erro"),
  vendaConfirmar: $("#venda-confirmar"),
  vendaFechar: $("#venda-fechar"),
  vendaEsquecerChave: $("#venda-esquecer-chave"),
  topo: $("#topo"),
  abas: $("#abas"),
  comum: $("#comum"),
  comprasEstado: $("#compras-estado"),
  parar: $("#botao-parar"),
  modulos: $("#modulos"),
  mareValor: $("#mare-valor"),
  mareAvisos: $("#mare-avisos"),
  garimpoValor: $("#garimpo-valor"),
  caixaNota: $("#caixa-nota"),
  garimpoDica: $("#garimpo-dica"),
  farolVazio: $("#farol-vazio"),
  farolConteudo: $("#farol-conteudo"),
  farolDica: $("#farol-dica"),
  farolResumo: $("#farol-resumo"),
  farolMoedas: $("#farol-moedas"),
  farolTransacoes: $("#farol-transacoes"),
  farolAvisos: $("#farol-avisos"),
  bnbVazio: $("#bnb-vazio"),
  bnbConteudo: $("#bnb-conteudo"),
  bnbAviso: $("#bnb-aviso"),
  bnbResumo: $("#bnb-resumo"),
  bnbMin: $("#bnb-min"),
  bnbBuy: $("#bnb-buy"),
  bnbNota: $("#bnb-nota"),
  bnbTransacoes: $("#bnb-transacoes"),
  bnbTotal: $("#bnb-total"),
  bnbMais: $("#bnb-mais"),
  valor: $("#valor-compra"),
  valorRotulo: $("#valor-rotulo"),
  valorTitulo: $("#valor-titulo"),
  valorResumo: $("#valor-resumo"),
  valorCampo: $("#valor-campo"),
  valorAjuda: $("#valor-ajuda"),
  valorChaveCampo: $("#valor-chave-campo"),
  valorChave: $("#valor-chave"),
  valorLembrar: $("#valor-lembrar"),
  valorEstado: $("#valor-estado"),
  valorErro: $("#valor-erro"),
  valorConfirmar: $("#valor-confirmar"),
  valorFechar: $("#valor-fechar"),
  travas: $("#travas"),
  travasTitulo: $("#travas-titulo"),
  travasResumo: $("#travas-resumo"),
  travasChaveCampo: $("#travas-chave-campo"),
  travasChave: $("#travas-chave"),
  travasLembrar: $("#travas-lembrar"),
  travasPalavra: $("#travas-palavra"),
  travasPalavraRotulo: $("#travas-palavra-rotulo"),
  travasEstado: $("#travas-estado"),
  travasErro: $("#travas-erro"),
  travasConfirmar: $("#travas-confirmar"),
  travasFechar: $("#travas-fechar"),
  senha: $("#senha"),
  senhaCampo: $("#senha-campo"),
  senhaSalvar: $("#senha-salvar"),
  senhaEsquecer: $("#senha-esquecer"),
  senhaFechar: $("#senha-fechar"),
};

const state = {
  tab: DEFAULT_TAB,
  apiBaseUrl: "",
  urlOrigin: "none",
  example: false,
  // O painel só mostra o bot real. O simulado foi desligado em 25/12/2026.
  mode: "live",
  overview: null,
  timeline: [],
  garimpoTimeline: [], // sinais do Garimpo: a API só manda quando pedido com kinds=garimpo
  avisoTimeline: [], // avisos do Garimpo no Telegram: a API só manda quando pedido com kinds=garimpo_aviso
  farolTimeline: [], // sinais do Farol: pedidos com kinds=farol
  farolAvisoTimeline: [], // avisos do Farol: pedidos com kinds=farol_aviso
  bnbTimeline: [], // sinais da reserva de BNB: pedidos com kinds=bnb
  bnbCursor: { before: null, beforeId: "", done: true },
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
  tableSort: { key: "time", dir: "desc" },
  tableSymbol: "",
  daily: new Map(), // "SYMBOL|market" → { candles, source }
  chartCandles: null,
  chartSource: "",
  chartError: "",
  controller: null,
  pockets: [], // bolsos do Garimpo como estão na tela, para o botão de venda
  sale: null, // venda manual aberta no diálogo: { id, symbol, sliceId, mode, sent, done, controller }
  size: null, // troca do valor de compra aberta no diálogo: { id, module, value, mode, sent, done, controller }
  halt: null, // parar tudo ou retomar aberto no diálogo: { id, kind, sent, done, controller }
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
  els.maisLinha.addEventListener("click", loadOlder);
  els.garimpoBolsos.addEventListener("click", (event) => {
    const buy = event.target.closest("button[data-buy-symbol]");
    if (buy) return openBuy(buy.dataset.buySymbol);
    const button = event.target.closest("button[data-sell-slice]");
    if (button) openSale(button.dataset.sellSymbol, button.dataset.sellSlice);
  });
  els.farolMoedas.addEventListener("click", (event) => {
    const buy = event.target.closest("button[data-farol-buy]");
    if (buy) return openFarolBuy(buy.dataset.farolBuy);
    const sell = event.target.closest("button[data-farol-sell]");
    if (sell) openFarolSale(sell.dataset.farolSell);
  });
  els.vendaConfirmar.addEventListener("click", confirmSale);
  els.travasConfirmar.addEventListener("click", confirmHalt);
  els.travasFechar.addEventListener("click", closeHalt);
  els.travas.addEventListener("close", closeHalt);
  els.senhaSalvar.addEventListener("click", saveReadKey);
  els.senhaEsquecer.addEventListener("click", () => {
    writeReadKey("");
    els.senhaCampo.value = "";
    els.senha.close();
    poll(true);
  });
  els.senhaFechar.addEventListener("click", () => els.senha.close());
  els.vendaFechar.addEventListener("click", () => els.venda.close());
  els.vendaEsquecerChave.addEventListener("click", () => {
    writeCommandKey("");
    els.vendaChave.value = "";
    renderSaleKey();
  });
  els.venda.addEventListener("close", closeSale);
  els.bnbMais.addEventListener("click", loadOlderBnb);
  for (const box of [els.mareValor, els.garimpoValor, els.bnbMin, els.bnbBuy]) {
    box.addEventListener("click", (event) => {
      const button = event.target.closest("button[data-order-size]");
      if (button) openOrderSize(button.dataset.orderSize);
    });
  }
  els.parar.addEventListener("click", () => openHalt(els.parar.dataset.kind === RESUME ? RESUME : HALT));
  els.modulos.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-open-tab]");
    if (button) goToTab(button.dataset.openTab, { focus: true });
  });
  els.abas.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-tab]");
    if (button) goToTab(button.dataset.tab);
  });
  els.abas.addEventListener("keydown", (event) => {
    const next = tabFromKey(state.tab, event.key);
    if (!next) return;
    event.preventDefault();
    goToTab(next, { focus: true });
  });
  // O endereço guarda a aba (#garimpo): dá para favoritar e o Voltar do navegador funciona.
  window.addEventListener("hashchange", () => {
    if (!location.hash) showTab(DEFAULT_TAB);
    else if (tabFromHash(location.hash)) showTab(tabFromHash(location.hash));
  });
  // A altura do topo muda com a tela; os saltos para uma seção param logo abaixo dele.
  new ResizeObserver(() => document.documentElement.style.setProperty("--topo", `${els.topo.offsetHeight}px`)).observe(els.topo);
  els.valorConfirmar.addEventListener("click", confirmOrderSize);
  els.valorFechar.addEventListener("click", () => els.valor.close());
  els.valor.addEventListener("close", closeOrderSize);
  els.valorCampo.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      confirmOrderSize();
    }
  });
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
    const sell = event.target.closest("button[data-mare-sell]");
    if (sell) {
      event.stopPropagation();
      openMareSale(sell.dataset.mareSell);
      return;
    }
    const card = event.target.closest("[data-symbol]");
    if (!card || event.target.closest("a")) return;
    openPairChart(card.dataset.symbol);
  });
  els.pares.addEventListener("keydown", (event) => {
    const card = event.target.closest("[data-symbol]");
    if (!card || (event.key !== "Enter" && event.key !== " ")) return;
    if (event.target.closest("button, a")) return;
    event.preventDefault();
    openPairChart(card.dataset.symbol);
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

  renderSource();
  renderIntervals();
  renderCommon();
  showTab(tabFromHash(location.hash) || DEFAULT_TAB);
  setInterval(tick, 1000);
  poll(true);
}

/* ---------- abas ---------- */

function goToTab(id, { focus = false } = {}) {
  showTab(id);
  if (tabFromHash(location.hash) !== id) location.hash = id;
  if (focus) els.abas.querySelector(`[data-tab="${id}"]`).focus({ preventScroll: true });
}

function showTab(id) {
  const changed = state.tab !== id;
  state.tab = id;
  for (const { id: tab } of TABS) {
    const on = tab === id;
    const button = els.abas.querySelector(`[data-tab="${tab}"]`);
    button.setAttribute("aria-selected", String(on));
    button.tabIndex = on ? 0 : -1;
    $(`#painel-${tab}`).hidden = !on;
  }
  if (!changed) return;
  window.scrollTo({ top: 0, behavior: "instant" });
  // Os gráficos medem a tela ao desenhar, então só são feitos com a aba deles aberta.
  if (!state.overview) return;
  if (id === "mare") renderPerformance();
  if (id === "resumo") {
    const pair = pairList().find((p) => p.symbol === state.selected);
    if (pair) drawPriceChart(pair, INTERVALS.find((i) => i.id === state.interval));
  }
}

/** Quantidade de compras abertas e ponto de atenção ao lado do nome de cada módulo. */
function renderTabBadges(open) {
  const ov = state.overview;
  const badges = tabBadges({
    open,
    stale: ov.positions.filter((p) => p.stale).map((p) => p.symbol),
    brakes: activeBrakes().map((b) => b.symbol),
    frozen: currentFarol().filter((c) => c.frozen).map((c) => c.symbol),
    bnb: bnbAlert(),
  });
  for (const [id, b] of Object.entries(badges)) {
    const badge = els.abas.querySelector(`[data-tab="${id}"] .tab-badge`);
    const label = [b.count ? `${formatCount(b.count)} ${b.count === 1 ? "compra aberta" : "compras abertas"}` : "", b.alert ? `atenção: ${b.alert}` : ""].filter(Boolean).join("; ");
    badge.hidden = !label;
    badge.dataset.alert = String(Boolean(b.alert));
    badge.title = label;
    badge.replaceChildren(el("span", { "aria-hidden": "true" }, b.count ? formatCount(b.count) : "!"), el("span", { class: "sr-only" }, ` (${label})`));
  }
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
  state.avisoTimeline = [];
  state.farolTimeline = [];
  state.farolAvisoTimeline = [];
  state.bnbTimeline = [];
  state.bnbCursor = { before: null, beforeId: "", done: true };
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
  const apart = [GARIMPO_KIND, AVISO_KIND, FAROL_KIND, FAROL_AVISO_KIND, BNB_KIND];
  state.timeline = items.filter((i) => !apart.includes(i.kind));
  state.farolTimeline = items.filter((i) => i.kind === FAROL_KIND);
  state.bnbTimeline = items.filter((i) => i.kind === BNB_KIND);
  state.bnbCursor = { before: null, beforeId: "", done: true };
  state.farolAvisoTimeline = items.filter((i) => i.kind === FAROL_AVISO_KIND);
  state.garimpoTimeline = items.filter((i) => i.kind === GARIMPO_KIND);
  state.avisoTimeline = items.filter((i) => i.kind === AVISO_KIND);
  state.cursor = { before: null, beforeId: "", done: true };
  state.legacy = false;
}

async function loadLive(signal) {
  if (!state.apiBaseUrl) throw new Error("Configure o endereço da API em Conexão com a API.");
  const first = !state.overview;
  const result = await fetchOverview(state.apiBaseUrl, { mode: state.mode, signal, readKey: readReadKey() });
  const previousIds = new Set(state.timeline.map((i) => i.id));
  state.overview = result.overview;
  state.legacy = result.overview.source === "legacy";
  if (state.legacy) {
    state.timeline = result.timeline;
    state.cursor = { before: null, beforeId: "", done: true };
  } else if (first || !state.timeline.length) {
    const page = await fetchTimeline(state.apiBaseUrl, { readKey: readReadKey(), mode: state.overview.mode, limit: 1000, signal });
    state.timeline = page.items;
    state.cursor = { before: page.nextBefore, beforeId: page.nextBeforeId, done: !page.nextBefore };
  } else {
    const after = newestTime(state.timeline);
    const page = await fetchTimeline(state.apiBaseUrl, { readKey: readReadKey(), mode: state.overview.mode, after, limit: 200, signal });
    state.timeline = mergeTimeline(state.timeline, page.items, 5000);
  }
  state.freshIds = first ? new Set() : new Set(state.timeline.filter((i) => !previousIds.has(i.id)).map((i) => i.id));
  if (!state.legacy) await loadGarimpo(signal);
  if (!state.legacy) await loadAvisos(signal);
  if (!state.legacy) await loadFarol(signal);
  if (!state.legacy) await loadBnb(signal);
}

/** Até quantas páginas do histórico de BNB a primeira carga busca; o resto vem no botão. */
const BNB_PAGES = 3;
const BNB_MAX_ITEMS = 50_000;
/** Sinal que o bot só conseguiu mandar depois chega com a hora antiga: cada busca volta um pouco no tempo. */
const BNB_OVERLAP_MS = 60 * 60 * 1000;

function bnbPage(opts) {
  return fetchTimeline(state.apiBaseUrl, { readKey: readReadKey(), mode: state.overview.mode, kinds: [BNB_KIND], limit: 1000, ...opts });
}

/** Histórico de BNB, à parte da linha do tempo. API que não conhece o kind deixa a lista vazia. */
async function loadBnb(signal) {
  if (!state.overview.signals.some((s) => s.kind === BNB_KIND) && !state.bnbTimeline.length) return;
  try {
    const newest = newestTime(state.bnbTimeline);
    if (newest) {
      const got = await bnbPage({ after: new Date(newest.getTime() - BNB_OVERLAP_MS), signal });
      state.bnbTimeline = mergeTimeline(state.bnbTimeline, got.items, BNB_MAX_ITEMS);
      return;
    }
    state.bnbCursor = { before: null, beforeId: "", done: false };
    for (let i = 0; i < BNB_PAGES && !state.bnbCursor.done; i++) await nextBnbPage(signal);
  } catch (error) {
    if (error?.name === "AbortError") throw error;
  }
}

async function nextBnbPage(signal) {
  const got = await bnbPage({ before: state.bnbCursor.before, beforeId: state.bnbCursor.beforeId, signal });
  state.bnbTimeline = mergeTimeline(state.bnbTimeline, got.items, BNB_MAX_ITEMS);
  state.bnbCursor = { before: got.nextBefore, beforeId: got.nextBeforeId, done: !got.nextBefore };
}

async function loadOlderBnb() {
  if (state.bnbCursor.done || state.example || state.legacy) return;
  els.bnbMais.disabled = true;
  try {
    await nextBnbPage();
    renderBnb();
  } catch (error) {
    state.error = error;
    renderNotices();
  } finally {
    els.bnbMais.disabled = false;
  }
}

/** Até quantas páginas do histórico do Farol a primeira carga busca. */
const FAROL_PAGES = 3;

/**
 * Livros e avisos do Farol, à parte da linha do tempo principal. Se a API ainda
 * não conhece os kinds, o painel segue sem o histórico.
 */
async function loadFarol(signal) {
  if (!state.overview.signals.some((s) => s.kind === FAROL_KIND) && !state.farolTimeline.length) return;
  const page = (kind, opts) => fetchTimeline(state.apiBaseUrl, { readKey: readReadKey(), mode: state.overview.mode, kinds: [kind], signal, ...opts });
  const update = async (key, kind, pages) => {
    const after = newestTime(state[key]);
    if (after) {
      state[key] = mergeTimeline(state[key], (await page(kind, { after, limit: 200 })).items, 5000);
      return;
    }
    let before = null;
    let beforeId = "";
    for (let i = 0; i < pages; i++) {
      const got = await page(kind, { before, beforeId, limit: 1000 });
      state[key] = mergeTimeline(state[key], got.items, 5000);
      if (!got.nextBefore) return;
      before = got.nextBefore;
      beforeId = got.nextBeforeId;
    }
  };
  try {
    await update("farolTimeline", FAROL_KIND, FAROL_PAGES);
    await update("farolAvisoTimeline", FAROL_AVISO_KIND, 1);
  } catch (error) {
    if (error?.name === "AbortError") throw error;
  }
}

/**
 * Avisos do Garimpo que o bot mandou no Telegram. Se a API ainda não conhece
 * o kind garimpo_aviso, o painel segue sem a lista.
 */
async function loadAvisos(signal) {
  const hasPockets = state.overview.signals.some((s) => s.kind === GARIMPO_KIND);
  if (!hasPockets && !state.avisoTimeline.length) return;
  try {
    const after = newestTime(state.avisoTimeline);
    const page = await fetchTimeline(state.apiBaseUrl, { readKey: readReadKey(), mode: state.overview.mode, kinds: [AVISO_KIND], after, limit: after ? 200 : 500, signal });
    state.avisoTimeline = mergeTimeline(state.avisoTimeline, page.items, 2000);
  } catch (error) {
    if (error?.name === "AbortError") throw error;
  }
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
    const page = await fetchTimeline(state.apiBaseUrl, { readKey: readReadKey(), mode: state.overview.mode, kinds: [GARIMPO_KIND], after, limit: after ? 200 : 1000, signal });
    state.garimpoTimeline = mergeTimeline(state.garimpoTimeline, page.items, 5000);
  } catch (error) {
    if (error?.name === "AbortError") throw error;
  }
}

async function loadOlder() {
  if (state.cursor.done || state.example || state.legacy) return;
  els.maisLinha.disabled = true;
  try {
    const page = await fetchTimeline(state.apiBaseUrl, { readKey: readReadKey(),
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
  // O lucro do Farol usa o preço de agora mesmo se a moeda ainda não está nos pares da visão geral.
  for (const c of currentFarol()) if (!pairs.some((p) => p.symbol === c.symbol && p.market === "spot")) pairs.push({ symbol: c.symbol, market: "spot" });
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
  renderFarol();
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
  renderCommon();
  renderKpis();
  renderCaixa();
  renderPairs();
  renderGarimpo();
  renderFarol();
  renderBnb();
  renderChartTabs();
  renderPerformance();
  renderTimeline();
  renderTable();
}

function renderEmpty() {
  const waiting = () => el("p", { class: "waiting" }, "Sem dados ainda.");
  els.kpis.replaceChildren(waiting());
  els.modulos.replaceChildren();
  els.pares.replaceChildren(waiting());
  els.garimpoBolsos.replaceChildren(waiting());
  renderCommon();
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
  // A versão vem antes do modo para caber sempre na tela do celular.
  const mode = chip(formatMode(ov.mode), "chip-accent", "i-cpu");
  if (!inst) nodes.push(mode);
  if (inst) {
    const v = versionLabel(inst);
    nodes.push(v.url ? el("span", { class: "chip", title: v.title || null }, [el("a", { href: v.url, target: "_blank", rel: "noopener" }, v.label)]) : chip(v.label, "", "", v.title));
    nodes.push(mode);
    if (ov.online && inst.startedAt) nodes.push(chip(`rodando ${formatDuration(now - inst.startedAt) || "agora"}`, "", "i-clock"));
    if (ov.online) nodes.push(chip(`último sinal ${formatAgo(inst.lastSeen, now)}`, "", "i-pulse"));
  }
  els.status.replaceChildren(...nodes);
}

function renderNotices() {
  const out = [];
  const ov = state.overview;
  if (state.example) {
    out.push(notice("info", "i-info", "Dados de exemplo", "Inventados para mostrar a tela, inclusive estado do mercado, freio de notícias e CDI, que o bot ainda não manda. Não são operações do bot.", state.apiBaseUrl ? ["Ver dados reais", () => setExample(false)] : null));
  }
  if (state.error?.status === 401 && state.mode === "live") {
    out.push(notice("warn", "i-alert", "O modo real pede a senha", "Os dados de dinheiro de verdade não são públicos. Digite a senha de leitura do painel para ver.", ["Digitar a senha", openReadKey]));
  } else if (state.error) {
    const when = state.lastOk ? ` Os números abaixo são de ${formatAgo(state.lastOk)}.` : "";
    out.push(notice("danger", "i-alert", "Não deu para atualizar", `${state.error.message || state.error}${when}`, ["Tentar de novo", () => poll(true)]));
  }
  if (ov) out.push(...travasNotice(ov));
  if (ov && state.legacy) {
    out.push(notice("info", "i-info", "Modo compatível", "A API publicada ainda não tem as rotas novas, então o painel monta tudo com as rotas antigas. Os sinais de mercado, freio e CDI aparecem depois do deploy da API nova."));
  }
  if (ov && ov.instance && !ov.online && !state.example) {
    out.push(notice("warn", "i-alert", "O bot não está mandando sinal de vida", `O último heartbeat chegou ${formatAgo(ov.instance.lastSeen)}. Sem o bot no ar não entram ordens novas, e ninguém vende pelo stop.`));
  }
  els.avisos.replaceChildren(...out);
  // Os avisos da Maré aparecem no Resumo e na aba dela, não nas dos outros módulos.
  for (const box of document.querySelectorAll("[data-module-notices]")) box.replaceChildren(...mareNotices());
}

/** Pares da Maré com o freio de notícias bloqueando, ou que bloquearia se não estivesse só registrando. */
function activeBrakes() {
  return pairList()
    .map((pair) => ({ symbol: pair.symbol, brake: brakeState(signalsFor(state.overview.signals, pair.symbol).news_brake) }))
    .filter((x) => x.brake.state === "blocking" || x.brake.state === "would_block");
}

function mareNotices() {
  if (!state.overview) return [];
  const out = [];
  const stale = state.overview.positions.filter((p) => p.stale);
  if (stale.length) {
    out.push(notice("warn", "i-alert", `Maré: ${stale.length === 1 ? "uma posição" : `${stale.length} posições`} talvez não exista mais`, `${stale.map((p) => p.symbol).join(", ")}: ${STALE_TEXT[stale[0].staleReason] || "entrada antiga sem saída registrada."} Elas ficam fora do resultado aberto.`));
  }
  for (const { symbol, brake } of activeBrakes()) {
    const d = brake.signal.data;
    const what = brake.state === "blocking" ? "bloqueia compras novas" : "bloquearia compras novas (ainda só registra)";
    out.push(notice(brake.state === "blocking" ? "danger" : "warn", "i-brake", `Freio de notícias em ${symbol}: ${what}`, `${d.headline || "Notícia grave"}${d.source ? ` (${d.source})` : ""}${brake.until ? `. Solta ${formatWhen(brake.until)} se não vier outra notícia grave.` : "."}`));
  }
  return out;
}

/** Aviso só quando as travas seguram as compras. O dia a dia delas fica na faixa do topo. */
function travasNotice(ov) {
  const t = travasState(ov.signals);
  const id = buyingState(t).id;
  if (id === "paused") {
    return [notice("danger", "i-alert", "Compras paradas nos três módulos", `Nenhuma compra nova sai; as vendas continuam.${t.pausedWhy ? ` Motivo: ${t.pausedWhy}.` : ""} Para voltar, use Retomar no topo.`)];
  }
  if (id === "loss") {
    return [notice("warn", "i-alert", "Perda do dia no limite", "As compras dos três módulos param até amanhã; as vendas continuam.")];
  }
  return [];
}

/** Faixa do topo, igual em todas as abas: caixa do bot, saldo na Binance, travas do dia e Parar tudo. */
function renderCommon() {
  const signals = state.overview?.signals || [];
  const t = travasState(signals);
  const c = currentCaixa();
  const acct = t?.account;
  const q = "BRL";
  const fact = (label, value, detail, cls = "", title = "") =>
    el("div", { title: title || null }, [
      el("dt", {}, label),
      el("dd", {}, [el("strong", { class: cls }, value), detail ? el("small", {}, ` ${detail}`) : null]),
    ]);
  els.comum.replaceChildren(
    fact("Caixa do bot", c ? formatMoney(c.cash, q) : "—", c ? `de ${formatMoney(c.capital, q)}` : "", c?.cash < 0 ? "loss" : "", "Quanto o bot ainda pode gastar em compras, somando os três módulos. Ele nunca passa do teto nem do saldo livre da conta."),
    fact("Na Binance", acct ? formatMoney(acct.free, acct.quote) : "—", acct ? "livres" : "", "", acct ? `Saldo da sua conta spot, lido pelo bot${acct.at ? ` ${formatAgo(acct.at)}` : ""}. Total estimado: ${formatMoney(acct.total, acct.quote)}.` : "O saldo da conta aparece aqui quando o bot real mandar a primeira leitura."),
    fact("Comprou hoje", t ? formatMoney(t.bought, q) : "—", t?.maxDailyBuy != null ? `de ${formatMoney(t.maxDailyBuy, q)}` : "", "", "Compras de hoje dos três módulos contra o teto do dia."),
    fact("Vendas de hoje", t ? formatMoney(t.realized, q, { signed: true }) : "—", t?.dailyLoss != null ? `para em ${formatMoney(-t.dailyLoss, q)}` : "", tone(t?.realized), "Resultado das vendas de hoje. Ao chegar no limite de perda, as compras param até amanhã."),
  );
  const buying = buyingState(t);
  els.comprasEstado.replaceChildren(chip(buying.label, buying.tone ? `chip-${buying.tone}` : ""));
  els.parar.dataset.kind = buying.id === "paused" ? RESUME : HALT;
  els.parar.textContent = buying.id === "paused" ? "Retomar" : "Parar tudo";
}

function openReadKey() {
  els.senhaCampo.value = "";
  els.senha.showModal();
  els.senhaCampo.focus();
}

function saveReadKey() {
  const key = els.senhaCampo.value.trim();
  if (!key) return els.senhaCampo.focus();
  writeReadKey(key);
  els.senha.close();
  resetData();
  poll(true);
}

/* ---------- parar tudo e retomar (modo real) ---------- */

function openHalt(kind) {
  if (state.halt?.kind !== kind || state.halt?.done) {
    state.halt = { id: newCommandId(), kind, sent: false, done: false, controller: null };
  }
  const halt = kind === HALT;
  els.travasTitulo.textContent = halt ? "Parar todas as compras reais" : "Retomar as compras reais";
  els.travasResumo.textContent = halt
    ? "O bot real para de comprar na hora em que pegar o pedido (até 15 segundos). As vendas continuam: alvo do Garimpo, faixa e stop da Maré, alvo e stop do Farol. Para voltar, use Retomar."
    : "As compras reais voltam a valer, dentro dos tetos por ordem e por dia. Confira antes se o motivo da parada já foi resolvido.";
  els.travasPalavraRotulo.textContent = `Digite ${halt ? HALT_CONFIRM_WORD : RESUME_CONFIRM_WORD} para confirmar.`;
  els.travasPalavra.value = "";
  els.travasConfirmar.textContent = halt ? "Parar tudo" : "Retomar";
  els.travasConfirmar.disabled = state.example;
  els.travasFechar.textContent = "Cancelar";
  els.travasChaveCampo.hidden = Boolean(readCommandKey());
  els.travasEstado.textContent = state.halt.sent ? "Este pedido já foi enviado. Confirmar de novo só pergunta pelo mesmo pedido." : "";
  setHaltError(state.example ? "Estes são dados de exemplo: o pedido só funciona com a API de verdade." : "");
  els.travas.showModal();
}

function setHaltError(message) {
  els.travasErro.textContent = message;
  els.travasErro.hidden = !message;
}

async function confirmHalt() {
  const h = state.halt;
  if (!h || h.done || state.example) return;
  setHaltError("");
  const word = h.kind === HALT ? HALT_CONFIRM_WORD : RESUME_CONFIRM_WORD;
  if (els.travasPalavra.value.trim().toUpperCase() !== word) {
    setHaltError(`Digite ${word} para confirmar.`);
    els.travasPalavra.focus();
    return;
  }
  const key = readCommandKey() || els.travasChave.value.trim();
  if (!key) {
    setHaltError("Digite a chave do painel.");
    els.travasChave.focus();
    return;
  }
  h.controller?.abort();
  const controller = new AbortController();
  h.controller = controller;
  els.travasConfirmar.disabled = true;
  els.travasEstado.textContent = "Enviando o pedido…";
  try {
    const sent = await postHaltCommand(state.apiBaseUrl, key, { id: h.id, kind: h.kind }, { signal: controller.signal });
    h.sent = true;
    if (!readCommandKey() && els.travasLembrar.checked) writeCommandKey(key);
    els.travasEstado.textContent = commandStatusText(sent);
    const final = await waitForCommand(state.apiBaseUrl, key, h.id, {
      signal: controller.signal,
      onUpdate: (cmd) => (els.travasEstado.textContent = commandStatusText(cmd)),
    });
    if (final && ["done", "failed", "expired"].includes(final.status)) {
      h.done = true;
      els.travasFechar.textContent = "Fechar";
      poll(true);
    } else {
      els.travasEstado.textContent = "O bot real ainda não respondeu. No Telegram do modo real, /parar também para tudo.";
      els.travasConfirmar.disabled = false;
    }
  } catch (error) {
    if (error?.name === "AbortError") return;
    if (error?.status === 401) {
      writeCommandKey("");
      els.travasChaveCampo.hidden = false;
    }
    setHaltError(error?.message || "Não deu para enviar o pedido.");
    els.travasEstado.textContent = h.sent ? "O pedido pode estar na API. Confirmar de novo só pergunta pelo mesmo pedido." : "";
    els.travasConfirmar.disabled = false;
  }
}

function closeHalt() {
  const h = state.halt;
  if (h && !h.sent) h.controller?.abort();
  if (els.travas.open) els.travas.close();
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
    farol: state.legacy ? [] : farolCoins(ov.signals, garimpoPrices()),
    farolTrades: farolTrades(state.farolTimeline),
    quote: q,
  });

  // O primeiro card é só do mês corrente, no horário de Brasília.
  const mo = sum.month;
  const monthName = monthLabel(mo.key);
  renderModuleKpis(sum, q, monthName);
  renderModuleCards(sum, q, monthName);
  renderTabBadges(sum.open);
  const monthTitle = `Trades fechados de ${monthName}, do dia 1 até agora (horário de Brasília). Desde o começo: ${formatMoney(sum.closed.net, q, { signed: true })}.`;

  if (!sum.hasGarimpo && !sum.hasFarol) {
    els.kpis.replaceChildren(
      kpi("i-wave", monthName, formatMoney(mo.net, q, { signed: true }), tone(mo.net), mo.closed ? `${formatMoney(mo.gains, q)} ganhos · ${formatMoney(mo.losses, q)} perdas` : `Nenhum trade fechado em ${monthName}`, null, "", monthTitle),
      kpi("i-clock", "Hoje", formatMoney(ov.today.net, q, { signed: true }), tone(ov.today.net), ov.today.closed ? `${formatCount(ov.today.closed)} trades fechados hoje` : "Nenhum trade fechado hoje"),
      kpi("i-check", "Trades fechados", formatCount(t.closed), "", t.closed ? `${formatWinRate(t.winRate) || "—"} de acerto · ${t.winning} ganhos, ${t.losing} perdas` : "Ainda sem trade fechado"),
      kpi("i-entry", "Posições abertas", formatCount(open.length), "", open.length ? (priced ? `Resultado aberto ${formatMoney(openPnl, q, { signed: true })}` : "Buscando preço…") : "Nenhuma posição aberta", null, priced ? tone(openPnl) : ""),
      kpi("i-pulse", "Última atividade", ov.lastEventAt ? formatAgo(ov.lastEventAt) : "—", "", ov.lastEventAt ? formatWhen(ov.lastEventAt) : "Nada gravado ainda"),
    );
    return;
  }

  // Os módulos juntos. A linha de baixo de cada card diz quanto vem de cada um.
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
  // Uma etiqueta por módulo que o bot tem.
  const split = (make) => el("span", { class: "kpi-split" }, [make("Maré", "mare"), sum.hasGarimpo ? make("Garimpo", "garimpo") : null, sum.hasFarol ? make("Farol", "farol") : null]);
  els.kpis.replaceChildren(
    kpi("i-wave", monthName, money(mo.net), tone(mo.net), split((name, k) => moduleChip(name, mo[k], money)), null, "", `${monthTitle} Maré: trades fechados. Garimpo e Farol: vendas do mês, sem o CDI do caixa.`),
    kpi("i-clock", "Hoje", money(d.net), tone(d.net), split((name, k) => moduleChip(name, d[k], money)), null, "", "Trades da Maré fechados hoje e vendas do Garimpo e do Farol de hoje (horário de Brasília)."),
    kpi("i-check", "Trades fechados", [formatCount(tr.count), winChip(tr.winPct)], "with-chip", split((name, k) => countChip(name, tr[k])), null, "", "No Garimpo e no Farol, cada compra vendida conta como um trade fechado. O acerto conta os trades e as vendas que fecharam no lucro."),
    kpi("i-entry", "Posições abertas", [formatCount(op.count), openChip], "with-chip", split((name, k) => (k === "garimpo" ? countChip(name, op[k], "fatia aberta", "fatias abertas") : countChip(name, op[k], "posição aberta", "posições abertas"))), null, "", "No Garimpo, cada fatia comprada conta como uma posição. O resultado aberto usa o preço de hoje."),
    kpi("i-pulse", "Última atividade", sum.last ? formatAgo(sum.last) : "—", "", split((name, k) => whenChip(name, { mare: sum.lastMare, garimpo: sum.lastGarimpo, farol: sum.lastFarol }[k])), null, "", "O número grande é a mais recente de todas. Maré: última ordem ou trade. Garimpo e Farol: última compra ou venda."),
  );
}

/** Etiqueta com o total de um módulo: verde se positivo, vermelha se negativo, neutra no zero. */
// "M" para a Maré, "G" para o Garimpo e "F" para o Farol; o nome inteiro fica no texto de passar o mouse.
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
  if (pos) blocks.push(openPositionBlock(pos, price, q, info, active && canSellMare(pos)));
  const last = lastTradeFor(pair.symbol);
  if (!pos && last) blocks.push(lastTradeBlock(last, q));
  if (!pos) {
    const waiting = mareAwaitsCross(sigs.mare);
    const text = !active
      ? "Sem posição aberta."
      : waiting
        ? `Vendida na mão pelo painel. A Maré só compra de novo depois de um fechamento diário abaixo da linha de baixo${info?.position?.lower != null ? ` (hoje ${formatQuotePrice(info.position.lower)})` : ""} e, depois, um fechamento acima da linha de cima.`
        : "Sem posição aberta. O bot espera o sinal de entrada.";
    blocks.push(el("div", { class: "pair-block" }, [
      el("div", { class: "pair-block-title" }, [svg("i-shield"), "Fora do mercado", waiting ? el("span", { class: "chip chip-warn right", title: "Depois da venda manual, a Maré espera um novo cruzamento antes de comprar" }, "esperando cruzamento") : null]),
      el("span", { class: "faint" }, text),
    ]));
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

  const parked = leftoverBlock(leftover(sigs.mare?.data, price), q);
  if (parked) blocks.push(parked);

  // CDI só aparece quando for rendimento de verdade. Hoje o bot só simula, então fica escondido.
  const cdi = sigs.cdi?.data;
  if (cdiIsReal(cdi)) blocks.push(
    el("div", { class: "pair-block" }, [
      el("div", { class: "pair-block-title" }, [svg("i-coins"), "CDI", el("span", { class: "right gain" }, cdi?.accrued_quote != null ? formatMoney(cdi.accrued_quote, cdi.quote || q, { signed: true }) : "")]),
      el("span", { class: "faint" }, `${cdi?.idle_quote != null ? `${formatMoney(cdi.idle_quote, cdi.quote || q)} parados` : ""}${cdi?.annual_rate_pct ? ` · ${String(cdi.annual_rate_pct).replace(".", ",")}% ao ano` : ""} · conta à parte, fora do resultado dos trades.`),
    ]),
  );

  return el("article", { class: `pair${pos?.stale ? " stale" : ""}`, "data-symbol": pair.symbol, "data-selected": String(state.selected === pair.symbol), tabindex: "0", title: "Ver no gráfico do Resumo" }, [head, el("div", { class: "pair-chips" }, chips), ...blocks]);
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

/** Aba Resumo: um cartão por módulo com o essencial e o botão que abre a aba dele. */
function renderModuleCards(sum, q, monthName) {
  const c = currentCaixa();
  const money = (v) => formatMoney(v, q, { signed: true });
  const cards = [
    { id: "mare", name: "Maré", what: "Média longa diária", on: true, invested: c?.mareInvested, open: ["posição aberta", "posições abertas"] },
    { id: "garimpo", name: "Garimpo", what: "Compra quedas grandes", on: sum.hasGarimpo, invested: c?.garimpoInvested, open: ["fatia aberta", "fatias abertas"] },
    { id: "farol", name: "Farol", what: "Compras curtas, decididas por você", on: sum.hasFarol, invested: c?.farolInvested, open: ["compra aberta", "compras abertas"] },
  ];
  els.modulos.replaceChildren(
    ...cards.map(({ id, name, what, on, invested, open }) => {
      const m = sum.modules[id];
      const colored = (v) => el("span", { class: tone(v) }, money(v));
      return el("article", { class: "pair pocket" }, [
        el("div", { class: "pair-head" }, [
          el("span", { class: "pair-name" }, [el("strong", {}, name), el("span", {}, what)]),
          on ? el("span", { class: "pair-price" }, [el("strong", { class: tone(m.month.net) }, money(m.month.net)), el("span", { class: "faint" }, monthName)]) : null,
        ]),
        on
          ? factList([
              ["Aplicado agora", invested != null ? formatMoney(invested, q) : "—"],
              ["Aberto", `${formatCount(m.open.count)} ${m.open.count === 1 ? open[0] : open[1]}`],
              ["Resultado aberto", !m.open.count ? "—" : m.open.priced ? colored(m.open.pnl) : "buscando preço"],
              ["Hoje", colored(m.today.net)],
              ["Já fechado", colored(sum.closed[id])],
              ["Última atividade", m.last ? formatAgo(m.last) : "—"],
            ])
          : el("p", { class: "waiting" }, `O bot ainda não mandou o ${name}.`),
        el("button", { type: "button", class: "button button-ghost button-small", "data-open-tab": id }, `Abrir ${name}`),
      ]);
    }),
  );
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
  // A Maré usa o mesmo sinal de avisos do Garimpo, com tipo próprio.
  const avisos = splitAvisos(avisoRows(state.avisoTimeline));
  els.mareAvisos.replaceChildren(avisoTable(avisos.mare.slice(0, 100), "Nenhum aviso ainda. O bot avisa quando o preço chega perto da linha de compra da Maré."));
  const pockets = shownPockets(ov.signals);
  if (!pockets.length) {
    state.pockets = [];
    els.garimpoResumo.replaceChildren();
    els.garimpoBolsos.replaceChildren(el("p", { class: "waiting" }, state.legacy ? "Este modo da API não mostra o Garimpo." : "O bot ainda não mandou o Garimpo. Os bolsos aparecem depois da primeira vela diária com o módulo ligado."));
    els.garimpoTransacoes.replaceChildren();
    els.garimpoAvisos.replaceChildren();
    return;
  }
  state.pockets = pockets;
  els.garimpoBolsos.replaceChildren(...pockets.map(pocketCard));
  const trades = garimpoTrades(state.garimpoTimeline).slice(0, 200);
  els.garimpoTransacoes.replaceChildren(transactionTable(garimpoRows(trades, pockets), "Nenhuma compra ou venda do Garimpo ainda."));
  els.garimpoAvisos.replaceChildren(avisoTable(avisos.garimpo.slice(0, 100)));
}

const AVISO_HEAD = ["Quando", "Par", "Tipo", "Aviso", "Visão da IA", "Entrega"];
const AI_TONE = { comprar: "chip-up", vender: "chip-down", esperar: "chip-flat", segurar: "chip-flat" };

/** Avisos de um módulo, do mais novo para o mais antigo, com a visão da IA. */
function avisoTable(rows, empty = "Nenhum aviso ainda. O bot avisa quando a moeda passa de um nível de queda desde a venda ou de alta da fatia.") {
  const head = el("thead", {}, el("tr", {}, AVISO_HEAD.map((h) => el("th", { scope: "col" }, h))));
  const body = rows.map((r) => {
    const ai = r.aiView
      ? [el("span", { class: `chip ${AI_TONE[r.aiView] || "chip-flat"}` }, r.aiView), r.aiReason ? el("span", { class: "faint" }, ` ${r.aiReason}`) : ""]
      : el("span", { class: "faint" }, r.aiStatus === "desligada" || !r.aiStatus ? "—" : "IA indisponível");
    return el("tr", {}, [
      el("td", { class: "mono" }, r.at ? formatWhen(r.at) : "—"),
      el("td", {}, r.symbol),
      el("td", {}, el("span", { class: "chip chip-accent" }, r.typeLabel)),
      el("td", {}, [r.title, r.downtrend ? el("span", { class: "chip chip-side chip-warn", title: "O dia anterior fechou abaixo da média longa do Farol" }, "tendência de baixa") : ""]),
      el("td", {}, ai),
      el("td", { class: "faint" }, r.delivered),
    ]);
  });
  if (!body.length) body.push(el("tr", {}, el("td", { colspan: String(AVISO_HEAD.length), class: "faint" }, empty)));
  return el("div", { class: "table-wrap tx-wrap" }, el("table", { class: "trades tx" }, [head, el("tbody", {}, body)]));
}

function pocketCard(p) {
  const q = quoteOf(p.symbol);
  const subtitle = p.shared ? `Garimpo · ${p.sliceQuote != null ? `${formatMoney(p.sliceQuote, q)} por fatia` : "caixa comum"}` : `Garimpo · começou com ${formatMoney(p.capital, q)}`;
  const head = el("div", { class: "pair-head" }, [
    coinBadge(p.symbol),
    el("span", { class: "pair-name" }, [el("strong", {}, p.symbol), el("span", {}, subtitle)]),
    el("span", { class: "pair-price", title: p.shared ? "Valor das fatias abertas pelo preço de hoje e quanto isso é sobre o que elas custaram." : null }, [
      el("strong", {}, formatMoney(p.equity, q)),
      el("span", { class: tone(p.result) }, p.resultPct != null ? `${formatSignedPercent(p.resultPct)} ${p.shared ? "nas fatias" : "no bolso"}` : ""),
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
      el("div", { class: "pair-block-title" }, [svg("i-entry"), `Fatia de ${s.day ? formatDay(s.day) : "—"}`, s.manual ? el("span", { class: "chip chip-side chip-flat", title: "Comprada por você no painel, fora da regra de queda. Vende no alvo como as outras." }, "manual") : null, el("span", { class: `right ${tone(s.gain)}` }, s.gain != null ? `${formatMoney(s.gain, q, { signed: true })} (${formatSignedPercent(s.gainPct)})` : "")]),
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
  if (canBuyManually(p)) {
    blocks.push(
      el("div", { class: "pair-block" }, [
        el("div", { class: "pair-block-title" }, [svg("i-entry"), "Compra manual"]),
        el("span", { class: "faint" }, `Compra agora uma fatia${p.sliceQuote != null ? ` de ${formatMoney(p.sliceQuote, q)}` : ""} no preço do momento, sem esperar a queda de ${p.triggerDropPct ?? 40}%.${saleMode(p) === "live" ? " Com dinheiro real, pelas travas do bot." : ""}`),
        el("button", { type: "button", class: "button button-ghost button-small", "data-buy-symbol": p.symbol, title: "Pede ao bot para comprar uma fatia agora, no preço do momento" }, "Comprar agora"),
      ]),
    );
  }
  const parked = leftoverBlock(leftover({ residue_quantity: p.residueQty, residue_cost_quote: p.residueCost }, p.price), q);
  if (parked) blocks.push(parked);
  blocks.push(
    el("div", { class: "pair-block" }, [
      p.shared
        ? el("div", { class: "pair-block-title" }, [svg("i-coins"), "Dinheiro", el("span", { class: "right" }, "caixa comum")])
        : el("div", { class: "pair-block-title" }, [svg("i-coins"), "Caixa do bolso", el("span", { class: "right" }, formatMoney(p.cash, q))]),
      el("span", { class: "faint" }, `Lucro vendido ${formatMoney(p.realized, q, { signed: true })}${GARIMPO_CDI_REAL ? ` · CDI ${formatMoney(p.cdi, q, { signed: true })}` : ""} · taxas ${formatMoney(p.fees, q)}${p.at ? ` · atualizado ${formatAgo(p.at)}` : ""}`),
    ]),
  );
  return el("article", { class: "pair pocket", "data-symbol": p.symbol }, [head, el("div", { class: "pair-chips" }, chips), ...blocks]);
}

/* ---------- Farol ---------- */

const FAROL_REASON = { target: "alvo", stop: "stop", manual: "manual" };

function currentFarol() {
  const ov = state.overview;
  return ov && !state.legacy ? farolCoins(ov.signals, garimpoPrices()) : [];
}

function renderFarol() {
  const coins = currentFarol();
  els.farolVazio.hidden = coins.length > 0;
  els.farolConteudo.hidden = !coins.length;
  if (!coins.length) {
    els.farolVazio.textContent = state.legacy ? "Este modo da API não mostra o Farol." : "O bot ainda não mandou o Farol. As moedas aparecem quando o módulo estiver ligado.";
    els.farolDica.textContent = "Módulo de compras curtas, decididas por você.";
    return;
  }
  const q = quoteOf(coins[0].symbol) || "BRL";
  const money = farolMoney(coins);
  const first = coins[0];
  const pct = (v) => plainPercent(v ?? 0);
  els.farolDica.textContent = `Compras curtas, decididas por você. O bot confere o preço a cada 15 minutos, avisa no Telegram e vende sozinho em +${pct(first.targetPct)} líquido de taxas ou no stop, ${pct(first.stopPct)} abaixo do preço da compra.`;
  const open = coins.filter((c) => c.position);
  const priced = open.filter((c) => c.pnl != null);
  const pnl = priced.reduce((s, c) => s + c.pnl, 0);
  const realized = coins.reduce((s, c) => s + c.realized, 0);
  const closed = coins.reduce((s, c) => s + c.closed, 0);
  els.farolResumo.replaceChildren(
    kpi("i-coins", "Em uso", formatMoney(money.used, q), "", `de ${formatMoney(money.total, q)} do Farol`, money.usedPct, "", "Quanto custou o que o Farol tem agora, contando o restinho de lote. O dinheiro sai do caixa comum na hora da compra."),
    kpi("i-entry", "Compras abertas", `${formatCount(open.length)} de ${formatCount(coins.length)}`, "", open.length ? "Uma por moeda" : "Nenhuma compra aberta"),
    kpi("i-wave", "Lucro líquido agora", priced.length ? formatMoney(pnl, q, { signed: true }) : "—", priced.length ? tone(pnl) : "", priced.length ? "Se vender tudo ao preço de agora" : "Sem compra aberta"),
    kpi("i-check", "Já vendido", formatMoney(realized, q, { signed: true }), tone(realized), closed ? `${formatCount(closed)} ${closed === 1 ? "compra fechada" : "compras fechadas"}` : "Nenhuma venda ainda", null, "", "Resultado das vendas do Farol desde o começo, já sem as taxas."),
  );
  els.farolMoedas.replaceChildren(...coins.map(farolCard));
  els.farolTransacoes.replaceChildren(transactionTable(farolRows(farolTrades(state.farolTimeline).slice(0, 200), coins), "Nenhuma compra ou venda do Farol ainda."));
  els.farolAvisos.replaceChildren(avisoTable(avisoRows(state.farolAvisoTimeline, FAROL_AVISO_KIND).slice(0, 100), "Nenhum aviso ainda. O bot avisa quando a compra passa de um nível de lucro ou quando a moeda sem compra cai de um nível desde o pico."));
}

function farolNextText(c) {
  if (!c.next) return c.position ? "—" : c.dropLevels.length && c.peak != null ? "Já avisou todos os níveis" : "—";
  const at = c.next.price != null ? ` (${formatQuotePrice(c.next.price)})` : "";
  if (c.next.kind === "target") return `Vende sozinho em +${plainPercent(c.next.pct)}${at}`;
  return `${c.next.kind === "drop" ? "−" : "+"}${plainPercent(c.next.pct)}${at}`;
}

function farolCard(c) {
  const q = quoteOf(c.symbol);
  const p = c.position;
  const live = saleMode(c) === "live";
  const head = el("div", { class: "pair-head" }, [
    coinBadge(c.symbol),
    el("span", { class: "pair-name" }, [el("strong", {}, c.symbol), el("span", {}, `Farol · até ${formatMoney(c.budget, q)}`)]),
    el("span", { class: "pair-price" }, [
      el("strong", {}, c.price != null ? formatQuotePrice(c.price) : "—"),
      el("span", { class: p ? tone(c.netPct) : "faint" }, p ? (c.netPct != null ? `${formatSignedPercent(c.netPct)} líquido` : "") : c.dropPct != null ? `${formatSignedPercent(-c.dropPct)} do pico` : ""),
    ]),
  ]);
  const chips = [chip(p ? "Compra aberta" : "Sem compra", p ? "chip-accent" : "", p ? "i-entry" : "i-shield")];
  if (c.downtrend) chips.push(chip("Tendência de baixa", "chip-warn", "i-alert", `O dia anterior fechou abaixo da média de ${c.smaPeriod ?? 50} dias.`));
  if (c.frozen) chips.push(chip("Parado", "chip-down", "i-alert", c.frozenWhy));
  const blocks = [];
  if (c.frozen) {
    blocks.push(el("div", { class: "pair-block" }, [el("div", { class: "pair-block-title" }, [svg("i-alert"), "O Farol não mexe nesta moeda"]), el("span", { class: "faint" }, `${c.frozenWhy || "Uma ordem ficou sem resposta."}${p ? " O alvo e o stop também estão parados." : ""}`)]));
  }
  if (p) {
    blocks.push(
      el("div", { class: "pair-block" }, [
        el("div", { class: "pair-block-title" }, [svg("i-entry"), p.openedAt ? `Compra de ${formatWhen(p.openedAt)}` : "Compra aberta", el("span", { class: `right ${tone(c.pnl)}` }, c.pnl != null ? `${formatMoney(c.pnl, q, { signed: true })} (${formatSignedPercent(c.netPct)})` : "")]),
        factList([
          ["Preço de compra", formatQuotePrice(p.price)],
          ["Lucro líquido agora", c.pnl != null ? formatMoney(c.pnl, q, { signed: true }) : "—"],
          ["Próximo aviso", farolNextText(c)],
          ["Custou", formatMoney(p.cost, q)],
          ["Vende sozinho a", p.target != null ? formatQuotePrice(p.target) : "—"],
          ["Stop a", p.stop != null ? formatQuotePrice(p.stop) : "—"],
        ]),
        el("button", { type: "button", class: "button button-ghost button-small", "data-farol-sell": c.symbol, disabled: c.frozen ? "" : null }, "Vender"),
      ]),
    );
  } else {
    blocks.push(
      el("div", { class: "pair-block" }, [
        el("div", { class: "pair-block-title" }, [svg("i-shield"), "Sem compra aberta"]),
        factList([
          ["Pico", c.peak != null ? formatQuotePrice(c.peak) : "—"],
          ["Queda do pico", c.dropPct != null ? plainPercent(c.dropPct) : "—"],
          ["Próximo aviso", farolNextText(c)],
          ["Última venda", c.lastSellPrice != null ? formatQuotePrice(c.lastSellPrice) : "—"],
        ]),
        el("span", { class: "faint" }, `O Farol não compra sozinho. O botão compra ${formatMoney(c.buyValue, q)} no preço do momento.${live ? " Com dinheiro real, pelas travas do bot." : ""}`),
        el("button", { type: "button", class: "button button-ghost button-small", "data-farol-buy": c.symbol, disabled: c.frozen ? "" : null }, "Comprar"),
      ]),
    );
  }
  const parked = leftoverBlock(leftover({ residue_quantity: c.residueQty, residue_cost_quote: c.residueCost }, c.price), q, "Sem alvo nem stop, entra na próxima compra desta moeda.");
  if (parked) blocks.push(parked);
  blocks.push(
    el("div", { class: "pair-block" }, [
      el("span", { class: "faint" },
        `Lucro vendido ${formatMoney(c.realized, q, { signed: true })} · taxas ${formatMoney(c.fees, q)}${c.at ? ` · livro do bot de ${formatAgo(c.at)}` : ""}`),
    ]),
  );
  return el("article", { class: "pair pocket", "data-symbol": c.symbol }, [head, el("div", { class: "pair-chips" }, chips), ...blocks]);
}

/**
 * O restinho parado de um módulo numa moeda, separado do resultado. `where` diz
 * quando ele sai.
 */
function leftoverBlock(r, q, where = "Sai junto na próxima venda desta moeda.") {
  if (!r) return null;
  return el("div", { class: "pair-block" }, [
    el("div", { class: "pair-block-title" }, [svg("i-coins"), "Restinho parado", el("span", { class: "right" }, r.value != null ? formatMoney(r.value, q) : formatMoney(r.cost, q))]),
    el("span", { class: "faint" }, `${formatQty(r.quantity)} que não coube num lote da Binance e custou ${formatMoney(r.cost, q)}. ${where} Não conta como perda.`),
  ]);
}

/** Linhas da tabela do Farol; a compra ainda aberta mostra o lucro líquido de agora. */
function farolRows(trades, coins) {
  const open = new Map(coins.filter((c) => c.position).map((c) => [`${c.symbol}|${c.position.id}`, c]));
  return trades.map((t) => {
    const sell = t.side === "sell";
    const c = sell ? null : open.get(`${t.symbol}|${t.positionId}`);
    return {
      at: t.at, symbol: t.symbol, side: t.side, open: Boolean(c), price: t.price, qty: t.quantity, value: t.value,
      pnl: sell ? t.pnl : c?.pnl ?? null,
      pct: sell ? t.pct : c?.netPct ?? null,
      leftQty: t.residueQty, leftCost: t.residueCost,
      detail: [sell ? `venda: ${FAROL_REASON[t.reason] || t.reason || "—"}` : "compra manual", t.fee != null ? `taxa ${formatMoney(t.fee, quoteOf(t.symbol))}` : ""].filter(Boolean).join(" · "),
    };
  });
}

/* ---------- tabela de compras e vendas de cada módulo ---------- */

const TX_HEAD = ["Data", "Par", "Tipo", "Preço", "Quantidade", "Pagou ou voltou", "Resultado", "Detalhe"];

/**
 * Uma linha por compra ou venda: quando, par, tipo, preço, quantidade, quanto a
 * compra custou ou a venda devolveu em reais, resultado (na venda, ou a preço de
 * hoje se ainda aberta) e detalhe. O restinho que não coube no lote vem à parte.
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
      el("td", { class: "num" }, r.value == null ? "—" : sell ? el("strong", { title: "Quanto a venda devolveu em reais, já sem a taxa" }, formatMoney(r.value, q)) : formatMoney(r.value, q)),
      el("td", { class: "num" }, result),
      el("td", { class: "faint" }, [r.detail || "", r.leftQty > 0 ? el("span", { class: "leftover" }, `restinho guardado: ${formatQty(r.leftQty)} ${assetOf(r.symbol)}, custou ${formatMoney(r.leftCost, q)}`) : null]),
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
  const bnbTxs = bnbTransactions(state.bnbTimeline);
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
      value: mareReturned(t, bnbTxs),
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
    const cost = sell && t.value != null && t.pnl != null ? t.value - t.pnl : null;
    return {
      at: t.at, symbol: t.symbol, side: t.side, open: Boolean(open), price: t.price, qty: t.quantity, value: t.value,
      pnl: sell ? t.pnl : open?.gain ?? null,
      pct: sell ? (cost ? (t.pnl / cost) * 100 : null) : open?.gainPct ?? null,
      leftQty: sell ? t.residueQty : 0, leftCost: sell ? t.residueCost : 0,
      detail: [
        sell && t.manual ? "venda manual" : sell ? "alvo de +100%" : t.manual ? "compra manual" : "",
        sell && t.heldDays != null ? `fatia ficou ${formatCount(t.heldDays)} dias` : "",
        t.fee != null ? `taxa ${formatMoney(t.fee, quoteOf(t.symbol))}` : "",
      ].filter(Boolean).join(" · "),
    };
  });
}

/* ---------- caixa comum dos módulos ---------- */

const MODULE_NAMES = { mare: "Maré", garimpo: "Garimpo", farol: "Farol", bnb: "Reserva" };
/** Módulos com valor de compra que o painel troca. O Farol tem total fixo na configuração. */
const SIZED_MODULES = ["mare", "garimpo", BNB_MIN, BNB_BUY];

/** Textos e limites da troca de valor de cada módulo. */
function sizeSpec(module, c) {
  if (module === BNB_MIN || module === BNB_BUY) {
    const b = currentBnb();
    const range = bnbSizeRange(module, b, travasState(state.overview?.signals)?.maxOrder ?? null);
    const min = module === BNB_MIN;
    return {
      now: min ? b?.min : b?.buy,
      range,
      title: min ? "Quando repor o BNB" : "Trocar o valor de cada reposição de BNB",
      label: min ? "Repor quando o BNB valer menos que, em reais" : "Novo valor de cada reposição, em reais",
      summary: min
        ? `Hoje o bot compra mais BNB quando o saldo vale menos de ${formatMoney(b?.min, "BRL")}.`
        : `Hoje cada reposição de BNB é de ${formatMoney(b?.buy, "BRL")}. É compra com dinheiro real: sai do caixa do bot e conta no teto de compras do dia.`,
      help: `De ${formatMoney(range.min, "BRL")} até ${formatMoney(range.max, "BRL")}, ${min ? "e menor que o valor de cada reposição" : "e maior que o valor que dispara a reposição"}.`,
      done: (v) => (min ? `O bot passa a repor quando o BNB valer menos de ${v}.` : `Cada reposição de BNB passa a ser de ${v}.`),
    };
  }
  const mare = module === "mare";
  const what = mare ? "cada compra da Maré" : "cada fatia do Garimpo";
  const now = mare ? c.mareOrder : c.garimpoSlice;
  return {
    now,
    range: null,
    title: `Trocar o valor de ${what}`,
    label: "Novo valor de cada compra, em reais",
    summary: `Hoje ${what} é de ${now != null ? formatMoney(now, "BRL") : "—"}. O valor novo vale das próximas compras em diante; o que já está aberto fica como está. Se o caixa não tiver o valor inteiro, a compra é pulada.`,
    help: `De ${formatMoney(MIN_ORDER_QUOTE, "BRL")} até ${formatMoney(c.capital, "BRL")}, o valor do caixa comum.`,
    done: (v) => `${mare ? "Cada compra nova da Maré" : "Cada fatia nova do Garimpo"} passa a ser de ${v}.`,
  };
}

function currentCaixa() {
  const ov = state.overview;
  return ov && !state.legacy ? caixaState(ov.signals) : null;
}

function renderCaixa() {
  const c = currentCaixa();
  const pockets = state.overview && !state.legacy ? shownPockets(state.overview.signals) : [];
  const slice = c?.garimpoSlice ?? pockets.find((p) => p.sliceQuote != null)?.sliceQuote;
  els.garimpoDica.textContent = c || slice != null
    ? `Módulo de quedas, com fatias separadas da Maré e dinheiro do caixa comum. Compra uma fatia de ${slice != null ? formatMoney(slice, "BRL") : "valor fixo"} quando o preço fica 40% abaixo da máxima de 90 dias (até 3 fatias) e vende cada fatia quando ela dobra (+100%).`
    : "Módulo de quedas, com dinheiro próprio e separado da Maré. Compra 1/3 do bolso quando o preço fica 40% abaixo da máxima de 90 dias (até 3 fatias) e vende cada fatia quando ela dobra (+100%).";
  if (!c) {
    els.mareValor.replaceChildren();
    els.garimpoValor.replaceChildren();
    els.caixaNota.textContent = "";
    return;
  }
  const q = "BRL";
  els.mareValor.replaceChildren(...sizeLine("Cada compra", c.mareOrder, "mare", "Valor fixo de cada compra nova da Maré. O que já está aberto fica como está."));
  els.garimpoValor.replaceChildren(...sizeLine("Cada fatia", c.garimpoSlice, "garimpo", "Valor fixo de cada fatia nova do Garimpo. O que já está aberto fica como está."));
  const live = state.overview?.mode === "live";
  const travas = live ? travasState(state.overview.signals) : null;
  const acct = travas?.account;
  const parts = [];
  if (c.lastSkip?.needed != null) {
    parts.push(`Última compra pulada: ${MODULE_NAMES[c.lastSkip.module] || c.lastSkip.module} ${c.lastSkip.symbol} precisava de ${formatMoney(c.lastSkip.needed, q)} e o caixa tinha ${formatMoney(c.lastSkip.cash ?? 0, q)}${c.lastSkip.at ? ` (${formatAgo(c.lastSkip.at)})` : ""}.`);
    if (c.skipped > 1) parts.push(`${formatCount(c.skipped)} compras puladas no total.`);
  } else {
    parts.push("Nenhuma compra foi pulada por falta de caixa.");
  }
  parts.push(`Resultado que já voltou ao caixa: ${formatMoney(c.realized, q, { signed: true })}.`);
  if (c.bnbInvested > 0) parts.push(`${formatMoney(c.bnbInvested, q)} do caixa estão em BNB, na reserva para as taxas.`);
  if (live && acct) {
    parts.push(`Na Binance há ${formatMoney(acct.free, acct.quote)} livres em reais${acct.total > acct.free + 0.005 ? ` (total estimado ${formatMoney(acct.total, acct.quote)})` : ""}; o bot só usa até ${formatMoney(c.capital, q)}.`);
    if (acct.locked > 0) parts.push(`Travado em ordens: ${formatMoney(acct.locked, acct.quote)}.`);
    if (acct.unpriced > 0) parts.push(`${formatCount(acct.unpriced)} ${acct.unpriced === 1 ? "moeda ficou" : "moedas ficaram"} fora do total por falta de preço em reais.`);
    if (acct.at) parts.push(`Saldo lido ${formatAgo(acct.at)}.`);
  } else if (live) {
    parts.push("O saldo da conta aparece aqui quando o bot real mandar a primeira leitura.");
  }
  if (travas?.maxOrder != null) parts.push(`Cada compra vai até ${formatMoney(travas.maxOrder, q)}.`);
  if (c.at) parts.push(`Caixa atualizado ${formatAgo(c.at)}.`);
  els.caixaNota.textContent = parts.join(" ");
}

/** Valor de hoje e o botão que troca. */
function sizeLine(label, value, module, title) {
  return [
    el("span", { title }, [`${label}: `, el("strong", { class: "mono" }, value != null ? formatMoney(value, "BRL") : "—")]),
    el("button", { type: "button", class: "button button-ghost button-small", "data-order-size": module, disabled: state.example ? "" : null, title: state.example ? "Só funciona com a API de verdade." : null }, "Trocar valor"),
  ];
}

/* ---------- BNB das taxas ---------- */

function currentBnb() {
  const ov = state.overview;
  return ov && !state.legacy ? bnbState(ov.signals) : null;
}

/** O que pede atenção na aba do BNB, para a marca ao lado do nome. */
function bnbAlert() {
  const s = bnbStatus(currentBnb());
  return s.id === "off" || s.id === "low" ? s.label : "";
}

const BNB_HEAD = ["Data", "Tipo", "Módulo", "Moeda", "Valor em reais", "BNB", "Detalhe"];
const BNB_ROWS = 500;

function renderBnb() {
  const b = currentBnb();
  els.bnbVazio.hidden = Boolean(b);
  els.bnbConteudo.hidden = !b;
  if (!b) {
    els.bnbVazio.textContent = state.legacy ? "Este modo da API não mostra o BNB." : "O bot ainda não mandou o BNB. O saldo e as transações aparecem depois da atualização do bot real.";
    return;
  }
  const q = "BRL";
  const status = bnbStatus(b);
  const step = "No app da Binance: perfil, Configurações, e ligue a opção de usar BNB para pagar taxas no spot (o nome pode mudar com a versão). O bot percebe sozinho.";
  els.bnbAviso.replaceChildren(
    ...(status.id === "off"
      ? [notice("warn", "i-alert", "A taxa ainda não sai do BNB", `${b.burnWhy ? `${b.burnWhy.replace(/\.$/, "")}. ` : ""}${step} Enquanto isso o bot não compra BNB.`)]
      : status.id === "unknown"
        ? [notice("info", "i-info", "Taxa em BNB ainda não confirmada", "A chave do bot não deixou ler esta opção na Binance. O bot confirma pela taxa da próxima ordem.")]
        : []),
  );
  const txs = bnbTransactions(state.bnbTimeline);
  const topups = txs.filter((t) => t.type === "topup").length;
  els.bnbResumo.replaceChildren(
    kpi("i-coins", "Saldo de BNB", b.balanceQuote != null ? formatMoney(b.balanceQuote, q) : "—", "", b.balance != null ? `${formatQty(b.balance)} BNB${b.checkedAt ? ` · lido ${formatAgo(b.checkedAt)}` : ""}` : "Sem leitura da conta ainda", null, "", "Todo o BNB livre na sua conta spot, pelo preço de agora."),
    kpi("i-shield", "Reserva do bot", formatMoney(b.reserve, q), "", "Parte do caixa que está em BNB", null, "", "Quanto do caixa do bot está em BNB. Volta ao caixa conforme as taxas são pagas. BNB que já era seu não entra aqui."),
    kpi("i-check", "Taxas pagas em BNB", formatMoney(b.feesQuote, q), "", `${formatQty(b.feesBnb)} BNB desde o começo`),
    kpi("i-entry", "Reposições", formatMoney(b.topupsQuote, q), "", `${formatCount(b.topupsToday)}${b.maxTopups != null ? ` de ${formatCount(b.maxTopups)}` : ""} hoje`, null, "", "Compras de BNB feitas pelo bot desde o começo."),
    kpi("i-pulse", "Situação", el("span", { class: `chip ${status.tone ? `chip-${status.tone}` : ""}` }, status.label), "with-chip", b.enabled ? "Reposição automática ligada" : "O bot só registra as taxas"),
  );
  els.bnbMin.replaceChildren(...sizeLine("Repõe abaixo de", b.min, BNB_MIN, "Quando o BNB livre vale menos que isto, o bot compra mais."));
  els.bnbBuy.replaceChildren(...sizeLine("Cada reposição", b.buy, BNB_BUY, "Quanto o bot compra de BNB de cada vez."));
  els.bnbNota.textContent = `A reposição é uma compra com dinheiro real: sai do caixa do bot e conta no teto de compras do dia.${b.enabled ? "" : " Hoje ela está desligada na configuração do bot."}${b.note ? ` Última nota do bot: ${b.note.replace(/\.$/, "")}.` : ""}`;

  const head = el("thead", {}, el("tr", {}, BNB_HEAD.map((h, i) => el("th", { scope: "col", class: i === 4 || i === 5 ? "num" : null }, h))));
  const body = txs.slice(0, BNB_ROWS).map((t) => {
    const topup = t.type === "topup";
    const detail = topup
      ? t.price != null ? `BNB a ${formatQuotePrice(t.price)}` : ""
      : `${t.side === "sell" ? "venda" : "compra"}${t.order != null ? ` de ${formatMoney(t.order, q)}` : ""}${t.estimated ? " · valor estimado" : ""}`;
    return el("tr", {}, [
      el("td", { class: "mono" }, t.at ? formatWhen(t.at) : "—"),
      el("td", {}, el("span", { class: `chip chip-side ${topup ? "chip-accent" : "chip-flat"}` }, topup ? "Reposição" : "Taxa")),
      el("td", {}, MODULE_NAMES[t.module] || t.module || "—"),
      el("td", {}, topup ? "BNB" : t.coin || "—"),
      el("td", { class: "num" }, t.value == null ? "—" : !topup && t.value > 0 && t.value < 0.005 ? "menos de R$ 0,01" : formatMoney(t.value, q)),
      el("td", { class: "num" }, t.quantity != null ? `${topup ? "+" : "−"}${formatQty(t.quantity)}` : "—"),
      el("td", { class: "faint" }, detail),
    ]);
  });
  if (!body.length) body.push(el("tr", {}, el("td", { colspan: String(BNB_HEAD.length), class: "faint" }, "Nenhuma transação de BNB ainda.")));
  els.bnbTransacoes.replaceChildren(el("div", { class: "table-wrap tx-wrap" }, el("table", { class: "trades tx tx-bnb" }, [head, el("tbody", {}, body)])));
  const more = state.bnbCursor.done ? "" : " Há mais antigas na API.";
  els.bnbTotal.textContent = txs.length ? `${formatCount(topups)} ${topups === 1 ? "reposição" : "reposições"} e ${formatCount(txs.length - topups)} ${txs.length - topups === 1 ? "taxa" : "taxas"} carregadas${txs.length > BNB_ROWS ? `, mostrando as ${BNB_ROWS} mais novas` : ""}.${more}` : more.trim();
  els.bnbMais.hidden = state.bnbCursor.done;
}

function openOrderSize(module) {
  const c = currentCaixa();
  if (!c || !SIZED_MODULES.includes(module)) return;
  const mode = c.mode || state.overview?.mode || "dry_run";
  const spec = sizeSpec(module, c);
  const now = spec.now;
  if (state.size?.module !== module || state.size?.done) {
    state.size = { id: newCommandId(), module, value: null, mode, sent: false, done: false, controller: null };
  }
  els.valorTitulo.textContent = spec.title;
  els.valorRotulo.textContent = spec.label;
  els.valorResumo.textContent = spec.summary;
  els.valorAjuda.textContent = spec.help;
  els.valorCampo.value = state.size.value != null ? String(state.size.value).replace(".", ",") : now != null ? String(now).replace(".", ",") : "";
  els.valorConfirmar.disabled = state.example;
  els.valorFechar.textContent = "Cancelar";
  setSizeError(state.example ? "Estes são dados de exemplo: a troca só funciona com a API de verdade." : "");
  els.valorEstado.textContent = state.size.sent ? "Este pedido já foi enviado. Confirmar de novo só pergunta pelo mesmo pedido." : "";
  const saved = readCommandKey();
  els.valorChaveCampo.hidden = Boolean(saved);
  els.valor.showModal();
  els.valorCampo.select();
}

function setSizeError(message) {
  els.valorErro.textContent = message;
  els.valorErro.hidden = !message;
}

async function confirmOrderSize() {
  const size = state.size;
  const c = currentCaixa();
  if (!size || size.done || state.example || !c) return;
  setSizeError("");
  const checked = checkOrderSize(els.valorCampo.value, c.capital, sizeSpec(size.module, c).range);
  if (checked.error) {
    setSizeError(checked.error);
    els.valorCampo.focus();
    return;
  }
  // Outro valor depois de enviado vira outro pedido; o mesmo valor repete o mesmo pedido.
  if (size.sent && size.value !== checked.value) {
    Object.assign(size, { id: newCommandId(), sent: false });
  }
  size.value = checked.value;
  const key = readCommandKey() || els.valorChave.value.trim();
  if (!key) {
    setSizeError("Digite a chave do painel.");
    els.valorChave.focus();
    return;
  }
  size.controller?.abort();
  const controller = new AbortController();
  size.controller = controller;
  els.valorConfirmar.disabled = true;
  els.valorEstado.textContent = "Enviando o pedido…";
  try {
    const sent = await postOrderSizeCommand(state.apiBaseUrl, key, { id: size.id, mode: size.mode, module: size.module, value: size.value }, { signal: controller.signal });
    size.sent = true;
    if (!readCommandKey() && els.valorLembrar.checked) writeCommandKey(key);
    els.valorEstado.textContent = commandStatusText(sent);
    const final = await waitForCommand(state.apiBaseUrl, key, size.id, {
      signal: controller.signal,
      onUpdate: (cmd) => (els.valorEstado.textContent = commandStatusText(cmd)),
    });
    finishOrderSize(size, final);
  } catch (error) {
    if (error?.name === "AbortError") return;
    if (error?.status === 401) {
      writeCommandKey("");
      els.valorChaveCampo.hidden = false;
    }
    setSizeError(error?.message || "Não deu para enviar o pedido.");
    els.valorEstado.textContent = size.sent ? "O pedido pode estar na API. Confirmar de novo só pergunta pelo mesmo pedido." : "";
    els.valorConfirmar.disabled = false;
  }
}

function finishOrderSize(size, command) {
  if (!command || !["done", "failed", "expired"].includes(command.status)) {
    els.valorEstado.textContent = "O bot ainda não respondeu. A tela mostra o valor novo quando ele trocar.";
    els.valorConfirmar.disabled = false;
    return;
  }
  size.done = true;
  els.valorFechar.textContent = "Fechar";
  if (command.status === "done") {
    els.valorEstado.textContent = `Pronto. ${sizeSpec(size.module, currentCaixa() || {}).done(formatMoney(command.result?.value ?? size.value, "BRL"))}`;
  } else {
    els.valorEstado.textContent = commandStatusText(command);
  }
  poll(true);
}

function closeOrderSize() {
  const size = state.size;
  if (!size) return;
  // Fechar o diálogo só para de esperar aqui: o pedido enviado continua na API.
  size.controller?.abort();
  size.controller = null;
  if (size.done) state.size = null;
  els.valorChave.value = "";
  setSizeError("");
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
  if (state.sale?.kind !== "garimpo_sell" || state.sale?.symbol !== symbol || state.sale?.sliceId !== sliceId || state.sale?.done) {
    // Um id por fatia enquanto o diálogo não termina: apertar de novo não cria outro pedido.
    state.sale = { id: newCommandId(), kind: "garimpo_sell", symbol, sliceId, mode, sent: false, done: false, controller: null };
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
  els.vendaPalavraRotulo.textContent = `Esta venda usa dinheiro real. Digite ${LIVE_CONFIRM_WORD} para confirmar.`;
  els.vendaPalavra.value = "";
  els.vendaConfirmar.textContent = live ? "Vender com dinheiro real" : "Vender fatia (simulado)";
  els.vendaConfirmar.disabled = state.example;
  els.vendaFechar.textContent = "Cancelar";
  setSaleError(state.example ? "Estes são dados de exemplo: a venda só funciona com a API de verdade." : "");
  els.vendaEstado.textContent = state.sale.sent ? "Este pedido já foi enviado. Confirmar de novo só pergunta pelo mesmo pedido." : "";
  renderSaleKey();
  els.venda.showModal();
}

/** A compra manual existe no simulado e no real, com fatia livre e o bot novo. */
function canBuyManually(pocket) {
  if (!pocket || state.legacy) return false;
  if (!["dry_run", "live"].includes(saleMode(pocket))) return false;
  return (pocket.slices || []).length < (pocket.maxSlices ?? 3);
}

/** Compra manual de uma fatia do Garimpo: o mesmo diálogo da venda. */
function openBuy(symbol) {
  const pocket = state.pockets.find((p) => p.symbol === symbol);
  if (!canBuyManually(pocket)) return;
  const mode = saleMode(pocket);
  if (state.sale?.kind !== GARIMPO_BUY || state.sale?.symbol !== symbol || state.sale?.done) {
    // Um id por par enquanto o diálogo não termina: apertar de novo não cria outro pedido.
    state.sale = { id: newCommandId(), kind: GARIMPO_BUY, symbol, sliceId: "", mode, sent: false, done: false, controller: null };
  }
  const q = quoteOf(symbol);
  const caixa = currentCaixa();
  const value = pocket.sliceQuote ?? caixa?.garimpoSlice ?? null;
  const live = mode === "live";
  const travas = live ? travasState(state.overview?.signals) : null;
  const est = estimateManualBuy(value, pocket.price, { targetPct: pocket.targetPct ?? 100 });
  const check = manualBuyCheck(pocket, { value, cash: caixa?.cash ?? null, travas });
  const open = pocket.slices.length;
  const realFacts = live && travas?.maxDailyBuy != null
    ? [["Compras reais hoje", `${formatMoney(travas.bought ?? 0, "BRL")} de ${formatMoney(travas.maxDailyBuy, "BRL")}`]]
    : [];
  els.vendaTitulo.textContent = `Comprar agora uma fatia · ${symbol}`;
  els.vendaResumo.replaceChildren(
    factList([
      ["Modo", live ? "Dinheiro real" : formatMode(mode)],
      ["Preço agora", est ? formatQuotePrice(est.price) : "—"],
      ["Valor da fatia", value != null ? formatMoney(value, q) : "—"],
      ["Taxa (0,1%)", est ? formatMoney(est.fee, q) : "—"],
      ["Vende a (+" + (pocket.targetPct ?? 100) + "%)", est ? formatQuotePrice(est.target) : "—"],
      [live ? "Caixa do bot depois" : "Caixa comum depois", caixa && value != null ? formatMoney(caixa.cash - value, q) : "—"],
      ["Fatias depois", `${open + 1} de ${pocket.maxSlices ?? 3}`],
      ...realFacts,
    ]),
    el("p", { class: "hint" }, live
      ? "É uma estimativa com o preço desta tela. O bot manda uma ordem real a mercado para a Binance no momento em que pegar o pedido (até 15 segundos depois), pelas mesmas travas da compra automática. Se o pedido chegar ao bot mais de 2 minutos depois do clique, ele não compra."
      : "É uma estimativa com o preço desta tela. O bot compra no preço do momento em que pegar o pedido (até 15 segundos depois). Simulado: nenhuma ordem vai para a Binance."),
  );
  const notes = check.warnings.map((w) => {
    if (w.kind === "above") return `O preço está ${plainPercent(w.pct)} acima da sua fatia aberta mais barata (${formatQuotePrice(w.price)}).`;
    if (w.kind === "brake") return "O freio de notícias seguraria uma compra automática agora. A compra manual não é segurada.";
    return `Você vendeu a ${formatQuotePrice(w.price)}; comprar agora fica ${w.pct >= 0 ? `${plainPercent(w.pct)} acima` : `${plainPercent(w.pct)} abaixo`} dessa venda, e a trava de 10% sai.`;
  });
  els.vendaRegra.className = check.warnings.length ? "hint warn-text" : "hint";
  els.vendaRegra.textContent = notes.length ? notes.join(" ") : "A fatia conta no limite de 3 e vende no alvo como as outras.";
  els.vendaPalavraCampo.hidden = !needsConfirmWord(mode);
  els.vendaPalavraRotulo.textContent = `Esta compra usa dinheiro real. Digite ${confirmWordFor(GARIMPO_BUY)} para confirmar.`;
  els.vendaPalavra.value = "";
  els.vendaConfirmar.textContent = live ? "Comprar com dinheiro real" : "Comprar fatia (simulado)";
  els.vendaConfirmar.disabled = state.example || !check.ok;
  els.vendaFechar.textContent = "Cancelar";
  setSaleError(state.example ? "Estes são dados de exemplo: a compra só funciona com a API de verdade." : check.ok ? "" : check.reason);
  els.vendaEstado.textContent = state.sale.sent ? "Este pedido já foi enviado. Confirmar de novo só pergunta pelo mesmo pedido." : "";
  renderSaleKey();
  els.venda.showModal();
}

/** Prepara o diálogo comum para um pedido do Farol. Um id por pedido até ele terminar. */
function farolDialog(kind, coin) {
  const mode = saleMode(coin);
  if (state.sale?.kind !== kind || state.sale?.symbol !== coin.symbol || state.sale?.done) {
    state.sale = { id: newCommandId(), kind, symbol: coin.symbol, sliceId: "", mode, sent: false, done: false, controller: null };
  }
  const live = mode === "live";
  const buy = kind === FAROL_BUY;
  els.vendaPalavraCampo.hidden = !needsConfirmWord(mode);
  els.vendaPalavraRotulo.textContent = `Esta ${buy ? "compra" : "venda"} usa dinheiro real. Digite ${confirmWordFor(kind)} para confirmar.`;
  els.vendaPalavra.value = "";
  els.vendaConfirmar.textContent = `${buy ? "Comprar" : "Vender"}${live ? " com dinheiro real" : " (simulado)"}`;
  els.vendaFechar.textContent = "Cancelar";
  els.vendaEstado.textContent = state.sale.sent ? "Este pedido já foi enviado. Confirmar de novo só pergunta pelo mesmo pedido." : "";
  els.vendaRegra.className = "hint";
  renderSaleKey();
  return { mode, live };
}

function openFarolBuy(symbol) {
  const c = currentFarol().find((x) => x.symbol === symbol);
  if (!c || c.position) return;
  const { mode, live } = farolDialog(FAROL_BUY, c);
  const q = quoteOf(symbol);
  const caixa = currentCaixa();
  const travas = live ? travasState(state.overview?.signals) : null;
  const check = farolBuyCheck(c, { cash: caixa?.cash ?? null, travas });
  els.vendaTitulo.textContent = `Comprar no Farol · ${symbol}`;
  els.vendaResumo.replaceChildren(
    factList([
      ["Modo", live ? "Dinheiro real" : formatMode(mode)],
      ["Preço agora", c.price != null ? formatQuotePrice(c.price) : "—"],
      ["Valor", formatMoney(c.buyValue, q)],
      ["Vende sozinho a", c.price != null && c.targetPct != null ? `~${formatQuotePrice(netPrice(c.price, c.targetPct, c.feeRate))}` : "—"],
      ["Stop a", c.price != null && c.stopPct != null ? `~${formatQuotePrice(c.price * (1 - c.stopPct / 100))}` : "—"],
      [live ? "Caixa do bot depois" : "Caixa comum depois", caixa ? formatMoney(caixa.cash - c.buyValue, q) : "—"],
      ...(travas?.maxDailyBuy != null ? [["Compras reais hoje", `${formatMoney(travas.bought ?? 0, "BRL")} de ${formatMoney(travas.maxDailyBuy, "BRL")}`]] : []),
    ]),
    el("p", { class: "hint" }, live
      ? "É uma estimativa com o preço desta tela. O bot manda uma ordem real a mercado para a Binance quando pegar o pedido (até 15 segundos depois), pelas travas do modo real. Se o pedido chegar mais de 2 minutos depois do clique, ele não compra."
      : "É uma estimativa com o preço desta tela. O bot compra no preço do momento em que pegar o pedido (até 15 segundos depois). Simulado: nenhuma ordem vai para a Binance."),
  );
  els.vendaRegra.className = c.downtrend ? "hint warn-text" : "hint";
  els.vendaRegra.textContent = `${c.downtrend ? `Tendência de baixa: o dia anterior fechou abaixo da média de ${c.smaPeriod ?? 50} dias. ` : ""}O alvo e o stop são conferidos a cada 15 minutos; numa queda rápida o stop pode vender abaixo do preço mostrado.`;
  els.vendaConfirmar.disabled = state.example || !check.ok;
  setSaleError(state.example ? "Estes são dados de exemplo: a compra só funciona com a API de verdade." : check.reason);
  els.venda.showModal();
}

function openFarolSale(symbol) {
  const c = currentFarol().find((x) => x.symbol === symbol);
  if (!c?.position) return;
  const { mode, live } = farolDialog(FAROL_SELL, c);
  const q = quoteOf(symbol);
  const est = farolSale(c.position, c.price, c.feeRate);
  els.vendaTitulo.textContent = `Vender a compra do Farol · ${symbol}`;
  els.vendaResumo.replaceChildren(
    factList([
      ["Modo", live ? "Dinheiro real" : formatMode(mode)],
      ["Comprou a", formatQuotePrice(c.position.price)],
      ["Preço agora", est ? formatQuotePrice(est.price) : "—"],
      ["Vale agora", est ? formatMoney(est.value, q) : "—"],
      ["Lucro líquido", est ? `${formatMoney(est.pnl, q, { signed: true })} (${formatSignedPercent(est.pct)})` : "—"],
      ["Taxa da venda", est ? formatMoney(est.fee, q) : "—"],
    ]),
    el("p", { class: "hint" }, `É uma estimativa com o preço desta tela. O bot vende no preço do momento em que pegar o pedido (até 15 segundos depois).${live ? " A Binance só vende múltiplos do lote: uma sobra pequena pode ficar para a próxima compra." : " Simulado: nenhuma ordem vai para a Binance."}`),
  );
  els.vendaRegra.textContent = "Depois da venda, os avisos de queda passam a contar do preço dela.";
  els.vendaConfirmar.disabled = state.example;
  setSaleError(state.example ? "Estes são dados de exemplo: a venda só funciona com a API de verdade." : "");
  els.venda.showModal();
}

/** Venda manual da posição da Maré num par: o mesmo diálogo da fatia do Garimpo. */
function openMareSale(symbol) {
  const pair = pairList().find((p) => p.symbol === symbol);
  const pos = pair?.position;
  if (!pair || !canSellMare(pos)) return;
  const mode = state.overview?.mode || "dry_run";
  if (state.sale?.kind !== MARE_SELL || state.sale?.symbol !== symbol || state.sale?.done) {
    // Um id por posição enquanto o diálogo não termina: apertar de novo não cria outro pedido.
    state.sale = { id: newCommandId(), kind: MARE_SELL, symbol, sliceId: "", mode, sent: false, done: false, controller: null };
  }
  const q = quoteOf(symbol);
  const price = lastPrice(pair);
  const est = estimateMareSale(pos, price);
  const live = mode === "live";
  els.vendaTitulo.textContent = `Vender agora a posição da Maré · ${symbol}`;
  els.vendaResumo.replaceChildren(
    factList([
      ["Modo", live ? "Dinheiro real" : formatMode(mode)],
      ["Comprou a", formatQuotePrice(pos.entryPrice)],
      ["Quantidade", formatQty(pos.quantity)],
      ["Preço agora", est ? formatQuotePrice(est.price) : "—"],
      ["Valor da venda", est ? formatMoney(est.value, q) : "—"],
      ["Resultado", est?.pnl != null ? `${formatMoney(est.pnl, q, { signed: true })} (${formatSignedPercent(est.pnlPct)})` : "—"],
      ["Taxa (0,1% na compra e na venda)", est ? formatMoney(est.fee, q) : "—"],
    ]),
    el("p", { class: "hint" }, `É uma estimativa com o preço desta tela. O bot vende a posição inteira no preço do momento em que pegar o pedido (até 15 segundos depois), sem esperar o fechamento das 21h.${live ? "" : " Simulado: nenhuma ordem vai para a Binance."}`),
  );
  const info = bandInfo(pair);
  const lower = info?.position?.lower;
  els.vendaRegra.className = "hint";
  els.vendaRegra.textContent = `Depois da venda, a Maré não compra ${symbol} de novo só porque o preço segue acima da faixa: ela espera um fechamento diário abaixo da linha de baixo${lower != null ? ` (hoje ${formatQuotePrice(lower)})` : ""} e compra no primeiro fechamento acima da linha de cima depois disso.`;
  els.vendaPalavraCampo.hidden = !needsConfirmWord(mode);
  els.vendaPalavraRotulo.textContent = `Esta venda usa dinheiro real. Digite ${LIVE_CONFIRM_WORD} para confirmar.`;
  els.vendaPalavra.value = "";
  els.vendaConfirmar.textContent = live ? "Vender com dinheiro real" : "Vender posição (simulado)";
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
  const word = confirmWordFor(sale.kind);
  if (needsConfirmWord(sale.mode) && els.vendaPalavra.value.trim().toUpperCase() !== word) {
    setSaleError(`Digite ${word} para confirmar.`);
    els.vendaPalavra.focus();
    return;
  }
  sale.controller?.abort();
  const controller = new AbortController();
  sale.controller = controller;
  els.vendaConfirmar.disabled = true;
  els.vendaEstado.textContent = "Enviando o pedido…";
  try {
    const sent = await postSellCommand(state.apiBaseUrl, key, { id: sale.id, kind: sale.kind, mode: sale.mode, symbol: sale.symbol, sliceId: sale.sliceId }, { signal: controller.signal });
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
  if (command.status === "done" && r && sale.kind === GARIMPO_BUY) {
    const real = sale.mode === "live" ? " na Binance, com dinheiro real" : "";
    els.vendaEstado.textContent = `Fatia comprada${real} a ${formatQuotePrice(r.price)}, no valor de ${formatMoney(r.value, q)}. Ela vende no alvo de +100% como as outras.`;
  } else if (command.status === "done" && r && sale.kind === FAROL_BUY) {
    const real = sale.mode === "live" ? " na Binance, com dinheiro real," : "";
    els.vendaEstado.textContent = `Comprado${real} a ${formatQuotePrice(r.price)}, no valor de ${formatMoney(r.value, q)}. O bot vende sozinho no alvo ou no stop.`;
  } else if (command.status === "done" && r && sale.kind === FAROL_SELL) {
    els.vendaEstado.textContent = `Vendido a ${formatQuotePrice(r.price)}. Entraram ${formatMoney(r.value, q)} no caixa, com lucro líquido de ${formatMoney(r.pnl, q, { signed: true })}.`;
  } else if (command.status === "done" && r && sale.kind === MARE_SELL) {
    els.vendaEstado.textContent = `Posição vendida a ${formatQuotePrice(r.price)}. Entraram ${formatMoney(r.value, q)} no caixa, com resultado de ${formatMoney(r.pnl, q, { signed: true })}. A Maré agora espera um fechamento abaixo da faixa antes de comprar ${sale.symbol} de novo.`;
  } else if (command.status === "done" && r) {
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

/** A Maré vende na mão só a posição comprada no spot que ainda existe. */
function canSellMare(pos) {
  if (!pos || pos.stale) return false;
  if (String(pos.positionSide || "long").toLowerCase() !== "long") return false;
  return (pos.market || "spot") === "spot";
}

/** O último sinal da Maré diz que o par espera um novo cruzamento depois da venda manual. */
function mareAwaitsCross(sig) {
  const d = sig?.data;
  return Boolean(d && d.await_cross === true && String(d.position || "").toLowerCase() === "cash");
}

/** Posição aberta: o que comprou, por quanto vende, lucro agora, stop, quantidade e quando comprou. */
function openPositionBlock(pos, price, q, info, sellable = false) {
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
  if (sellable) kids.push(el("button", { type: "button", class: "button button-ghost button-small", "data-mare-sell": pos.symbol, title: "Pede ao bot para vender esta posição agora, no preço do momento" }, "Vender agora"));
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
    ["Voltou em reais", short ? "—" : formatMoney(mareReturned(trade, bnbTransactions(state.bnbTimeline)), q)],
    [short ? "Vendeu em" : "Comprou em", entry?.occurredAt ? formatWhen(entry.occurredAt) : "—"],
    [short ? "Recomprou em" : "Vendeu em", trade.occurredAt ? formatWhen(trade.occurredAt) : "—"],
  ];
  return el("div", { class: "pair-block" }, [
    el("div", { class: "pair-block-title pos-title" }, [
      sideChip(String(trade.closeReason || "").toLowerCase() === "manual" ? "Venda manual" : short ? "Recompra" : "Venda", "chip-flat"),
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

/** Do cartão da Maré para o gráfico do par, que fica no Resumo. */
function openPairChart(symbol) {
  goToTab("resumo", { focus: true });
  selectPair(symbol);
  $("#secao-grafico").scrollIntoView({ behavior: "smooth", block: "start" });
}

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
  if (state.tab !== "resumo") return; // desenha ao abrir a aba
  const pc = paletteColors();
  const candles = state.chartCandles;
  if (!candles?.length) {
    els.graficoVazio.textContent = state.chartError || "Carregando velas…";
    els.graficoVazio.hidden = false;
    return;
  }
  els.graficoVazio.hidden = true;
  const LW = await ensureCharts();
  if (state.tab !== "resumo") return;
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

  if (state.tab !== "mare") return; // desenha ao abrir a aba
  const LW = await ensureCharts();
  if (state.tab !== "mare") return;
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
  return { stop: "i-shield", take_profit: "i-flag", signal: "i-wave", manual: "i-check", flatten: "i-x", exchange: "i-alert" }[reason] || "i-info";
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

/* ---------- histórico mais antigo ---------- */

/** O painel não mostra mais a linha do tempo; só o botão de buscar trades mais antigos. */
function renderTimeline() {
  els.maisLinha.hidden = state.cursor.done || state.example || state.legacy;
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

  const bnbTxs = bnbTransactions(state.bnbTimeline);
  const body = rows.slice(0, 500).map((r) => {
    const q = quoteOf(r.symbol);
    return el("tr", {}, [
      el("td", { class: "mono" }, formatWhen(r.occurredAt)),
      el("td", {}, r.symbol),
      el("td", {}, r.positionSide === "short" ? "Vendido" : "Comprado"),
      el("td", { class: "num" }, formatQuotePrice(r.entryPrice)),
      el("td", { class: "num" }, formatQuotePrice(r.exitPrice)),
      el("td", { class: "num" }, r.positionSide === "short" ? "—" : formatMoney(mareReturned(r, bnbTxs), q)),
      el("td", { class: `num ${tone(r.pnlQuote)}` }, formatMoney(r.pnlQuote, q, { signed: true })),
      el("td", { class: `num ${tone(r.pnlPercent)}` }, formatSignedPercent(r.pnlPercent)),
      el("td", {}, formatCloseReason(r.closeReason)),
      el("td", { class: "num" }, r.duration != null ? formatDuration(r.duration) || "—" : "—"),
    ]);
  });
  if (!body.length) body.push(el("tr", {}, el("td", { colspan: "10", class: "faint" }, "Nenhum trade fechado.")));
  els.tabela.querySelector("tbody").replaceChildren(...body);
  const more = state.cursor.done ? "" : " Há trades mais antigos: use Carregar mais antigos aqui embaixo.";
  els.notaTabela.textContent = `${rows.length} trades${rows.length > 500 ? ", mostrando os 500 primeiros da ordem escolhida" : ""}. Resultado com a estimativa de taxa quando o bot a inclui.${more}`;
}

/* ---------- utilidades ---------- */

const whenFormat = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

function formatWhen(date) {
  return date instanceof Date && !Number.isNaN(date.getTime()) ? whenFormat.format(date) : "—";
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
