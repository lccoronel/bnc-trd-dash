# Painel de operações

Site estático que mostra em tempo real o que o bot está fazendo na Binance: se está no ar, posições, resultado, gráficos e trades. A página lê a API no navegador e não guarda histórico. As únicas escritas são os botões **Vender agora**, **Comprar agora** e **Trocar valor**, e **Comprar** e **Vender** do Farol, que deixam um pedido na API com a chave do painel, digitada por você (veja abaixo). O painel não tem o token de gravação do bot.

A API publicada é [bnc-trd-api](https://github.com/lccoronel/bnc-trd-api), em `https://bnc-trd-api.vercel.app`. O formato dos eventos está no contrato do bot, em [docs/api-relatorio.md](https://github.com/lccoronel/bnc-trd/blob/cursor/report-dashboard-events-152a/docs/api-relatorio.md) (pull request [bnc-trd#3](https://github.com/lccoronel/bnc-trd/pull/3)).

O resultado é aproximado: a taxa só entra quando o bot manda a estimativa. Desde 25/12/2026 o painel mostra só o bot real (`live`), sem seletor de modo: o simulado foi desligado.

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

## O que a tela mostra

Tudo se atualiza sozinho a cada 15 segundos (o contador fica no topo; a busca para enquanto a aba está escondida).

O painel tem quatro abas: **Resumo**, **Maré**, **Garimpo** e **Farol**. A aba fica no endereço (`#mare`, `#garimpo`, `#farol`), então dá para favoritar, e o Voltar do navegador funciona. Ao lado do nome de cada módulo aparece quantas compras abertas ele tem, em amarelo quando algo pede atenção (freio de notícias, posição duvidosa ou moeda parada).

- **Topo fixo, em todas as abas:** estado e versão do bot, caixa do bot, saldo na Binance, o que comprou hoje contra o teto do dia, o resultado das vendas de hoje contra o limite de perda e o botão **Parar tudo** (ou **Retomar**). Avisos gerais (bot parado, compras paradas, erro de rede) também aparecem em qualquer aba.
- **Resumo:** os três módulos somados, um cartão por módulo, a nota do caixa e o gráfico de preço dos pares da Maré.
- **Maré:** pares (tocar num deles abre o gráfico dele no Resumo), compras e vendas, curvas de resultado, trades fechados e os avisos dela.
- **Garimpo** e **Farol:** só o que é de cada um.

Em detalhe:

- **Estado do bot:** se o bot está no ar (heartbeat nos últimos 3 minutos), o modo, a versão da imagem (tag `vX.Y.Z`, com o commit ao passar o mouse e link para ele; bot antigo sem tag mostra o hash), há quanto tempo roda e o último sinal de vida. A última atividade de cada módulo fica no card "Última atividade".
- **Cards de resumo:** somam a Maré, o Garimpo e o Farol, e a linha de baixo de cada card mostra quanto vem de cada um. O primeiro card é o resultado fechado do mês corrente (do dia 1 até agora, horário de Brasília); o total desde o começo fica no texto de passar o mouse. No Garimpo, fatia vendida conta como trade fechado, fatia comprada como posição aberta (a preço de hoje) e o resultado fechado é o lucro das fatias vendidas, sem o CDI do caixa. Sem o Garimpo, os cards ficam como antes, só com a Maré. As seções da Maré e do Garimpo começam com o mesmo conjunto de cinco cards, com os números só daquele módulo (no Garimpo, vendas e fatias abertas no lugar de trades e posições).
- **Avisos:** bot parado, posição que talvez não exista mais (o bot reiniciou depois da entrada ou não negocia mais o par), freio de notícias bloqueando ou só registrando, erro de rede e modo compatível.
- **Números do topo:** resultado fechado, resultado de hoje (Brasília), trades com a taxa de acerto, posições abertas com o resultado aberto e a última ordem ou trade.
- **Pares (Maré):** um cartão por par: preço e variação do dia, estado do mercado (alta, lateral, queda), freio de notícias, posição aberta com entrada, stop, quantidade e resultado aberto, onde o último fechamento diário está em relação à média longa e à banda de 2%, resultado fechado do par. O CDI do dinheiro parado só aparece quando for rendimento de verdade (sinal com `simulated: false`); enquanto o bot só simula, fica escondido. Onde o bot ainda não manda o dado, o cartão diz "aguardando o bot".
- **Caixa comum:** quando o bot manda o sinal `caixa`, o topo mostra quanto está livre, os cartões do Resumo mostram quanto está aplicado em cada módulo, e a nota embaixo deles traz a última compra pulada por falta de caixa e o resultado que já voltou. O valor fixo de cada compra fica na aba da Maré e o de cada fatia na do Garimpo.
- **Garimpo:** o módulo de quedas, separado da Maré, com dinheiro e posições próprios. Mostra o total dos bolsos, o resultado com as fatias a preço de hoje, o lucro já vendido (com as taxas); o CDI do caixa fica escondido enquanto for só simulado, e os bolsos e o resultado aparecem sem ele; um cartão por moeda com cada fatia aberta (preço de compra, alvo de +100%, valor de hoje, dias aberta e quanto falta para o alvo) e o preço abaixo do qual entra a próxima compra; e a lista de compras e vendas. Enquanto o bot não mandar o Garimpo, a seção diz que está aguardando.
- **Avisos do Garimpo:** logo abaixo das compras e vendas, a lista do que o bot mandou no Telegram (sinal `garimpo_aviso`, pedido à API com `kinds=garimpo_aviso`): quedas desde a venda, altas das fatias, compras e vendas, o resumo da manhã e o resultado dos botões, com a visão da IA local (comprar, esperar, vender ou segurar) e como foi entregue (Telegram, guardado para a manhã ou só no log). Com a API antiga, a lista fica vazia. Os da Maré perto da linha de compra ficam na aba da Maré.
- **Farol:** o módulo de compras curtas (BTC, ETH e SOL, uma compra por moeda). Até o bot mandar o sinal `farol`, a aba diz que está aguardando. Mostra quanto dos R$ 200 está em uso (com a barra e contando a sobra de lote das vendas), as compras abertas, o lucro líquido agora e o já vendido. Cada moeda tem um cartão com o preço de compra, o lucro líquido de taxas ao preço de agora, o próximo aviso, o alvo e o stop; sem compra, o pico, a queda desde ele e o próximo aviso de queda. Vêm marcadas a tendência de baixa e a moeda parada (ordem sem resposta da Binance). Embaixo, a tabela de compras e vendas (`kinds=farol`) e os avisos do Telegram (`kinds=farol_aviso`), pedidos à parte da linha do tempo.
- **Gráfico de preço** (5 min, 1 h, 4 h e 1 dia) com a média longa do plano (BTC e ETH 100 dias, SOL 200 dias), a banda de compra e venda, entradas e saídas marcadas, e linhas de entrada e stop da posição aberta. No diário a média e a banda são linhas; nos intervalos menores aparecem como linhas fixas do último fechamento diário. Um sinal `regime` com `strategy_ma_period` ou `band_pct` troca o período e a banda.
- **BNB:** a aba das taxas. Mostra o saldo de BNB da conta em reais, quanto do caixa do bot está nessa reserva, as taxas pagas e as reposições desde o começo, e se a taxa está mesmo saindo do BNB. A tabela traz cada transação (`kinds=bnb`): a reposição e a taxa de cada ordem, com módulo, moeda, data e valor em reais. **Carregar mais antigas** busca o resto do histórico. Se a opção estiver desligada na Binance, a aba avisa e diz o passo no app.
- **Quanto a venda devolveu:** nas tabelas dos três módulos, a coluna **Pagou ou voltou** mostra os reais que a venda trouxe, já sem a taxa. O **restinho parado** (o que não coube num lote da Binance) aparece separado, no detalhe da venda e no cartão da moeda, e não entra no resultado. Vendas antigas ficam como o bot gravou na época.
- **Resultado acumulado** e **resultado por dia**, **por motivo de saída** e **por par**.
- **Tabela de trades** ordenável por data, par, resultado, percentual e duração, com filtro por par.

As velas vêm da API pública da Binance, sem login. Nos futuros, se `fapi.binance.com` não responder, o gráfico usa as velas do spot do mesmo par e avisa na legenda.

## Trocar o valor de cada compra

No alto das abas da Maré (**Cada compra**) e do Garimpo (**Cada fatia**) há um botão **Trocar valor**. Ele abre uma janela para digitar o valor novo, em reais (de R$ 10 até o valor do caixa), e deixa um pedido `order_size` na API com a mesma chave do painel do Vender agora. O bot troca o valor em até 15 segundos: vale das próximas compras em diante, e o que já está aberto fica como está. Se o caixa não tiver o valor inteiro na hora de uma compra, ela é pulada e aparece na nota do caixa, no Resumo.

Na aba BNB há dois botões iguais: **Repõe abaixo de** (R$ 1 a R$ 100, menor que a reposição) e **Cada reposição** (R$ 10 a R$ 200, dentro do teto por ordem). A reposição é compra real: sai do caixa do bot e conta no teto de compras do dia.

## Vender agora uma fatia do Garimpo

Cada fatia aberta do Garimpo tem um botão **Vender agora**. Ele abre uma confirmação com o preço de compra, o preço desta tela, quanto entraria no caixa depois da taxa de 0,1% e o resultado. A confirmação também diz onde a próxima compra entra: depois de uma venda manual, o Garimpo só compra uma fatia nova daquela moeda se o fechamento do dia estiver pelo menos 10% abaixo do preço da venda. O cartão do bolso mostra a venda manual enquanto essa trava vale.

Ao confirmar, o painel faz `POST /api/v1/commands` com a chave do painel e um id novo no `Idempotency-Key` (confirmar de novo pergunta pelo mesmo pedido, não cria outro). O bot pergunta à API a cada 15 segundos, vende só aquela fatia no preço do momento e responde; o painel acompanha com `GET /api/v1/commands/{id}` e atualiza a tela quando a venda chega. Se o bot não pegar o pedido em 10 minutos, o pedido vence e nada é vendido.

- **Chave do painel.** É o `COMMAND_TOKEN` da API, diferente da chave do bot. O painel pede na primeira venda e, se você deixar marcado, guarda só neste navegador (`localStorage`). Não vai para o código nem para o link. **Esquecer a chave** apaga do navegador.
- **Simulado e dinheiro real.** No `dry_run` o botão diz "simulado". No `live` a confirmação pede que você digite VENDER. Hoje o Garimpo só existe no `dry_run`.

## Comprar e vender no Farol

Cada moeda do Farol tem um botão só: **Comprar** quando não há compra aberta, **Vender** quando há. Os dois abrem a mesma confirmação dos outros módulos e deixam na API um pedido `farol_buy` ou `farol_sell`, sem fatia e sem valor: o bot sabe quanto cabe em cada moeda. No `live` a confirmação pede COMPRAR ou VENDER.

A compra não é enviada quando o painel já sabe que ela voltaria: caixa sem dinheiro, parar tudo ligado, perda do dia no limite, teto por ordem ou do dia, ou moeda parada. O bot confere tudo de novo e não compra se o pedido chegar mais de 2 minutos depois do clique. O alvo e o stop vendem sozinhos, conferidos a cada 15 minutos.

## Comprar agora uma fatia do Garimpo

No simulado e no real, cada bolso do Garimpo com menos de 3 fatias abertas tem um botão **Comprar agora**. Ele abre a mesma confirmação, com o preço desta tela, o valor da fatia (o do caixa comum), a taxa de 0,1%, o preço alvo de +100%, quanto sobra no caixa comum e quantas fatias ficam abertas. Ela avisa quando o preço está acima de uma fatia aberta, quando o freio de notícias seguraria uma compra automática (a compra manual não é segurada) e quando há uma venda manual recente (a compra libera a trava de 10%). Com o caixa sem o valor da fatia, o botão de confirmar fica desligado.

Ao confirmar, o painel deixa um pedido `garimpo_buy` na API, sem fatia, com a mesma chave do painel e o mesmo cuidado com o `Idempotency-Key`. A API aceita um pedido de compra esperando por par. O bot compra no preço do momento, e a fatia nova aparece marcada como **manual** no bolso e como "compra manual" na tabela. Ela conta no limite de 3 e vende no alvo como as outras.

## Modo real

O painel abre sempre no real. Os dados do real não são públicos: na primeira vez o painel pede a senha de leitura (`READ_TOKEN` na Vercel), que fica só neste navegador.

No real, o topo mostra também **Na Binance**: o saldo livre em reais da sua conta spot (o total estimado fica na nota do Resumo), que o bot real lê a cada 5 minutos (só leitura) e manda junto com as travas. O **Caixa do bot** ao lado é o que ele ainda pode gastar: nunca passa do teto (`live.max_cash_quote`, hoje R$ 2.000) nem do saldo livre da conta.

A mesma faixa mostra as travas: o que o bot comprou hoje contra o teto do dia e o resultado das vendas contra o limite de perda. O teto de cada compra fica na nota do Resumo.

- **Parar tudo:** deixa o pedido `halt` na API com a chave do painel, depois de digitar PARAR. O bot real para de comprar; as vendas continuam. No Telegram do modo real, `/parar` faz o mesmo.
- **Retomar:** pedido `resume`, depois de digitar RETOMAR.
- **Vender agora** (Garimpo e Maré) e **Vender** (Farol) pedem VENDER.
- **Comprar agora** (Garimpo) e **Comprar** (Farol) pedem COMPRAR e mostra quanto já foi comprado hoje contra o teto do dia. O botão de confirmar fica desligado com o parar tudo ligado, com a perda do dia no limite, com a fatia acima do teto por ordem ou quando a compra passaria do teto do dia, pelo último sinal das travas. O bot confere de novo na hora, pelas mesmas travas da compra automática, e não compra se o pedido chegar a ele mais de 2 minutos depois do clique.

## O que a tela pede à API

- `GET /api/v1/overview?mode=` — estado do bot, totais, hoje, posições abertas, pares, motivos, dias, curva de resultado e o último sinal de cada tipo por par.
- `GET /api/v1/timeline?mode=&after=&before=&before_id=&kinds=&symbol=&limit=` — ordens, trades e sinais, do mais novo para o mais antigo. Na primeira carga vêm até 1000 itens; depois só o que chegou depois do item mais novo (`after`).

As duas rotas estão no pull request da API ([bnc-trd-api#5](https://github.com/lccoronel/bnc-trd-api/pull/5)). Enquanto a API publicada não tiver `/overview` (resposta 404), o painel entra em **modo compatível**: busca `orders`, `trades`, `summary` e `status` como antes e monta a mesma tela, só sem os sinais. Assim o painel pode ir para o ar antes ou depois da API.

### Sinais que o bot ainda vai mandar

Estado do mercado, freio de notícias e CDI simulado chegam pela API como sinais (`POST /api/v1/signals`, com o mesmo token do bot). O formato está no README da API. Até o bot mandar, os lugares ficam com "aguardando o bot" e nada quebra.

- `regime`: `state` (`alta`, `lateral`, `queda`), `price`, `ma_long`, `ma_long_period`, `ma_slope_pct`, `adx` e, se quiser, `strategy_ma_period` e `band_pct`.
- `news_brake`: `action` (`alert`, `block`, `release`), `enforced` (falso enquanto o freio só registra), `headline`, `source`, `target`, `value_usd`, `reason`, `until`. Sem `symbol`, vale para todos os pares. O freio só bloqueia compra nova.
- `cdi`: `quote`, `idle_quote`, `yield_quote`, `accrued_quote`, `annual_rate_pct`. É uma conta à parte e não entra no resultado dos trades.

### Garimpo

O bot manda um sinal `garimpo` por moeda a cada vela diária, com o bolso inteiro (caixa, fatias abertas, operações do dia, CDI e taxas). O formato está no README da API ([bnc-trd-api#6](https://github.com/lccoronel/bnc-trd-api/pull/6)). O último de cada moeda vem na visão geral. A API deixa o `garimpo` fora da linha do tempo padrão, então o painel pede o histórico à parte com `kinds=garimpo` e monta a lista de compras e vendas a partir dele. Se a API ainda não conhecer o `garimpo`, o painel segue sem a seção, sem erro.

Todos os horários exibidos usam `America/Sao_Paulo`.

## Publicar no GitHub Pages

O site publicado fica em `https://lccoronel.github.io/bnc-trd-dash/`.

O arquivo `.github/workflows/pages.yml` sobe o site quando a `main` recebe o código. O Pages precisa usar GitHub Actions como origem:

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

Abra `http://127.0.0.1:4173`. Sem URL de API, a tela abre com os dados de exemplo, marcados como exemplo.

Para exercitar com dados de exemplo (a faixa amarela deixa claro que não são do bot):

```bash
node dev/example-api.mjs
```

A API de exemplo escuta em `http://127.0.0.1:8787`, com as rotas novas e as antigas. Cole esse endereço na conexão. Com `LEGACY=1` ela responde só as rotas antigas, para ver o modo compatível. O botão **Ver dados de exemplo** (ou `?exemplo=1` no link) mostra a tela com dados inventados, sem servidor e sem rede.

Os testes:

```bash
node --test
```

## O que fica de fora

- Token de gravação do bot e segredo no código. As únicas chamadas que não são GET são os pedidos do painel (venda, compra e valor de compra), com a chave que você digita.
- Histórico inventado no lugar das operações reais. O exemplo só aparece se você pedir ou se não houver endereço de API, e vem marcado como exemplo.

## Bibliotecas

Os gráficos usam [Lightweight Charts](https://github.com/tradingview/lightweight-charts) 5.4.0 da TradingView, licença Apache 2.0, copiado em `js/vendor/` com a licença ao lado. O site continua sem etapa de build.
