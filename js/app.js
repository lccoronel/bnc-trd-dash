import {
  ApiError,
  REPORT_MODES,
  applyLocalFilters,
  dateInputToInstant,
  deriveSummary,
  emptySummary,
  fetchDashboard,
  markFromTicker,
  matchesFilters,
  modesForTotals,
  normalizeOrder,
  normalizeStatus,
  normalizeSymbolInput,
  normalizeSummary,
  normalizeTrade,
  publicTickerUrl,
  sortByNewest,
  splitDashboardFilters,
  apiFilterKey,
  summaryHasNumbers,
} from "./api.js";
import {
  GLOSSARY,
  commitUrl,
  describeDay,
  describeLastSeen,
  describeOpenPosition,
  describePositionSize,
  describeTrade,
  describeUnrealized,
  deriveOpenPositions,
  entryOrderForTrade,
  isInstanceOnline,
  marketTip,
  modeTip,
  shortCommit,
  strategyTip,
} from "./explain.js";
import {
  formatAmount,
  formatCloseReason,
  formatCount,
  formatDuration,
  formatExitSource,
  formatMarket,
  formatMode,
  formatOrderType,
  formatPercent,
  formatPrice,
  formatQuoteMagnitude,
  formatRole,
  formatSide,
  formatStatus,
  formatTime,
  formatWinRate,
  toneForNumber,
} from "./format.js";

const STORAGE_KEY = "bnc-trd-dash.apiBaseUrl";

const els = {
  formApi: document.querySelector("#form-api"),
  apiUrl: document.querySelector("#api-url"),
  fonte: document.querySelector("#fonte-atual"),
  erroUrl: document.querySelector("#erro-url"),
  conexao: document.querySelector("#conexao"),
  formFiltros: document.querySelector("#form-filtros"),
  modos: [...document.querySelectorAll("[data-mode]")],
  par: document.querySelector("#filtro-par"),
  mercado: document.querySelector("#filtro-mercado"),
  estrategia: document.querySelector("#filtro-estrategia"),
  de: document.querySelector("#filtro-de"),
  ate: document.querySelector("#filtro-ate"),
  listaPares: document.querySelector("#lista-pares"),
  listaEstrategias: document.querySelector("#lista-estrategias"),
  notaFiltroLocal: document.querySelector("#nota-filtro-local"),
  bannerExemplo: document.querySelector("#banner-exemplo"),
  avisoParcial: document.querySelector("#aviso-parcial"),
  totais: document.querySelector("#totais"),
  notaTotais: document.querySelector("#nota-totais"),
  estado: document.querySelector("#estado"),
  painelOrdens: document.querySelector("#painel-ordens"),
  painelTrades: document.querySelector("#painel-trades"),
  listaOrdens: document.querySelector("#lista-ordens"),
  listaTrades: document.querySelector("#lista-trades"),
  contagemOrdens: document.querySelector("#contagem-ordens"),
  contagemTrades: document.querySelector("#contagem-trades"),
  tabOrdens: document.querySelector("#tab-ordens"),
  tabTrades: document.querySelector("#tab-trades"),
  atualizado: document.querySelector("#atualizado"),
  botaoExemplo: document.querySelector("#botao-exemplo"),
  botaoEsquecer: document.querySelector("#botao-esquecer"),
  botaoAtualizar: document.querySelector("#botao-atualizar"),
  conteudo: document.querySelector("#conteudo"),
  secaoStatus: document.querySelector("#secao-status"),
  statusBot: document.querySelector("#status-bot"),
  secaoPosicoes: document.querySelector("#secao-posicoes"),
  listaPosicoes: document.querySelector("#lista-posicoes"),
  notaPosicoes: document.querySelector("#nota-posicoes"),
  secaoResumo: document.querySelector("#secao-resumo"),
  resumoDia: document.querySelector("#resumo-dia"),
  glossario: document.querySelector("#glossario"),
};

const state = {
  source: "none",
  urlOrigin: "none",
  apiBaseUrl: "",
  mode: "all",
  example: false,
  localExample: false,
  loading: false,
  updatedAt: null,
  knownStrategies: new Set(),
  knownSymbols: new Set(),
  cache: null,
  cacheKey: "",
  inflightKey: "",
};

let requestSeq = 0;
let controller = null;
let debounceTimer = null;
let markSeq = 0;
let tipSeq = 0;

boot();

function boot() {
  const initial = resolveInitialUrl();
  state.apiBaseUrl = initial.url;
  state.urlOrigin = initial.origin;
  els.apiUrl.value = initial.url;
  els.conexao.open = !initial.url;

  els.formApi.addEventListener("submit", onSaveUrl);
  els.formFiltros.addEventListener("submit", (event) => {
    event.preventDefault();
    refresh();
  });
  els.formFiltros.addEventListener("input", (event) => {
    if (event.target === els.par) writeSymbolField();
    scheduleRefresh();
  });
  els.formFiltros.addEventListener("change", (event) => {
    if (event.target === els.mercado) refresh();
  });
  for (const button of els.modos) {
    button.addEventListener("click", () => setMode(button.dataset.mode));
  }
  els.tabOrdens.addEventListener("click", () => setTab("orders"));
  els.tabTrades.addEventListener("click", () => setTab("trades"));
  els.botaoExemplo.addEventListener("click", () => {
    if (state.example) leaveExample();
    else showExample();
  });
  els.botaoEsquecer.addEventListener("click", forgetUrl);
  document.querySelector("#botao-tentar")?.addEventListener("click", refresh);
  els.conteudo.addEventListener("click", onBadgeClick);

  renderGlossary();
  renderSource();
  renderEmptyTotals();
  if (state.apiBaseUrl) refresh();
  else showWaiting();
}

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
  clearUrlError();
  if (!raw) {
    showUrlError("Informe o endereço da API.");
    return;
  }
  state.apiBaseUrl = raw;
  state.urlOrigin = "browser";
  state.localExample = false;
  state.example = false;
  state.cache = null;
  state.cacheKey = "";
  const saved = writeStorage(raw);
  renderSource();
  if (!saved) {
    showUrlError("Não deu para guardar no navegador. O endereço vale só até recarregar a página.");
  }
  refresh();
}

function forgetUrl() {
  writeStorage("");
  state.localExample = false;
  state.cache = null;
  state.cacheKey = "";
  const configured = String(window.DASHBOARD_CONFIG?.apiBaseUrl ?? "").trim();
  if (configured) {
    state.apiBaseUrl = configured;
    state.urlOrigin = "file";
    els.apiUrl.value = configured;
  } else {
    state.apiBaseUrl = "";
    state.urlOrigin = "none";
    els.apiUrl.value = "";
    state.example = false;
    cancelRequest();
    renderSource();
    showWaiting();
    return;
  }
  state.example = false;
  renderSource();
  refresh();
}

function leaveExample() {
  state.localExample = false;
  state.example = false;
  state.showingExample = false;
  renderSource();
  if (state.apiBaseUrl) refresh();
  else showWaiting();
}

function setMode(mode) {
  state.mode = mode;
  for (const button of els.modos) {
    const selected = button.dataset.mode === mode;
    button.setAttribute("aria-checked", selected ? "true" : "false");
  }
  if (state.example || state.apiBaseUrl) refresh();
}

function setTab(tab) {
  const orders = tab === "orders";
  els.tabOrdens.setAttribute("aria-selected", orders ? "true" : "false");
  els.tabTrades.setAttribute("aria-selected", orders ? "false" : "true");
  els.painelOrdens.hidden = !orders;
  els.painelTrades.hidden = orders;
  els.tabOrdens.tabIndex = orders ? 0 : -1;
  els.tabTrades.tabIndex = orders ? -1 : 0;
}

function writeSymbolField() {
  const next = normalizeSymbolInput(els.par.value);
  if (els.par.value === next) return;
  const pos = els.par.selectionStart;
  els.par.value = next;
  if (pos != null) els.par.setSelectionRange(pos, pos);
}

function scheduleRefresh() {
  clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => {
    if (state.localExample || state.apiBaseUrl) refresh();
  }, 300);
}

function readUiFilters() {
  return {
    mode: state.mode,
    market: els.mercado.value.trim(),
    symbol: normalizeSymbolInput(els.par.value),
    strategy: els.estrategia.value.trim(),
    from: dateInputToInstant(els.de.value, "start"),
    to: dateInputToInstant(els.ate.value, "end"),
  };
}

function currentSplit() {
  return splitDashboardFilters(readUiFilters(), [...state.knownStrategies]);
}

function present(result, split) {
  const view = applyLocalFilters(result, split.display);
  view.localOnly = Boolean(split.localOnly) && !result.example;
  view.localNote = view.localOnly ? localNote(split) : "";
  return view;
}

function localNote(split) {
  const symbol = Boolean(split.display?.symbol && !split.api?.symbol);
  const strategy = Boolean(split.display?.strategy && !split.api?.strategy);
  if (symbol && strategy) {
    return "O par e a estratégia ainda não foram para a API. A lista foi filtrada nesta tela. Os totais continuam os da API, sem esse recorte.";
  }
  if (symbol) {
    return "O par ainda está incompleto e não foi para a API. A lista foi filtrada nesta tela. Os totais continuam os da API, sem esse recorte.";
  }
  if (strategy) {
    return "Essa estratégia não é um nome já visto, então não foi para a API. A lista foi filtrada nesta tela. Os totais continuam os da API, sem esse recorte.";
  }
  return "";
}

function rememberNames(orders, trades) {
  for (const record of [...orders, ...trades]) {
    if (record.symbol) state.knownSymbols.add(record.symbol);
    if (record.strategy) state.knownStrategies.add(record.strategy);
  }
  fillSuggestions();
}

function refresh() {
  clearTimeout(debounceTimer);
  const filters = readUiFilters();
  if (filters.from && filters.to && filters.from > filters.to) {
    els.avisoParcial.hidden = false;
    els.avisoParcial.textContent = "A data inicial é depois da final. Ajuste o período; a API não foi consultada.";
    return;
  }
  if (state.localExample) {
    showExample();
    return;
  }
  if (!state.apiBaseUrl) {
    showWaiting();
    return;
  }
  const split = currentSplit();
  const key = apiFilterKey(split.api);
  if (state.cache && state.cacheKey === key) {
    renderDashboard(present(state.cache, split));
    return;
  }
  if (state.inflightKey === key) return;
  loadFromApi();
}

async function loadFromApi() {
  const seq = beginRequest();
  const wasLocal = state.localExample;
  state.localExample = false;
  state.example = false;
  state.showingExample = false;
  if (wasLocal) {
    els.bannerExemplo.hidden = true;
    els.listaOrdens.replaceChildren();
    els.listaTrades.replaceChildren();
    hideStory();
    renderEmptyTotals();
  }
  setLoading(true);
  clearUrlError();
  const split = currentSplit();
  state.inflightKey = apiFilterKey(split.api);
  try {
    const result = await fetchDashboard(state.apiBaseUrl, readUiFilters(), {
      signal: controller.signal,
      knownStrategies: [...state.knownStrategies],
    });
    if (seq !== requestSeq) return;
    rememberNames(result.orders, result.trades);
    state.cache = result;
    state.cacheKey = apiFilterKey(result.apiFilters);
    state.example = result.example;
    state.showingExample = result.example;
    state.updatedAt = new Date();
    renderSource();
    renderDashboard(present(result, currentSplit()));
    const follow = currentSplit();
    if (apiFilterKey(follow.api) !== state.cacheKey && seq === requestSeq) {
      await loadFromApi();
    }
  } catch (error) {
    if (error?.name === "AbortError" || seq !== requestSeq) return;
    const message =
      error instanceof ApiError ? error.message : "Não foi possível carregar os dados da API.";
    showUrlError(message);
    renderFailure(message);
  } finally {
    if (seq === requestSeq) {
      state.inflightKey = "";
      setLoading(false);
    }
  }
}

async function showExample() {
  const seq = beginRequest();
  setLoading(true);
  try {
    const sample = await import("./sample-data.js");
    state.localExample = true;
    const filters = readUiFilters();
    const modes = modesForTotals(filters);
    const orders = sortByNewest(
      sample.sampleOrders().map(normalizeOrder).filter(Boolean).filter((record) => matchesFilters(record, filters)),
    );
    const trades = sortByNewest(
      sample.sampleTrades().map(normalizeTrade).filter(Boolean).filter((record) => matchesFilters(record, filters)),
    );
    const unfiltered =
      !filters.market && !filters.symbol && !filters.strategy && !filters.from && !filters.to && filters.mode === "all";
    const summaries = {};
    const summaryErrors = {};
    for (const mode of REPORT_MODES) {
      summaryErrors[mode] = null;
      if (!modes.includes(mode)) {
        summaries[mode] = null;
        continue;
      }
      summaries[mode] = unfiltered
        ? normalizeSummary(sample.sampleSummary(mode))
        : deriveSummary(trades.filter((trade) => trade.mode === mode));
    }
    rememberNames(orders, trades);
    if (seq !== requestSeq) return;
    state.example = true;
    state.showingExample = true;
    state.updatedAt = new Date();
    renderSource();
    renderDashboard({
      example: true,
      modes,
      orders,
      trades,
      summaries,
      status: normalizeStatus(sample.sampleStatus()),
      statusError: null,
      errors: { orders: null, trades: null, summaries: summaryErrors },
    });
  } finally {
    if (seq === requestSeq) setLoading(false);
  }
}

function beginRequest() {
  cancelRequest();
  requestSeq += 1;
  controller = new AbortController();
  return requestSeq;
}

function cancelRequest() {
  controller?.abort();
}

function setLoading(loading) {
  state.loading = loading;
  els.botaoAtualizar.disabled = loading;
  els.formApi.querySelector("button[type=submit]").disabled = loading;
  document.body.dataset.loading = loading ? "true" : "false";
  document.querySelector("#conteudo").setAttribute("aria-busy", loading ? "true" : "false");
  if (!loading) return;
  els.atualizado.textContent = "Carregando ordens, trades e totais…";
  if (!state.updatedAt) {
    els.estado.hidden = false;
    els.estado.className = "state";
    els.estado.replaceChildren(el("p", {}, "Carregando ordens, trades e totais…"));
  }
}

function showWaiting() {
  state.example = false;
  state.localExample = false;
  state.showingExample = false;
  state.updatedAt = null;
  els.bannerExemplo.hidden = true;
  els.avisoParcial.hidden = true;
  renderEmptyTotals();
  els.notaTotais.textContent = "Os totais aparecem quando a API responder.";
  els.contagemOrdens.textContent = "";
  els.contagemTrades.textContent = "";
  els.listaOrdens.replaceChildren();
  els.listaTrades.replaceChildren();
  hideStory();
  els.atualizado.textContent = "";
  els.estado.hidden = false;
  els.estado.className = "state";
  els.estado.replaceChildren(
    el("h3", {}, "Falta o endereço da API"),
    el(
      "p",
      {},
      "Cole a URL base aqui em cima quando ela existir. Até lá o painel não mostra operações — ele não inventa histórico do bot.",
    ),
  );
  updateExampleButton();
  fillSuggestions();
  if (els.notaFiltroLocal) {
    els.notaFiltroLocal.hidden = true;
    els.notaFiltroLocal.textContent = "";
  }
}

function renderFailure(message) {
  els.bannerExemplo.hidden = true;
  els.avisoParcial.hidden = true;
  if (els.notaFiltroLocal) {
    els.notaFiltroLocal.hidden = true;
    els.notaFiltroLocal.textContent = "";
  }
  renderEmptyTotals();
  els.notaTotais.textContent = "";
  els.listaOrdens.replaceChildren();
  els.listaTrades.replaceChildren();
  hideStory();
  els.contagemOrdens.textContent = "";
  els.contagemTrades.textContent = "";
  els.atualizado.textContent = "";
  els.estado.hidden = false;
  els.estado.className = "state state-error";
  const retry = el("button", { type: "button", class: "button button-secondary", id: "botao-tentar" }, "Tentar de novo");
  retry.addEventListener("click", refresh);
  els.estado.replaceChildren(el("h3", {}, "Não foi possível carregar"), el("p", {}, message), retry);
}

function renderDashboard(result) {
  const summaryFailures = Object.values(result.errors.summaries || {}).filter(Boolean);
  const failed = [result.errors.orders, result.errors.trades, ...summaryFailures].filter(Boolean);
  const anySummary = Object.values(result.summaries || {}).some(summaryHasNumbers);
  const loadedSomething = !result.errors.orders || !result.errors.trades || anySummary;

  els.bannerExemplo.hidden = !result.example;
  if (els.notaFiltroLocal) {
    els.notaFiltroLocal.hidden = !result.localNote;
    els.notaFiltroLocal.textContent = result.localNote || "";
  }
  updateExampleButton();

  if (!loadedSomething) {
    const message = failed[0]?.message || "Não foi possível carregar os dados da API.";
    showUrlError(message);
    renderFailure(message);
    return;
  }

  clearUrlError();
  renderNotices(result);
  renderStatus(result);
  renderOpenPositions(result);
  renderDaySummary(result);
  renderTotals(result);
  renderList(els.listaOrdens, result.orders, "order", result.errors.orders);
  renderList(els.listaTrades, result.trades, "trade", result.errors.trades, result.orders);
  els.contagemOrdens.textContent = result.errors.orders ? "" : ` (${formatCount(result.orders.length)})`;
  els.contagemTrades.textContent = result.errors.trades ? "" : ` (${formatCount(result.trades.length)})`;
  rememberNames(result.orders, result.trades);

  const anyList = result.orders.length + result.trades.length > 0 || failed.length === 0;
  els.estado.hidden = anyList;
  if (!anyList) {
    els.estado.className = "state";
    els.estado.replaceChildren(el("p", {}, "A API não devolveu ordens nem trades com esses filtros."));
  }

  els.atualizado.textContent = state.updatedAt
    ? `Atualizado às ${formatTime(state.updatedAt)} (horário de Brasília).`
    : "";
}

function renderNotices(result) {
  const parts = [];
  if (result.errors.orders) parts.push(result.errors.orders.message);
  if (result.errors.trades) parts.push(result.errors.trades.message);
  for (const mode of result.modes || []) {
    const error = result.errors.summaries?.[mode];
    if (error) parts.push(error.message);
  }
  els.avisoParcial.hidden = parts.length === 0;
  els.avisoParcial.textContent = parts.join(" ");
}

function renderTotals(result) {
  const modes = result.modes?.length ? result.modes : REPORT_MODES;
  let anyDerived = false;
  const blocks = modes.map((mode) => {
    const block = totalsForMode(mode, result);
    if (block.derived) anyDerived = true;
    return modeBlock(mode, block.summary);
  });
  els.totais.replaceChildren(...blocks);
  els.notaTotais.textContent = totalsNote(result, anyDerived);
}

function totalsForMode(mode, result) {
  const summary = result.summaries?.[mode];
  if (summaryHasNumbers(summary)) return { summary, derived: Boolean(summary.derived) };
  if (!result.errors.trades) {
    const trades = result.trades.filter((trade) => trade.mode === mode);
    return { summary: deriveSummary(trades), derived: true };
  }
  return { summary: emptySummary(), derived: false };
}

function totalsNote(result, anyDerived) {
  const many = (result.modes || []).length > 1;
  if (result.example && anyDerived) {
    return many
      ? "Totais de exemplo somados na tela, cada modo em separado. Não são do bot."
      : "Totais de exemplo somados na tela para este modo. Não são do bot.";
  }
  if (result.example) return "Totais de exemplo, separados por modo. Não são do bot.";
  if (anyDerived) {
    return "Onde a API não mandou o resumo, a soma foi feita nesta tela só com os trades daquele modo. Continua aproximada e sem taxa.";
  }
  return "Totais enviados pela API, um modo de cada vez. Simulado não entra no ao vivo.";
}

function modeBlock(mode, summary) {
  const winRate = formatWinRate(summary.winRate);
  const winBits = [];
  if (summary.winningTrades != null) winBits.push(`${formatCount(summary.winningTrades)} com ganho`);
  if (summary.losingTrades != null) winBits.push(`${formatCount(summary.losingTrades)} com perda`);
  const detail = [winRate ? `Taxa de acerto ${winRate}` : null, winBits.join(" · ")].filter(Boolean).join(" · ");

  return el("section", { class: `mode-block mode-${mode}` }, [
    el("h3", { class: "mode-title" }, formatMode(mode)),
    el("div", { class: "totals" }, [
      totalCard("Ganho", formatQuoteMagnitude(summary.gainsQuote, { signed: "gain" }), "positive", "pnl positivo, em USDT."),
      totalCard("Perda", formatQuoteMagnitude(summary.lossesQuote, { signed: "loss" }), "negative", "Valor absoluto do pnl negativo."),
      totalCard("Líquido", formatQuoteMagnitude(summary.netQuote), toneForNumber(summary.netQuote), "Soma de todos os pnl deste modo."),
      totalCard("Trades fechados", formatCount(summary.closedTrades), "flat", detail || "Trade zero não entra em ganho nem em perda."),
    ]),
  ]);
}

function renderEmptyTotals() {
  els.totais.replaceChildren(
    el("p", { class: "hint" }, "Ganho, perda e líquido aparecem separados: simulado, testnet e ao vivo."),
  );
}

function totalCard(label, value, tone, detail) {
  return el("article", { class: `total tone-${tone}` }, [
    el("p", { class: "total-label" }, label),
    el("p", { class: "total-value" }, value),
    detail ? el("p", { class: "total-detail" }, detail) : null,
  ]);
}

function renderList(container, records, kind, error, orders) {
  container.replaceChildren();
  if (error) {
    container.append(
      el("div", { class: "state state-error" }, [
        el("h3", {}, kind === "order" ? "Ordens indisponíveis" : "Trades indisponíveis"),
        el("p", {}, error.message),
      ]),
    );
    return;
  }
  if (records.length === 0) {
    container.append(
      el("div", { class: "state" }, [
        el("h3", {}, kind === "order" ? "Nenhuma ordem" : "Nenhum trade fechado"),
        el(
          "p",
          {},
          kind === "order"
            ? "Nenhuma ordem com esses filtros. Se o bot ainda não enviou eventos, a lista fica vazia."
            : "Nenhum trade fechado com esses filtros.",
        ),
      ]),
    );
    return;
  }

  for (const record of records) {
    container.append(kind === "trade" ? renderTradeCard(record, orders) : renderRecord(record, kind));
  }
}

function renderRecord(record, kind) {
  const title = record.symbol || "Par não informado";
  const topEnd =
    kind === "trade"
      ? renderPnl(record)
      : el("p", { class: "status-slot" }, [pill(formatStatus(record.status), statusClass(record.status))]);

  const facts =
    kind === "trade"
      ? [
          fact("Mercado", formatMarket(record.market)),
          fact("Estratégia", record.strategy || "—"),
          fact("Lado", formatSide(record)),
          fact("Quantidade", formatAmount(record.quantity)),
          fact("Entrada", formatAmount(record.entryPrice)),
          fact("Saída", formatAmount(record.exitPrice)),
          fact("Modo", pill(formatMode(record.mode), `pill pill-${record.mode || "unknown"}`)),
          fact("Fechamento", formatCloseReason(record.closeReason)),
          fact("Preço de saída", formatExitSource(record.exitPriceSource)),
        ]
      : [
          fact("Mercado", formatMarket(record.market)),
          fact("Estratégia", record.strategy || "—"),
          fact("Função", formatRole(record.role)),
          fact("Lado", formatSide(record)),
          fact("Tipo", formatOrderType(record.orderType)),
          fact("Quantidade", formatAmount(record.quantity)),
          fact("Preço", formatPrice(record.price)),
          fact("Modo", pill(formatMode(record.mode), `pill pill-${record.mode || "unknown"}`)),
          fact("Status", pill(formatStatus(record.status), statusClass(record.status))),
        ];

  if (kind === "order" && record.stopPrice != null) {
    facts.push(fact("Gatilho", formatAmount(record.stopPrice)));
  }

  const article = el("article", { class: `record record-${kind}` }, [
    el("div", { class: "record-top" }, [
      el("div", {}, [
        el("h3", {}, title),
        el("p", { class: "when" }, [
          el(
            "time",
            { datetime: record.occurredAt ? record.occurredAt.toISOString() : undefined },
            formatTime(record.occurredAt),
          ),
          " · horário de Brasília",
        ]),
      ]),
      topEnd,
    ]),
    el("dl", { class: "facts" }, facts),
  ]);

  if (kind === "trade") {
    article.append(el("p", { class: "caveat" }, tradeCaveat(record)));
  }

  const extra = extraLines(record);
  if (extra.length) {
    article.append(
      el("details", { class: "ids" }, [el("summary", {}, "Identificadores"), ...extra.map((line) => el("p", {}, line))]),
    );
  }
  return article;
}

function tradeCaveat(record) {
  const parts = [];
  if (record.feesIncluded === true) {
    parts.push("Aproximado. No simulado, a taxa estimada já entrou neste valor.");
  } else if (record.approximate !== false || record.feesIncluded === false) {
    parts.push("Aproximado, sem a taxa da corretora.");
  }
  if (String(record.exitPriceSource).toLowerCase() === "candle") {
    parts.push("A saída usa o fechamento da vela, não o negócio na corretora.");
  }
  return parts.join(" ");
}

function renderPnl(record) {
  const percent = formatPercent(record.pnlPercent);
  const lines = [el("strong", {}, formatQuoteMagnitude(record.pnlQuote))];
  if (percent) {
    lines.push(el("span", { class: "pct" }, percent));
  } else if (record.entryPrice == null || record.exitPrice == null) {
    lines.push(el("span", { class: "pct missing" }, "Sem entrada e saída para o %"));
  } else {
    lines.push(el("span", { class: "pct missing" }, "Percentual indisponível"));
  }
  return el("p", { class: `pnl tone-${toneForNumber(record.pnlQuote)}` }, lines);
}

function extraLines(record) {
  const lines = [];
  if (record.id) lines.push(`Evento: ${record.id}`);
  if (record.clientOrderId) lines.push(`Cliente: ${record.clientOrderId}`);
  if (record.exchangeOrderId) lines.push(`Corretora: ${record.exchangeOrderId}`);
  if (record.entryClientOrderId) lines.push(`Entrada: ${record.entryClientOrderId}`);
  if (record.exitClientOrderId) lines.push(`Saída: ${record.exitClientOrderId}`);
  if (record.reduceOnly) lines.push("Só reduz a posição.");
  if (record.closePosition) lines.push("Fecha a posição inteira.");
  return lines;
}

function fact(label, value) {
  return el("div", {}, [el("dt", {}, label), el("dd", {}, value)]);
}

function pill(text, className) {
  return el("span", { class: className }, text);
}

function statusClass(status) {
  const key = String(status || "").toUpperCase();
  if (key === "FILLED" || key === "CLOSED") return "pill pill-ok";
  if (key === "SIMULATED") return "pill pill-dry_run";
  if (key === "CANCELED" || key === "CANCELLED" || key === "REJECTED" || key === "EXPIRED") return "pill pill-bad";
  if (key === "UNKNOWN") return "pill pill-wait";
  if (key === "PARTIALLY_FILLED" || key === "NEW") return "pill pill-wait";
  return "pill";
}

function fillSuggestions() {
  fillDataList(els.listaPares, unique([...state.knownSymbols]));
  fillDataList(els.listaEstrategias, unique([...state.knownStrategies]));
}

function unique(values) {
  return [...new Set(values.map((value) => String(value || "").trim()).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b, "pt-BR"),
  );
}

function fillDataList(list, values) {
  list.replaceChildren(...values.map((value) => el("option", { value })));
}

function renderSource() {
  updateExampleButton();
  if (state.localExample) {
    els.fonte.textContent = "Mostrando dados de exemplo desta página, sem chamar a API.";
    return;
  }
  if (!state.apiBaseUrl) {
    els.fonte.textContent = "Nenhum endereço configurado.";
    return;
  }
  const origins = {
    query: "Endereço deste link",
    browser: "Endereço salvo neste navegador",
    file: "Endereço do arquivo js/config.js",
  };
  els.fonte.textContent = `${origins[state.urlOrigin] || "Endereço em uso"}: ${state.apiBaseUrl}`;
}

function updateExampleButton() {
  els.botaoExemplo.textContent = state.localExample ? "Sair dos dados de exemplo" : "Ver dados de exemplo";
  els.botaoExemplo.setAttribute("aria-pressed", state.localExample ? "true" : "false");
}

function hideStory() {
  markSeq += 1;
  els.secaoStatus.hidden = true;
  els.statusBot.replaceChildren();
  els.secaoPosicoes.hidden = true;
  els.listaPosicoes.replaceChildren();
  els.secaoResumo.hidden = true;
  els.resumoDia.replaceChildren();
}

function renderStatus(result) {
  els.secaoStatus.hidden = false;
  const instances = result.status?.instances || [];
  if (result.statusError || instances.length === 0) {
    els.statusBot.replaceChildren(
      el(
        "p",
        { class: "hint" },
        "A versão ainda não foi informada pelo bot. O restante do painel segue normal.",
      ),
    );
    return;
  }
  const now = new Date();
  els.statusBot.replaceChildren(...instances.map((instance) => renderInstance(instance, now)));
}

function renderInstance(instance, now) {
  const online = isInstanceOnline(instance, now);
  const commit = shortCommit(instance.commit);
  const href = commitUrl(instance.commit);
  const rows = [];
  if (instance.version) rows.push(fact("Versão", instance.version));
  if (commit) {
    rows.push(
      fact(
        "Commit",
        href
          ? el("a", { href, rel: "noreferrer noopener", target: "_blank" }, `${commit} (abre no GitHub)`)
          : commit,
      ),
    );
  }
  if (instance.builtAt) rows.push(fact("Montado em", `${formatTime(instance.builtAt)} (horário de Brasília)`));
  if (instance.startedAt) rows.push(fact("No ar desde", `${formatTime(instance.startedAt)} (horário de Brasília)`));
  if (instance.uptimeSeconds != null) {
    rows.push(fact("Tempo ligado", formatDuration(instance.uptimeSeconds * 1000) || "—"));
  }
  rows.push(fact("Visto por último", describeLastSeen(instance, now)));
  if (instance.mode) rows.push(fact("Modo", formatMode(instance.mode)));
  const config = [instance.configName, instance.configSource].filter(Boolean).join(" · ");
  if (config) rows.push(fact("Configuração", config));
  if (instance.symbols?.length) rows.push(fact("Pares", instance.symbols.join(", ")));

  const name = instance.instance ? ` · ${instance.instance}` : "";
  return el("article", { class: "status-card" }, [
    el("p", { class: "presence" }, [
      el("span", { class: online ? "dot dot-on" : "dot dot-off", "aria-hidden": "true" }),
      `${online ? "No ar" : "Sem sinal"}${name}`,
    ]),
    el("dl", { class: "status-list" }, rows),
  ]);
}

function renderOpenPositions(result) {
  els.secaoPosicoes.hidden = false;
  const filters = readUiFilters();
  const dated = Boolean(filters.from || filters.to);
  els.notaPosicoes.textContent = dated
    ? "Entrada que ainda não teve saída neste recorte. Com filtro de data, uma saída fora do período pode fazer uma operação antiga parecer aberta. O stop costuma ficar perto de 1,5 vez o ATR e o alvo perto de 2 vezes, limitado entre 0,5% e 2%. Depois de um stop, o bot espera 3 velas."
    : "Entrada que ainda não teve saída. O stop costuma ficar perto de 1,5 vez o ATR e o alvo perto de 2 vezes, limitado entre 0,5% e 2% do preço. Depois de um stop, o bot espera 3 velas antes de entrar de novo.";

  if (result.errors.orders) {
    els.listaPosicoes.replaceChildren(
      el("p", {}, `Sem as ordens não dá para saber o que ainda está aberto. ${result.errors.orders.message}`),
    );
    return;
  }
  if (result.errors.trades) {
    els.listaPosicoes.replaceChildren(
      el(
        "p",
        {},
        `Os trades não carregaram, então uma operação já fechada poderia parecer aberta. ${result.errors.trades.message}`,
      ),
    );
    return;
  }

  const positions = deriveOpenPositions(result.orders, result.trades);
  if (positions.length === 0) {
    els.listaPosicoes.replaceChildren(
      el(
        "p",
        { class: "hint" },
        "Nenhuma posição aberta neste recorte. Quando o bot entra e ainda não saiu, o card aparece aqui.",
      ),
    );
    return;
  }

  markSeq += 1;
  const seq = markSeq;
  els.listaPosicoes.replaceChildren(...positions.map(renderPosition));
  fillMarks(positions, seq);
}

function renderPosition(position) {
  const story = describeOpenPosition(position);
  const size = describePositionSize(position);
  return el("article", { class: "record" }, [
    el("h3", {}, position.symbol || "Par não informado"),
    el("p", { class: "story" }, story.lead),
    el("p", { class: "story" }, story.stopSentence),
    el("p", { class: "story" }, story.targetSentence),
    size ? el("p", { class: "aside" }, size) : null,
    el("div", { class: "badges" }, [
      badge(formatMarket(position.market), marketTip(position.market)),
      badge(position.strategy || "Estratégia", strategyTip(position.strategy)),
      badge(formatMode(position.mode), modeTip(position.mode)),
    ]),
    el("p", { class: "aside unrealized", "data-mark": position.key, hidden: true }),
  ]);
}

async function fillMarks(positions, seq) {
  const jobs = new Map();
  for (const position of positions) {
    const url = publicTickerUrl(position.symbol, position.market, position.mode);
    if (!url || jobs.has(url)) continue;
    jobs.set(
      url,
      fetch(url, { cache: "no-store", credentials: "omit" })
        .then(async (response) => (response.ok ? markFromTicker(await response.json()) : null))
        .catch(() => null),
    );
  }

  const prices = new Map();
  await Promise.all(
    [...jobs.entries()].map(async ([url, job]) => {
      prices.set(url, await job);
    }),
  );
  if (seq !== markSeq) return;

  for (const position of positions) {
    const url = publicTickerUrl(position.symbol, position.market, position.mode);
    const mark = url ? prices.get(url) : null;
    const view = mark == null ? null : describeUnrealized(position, mark);
    if (!view) continue;
    const node = els.listaPosicoes.querySelector(`[data-mark="${CSS.escape(position.key)}"]`);
    if (!node) continue;
    node.hidden = false;
    node.className = `aside unrealized tone-${view.tone}`;
    node.textContent = view.text;
  }
}

function renderDaySummary(result) {
  els.secaoResumo.hidden = false;
  if (result.errors.trades) {
    els.resumoDia.replaceChildren(
      el("p", {}, `Os trades não carregaram, então o resumo do dia fica de fora. ${result.errors.trades.message}`),
    );
    return;
  }
  const filters = readUiFilters();
  const scope = filters.from || filters.to ? "range" : "today";
  const modes = result.modes?.length ? result.modes : REPORT_MODES;
  els.resumoDia.replaceChildren(
    ...modes.map((mode) => {
      const trades = result.trades.filter((trade) => trade.mode === mode);
      const story = describeDay(trades, {
        now: new Date(),
        scope,
        modeLabel: formatMode(mode).toLowerCase(),
      });
      return renderDayBlock(story, formatMode(mode));
    }),
  );
}

function renderDayBlock(story, title) {
  const children = [el("h3", {}, title), el("p", { class: "story" }, story.lead)];
  if (story.weight) children.push(el("p", { class: "story" }, story.weight));
  if (!story.empty) {
    if (story.pairs.length) {
      children.push(
        el("div", {}, [
          el("p", { class: "hint" }, "Por par"),
          el("ul", { class: "plain-list" }, story.pairs.map((line) => el("li", {}, line))),
        ]),
      );
    }
    if (story.reasons.length) {
      children.push(
        el("div", {}, [
          el("p", { class: "hint" }, "Por motivo da saída"),
          el("ul", { class: "plain-list" }, story.reasons.map((line) => el("li", {}, line))),
        ]),
      );
    }
    const max = Math.max(...story.hours.map((hour) => hour.count), 0);
    const bars = story.hours.map((hour) => {
      const height = hour.count === 0 || max === 0 ? 2 : Math.max(8, Math.round((hour.count / max) * 64));
      const tone = hour.count === 0 ? "" : hour.net > 0 ? "up" : hour.net < 0 ? "down" : "flat";
      const net = hour.netKnown ? formatQuoteMagnitude(hour.net) : "sem resultado";
      const count = hour.count === 1 ? "1 operação" : `${hour.count} operações`;
      return el("span", {
        class: `hour-bar ${tone}`.trim(),
        style: `height:${height}px`,
        title: `${hour.label}: ${count}, líquido ${net}`,
      });
    });
    const spoken = story.hours
      .filter((hour) => hour.count > 0)
      .map((hour) => {
        const net = hour.netKnown ? formatQuoteMagnitude(hour.net) : "sem resultado";
        const count = hour.count === 1 ? "1 operação" : `${hour.count} operações`;
        return el("li", {}, `${hour.label}: ${count}, líquido ${net}`);
      });
    children.push(
      el("p", { class: "hint hour-caption" }, story.hourCaption),
      el("div", { class: "hour-strip", "aria-hidden": "true" }, bars),
      el("div", { class: "hour-labels", "aria-hidden": "true" }, story.hours.map((hour) => el("span", {}, hour.hour % 6 === 0 ? hour.label : ""))),
      spoken.length ? el("ul", { class: "sr-only" }, spoken) : null,
    );
  }
  return el("section", { class: "mode-story" }, children);
}

function renderTradeCard(record, orders) {
  const story = describeTrade(record, entryOrderForTrade(orders, record));
  const numbers = [el("span", { class: "nums" }, story.resultQuote)];
  if (story.resultPercent) numbers.push(document.createTextNode(" "), el("span", { class: "nums" }, `(${story.resultPercent})`));

  const article = el("article", { class: "record record-trade" }, [
    el("div", { class: "record-top" }, [
      el("div", {}, [
        el("h3", {}, record.symbol || "Par não informado"),
        el("p", { class: "when" }, [
          el(
            "time",
            { datetime: record.occurredAt ? record.occurredAt.toISOString() : undefined },
            formatTime(record.occurredAt),
          ),
          " · horário de Brasília",
        ]),
      ]),
      el("p", { class: `pnl tone-${story.tone}` }, [
        el("strong", {}, story.resultQuote),
        story.resultPercent ? el("span", { class: "pct" }, story.resultPercent) : null,
      ]),
    ]),
    el("p", { class: "story" }, story.lead),
    el("p", { class: `result-line tone-${story.tone}` }, [document.createTextNode("Resultado: "), ...numbers]),
    story.flatNote ? el("p", { class: "aside" }, story.flatNote) : null,
    story.priceMove ? el("p", { class: "aside" }, story.priceMove) : null,
    story.feeNote ? el("p", { class: "aside" }, story.feeNote) : null,
    story.duration ? el("p", { class: "duration" }, story.duration) : null,
    el("div", { class: "badges" }, [
      badge(formatMarket(record.market), marketTip(record.market)),
      badge(record.strategy || "Estratégia", strategyTip(record.strategy)),
      badge(formatMode(record.mode), modeTip(record.mode)),
    ]),
  ]);

  const caveat = tradeCaveat(record);
  if (caveat) article.append(el("p", { class: "caveat" }, caveat));

  article.append(
    el("details", { class: "ids" }, [
      el("summary", {}, "Números"),
      el("dl", { class: "facts" }, tradeFacts(record)),
    ]),
  );
  const extra = extraLines(record);
  if (extra.length) {
    article.append(
      el("details", { class: "ids" }, [
        el("summary", {}, "Identificadores"),
        ...extra.map((line) => el("p", {}, line)),
      ]),
    );
  }
  return article;
}

function tradeFacts(record) {
  return [
    fact("Mercado", formatMarket(record.market)),
    fact("Estratégia", record.strategy || "—"),
    fact("Lado", formatSide(record)),
    fact("Quantidade", formatAmount(record.quantity)),
    fact("Entrada", formatAmount(record.entryPrice)),
    fact("Saída", formatAmount(record.exitPrice)),
    fact("Modo", pill(formatMode(record.mode), `pill pill-${record.mode || "unknown"}`)),
    fact("Fechamento", formatCloseReason(record.closeReason)),
    fact("Preço de saída", formatExitSource(record.exitPriceSource)),
  ];
}

function badge(label, tip) {
  tipSeq += 1;
  const id = `dica-${tipSeq}`;
  return el("div", { class: "badge-wrap" }, [
    el("button", { type: "button", class: "badge", "aria-expanded": "false", "aria-controls": id }, label),
    el("p", { id, class: "badge-tip", hidden: true }, tip),
  ]);
}

function onBadgeClick(event) {
  const button = event.target.closest("button.badge");
  if (!button || !els.conteudo.contains(button)) return;
  const tip = document.getElementById(button.getAttribute("aria-controls"));
  if (!tip) return;
  const willOpen = button.getAttribute("aria-expanded") !== "true";
  button.setAttribute("aria-expanded", willOpen ? "true" : "false");
  tip.hidden = !willOpen;
}

function renderGlossary() {
  els.glossario.replaceChildren(
    el("details", { class: "panel glossary" }, [
      el("summary", {}, "O que significa?"),
      el("p", { class: "hint" }, "Palavras que aparecem nos cards, em linguagem comum."),
      el(
        "dl",
        { class: "glossary-list" },
        GLOSSARY.flatMap((item) => [el("dt", {}, item.term), el("dd", {}, item.text)]),
      ),
    ]),
  );
}

function showUrlError(message) {
  els.erroUrl.hidden = false;
  els.erroUrl.textContent = message;
}

function clearUrlError() {
  els.erroUrl.hidden = true;
  els.erroUrl.textContent = "";
}

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value == null || value === false) continue;
    if (key === "class") node.className = value;
    else if (key === "hidden") node.hidden = true;
    else node.setAttribute(key, String(value));
  }
  const list = Array.isArray(children) ? children : [children];
  for (const child of list) {
    if (child == null || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}
