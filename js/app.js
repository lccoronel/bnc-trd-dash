import {
  ApiError,
  REPORT_MODES,
  applyLocalFilters,
  dateInputToInstant,
  deriveSummary,
  emptySummary,
  fetchDashboard,
  matchesFilters,
  modesForTotals,
  normalizeOrder,
  normalizeSymbolInput,
  normalizeSummary,
  normalizeTrade,
  sortByNewest,
  splitDashboardFilters,
  apiFilterKey,
  summaryHasNumbers,
} from "./api.js";
import {
  formatAmount,
  formatCloseReason,
  formatCount,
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
  renderTotals(result);
  renderList(els.listaOrdens, result.orders, "order", result.errors.orders);
  renderList(els.listaTrades, result.trades, "trade", result.errors.trades);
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
  if (result.errors.orders) parts.push(`Ordens: ${result.errors.orders.message}`);
  if (result.errors.trades) parts.push(`Trades: ${result.errors.trades.message}`);
  for (const mode of result.modes || []) {
    const error = result.errors.summaries?.[mode];
    if (error) parts.push(`Totais ${formatMode(mode)}: ${error.message}`);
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

function renderList(container, records, kind, error) {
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

  for (const record of records) container.append(renderRecord(record, kind));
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
          " · Brasília",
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
  const noFee = record.feesIncluded !== true;
  const approx = record.approximate !== false;
  if (approx || noFee) parts.push("Aproximado, sem taxa.");
  if (String(record.exitPriceSource).toLowerCase() === "candle") {
    parts.push("A saída usa o fechamento do candle, não o negócio na corretora.");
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
