# Painel de operações

Site estático das ordens e dos trades fechados do bot na Binance. A página só lê a API no navegador. Não fala com o bot, não guarda histórico e não tem token de gravação.

A API publicada é [bnc-trd-api](https://github.com/lccoronel/bnc-trd-api), em `https://bnc-trd-api.vercel.app`. O formato dos eventos está no contrato do bot, em [docs/api-relatorio.md](https://github.com/lccoronel/bnc-trd/blob/cursor/report-dashboard-events-152a/docs/api-relatorio.md) (pull request [bnc-trd#3](https://github.com/lccoronel/bnc-trd/pull/3)).

O resultado é aproximado e não inclui taxa. Simulado (`dry_run`), testnet e ao vivo (`live`) aparecem separados: um modo não entra na soma do outro.

## Configurar a URL da API

O padrão já é `https://bnc-trd-api.vercel.app`, em `js/config.js`. A URL é só a base, sem barra no final e sem `/api/v1`. O painel acrescenta os caminhos.

A precedência é:

1. parâmetro `?api=` do link, só naquela visita
2. endereço salvo neste navegador
3. `js/config.js`

### Para todo mundo que abrir o site

O arquivo já aponta para a API publicada. Se o endereço mudar, edite `js/config.js`:

```js
window.DASHBOARD_CONFIG = {
  apiBaseUrl: "https://bnc-trd-api.vercel.app"
};
```

### Só neste celular ou computador

No topo da página, em **Conexão com a API**, cole outro endereço e toque em **Salvar neste navegador**. Esse valor fica no `localStorage` e passa na frente do padrão. **Esquecer endereço deste navegador** volta para o `js/config.js`.

### Um link direto

`?api=https://outra-api` na URL da página. Vale para aquela visita e ganha do endereço salvo.

## O que a tela pede à API

- `GET /api/v1/orders`
- `GET /api/v1/trades`
- `GET /api/v1/summary`

Filtros: `mode` (`dry_run`, `testnet` ou `live`), `market` (`spot` ou `futures`), `symbol`, `strategy`, `from` e `to`. `from` e `to` vão em RFC3339, do começo ao fim do dia no fuso do navegador.

A API responde 400 se o filtro for inválido. O painel não manda valor parcial:

- Mercado é uma lista: todos, spot ou futuros.
- Par vai para a API só quando casa com `^[A-Z0-9]{5,20}$` (por exemplo `BTCUSDT`), já em maiúsculas. Enquanto está incompleto, a lista já carregada é filtrada nesta tela, sem novo pedido e sem erro.
- Estratégia vai para a API só quando o texto é exatamente um nome já visto (como `ma_crossover`, `rsi` ou `breakout`). A API compara por igualdade. Um pedaço do nome filtra só a lista local.
- Nesse recorte local, os totais continuam os da API. Uma nota avisa que eles não usam o texto incompleto. As listas trazem os 200 registros mais recentes.

Com **Todos** selecionado, a lista pede ordens e trades sem `mode`. O resumo é pedido três vezes, uma para cada modo, para a soma não misturar simulado com real.

O resumo de cada modo usa `gains_quote`, `losses_quote`, `net_quote` e, se a API mandar, `closed_trades`, `winning_trades`, `losing_trades` e `win_rate`. `win_rate` até 1 é fração (0,75 vira 75%). Acima de 1, já é percentual. Se o corpo vier em `by_mode` ou `modes`, o painel também entende. O ajuste fica em `js/api.js`.

Listas podem ser um array ou vir em `orders`, `trades`, `items`, `results`, `records` ou `data`.

### Ordem

`type` é `order`. Não tem ganho nem perda. A tela mostra horário, par, mercado, estratégia, função (`entry`, `exit`, `stop`, `flatten`), lado, tipo, quantidade, preço, modo e status. No stop, mostra o gatilho quando `stop_price` existe.

### Trade fechado

`type` é `trade`, não `trade_closed`. A tela mostra o `pnl_quote` em USDT: positivo é ganho, negativo é perda, zero não é nenhum dos dois. Se `entry_price` e `exit_price` existem, também mostra o percentual (compra: saída menos entrada; venda: o inverso). Mostra `position_side`, `close_reason` e `exit_price_source`. `fees_included: false` e `approximate: true` aparecem como aviso de que o número é aproximado e não inclui taxa.

## Publicar no GitHub Pages

Ainda não está publicado, e o workflow não foi executado.

O arquivo `.github/workflows/pages.yml` sobe o site quando a `main` recebe o código. Antes disso, o Pages precisa usar GitHub Actions como origem:

1. No repositório, abra **Settings → Pages**.
2. Em **Build and deployment**, escolha **Source: GitHub Actions**.
3. Faça merge deste pull request na `main`.
4. O workflow **Publicar no GitHub Pages** roda sozinho. No fim, o endereço fica em `https://lccoronel.github.io/bnc-trd-dash/`.

Também dá para disparar o workflow à mão na aba Actions, depois que ele estiver na `main`. Não é preciso para o fluxo normal.

A API tem de liberar CORS para a origem do Pages. O painel chama a API pelo navegador, só com GET, sem cookie e sem token. O token do bot (`BOT_REPORT_TOKEN`) não entra neste repositório.

## Ver no computador

Na raiz do repositório:

```bash
python3 -m http.server 4173
```

Abra `http://127.0.0.1:4173`. Sem URL de API, a tela explica que ainda não há endereço e não mostra operações.

Para exercitar com dados de exemplo (a faixa amarela deixa claro que não são do bot):

```bash
node dev/example-api.mjs
```

A API de exemplo escuta em `http://127.0.0.1:8787`. Cole esse endereço na conexão. O botão **Ver dados de exemplo** mostra os mesmos registros sem servidor.

Os testes:

```bash
node --test
```

## O que fica de fora

- Token de gravação do bot, segredo e qualquer chamada que não seja GET.
- Histórico inventado no lugar das operações reais. O exemplo só aparece se você pedir, e vem marcado como exemplo.
