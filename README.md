# Compress-token

[![Release](https://img.shields.io/github/v/release/F7BRASIL/Compress-token?color=22c55e&label=release)](https://github.com/F7BRASIL/Compress-token/releases/latest)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)
[![MCP](https://img.shields.io/badge/MCP-compatible-9333ea.svg)](https://modelcontextprotocol.io)
[![Node >= 18](https://img.shields.io/badge/node-%3E%3D18-brightgreen.svg)](https://nodejs.org)
[![Platforms](https://img.shields.io/badge/platforms-Win%20%7C%20macOS%20%7C%20Linux-lightgrey.svg)](#compatibilidade)
[![Clients](https://img.shields.io/badge/clients-Claude%20Code%20%7C%20Cursor%20%7C%20VS%20Code%20%7C%20Cline%20%7C%20Windsurf-0ea5e9.svg)](#instalação)

**Servidor MCP para economia real de tokens em agentes de IA.**
Desenvolvido pela [F7 Brasil](https://github.com/f7brasil) — funciona nativamente com Claude Code, Cursor, VS Code, Cline e Windsurf.

---

## Instalação

### Claude Code (recomendado)

```
/plugin install compress-token --marketplace F7BRASIL/Compress-token
```

O plugin traz o servidor MCP, a compressão automática de terminal e a skill. Não altera seus arquivos de configuração à mão nem depende de `npm install`. Para remover: `/plugin uninstall compress-token`.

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

Compress-token é um servidor MCP (Model Context Protocol) que expõe ferramentas para agentes de IA reduzirem drasticamente o consumo de tokens ao lidar com arquivos grandes, logs extensos e históricos longos de conversa — mais um hook que comprime saídas longas de terminal sem ninguém pedir.

| Ferramenta | Descrição |
|---|---|
| `smart_read` | Lê arquivos com cache SHA-256 (sem re-leituras), modo outline (estrutura) e slice (trecho) |
| `compress_context` | Comprime logs, código e texto — remove repetições, comentários de linha inteira e espaços |
| `session_budget` | Estima uso do contexto e avisa quando a compactação automática é iminente; com `autoCompress=true` comprime proativamente para evitar a espera |
| `compress_image` | Redimensiona e comprime imagens (JPG, PNG, WebP, GIF, TIFF, AVIF) — reduz tokens de visão |
| `compress_stacktrace` | Remove frames de node_modules e bibliotecas, mantém só o código do usuário |
| `compress_csv` | Resume CSV em shape, tipos, estatísticas e amostra — sem enviar o arquivo inteiro |
| `compress_json` | Remove nulos, trunca strings longas e limita arrays de JSONs extensos |
| `token_savings_report` | Relatório de tokens economizados na sessão e no histórico |

---

## Semantic cache (v1.4.0)

Economia **100%** em repetições. Reaproveita respostas já computadas quando o prompt é semanticamente parecido.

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
- Dark/light mode automático, zero dependências externas, serve como material de divulgação

---

## Compressão automática no Claude Code

| Evento | Comportamento |
|---|---|
| `Bash` e `PowerShell` | Saídas acima de 4 mil caracteres chegam comprimidas ao agente quando a economia passa de 20%. |
| `Read` | O conteúdo nunca muda. Em arquivo grande lido inteiro, sugere `smart_read`. |

O que a compressão faz:

- junta linhas repetidas, ignorando só o horário;
- remove cores e estados intermediários de barras de progresso;
- em logs com mais de 300 linhas, omite o meio e mantém início, fim, erros, avisos e stack traces.

Código, tabelas, CSV e listas de ids passam intactos. Comandos que falham e saídas acima de 30 mil caracteres, que o próprio Claude Code já guarda em arquivo, também não são alterados.

**Original:** fica em `~/.compress-token/outputs`, só na sua máquina, e é apagado depois de um dia, na compressão seguinte. Ele pode conter o mesmo que seus comandos mostram, inclusive segredos.

**Desligar:** defina `COMPRESS_TOKEN_AUTO=off`. Para remover os hooks instalados pelo npm, rode `npm run uninstall-hooks` na pasta do pacote.

---

## Economia esperada

| Tipo de conteúdo | Economia típica |
|---|---|
| Logs com repetições / ANSI | 60–80% |
| Código com comentários | 20–40% |
| Texto longo / histórico | pouca: só espaços e linhas vazias |
| Re-leitura de arquivo sem mudanças | 100% |
| Contexto de sessão longa (session_budget) | evita ~1 min de espera |
| Outline de arquivo > 250 linhas | até 85% |
| Imagens (tokens de visão) | 50–90% |
| Stack traces com node_modules | 60–80% |
| CSVs grandes | 90–99% |
| JSONs com nulos e arrays grandes | 40–80% |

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
