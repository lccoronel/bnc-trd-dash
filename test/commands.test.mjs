import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  BUY_CONFIRM_WORD,
  COMMAND_KEY_STORAGE,
  confirmWordFor,
  realBuyBlock,
  CommandError,
  commandStatusText,
  GARIMPO_BUY,
  estimateManualBuy,
  estimateManualSale,
  estimateMareSale,
  manualBuyCheck,
  needsConfirmWord,
  newCommandId,
  postSellCommand,
  readCommandKey,
  rebuyAfterSale,
  waitForCommand,
  writeCommandKey,
} from "../js/commands.js";

function fakeFetch(handler) {
  const calls = [];
  const impl = async (url, init = {}) => {
    calls.push({ url, init });
    const { status = 200, body = {} } = await handler(url, init, calls.length);
    return { ok: status >= 200 && status < 300, status, json: async () => body };
  };
  return { impl, calls };
}

describe("venda manual do Garimpo", () => {
  test("estimativa usa a mesma conta do bot: 0,1% de taxa sobre o bruto", () => {
    const est = estimateManualSale({ quantity: 0.1246, cost: 1000 }, 8160);
    assert.ok(Math.abs(est.gross - 1016.736) < 1e-9);
    assert.ok(Math.abs(est.fee - 1.016736) < 1e-9);
    assert.ok(Math.abs(est.value - 1015.719264) < 1e-9);
    assert.ok(Math.abs(est.pnl - 15.719264) < 1e-9);
    assert.equal(estimateManualSale({ quantity: 1, cost: 1 }, 0), null);
  });

  test("depois da venda, a próxima compra só entra 10% abaixo do preço vendido", () => {
    const pocket = { high: 14237.58, triggerDropPct: 40, price: 8160, slices: [{ id: "s1", price: 8019 }] };
    const r = rebuyAfterSale(pocket, "s1");
    assert.ok(Math.abs(r.below - 7344) < 1e-9); // 8160 menos 10%, abaixo dos 8542,55 da queda de 40%
    assert.equal(r.reference, 8160);
    assert.equal(r.wouldBuy, false);
    const two = { ...pocket, slices: [{ id: "s1", price: 8019 }, { id: "s2", price: 7000 }] };
    assert.equal(rebuyAfterSale(two, "s1").below, 6300); // 10% abaixo da fatia que fica
    const earlier = { ...pocket, manualSellPrice: 7500 };
    assert.equal(rebuyAfterSale(earlier, "s1").below, 6750); // vale a menor venda manual
  });

  test("envia o pedido com a chave do painel e o id no Idempotency-Key", async () => {
    const { impl, calls } = fakeFetch(() => ({ status: 201, body: { command: { id: "cmd-1", status: "pending", symbol: "ETHBRL", slice_id: "s1", mode: "dry_run" } } }));
    const c = await postSellCommand("https://api.test/", " chave ", { id: "cmd-1", mode: "dry_run", symbol: "ETHBRL", sliceId: "s1" }, { fetchImpl: impl });
    assert.equal(c.status, "pending");
    assert.equal(calls[0].url, "https://api.test/api/v1/commands");
    assert.equal(calls[0].init.method, "POST");
    assert.equal(calls[0].init.headers.Authorization, "Bearer chave");
    assert.equal(calls[0].init.headers["Idempotency-Key"], "cmd-1");
    assert.deepEqual(JSON.parse(calls[0].init.body), { kind: "garimpo_sell", mode: "dry_run", symbol: "ETHBRL", slice_id: "s1", confirm: true });
  });

  test("erros da API viram frases para o dono", async () => {
    for (const [status, re] of [[401, /chave/], [409, /Já existe/], [503, /COMMAND_TOKEN/]]) {
      const { impl } = fakeFetch(() => ({ status, body: { error: "x" } }));
      await assert.rejects(postSellCommand("https://api.test", "k", { id: "i", mode: "dry_run", symbol: "ETHBRL", sliceId: "s1" }, { fetchImpl: impl }), (e) => e instanceof CommandError && e.status === status && re.test(e.message));
    }
    await assert.rejects(postSellCommand("https://api.test", "", { id: "i" }, { fetchImpl: async () => assert.fail("chamou") }), /Falta a chave/);
  });

  test("espera até o bot responder e lê o resultado", async () => {
    const steps = [
      { command: { id: "cmd-1", status: "pending" } },
      { command: { id: "cmd-1", status: "running" } },
      { command: { id: "cmd-1", status: "done", result: { status: "done", price: 8160, value_quote: 1015.7, pnl_quote: 15.7, signal_id: "gar-ethbrl-m-cmd-1" } } },
    ];
    const { impl, calls } = fakeFetch((_u, _i, n) => ({ body: steps[Math.min(n, steps.length) - 1] }));
    const seen = [];
    const final = await waitForCommand("https://api.test", "k", "cmd-1", { fetchImpl: impl, sleep: async () => {}, onUpdate: (c) => seen.push(c.status) });
    assert.deepEqual(seen, ["pending", "running", "done"]);
    assert.equal(final.result.pnl, 15.7);
    assert.equal(calls[0].url, "https://api.test/api/v1/commands/cmd-1");
    assert.match(commandStatusText(final), /vendida/);
  });

  test("pedido vencido diz que nada foi vendido", () => {
    assert.match(commandStatusText({ status: "expired" }), /nada foi vendido/);
    assert.match(commandStatusText({ status: "failed", result: { detail: "a fatia não está mais aberta" } }), /não está mais aberta/);
  });

  test("dinheiro real pede a palavra de confirmação; simulado não", () => {
    assert.equal(needsConfirmWord("live"), true);
    assert.equal(needsConfirmWord("dry_run"), false);
    assert.equal(needsConfirmWord("testnet"), false);
  });

  test("a chave fica só no armazenamento do navegador", () => {
    const mem = new Map();
    const storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) };
    assert.equal(readCommandKey(storage), "");
    writeCommandKey("segredo", storage);
    assert.equal(mem.get(COMMAND_KEY_STORAGE), "segredo");
    assert.equal(readCommandKey(storage), "segredo");
    writeCommandKey("", storage);
    assert.equal(mem.has(COMMAND_KEY_STORAGE), false);
  });

  test("ids de pedido são únicos e aceitos pela API", () => {
    const a = newCommandId();
    const b = newCommandId();
    assert.notEqual(a, b);
    assert.match(a, /^[A-Za-z0-9_-]{8,64}$/);
  });
});

describe("venda manual da Maré", () => {
  test("estimativa usa a conta do bot: taxa de 0,1% na compra e na venda", () => {
    const est = estimateMareSale({ quantity: 0.00625, entryPrice: 480000 }, 500000);
    assert.ok(Math.abs(est.value - 3125) < 1e-9);
    assert.ok(Math.abs(est.fee - 0.001 * 0.00625 * 980000) < 1e-9); // 6,125
    assert.ok(Math.abs(est.pnl - (125 - 6.125)) < 1e-9);
    assert.ok(Math.abs(est.pnlPct - (118.875 / 3000) * 100) < 1e-9);
    assert.equal(estimateMareSale({ quantity: 1, entryPrice: 1 }, 0), null);
  });

  test("o pedido da Maré vai sem fatia", async () => {
    const { impl, calls } = fakeFetch(() => ({ status: 201, body: { command: { id: "cmd-2", kind: "mare_sell", status: "pending", symbol: "BTCBRL", slice_id: "", mode: "dry_run" } } }));
    const c = await postSellCommand("https://api.test", "chave", { id: "cmd-2", kind: "mare_sell", mode: "dry_run", symbol: "BTCBRL" }, { fetchImpl: impl });
    assert.equal(c.kind, "mare_sell");
    assert.deepEqual(JSON.parse(calls[0].init.body), { kind: "mare_sell", mode: "dry_run", symbol: "BTCBRL", confirm: true });
    assert.equal(commandStatusText({ ...c, status: "done" }), "Posição vendida.");
    assert.equal(commandStatusText({ kind: "garimpo_sell", status: "done" }), "Fatia vendida.");
  });
});

describe("valor de cada compra", () => {
  test("monta o pedido order_size e confere o valor digitado", async () => {
    const { checkOrderSize, orderSizeRequestBody, postOrderSizeCommand, commandStatusText } = await import("../js/commands.js");
    assert.deepEqual(orderSizeRequestBody({ mode: "dry_run", module: "garimpo", value: 350.555 }), { kind: "order_size", mode: "dry_run", module: "garimpo", value_quote: 350.56, confirm: true });
    assert.deepEqual(checkOrderSize("1.250,50", 2000), { value: 1250.5 });
    assert.deepEqual(checkOrderSize("350.5", 2000), { value: 350.5 });
    assert.match(checkOrderSize("5", 2000).error, /mínimo/);
    assert.match(checkOrderSize("2500", 2000).error, /caixa/);
    assert.match(checkOrderSize("", 2000).error, /Digite/);
    let sent = null;
    const impl = async (url, init) => {
      sent = { url, init };
      return { ok: true, status: 201, json: async () => ({ command: { id: "cmd-v1", kind: "order_size", status: "pending", module: "mare", value_quote: "250.00", slice_id: "mare", symbol: "" } }) };
    };
    const c = await postOrderSizeCommand("https://api.test/", "chave", { id: "cmd-v1", mode: "dry_run", module: "mare", value: 250 }, { fetchImpl: impl });
    assert.equal(sent.url, "https://api.test/api/v1/commands");
    assert.equal(sent.init.headers["Idempotency-Key"], "cmd-v1");
    assert.deepEqual(JSON.parse(sent.init.body), { kind: "order_size", mode: "dry_run", module: "mare", value_quote: 250, confirm: true });
    assert.equal(c.module, "mare");
    assert.equal(c.valueQuote, 250);
    assert.equal(commandStatusText({ kind: "order_size", status: "done" }), "Valor trocado.");
    assert.match(commandStatusText({ kind: "order_size", status: "expired" }), /valor não mudou/);
  });
});

describe("compra manual do Garimpo", () => {
  test("estimativa usa a conta do bot: 0,1% sai do valor e o alvo é +100%", () => {
    const est = estimateManualBuy(400, 266482);
    assert.ok(Math.abs(est.fee - 0.4) < 1e-9);
    assert.ok(Math.abs(est.quantity - 399.6 / 266482) < 1e-12);
    assert.equal(est.target, 532964);
    assert.equal(estimateManualBuy(400, 0), null);
    assert.equal(estimateManualBuy(null, 100), null);
  });

  test("recusa com fatias cheias ou sem caixa; avisa preço acima, freio e trava", () => {
    const base = { price: 266482, maxSlices: 3, sliceQuote: 400, slices: [] };
    assert.deepEqual(manualBuyCheck(base, { cash: 2030.39 }), { ok: true, reason: "", warnings: [] });
    const full = manualBuyCheck({ ...base, slices: [{ price: 1 }, { price: 2 }, { price: 3 }] }, { cash: 2000 });
    assert.equal(full.ok, false);
    assert.match(full.reason, /3 de 3/);
    const broke = manualBuyCheck(base, { cash: 300 });
    assert.equal(broke.ok, false);
    assert.match(broke.reason, /caixa comum/);
    const warn = manualBuyCheck({ ...base, slices: [{ price: 250000 }], brakeWouldBlock: true, manualSellPrice: 268824.29 }, { cash: 2000 });
    assert.equal(warn.ok, true);
    assert.deepEqual(warn.warnings.map((w) => w.kind), ["above", "brake", "lock"]);
    assert.ok(Math.abs(warn.warnings[0].pct - 6.5928) < 1e-3);
    assert.ok(warn.warnings[2].pct < 0);
    assert.equal(manualBuyCheck({ ...base, price: null }).ok, false);
  });

  test("o pedido de compra vai sem fatia", async () => {
    const { impl, calls } = fakeFetch(() => ({ status: 201, body: { command: { id: "cmd-buy000001", kind: "garimpo_buy", symbol: "BTCBRL", slice_id: "compra", status: "pending" } } }));
    const c = await postSellCommand("https://api.example", "k", { id: "cmd-buy000001", kind: GARIMPO_BUY, mode: "dry_run", symbol: "BTCBRL", sliceId: "x" }, { fetchImpl: impl });
    assert.equal(c.kind, "garimpo_buy");
    assert.deepEqual(JSON.parse(calls[0].init.body), { kind: "garimpo_buy", mode: "dry_run", symbol: "BTCBRL", confirm: true });
    assert.equal(calls[0].init.headers["Idempotency-Key"], "cmd-buy000001");
  });

  test("frases do pedido de compra falam de compra", () => {
    assert.equal(commandStatusText({ kind: GARIMPO_BUY, status: "running" }), "O bot pegou o pedido e está comprando.");
    assert.equal(commandStatusText({ kind: GARIMPO_BUY, status: "done" }), "Fatia comprada.");
    assert.match(commandStatusText({ kind: GARIMPO_BUY, status: "failed", result: { detail: "caixa sem dinheiro; nada foi comprado" } }), /não comprou: caixa sem dinheiro/);
    assert.match(commandStatusText({ kind: GARIMPO_BUY, status: "expired" }), /nada foi comprado/);
  });
});

describe("compra manual no real", () => {
  const pocket = { symbol: "BTCBRL", price: 500000, sliceQuote: 50, maxSlices: 3, slices: [] };
  const travas = { paused: false, lossLocked: false, bought: 0, maxOrder: 400, maxDailyBuy: 800 };

  test("as travas do último sinal seguram a compra antes do pedido", () => {
    assert.equal(manualBuyCheck(pocket, { cash: 2000, travas }).ok, true);
    const paused = manualBuyCheck(pocket, { cash: 2000, travas: { ...travas, paused: true } });
    assert.equal(paused.ok, false);
    assert.match(paused.reason, /paradas/);
    assert.match(manualBuyCheck(pocket, { cash: 2000, travas: { ...travas, lossLocked: true } }).reason, /perda do dia/);
    assert.match(manualBuyCheck(pocket, { cash: 2000, value: 450, travas }).reason, /teto por ordem de R\$ 400,00/);
    const day = manualBuyCheck(pocket, { cash: 2000, travas: { ...travas, bought: 780 } });
    assert.equal(day.ok, false);
    assert.match(day.reason, /já comprou R\$ 780,00 de R\$ 800,00/);
    assert.equal(manualBuyCheck(pocket, { cash: 2000, travas: { ...travas, bought: 750 } }).ok, true);
    assert.equal(realBuyBlock(null, 50), "");
  });

  test("a compra real pede COMPRAR e a venda real pede VENDER", () => {
    assert.equal(confirmWordFor(GARIMPO_BUY), BUY_CONFIRM_WORD);
    assert.equal(BUY_CONFIRM_WORD, "COMPRAR");
    assert.equal(confirmWordFor("garimpo_sell"), "VENDER");
    assert.equal(confirmWordFor("mare_sell"), "VENDER");
    assert.equal(needsConfirmWord("live"), true);
  });

  test("o pedido de compra real vai com mode live e sem valor", async () => {
    const { impl, calls } = fakeFetch(() => ({ status: 201, body: { command: { id: "cmd-real000001", kind: "garimpo_buy", mode: "live", symbol: "BTCBRL", slice_id: "compra", status: "pending" } } }));
    await postSellCommand("https://api.example", "k", { id: "cmd-real000001", kind: GARIMPO_BUY, mode: "live", symbol: "BTCBRL" }, { fetchImpl: impl });
    assert.deepEqual(JSON.parse(calls[0].init.body), { kind: "garimpo_buy", mode: "live", symbol: "BTCBRL", confirm: true });
  });
});
