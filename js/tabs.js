/**
 * Abas do painel: Resumo (os três módulos juntos), Maré, Garimpo, Farol e BNB (as taxas).
 * Só contas e escolhas aqui; o HTML fica em app.js.
 */
export const TABS = [
  { id: "resumo", label: "Resumo" },
  { id: "mare", label: "Maré" },
  { id: "garimpo", label: "Garimpo" },
  { id: "farol", label: "Farol" },
  { id: "bnb", label: "BNB" },
];
export const DEFAULT_TAB = "resumo";

/** "#garimpo" vira "garimpo". Nulo se o endereço não aponta para uma aba. */
export function tabFromHash(hash) {
  const id = String(hash || "").replace(/^#/, "").toLowerCase();
  return TABS.some((t) => t.id === id) ? id : null;
}

/** Aba para onde a tecla leva (setas dão a volta, Home e End vão às pontas). Nulo se a tecla não é de navegação. */
export function tabFromKey(current, key) {
  const i = Math.max(0, TABS.findIndex((t) => t.id === current));
  const n = TABS.length;
  if (key === "ArrowRight") return TABS[(i + 1) % n].id;
  if (key === "ArrowLeft") return TABS[(i - 1 + n) % n].id;
  if (key === "Home") return TABS[0].id;
  if (key === "End") return TABS[n - 1].id;
  return null;
}

/**
 * O que cada aba mostra ao lado do nome: quantas compras abertas o módulo tem e,
 * se algo pede atenção, o motivo. Assim um problema num módulo aparece em qualquer aba.
 */
export function tabBadges({ open = {}, stale = [], brakes = [], frozen = [], bnb = "" } = {}) {
  const mare = [];
  if (stale.length) mare.push(`posição que talvez não exista mais: ${stale.join(", ")}`);
  if (brakes.length) mare.push(`freio de notícias: ${brakes.join(", ")}`);
  return {
    mare: { count: open.mare || 0, alert: mare.join("; ") },
    garimpo: { count: open.garimpo || 0, alert: "" },
    farol: { count: open.farol || 0, alert: frozen.length ? `moeda parada: ${frozen.join(", ")}` : "" },
    bnb: { count: 0, alert: bnb },
  };
}

/**
 * Estado das compras para a faixa do topo, a partir das travas: ligadas, paradas
 * (parar tudo), no limite de perda do dia, ou sem notícia do bot.
 */
export function buyingState(travas) {
  if (!travas) return { id: "unknown", label: "Travas: aguardando o bot", tone: "" };
  if (travas.paused) return { id: "paused", label: "Compras paradas", tone: "down" };
  if (travas.lossLocked) return { id: "loss", label: "Perda do dia no limite", tone: "warn" };
  return { id: "on", label: "Compras ligadas", tone: "up" };
}
