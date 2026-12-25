import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, test } from "node:test";

import { HALT, RESUME, commandStatusText, postHaltCommand, readReadKey, writeReadKey } from "../js/commands.js";
import { fetchOverview, fetchTimeline, normalizeSignal, normalizeTimelineItem, travasState } from "../js/live.js";

function memoryStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}

function recorder(status = 200, body = {}) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    return { ok: status >= 200 && status < 300, status, json: async () => body };
  };
  return { calls, fetchImpl };
}

const travas = {
  kind: "travas",
  signal_id: "trv-1",
  occurred_at: "2026-12-24T15:00:00Z",
  mode: "live",
  symbol: "",
  data: {
    paused: true, paused_why: "botão Parar tudo no painel", paused_by: "painel", day: "2026-12-24",
    bought_today_quote: "400", realized_today_quote: "-12.5", orders_today: 2,
    max_order_quote: "400", max_daily_buy_quote: "800", daily_loss_limit_quote: "300", loss_locked: false,
  },
};

describe("modo real", () => {
  test("a senha de leitura vai no modo real e no automático, nunca no simulado", async () => {
    const { calls, fetchImpl } = recorder(200, { mode: "live", signals: [] });
    await fetchOverview("https://api.example", { mode: "live", readKey: "segredo", fetchImpl });
    await fetchOverview("https://api.example", { mode: "", readKey: "segredo", fetchImpl });
    await fetchTimeline("https://api.example", { mode: "live", readKey: "segredo", fetchImpl });
    await fetchTimeline("https://api.example", { mode: "dry_run", readKey: "segredo", fetchImpl });
    await fetchOverview("https://api.example", { mode: "dry_run", readKey: "segredo", fetchImpl });
    assert.equal(calls[0].init.headers.Authorization, "Bearer segredo");
    assert.equal(calls[1].init.headers.Authorization, "Bearer segredo");
    assert.equal(calls[2].init.headers.Authorization, "Bearer segredo");
    assert.equal(calls[3].init.headers.Authorization, undefined);
    assert.equal(calls[4].init.headers.Authorization, undefined);
  });

  test("sem senha o modo real responde 401 com uma frase clara", async () => {
    const { fetchImpl } = recorder(401, { error: "O modo real pede a senha de leitura do painel." });
    await assert.rejects(fetchOverview("https://api.example", { mode: "live", fetchImpl }), (err) => err.status === 401 && /senha/.test(err.message));
  });

  test("a senha fica só no navegador e pode ser esquecida", () => {
    const st = memoryStorage();
    assert.equal(readReadKey(st), "");
    writeReadKey("abc", st);
    assert.equal(readReadKey(st), "abc");
    writeReadKey("", st);
    assert.equal(readReadKey(st), "");
  });

  test("o sinal travas vira o estado das travas e não entra na linha do tempo", () => {
    const sig = normalizeSignal(travas);
    const t = travasState([sig]);
    assert.equal(t.paused, true);
    assert.equal(t.bought, 400);
    assert.equal(t.realized, -12.5);
    assert.equal(t.maxDailyBuy, 800);
    assert.equal(t.dailyLoss, 300);
    assert.equal(normalizeTimelineItem({ ...travas, kind: "travas", id: "trv-1" }), null);
    assert.equal(travasState([]), null);
    assert.equal(t.account, null);
  });

  test("o saldo da Binance vem dentro do sinal travas", () => {
    const sig = normalizeSignal({
      ...travas,
      data: {
        ...travas.data,
        account: {
          quote_asset: "BRL", free_quote: "2209.98", locked_quote: "0", total_quote: "2210.03", unpriced_assets: 0,
          checked_at: "2026-12-25T16:00:00Z", assets: [{ asset: "USDT", quantity: "0.0079849", value_quote: "0.05", priced: true }],
        },
      },
    });
    const a = travasState([sig]).account;
    assert.equal(a.free, 2209.98);
    assert.equal(a.total, 2210.03);
    assert.equal(a.quote, "BRL");
    assert.equal(a.assets[0].asset, "USDT");
    assert.equal(a.assets[0].value, 0.05);
    assert.equal(a.at.toISOString(), "2026-12-25T16:00:00.000Z");
  });

  test("parar tudo manda halt no modo real com a chave do painel", async () => {
    const { calls, fetchImpl } = recorder(201, { command: { id: "parar-0001", kind: "halt", mode: "live", status: "pending" } });
    const cmd = await postHaltCommand("https://api.example", "chave", { id: "parar-0001", kind: HALT }, { fetchImpl });
    assert.equal(cmd.kind, "halt");
    const body = JSON.parse(calls[0].init.body);
    assert.deepEqual(body, { kind: "halt", mode: "live", confirm: true });
    assert.equal(calls[0].init.headers.Authorization, "Bearer chave");
    assert.equal(calls[0].init.headers["Idempotency-Key"], "parar-0001");
    await assert.rejects(postHaltCommand("https://api.example", "", { id: "x", kind: RESUME }, { fetchImpl }));
    await assert.rejects(postHaltCommand("https://api.example", "chave", { id: "x", kind: "garimpo_buy" }, { fetchImpl }));
    assert.match(commandStatusText({ kind: "halt", status: "done" }), /paradas/);
    assert.match(commandStatusText({ kind: "resume", status: "done", result: { detail: "compras reais retomadas, dentro dos tetos" } }), /retomadas/);
  });

  test("a página tem o parar tudo e a senha do modo real", async () => {
    const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
    for (const id of ["travas", "travas-palavra", "travas-confirmar", "senha", "senha-campo"]) {
      assert.match(html, new RegExp(`id="${id}"`));
    }
    // O painel só mostra o bot real: sem seletor de modo.
    assert.doesNotMatch(html, /id="modo"/);
  });
});
