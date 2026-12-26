# Fluxo · Dashboards para empresas de logística

A **Fluxo** é uma empresa **fictícia** que vende dashboards para empresas de logística.
Este repositório traz a landing page da Fluxo e o painel de um **cliente de demonstração** (uma varejista de tecnologia, também fictícia).
Toda a base é sintética e foi gerada por um script próprio com crescimento, sazonalidade,
Black Friday, recompra de clientes e mix de canais realistas.

> Projeto de portfólio: modelagem de dados, regras de negócio, visualização de dados e front-end sem framework.

---

## Destaques

- **~94 mil itens / 61 mil pedidos / 31 mil clientes ativos** em 35 meses (jan/2024 – nov/2026)
- **Filtros enxutos**: período, região e categoria no topo; o canal é filtrado clicando na lista de canais (aparece como um chip removível). Tudo é recalculado no navegador em milissegundos
- **Contexto em cada KPI**: comparação com o mesmo período do ano anterior, atingimento de meta e tendência mensal (sparkline)
- **Destaques automáticos**: melhor mês, maior crescimento e pico de compras, calculados a partir do recorte
- **Exportação CSV** do recorte filtrado
- **Landing page** tecnológica com ilustração de logística animada e animações ao rolar, e **aba Configurações** com tema claro/escuro/automático, cor de destaque, densidade e tamanho do texto
- **4 abas**: Visão geral · **Vendas por mês** (tabela mês a mês com variação m/m e a/a, meta e mix de categorias; detalhe do mês por categoria, canal, região/UF e produtos) · **Pontos de atenção** (regras automáticas que apontam meses em baixa, metas perdidas, quedas acima do sazonal e setores em alta ou em queda) · **Pesquisa** (busca em ~94 mil itens em poucos ms, com ordenação, paginação e exportação)
- **Zero build**: HTML + CSS + JavaScript puro, com Chart.js via CDN

## Estrutura

```
nexora-dashboard/
├── Abrir Fluxo.bat           # duplo clique: liga o servidor e abre o dashboard (Windows)
├── data/
│   ├── generate_data.py      # gerador da base sintética (somente stdlib)
│   ├── validate_data.py      # 13 checagens de integridade + KPIs para conferência
│   └── raw/                  # base relacional em CSV (separador ;)
│       ├── clientes.csv
│       ├── produtos.csv
│       ├── pedidos.csv
│       ├── itens_pedido.csv
│       └── metas.csv
└── nexora/                   # site (servido em /nexora/)
    ├── index.html            # landing page (abre rápido: não carrega o dataset)
    ├── painel.html           # o dashboard
    ├── test.html             # testes da camada de dados (abra no navegador)
    ├── data/dataset.js       # mesma base em formato colunar compacto para o front
    ├── data/resumo.js        # poucos KB de números para a landing (gerado junto)
    └── assets/
        ├── css/styles.css    # design tokens + layout
        ├── css/landing.css   # visual e animações da landing
        └── js/
            ├── landing.js    # landing: números reais, rotas do mapa, animações ao rolar
            ├── format.js     # formatação pt-BR (moeda, %, variações)
            ├── store.js      # camada de dados: filtros + agregação em uma passada
            ├── charts.js     # tema do Chart.js, tooltip, sparkline
            ├── ui.js         # dropdown acessível no padrão visual (substitui o popup nativo)
            ├── monthly.js    # aba Vendas por mês
            ├── search.js     # aba Pesquisa
            ├── alerts.js     # aba Pontos de atenção (regras e limites no topo do arquivo)
            ├── goals.js      # metas: sugestão, distribuição, projeção, semáforo, salvar/importar (CONFIG no topo)
            ├── goals-ui.js   # painel "Configurar metas"
            ├── theme.js      # tema: claro/escuro/automático, destaque, densidade, texto (carregado no <head>)
            ├── config.js     # aba Configurações
            └── app.js        # estado → agregação → renderização
```

A separação é proposital: **`store.js` concentra as regras de negócio** e a camada visual só consome os resultados.

## Como rodar

**Windows, sem terminal:** dê dois cliques em **`Abrir Fluxo.bat`**. Ele liga o servidor local, se ainda não estiver ligado, e abre direto o dashboard.
Para desligar, feche a janela minimizada "Fluxo". Sem Python instalado, o painel abre direto do arquivo, com as mesmas funções.

**Pelo terminal:**

```bash
# 1. (opcional) gerar a base de novo, ou outra variação com --seed
python data/generate_data.py --seed 42

# 2. (opcional) validar integridade e regras de negócio da base
python data/validate_data.py

# 3. servir a raiz do projeto
python -m http.server 8000
# landing:   http://localhost:8000/nexora/
# dashboard: http://localhost:8000/nexora/painel.html
# testes:    http://localhost:8000/nexora/test.html
```

## Publicar (GitHub Pages)

O workflow `.github/workflows/pages.yml` publica a pasta `nexora/` a cada push na branch `main`.
O site fica na raiz do link, por exemplo `https://<usuario>.github.io/fluxo/`, e o painel em `.../fluxo/painel.html`.

Configuração, uma vez só: no repositório, abra **Settings → Pages → Source** e escolha **GitHub Actions**.
Todos os caminhos do site são relativos, então ele funciona em qualquer subpasta.

## Pesquisa: como buscar

Cada termo precisa casar com algum campo (sem diferenciar maiúsculas nem acentos):

| Exemplo | Encontra |
|---|---|
| `Pulse SP` | produto/SKU "Pulse" vendido em SP |
| `Notebooks 2026-11` | categoria + mês (datas aceitam `AAAA`, `AAAA-MM` ou `AAAA-MM-DD`) |
| `cancelado app` | status + canal |
| `#48213` | só o pedido 48213 |
| `cliente:4156` | só as compras do cliente 4156 |

Clicar no número do pedido ou do cliente em um resultado já filtra por ele.

## Pontos de atenção: como as regras funcionam

Tudo é comparado com o **mesmo mês / período do ano anterior**, para a sazonalidade (janeiro sempre abaixo de dezembro) não gerar alarme falso. Os limites ficam no objeto `TH` no topo de `alerts.js`.

| Gravidade | Regra |
|---|---|
| ▼ Alerta | mês vendeu menos que um ano antes · mês abaixo de 90% da meta · queda vs. mês anterior 25 p.p. pior que a do ano passado · setor com receita menor que no ano anterior |
| ! Atenção | mês abaixo de 97% da meta · crescimento 15 p.p. abaixo da média · ticket 8% menor · perdas 2 p.p. acima da média · setor desacelerando nos últimos 3 meses · margem da categoria −1,5 p.p. · canal perdendo 3 p.p. de participação |
| ▲ Destaque | setor crescendo 25%+ · canal ganhando 3 p.p. · mês de maior crescimento |

Problemas do mesmo mês viram um único cartão, e “Ver mês →” abre o detalhe em *Vendas por mês*.

## Modelo de dados

| Tabela | Grão | Campos principais |
|---|---|---|
| `clientes` | 1 linha por cliente | uf, região, idade, segmento |
| `produtos` | 1 linha por SKU | categoria, preço, custo, lançamento |
| `pedidos` | 1 linha por pedido | data, hora, canal, pagamento, status, cliente_novo |
| `itens_pedido` | 1 linha por item | quantidade, desconto, receita, custo |
| `metas` | 1 linha por mês | meta de receita consolidada |

### Regras de negócio

| Métrica | Definição |
|---|---|
| Receita líquida | Soma da receita dos itens de pedidos **entregues** (já com desconto) |
| Pedidos | Pedidos distintos com ao menos um item no recorte |
| Ticket médio | Receita líquida ÷ pedidos entregues |
| Margem bruta | (Receita − custo) ÷ receita, só para pedidos entregues |
| Cancel. + devoluções | Pedidos cancelados ou devolvidos ÷ total de pedidos |
| Cliente novo | O pedido é a primeira compra do cliente |
| Comparação | Mesmo intervalo de datas no ano anterior |

### Como os dados sintéticos foram gerados

- **Crescimento** de cerca de 31% ao ano, com **sazonalidade** mensal e por dia da semana
- **Black Friday** com pico de volume e descontos maiores, além do Natal
- **Canais** com participação que muda ao longo do tempo (o App ganha espaço do E-commerce)
- **Clientes** distribuídos por UF conforme o peso populacional, com propensão de recompra em cauda longa
- **Produtos** com popularidade log-normal (poucos campeões) e margem por categoria
- **Horários** com picos no almoço e à noite. Lojas físicas vendem só em horário comercial
- **Metas** fixadas antes do mês: mesmo mês do ano anterior + 22–30% (2024, sem histórico, usa o realizado ± 8%)
- **Eventos de mercado** que dão história aos dados (e que a aba *Pontos de atenção* encontra sozinha):
  - greve dos Correios em abr/2026 → mês de baixa (−15% vs. abr/2025, 66% da meta)
  - falta de chips a partir de jun/2026 → Notebooks em queda e ticket médio menor
  - lançamento do Tempo Watch 2 em mar/2026 → Wearables em alta
  - alta de comissão no marketplace a partir de fev/2026 → canal perde participação

## Visão geral em camadas

A tela principal responde a poucas perguntas, em ordem de importância, e **a primeira camada cabe numa tela sem rolar**:

1. **Estamos batendo a meta?** 5 KPIs (valor abreviado, ▲▼ vs. ano anterior, sparkline e ⓘ com a definição) + gráfico de receita vs. meta tracejada + **projeção**: *"no ritmo atual, 2026 fecha em R$ 63,3 mi, 90% da meta anual"*.
2. **O que precisa de atenção?** Os 4 pontos mais graves, calculados pelas mesmas regras da aba *Pontos de atenção*.
3. **De onde vem a receita?** Canais, categorias e ranking **top 5 / piores 5** (produtos ou estados).
4. **Quem compra e quando?** Clientes novos vs. recorrentes e mapa de dias e horários.

O detalhe fica a um clique (*drill-down*): card de KPI → *Vendas por mês* · canal ou categoria → aplica o filtro · item do ranking → *Pesquisa*. A data dos dados e da última atualização fica sempre visível no topo.

## Landing page

`/nexora/` abre uma página de apresentação e o botão **"Seguir para o dashboard"** leva ao painel (`painel.html`). Não há login: o painel é entregue a cada empresa já configurado.

- **Ilustração de logística animada, feita em SVG/CSS** (sem imagem externa):
  - um centro de distribuição em São Paulo com rotas curvas até as capitais, em posições geográficas aproximadas;
  - tracejado correndo e pacotes viajando pelas rotas;
  - um caminhão na estrada e cards de vidro com números reais da base.
- **Animações ao rolar:** cada bloco com `data-reveal` sobe ao entrar na tela (`IntersectionObserver`). Junto com isso:
  - os contadores sobem até o número real;
  - a esteira *Pedido → Separação → Transporte → Entrega* se desenha;
  - as barras de receita por região crescem;
  - o terminal "digita" o pipeline.
- **Visual "tech":** grade em perspectiva, brilhos na cor de destaque, vidro, rótulos em fonte mono e brilho que segue o mouse nos cards.
- **Leve:** a landing lê só o `resumo.js` (poucos KB, gerado junto com a base e conferido por teste), não os 4 MB do dataset.
- **Mesmo tema do painel** (claro/escuro, cor de destaque) e respeito a "reduzir movimento" do sistema.

**Aba Configurações** (⚙). Tudo vale na hora e fica salvo:

- **Aparência:**
  - modo **claro, escuro ou automático** (segue o sistema);
  - **cor de destaque** em 6 opções;
  - **densidade** confortável ou compacta;
  - **texto** normal ou grande.
- **Metas:** atalho para o painel de metas e a data de hoje simulada.
- **Dados deste navegador:** restaurar a aparência padrão, ou apagar metas e preferências.

**Como o tema funciona:**

- As cores ficam em **tokens CSS** (`--ink-rgb`, `--accent-rgb`, `--surface-rgb`…), e o modo claro só troca os valores no bloco `:root[data-theme="light"]`.
- O `theme.js` roda no `<head>`, então a página já abre no tema certo, sem "piscar".
- Os gráficos relêem as cores com `charts.retheme()`, sem recarregar a página.
- **A cor de destaque muda só a marca.** As cores dos dados (séries, semáforo) ficam fixas: no modo claro usam a versão clara da paleta, sempre com a mesma matiz, para manter a leitura e a acessibilidade para daltônicos.

## Metas (modelo híbrido)

O cliente define as metas; onde não houver, o painel **sugere** uma pelo histórico. A configuração fica fora da tela principal, no botão **◎ Metas** do cabeçalho.

**Por KPI** (Receita, Pedidos, Ticket médio, Margem bruta e Cancelamentos/devoluções):

- **Tipo:** valor absoluto (ex.: R$ 1.400.000) **ou** % sobre o mesmo mês do ano anterior (ex.: +10%).
- **Período:** **semanal**, mensal ou anual. Na semanal, cada mês recebe semanal × dias do mês ÷ 7. A meta anual é **distribuída pela sazonalidade**, isto é, pelo peso de cada mês no ano anterior, e não em partes iguais. Uma tabela mostra a distribuição e cada mês pode ser ajustado à mão.
- **Quando avisar:** uma pergunta só, "quanto abaixo da meta ainda é aceitável?" (ex.: 10%). Isso define três faixas, mostradas em frases:
  - ● **Dentro da meta**: 100% ou mais;
  - ! **Perto da meta**: de 90% a 100%;
  - ▼ **Longe da meta**: abaixo de 90%.

  Para "quanto menor, melhor" (cancelamentos), as faixas viram *Dentro do limite / Pouco acima / Muito acima do limite*.
- **Direção:** "quanto maior, melhor" ou "quanto menor, melhor". Setas, cores e sugestões seguem essa escolha.
- **Usar sugestão**, **Salvar** e **Restaurar sugestões**.

**Meta sugerida.** As regras ficam no bloco `CONFIG`, no topo de `nexora/assets/js/goals.js`:

| Situação | Sugestão |
|---|---|
| Há 12 meses de histórico | mesmo mês do ano anterior × (1 + crescimento médio dos últimos 6 meses) |
| Menos de 12 meses | média dos últimos 3 meses + 5% |
| "Quanto menor, melhor" | redução de 5% (sobre o mesmo mês do ano anterior ou sobre a média) |

**Transparência.** Cada card de KPI e o gráfico "Estamos batendo a meta?" mostram a origem da meta: *Meta definida pelo cliente*, *Meta sugerida · base histórica* ou *Meta mista*. Passando o mouse, aparece o cálculo, ex.: "nov/2025 (R$ 6,4 mi) + 7% de crescimento médio dos últimos 6 meses".

**Cálculos automáticos:**

- % da meta atingido e quanto falta;
- projeção de fechamento no ritmo atual, e se ela bate ou não a meta;
- ritmo necessário: "precisa de R$ X por dia nos N dias restantes".

O mês em andamento é projetado pelo padrão do mesmo mês no ano anterior, porque a Black Friday cai no fim de novembro.

**Data de hoje simulada.** A base vai até 30/11/2026. Para existir um mês em andamento, o painel simula **hoje = 18/11/2026** e ignora o que vem depois; dá para mudar a data no painel de metas. No mês parcial, as comparações usam **os mesmos dias** do mês anterior e do ano anterior, para um mês pela metade não parecer uma queda.

**Salvamento.** No navegador (`localStorage`), com **Exportar .json** e **Importar .json** para levar a configuração de um cliente para outro computador. O arquivo importado é validado; se tiver erro, nada é alterado. Um botão **Carregar metas da base** traz as metas da diretoria que vêm em `metas.csv`.

## Decisões de design

Baseadas em boas práticas de design de dashboards ([Eixo Digital](https://eixo.digital/como-montar-um-dashboard/), [DataCamp](https://www.datacamp.com/pt/blog/best-practices-for-designing-dashboards)):

- **Público definido**: dashboard **estratégico** para a diretoria comercial
- **Hierarquia em Z**: o número principal (receita) fica no canto superior esquerdo e o detalhamento vem para baixo e para a direita
- **Contexto sempre presente**: todo KPI mostra a variação contra o ano anterior. A receita também mostra a meta
- **Menos é mais**: 4 KPIs, 6 visualizações e 1 tabela, cada uma respondendo a uma pergunta
- **Cor com função**: a cor da marca (violeta → ciano) é só decorativa. Os dados usam uma paleta categórica validada para daltonismo, e cada canal tem sempre a mesma cor
- **Uma fonte (Inter), poucos tamanhos**, com números tabulares em colunas
- **Desempenho**: os dados ficam em typed arrays e toda a agregação é feita em uma única passada
- **Acessibilidade**: as legendas nunca dependem só da cor, as variações vêm com seta e sinal, e o painel respeita `prefers-reduced-motion`

## Stack

`Python 3` (geração de dados) · `HTML5` · `CSS3` (custom properties, grid, backdrop-filter) · `JavaScript ES2022` · `Chart.js 4`
