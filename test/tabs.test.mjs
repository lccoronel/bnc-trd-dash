import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, test } from "node:test";
import { avisoRows, caixaState, normalizeOverview, normalizeTimelineItem, splitAvisos, travasState } from "../js/live.js";
import { sampleLive } from "../js/sample-live.js";
import { DEFAULT_TAB, TABS, buyingState, tabBadges, tabFromHash, tabFromKey } from "../js/tabs.js";

const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
const app = await readFile(new URL("../js/app.js", import.meta.url), "utf8");

/** Pedaço do HTML de uma aba, do início do painel dela até o próximo painel (ou a conexão). */
function panel(id) {
  const start = html.indexOf(`id="painel-${id}"`);
  assert.ok(start > 0, `falta a aba ${id}`);
  const ends = [html.indexOf('id="painel-', start + 5), html.indexOf('id="conexao"', start)].filter((i) => i > 0);
  return html.slice(start, Math.min(...ends));
}

describe("abas: endereço e teclado", () => {
  test("o endereço escolhe a aba e ignora o que não é aba", () => {
    assert.equal(tabFromHash("#garimpo"), "garimpo");
    assert.equal(tabFromHash("#FAROL"), "farol");
    for (const other of ["", "#", "#conteudo", "#conexao", null]) assert.equal(tabFromHash(other), null);
    assert.equal(DEFAULT_TAB, "resumo");
  });

  test("setas dão a volta e Home e End vão às pontas", () => {
    assert.equal(tabFromKey("resumo", "ArrowRight"), "mare");
    assert.equal(tabFromKey("bnb", "ArrowRight"), "resumo");
    assert.equal(tabFromKey("resumo", "ArrowLeft"), "bnb");
    assert.equal(tabFromKey("garimpo", "Home"), "resumo");
    assert.equal(tabFromKey("mare", "End"), "bnb");
    assert.equal(tabFromKey("mare", "a"), null);
  });
});

describe("abas: o que cada nome mostra", () => {
  test("compras abertas e o motivo de atenção de cada módulo", () => {
    const b = tabBadges({ open: { mare: 2, garimpo: 3, farol: 1 }, stale: ["ETHBRL"], brakes: ["SOLBRL"], frozen: ["BTCBRL"] });
    assert.deepEqual([b.mare.count, b.garimpo.count, b.farol.count], [2, 3, 1]);
    assert.match(b.mare.alert, /ETHBRL.*SOLBRL/);
    assert.equal(b.garimpo.alert, "");
    assert.match(b.farol.alert, /BTCBRL/);
  });

  test("sem nada aberto nem parado, nenhuma marca", () => {
    for (const b of Object.values(tabBadges())) assert.deepEqual(b, { count: 0, alert: "" });
  });
});

describe("faixa comum do topo", () => {
  test("o estado das compras segue as travas; parar tudo ganha do limite de perda", () => {
    assert.equal(buyingState(null).id, "unknown");
    assert.equal(buyingState({ paused: false, lossLocked: false }).id, "on");
    assert.equal(buyingState({ paused: false, lossLocked: true }).id, "loss");
    assert.equal(buyingState({ paused: true, lossLocked: true }).id, "paused");
  });

  test("o exemplo é do modo real e traz caixa, travas e saldo", () => {
    const ov = normalizeOverview(sampleLive().overview);
    assert.equal(ov.mode, "live");
    assert.ok(caixaState(ov.signals).capital > 0);
    const t = travasState(ov.signals);
    assert.ok(t.maxDailyBuy > 0);
    assert.ok(t.account.free > 0);
  });

  test("caixa, travas, versão e Parar tudo ficam no topo, fora das abas", () => {
    const top = html.slice(html.indexOf('id="topo"'), html.indexOf("</header>"));
    for (const id of ["status-bot", "comum", "compras-estado", "botao-parar", "abas"]) assert.ok(top.includes(`id="${id}"`), id);
  });

  test("com dados de exemplo, Parar tudo não envia nada", () => {
    const confirm = app.slice(app.indexOf("async function confirmHalt"), app.indexOf("function closeHalt"));
    assert.match(confirm, /state\.example\) return/);
  });
});

describe("cada módulo na sua aba", () => {
  test("cada aba tem botão e painel ligados, e só o Resumo começa aberto", () => {
    for (const { id, label } of TABS) {
      const button = html.match(new RegExp(`<button[^>]*id="aba-${id}"[^>]*>([^<]*)`));
      assert.equal(button[1], label);
      assert.match(button[0], new RegExp(`aria-controls="painel-${id}"`));
      assert.match(button[0], new RegExp(`aria-selected="${id === DEFAULT_TAB}"`));
      const tag = html.match(new RegExp(`<div[^>]*id="painel-${id}"[^>]*>`))[0];
      assert.equal(/ hidden/.test(tag), id !== DEFAULT_TAB);
    }
  });

  test("as seções estão na aba do módulo delas", () => {
    const where = {
      resumo: ["kpis", "modulos", "caixa-nota", "grafico-preco", "pares-grafico", "intervalos"],
      mare: ["mare-valor", "mare-resumo", "pares", "mare-transacoes", "grafico-curva", "grafico-dias", "motivos", "por-par", "tabela-trades", "mais-linha", "mare-avisos"],
      garimpo: ["garimpo-valor", "garimpo-resumo", "garimpo-bolsos", "garimpo-transacoes", "garimpo-avisos"],
      farol: ["farol-resumo", "farol-moedas", "farol-transacoes", "farol-avisos"],
      bnb: ["bnb-resumo", "bnb-min", "bnb-buy", "bnb-transacoes", "bnb-mais"],
    };
    for (const [tab, ids] of Object.entries(where)) {
      for (const id of ids) {
        assert.ok(panel(tab).includes(`id="${id}"`), `${id} deveria estar em ${tab}`);
        assert.equal(html.split(`id="${id}"`).length, 2, `${id} repetido`);
      }
    }
  });

  test("todo elemento que o app procura por id existe na página", () => {
    const list = app.slice(app.indexOf("const els = {"), app.indexOf("const state = {"));
    for (const [, id] of list.matchAll(/\$\("#([\w-]+)"\)/g)) assert.ok(html.includes(`id="${id}"`), id);
  });

  test("o aviso da Maré sai da lista do Garimpo", () => {
    const items = sampleLive().timeline.items.map(normalizeTimelineItem).filter(Boolean);
    const { mare, garimpo } = splitAvisos(avisoRows(items));
    assert.ok(mare.length > 0 && garimpo.length > 0);
    assert.ok(mare.every((r) => r.type === "mare_perto"));
    assert.ok(garimpo.every((r) => r.type !== "mare_perto"));
  });
});
