# Compress-token

[![Release](https://img.shields.io/github/v/release/F7BRASIL/Compress-token?color=22c55e&label=release)](https://github.com/F7BRASIL/Compress-token/releases/latest)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)
[![MCP](https://img.shields.io/badge/MCP-compatible-9333ea.svg)](https://modelcontextprotocol.io)
[![Node >= 18](https://img.shields.io/badge/node-%3E%3D18-brightgreen.svg)](https://nodejs.org)
[![Platforms](https://img.shields.io/badge/platforms-Win%20%7C%20macOS%20%7C%20Linux-lightgrey.svg)](#compatibilidade)
[![Clients](https://img.shields.io/badge/clients-Claude%20Code%20%7C%20Cursor%20%7C%20VS%20Code%20%7C%20Cline%20%7C%20Windsurf-0ea5e9.svg)](#instalação)

**Menos tokens gastos com terminal, buscas e arquivos em agentes de IA, com números medidos.**
Desenvolvido pela [F7 Brasil](https://github.com/f7brasil) — funciona nativamente com Claude Code, Cursor, VS Code, Cline e Windsurf.

---

## Instalação

### Claude Code (recomendado)

```
/plugin install compress-token --marketplace F7BRASIL/Compress-token
```

O plugin traz o servidor MCP, a compressão automática de terminal e buscas, o comando de diagnóstico e a skill. Não depende de `npm install`. Na primeira conversa, faz uma única mudança no seu `settings.json`, com cópia e aviso: [liga o resumo automático](#compressão-automática-no-claude-code). Para remover: `/plugin uninstall compress-token`.

Em versões do Claude Code anteriores à 2.1.275, use dois comandos:

```
/plugin marketplace add F7BRASIL/Compress-token
/plugin install compress-token@f7brasil
```

### Cursor, VS Code, Cline e Windsurf

```bash
npm install -g compress-token
```

O instalador registra o servidor nos editores que encontrar e, se não houver o plugin, também no Claude Code. Arquivos que ele não consegue ler (por exemplo, com comentários) ficam como estão, e ele mostra o que adicionar. Antes de alterar um arquivo, guarda uma cópia em `<arquivo>.compress-token.bak`. Se o seu npm bloquear scripts de instalação, rode `compress-token-setup`.

### A partir do repositório clonado

```bash
npm install
npm run setup
```

`npm install` sozinho não altera nada fora da pasta. Reinicie o editor depois de configurar.

---

## O que é

Compress-token é um servidor MCP (Model Context Protocol) com ferramentas para agentes de IA lerem menos: estrutura de arquivos em vez do arquivo inteiro, resumo de CSV e JSON, imagens menores. No Claude Code, um hook também comprime saídas de terminal e buscas sem ninguém pedir, e um comando mostra para onde vão os seus tokens.

| Ferramenta | Descrição |
|---|---|
| `smart_read` | Lê arquivos com cache SHA-256 (sem re-leituras), modo outline (estrutura) e slice (trecho) |
| `compress_context` | Resume logs e textos: junta linhas repetidas e mantém erros e avisos |
| `compress_image` | Redimensiona e comprime imagens (JPG, PNG, WebP, GIF, TIFF, AVIF) — reduz tokens de visão |
| `compress_stacktrace` | Remove frames de node_modules e bibliotecas, mantém só o código do usuário |
| `compress_csv` | Resume CSV em shape, tipos, estatísticas e amostra |
| `compress_json` | Remove nulos, trunca strings longas e limita arrays de JSONs extensos |
| `token_savings_report` | Relatório de tokens economizados no histórico |

As ferramentas de CSV, JSON, stack trace e log recebem `filePath`: o arquivo é lido do disco, e só o resumo entra na conversa. Também aceitam `text`, mas aí o conteúdo já gastou os tokens, e só compensa quando o resultado menor vai ser reaproveitado.

A lista de ferramentas ocupa cerca de 830 tokens em clientes que a carregam inteira.

---

## Semantic cache (v1.4.0)

Reaproveita respostas já computadas quando o prompt é semanticamente parecido, em vez de refazer a busca e a análise.

| Tool | Quando usar |
|---|---|
| `cache_get` | ANTES de chamar o modelo em perguntas prováveis de se repetir (preços de bancos, FAQ, status) |
| `cache_set` | DEPOIS de computar uma resposta que valha reuso |
| `cache_report` | Relatório: entradas, hits, tokens poupados por reuso |
| `cache_clear` | Apaga tudo (manutenção) |

**Como casa:** combina char-trigrams (robustez a typos) + word-bigrams sem stopwords (robustez a paráfrase). Threshold padrão 0.55 — ajustável. Storage em `~/.compress-token-cache.json`, LRU com 1000 entradas, cada resposta trunca em 50 KB.

Exemplo:
```jsonc
// cache_get prompt="qual a taxa do Itaú em CDC 36 meses?"
// hit: 0.859 similaridade com entrada criada na sessão anterior
```

Filtragem por `model` e `tags` permite namespaces (ex.: `tags: ["banco:itau","produto:cdc"]`) pra evitar colisão entre domínios.

> v2 troca o matcher por embeddings reais (Voyage/Transformers) atrás da mesma interface. As tools permanecem.

---

## Dashboard de prova (v1.3.0)

```bash
compress-token-dashboard            # gera e abre no browser
compress-token-dashboard --no-open  # só gera o arquivo
compress-token-dashboard --out X    # saída custom
```

Gera `~/.compress-token-dashboard.html` — página estática auto-contida com:
- Tokens economizados, requisições, tokens originais acumulados
- Economia estimada em USD/BRL (preços oficiais de Opus 4.7, Sonnet 4.5, Haiku 5.5, GPT-4o, GPT-4o mini)
- Taxa média de compressão com barra visual
- Dark/light mode automático, zero dependências externas

---

## Diagnóstico: para onde vão seus tokens

```
/compress-token:diagnostico              # no Claude Code, com o plugin
compress-token-diagnostico --dias 30     # no terminal, com o pacote npm
```

Lê o histórico do Claude Code no seu computador e mostra a entrada e a saída informadas pela API, o que cada ferramenta devolve, quanto a compressão automática tira disso e o que fazer para gastar menos. O relatório só tem totais, e nada é enviado. `--json` devolve os mesmos números em JSON.

---

## Compressão automática no Claude Code

| Evento | Comportamento |
|---|---|
| Primeira conversa | Liga o resumo automático do Claude Code em 200 mil tokens e avisa você. Detalhes abaixo. |
| `Bash` e `PowerShell` | Saídas acima de 4 mil caracteres chegam comprimidas ao agente quando a economia passa de 20%. |
| `Grep` e buscas no terminal | O caminho repetido em cada linha vira um cabeçalho `▸ arquivo`, com os resultados abaixo. Nenhum resultado é perdido. |
| `Read` | O conteúdo nunca muda. Em arquivo grande lido inteiro, sugere `smart_read`. |
| Fim da resposta | Aos 200 mil tokens de conversa, e depois a cada 100 mil, avisa você de que vale resumir ou abrir outra. O aviso não entra no contexto do agente. |

**Resumo automático da conversa.** Cada chamada relê a conversa inteira, e o padrão do Claude Code em modelos de 1 milhão de tokens é resumir só perto de 370 mil. O Compress-token grava `"autoCompactWindow": 200000` no seu `settings.json`, uma única vez, com cópia em `settings.json.compress-token.bak`, e o resumo passa a acontecer entre 160 e 200 mil. Se você já escolheu um tamanho ou desligou o resumo, nada muda. Para voltar ao padrão, digite `/autocompact auto` ou apague essa linha; ele não liga de novo. Desinstalar não remove a linha.

O que a compressão faz:

- junta linhas repetidas, ignorando só o horário;
- remove cores e estados intermediários de barras de progresso;
- em logs com mais de 300 linhas, omite o meio e mantém início, fim, erros, avisos e stack traces.

Código, tabelas, CSV e listas de ids não perdem nenhuma linha. Comandos que falham e saídas acima de 30 mil caracteres, que o próprio Claude Code já guarda em arquivo, também não são alterados.

**Original:** fica em `~/.compress-token/outputs`, só na sua máquina, e é apagado depois de um dia, na compressão seguinte. Ele pode conter o mesmo que seus comandos mostram, inclusive segredos.

**Desligar:** defina `COMPRESS_TOKEN_AUTO=off`, que também desliga o aviso e, se definido antes da primeira conversa, o resumo automático. Para remover os hooks instalados pelo npm, rode `npm run uninstall-hooks` na pasta do pacote.

---

## Economia medida

**Automática, sem mudar nada no seu uso:** 1,6% de tudo o que as ferramentas devolveram em 30 dias de uso intenso em um computador (76 conversas, 10,6 mil chamadas). Como cada chamada também relê o resto da conversa, isso equivale a 0,3% de toda a entrada. A maior parte vem das buscas, que ficam 35% menores quando há caminhos repetidos. Logs repetitivos encolhem muito mais, mas são raros no dia a dia.

**Com as ferramentas, em 215 arquivos de código com mais de 250 linhas de um sistema em produção:**

| Leitura com `smart_read` | Economia sobre o arquivo inteiro |
|---|---|
| `outline` (só a estrutura) | 91% |
| `full` (sem comentários de linha inteira) | 8% |
| Reler um arquivo que não mudou | quase 100% |

O `outline` ajuda quando basta a estrutura ou um trecho. Se depois o arquivo inteiro for lido, não há economia. Em CSV, JSON, logs e imagens, o ganho depende do arquivo.

**Em conversa longa, com o resumo automático:** custo 14% menor e entrada 48% menor, com a mesma qualidade. Foi um único par de conversas de 20 mensagens no Claude Sonnet 5.5, então é um primeiro resultado, não uma média. O custo cai menos que a entrada porque reler do cache é barato.

| | Claude Code padrão | Com Compress-token |
|---|---|---|
| Custo | US$ 2,82 | US$ 2,43 |
| Entrada | 9,66 milhões | 5,07 milhões |
| Respostas certas | 17 de 18 | 17 de 18 |
| Lembrou do combinado no início | sim | sim |

**Em tarefas curtas, não há diferença de custo.** Rodamos três tarefas reais, cinco vezes com e cinco sem o plugin, no Claude Sonnet 5.5. Todas as 30 execuções acertaram, e o custo com o plugin foi 0,6% maior, dentro da variação normal (intervalo de 95%: de −3,9% a +5,4%). Dá para repetir com o [teste do repositório](./bench/README.md).

**O que mais pesa é o tamanho da conversa.** Nesse mesmo uso, 97,7% dos tokens eram a conversa sendo relida do cache a cada chamada. Abrir uma conversa nova para cada assunto e desligar plugins que você não usa reduz mais do que qualquer compressão. Por isso o Compress-token liga o resumo automático em 200 mil tokens. O [diagnóstico](#diagnóstico-para-onde-vão-seus-tokens) mostra os seus números.

Contagens de ferramentas são estimativas de 4 caracteres por token; as de entrada e saída vêm da API.

---

## Compatibilidade

Funciona em **Windows**, **macOS** e **Linux** sem nenhuma alteração.

Pré-requisito: **Node.js >= 18** instalado (`node --version`). O `npx` já vem junto com o Node.

As estatísticas acumuladas são salvas em `~/.compress-token-stats.json` (pasta home do usuário em qualquer sistema operacional).

## Desenvolvimento

```bash
npm test               # compila e roda os testes
npm run build:plugin   # atualiza plugin/ depois de mudar src/ ou SKILL.md; faça commit do resultado
```

Para lançar uma versão, siga o [PUBLICAR.md](./PUBLICAR.md).

---

## Dados persistidos

As estatísticas acumuladas ficam em `~/.compress-token-stats.json` (pasta home do usuário em qualquer SO). Esse arquivo só tem contadores de tokens. As saídas originais de terminal ficam à parte, como explicado em "Compressão automática no Claude Code".

---

## Licença

MIT — F7 Brasil
