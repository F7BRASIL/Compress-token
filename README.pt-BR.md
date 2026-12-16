<div align="center">

# Compress-token

**Veja para onde vão seus tokens de IA. Depois, corte o desperdício sem fazer nada.**

[![Release](https://img.shields.io/github/v/release/F7BRASIL/Compress-token?color=22c55e&label=release)](https://github.com/F7BRASIL/Compress-token/releases/latest)
[![npm](https://img.shields.io/npm/v/compress-token?color=cb3837)](https://www.npmjs.com/package/compress-token)
[![Tests](https://github.com/F7BRASIL/Compress-token/actions/workflows/test.yml/badge.svg)](https://github.com/F7BRASIL/Compress-token/actions/workflows/test.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)

[English](./README.md) · Português

<img src="https://raw.githubusercontent.com/F7BRASIL/Compress-token/master/docs/xray.pt-BR.png" alt="97,6% dos meus tokens de IA foram a mesma conversa sendo relida" width="720">

</div>

## Descubra o seu número

```bash
npx compress-token
```

Ele lê o histórico local do Claude Code, do Codex e do Cline no seu computador e mostra para onde foram os tokens, com uma imagem para compartilhar. Só aparecem totais, e nada é enviado. A imagem acima é um resultado real, de 30 dias de uso de um desenvolvedor.

## Corrija sem esforço

No Claude Code, rode uma vez:

```
/plugin install compress-token --marketplace F7BRASIL/Compress-token
```

A partir daí ele age sozinho:

| Quando | O que acontece |
|---|---|
| Primeira conversa | Liga o resumo automático do Claude Code em 200 mil tokens e avisa você. [Detalhes](#o-resumo-automático) |
| Saída longa de terminal | Linhas repetidas são juntadas. Logs com mais de 300 linhas perdem o meio, mas mantêm erros, avisos e stack traces |
| Buscas | O caminho repetido em cada linha vira um cabeçalho por arquivo. Nenhum resultado se perde |
| Conversa fria | Você volta depois do almoço, o cache expirou: antes de pagar o histórico de novo, ele avisa e oferece continuar numa conversa nova. [Detalhes](#conversa-fria) |
| Conversa longa | Se ainda assim passar de 200 mil tokens, você recebe um aviso. Ele não entra no contexto do agente |

Depois de alguns dias, `npx compress-token` compara a média de tokens por chamada antes e depois.

Em versões do Claude Code anteriores à 2.1.275, use `/plugin marketplace add F7BRASIL/Compress-token` e depois `/plugin install compress-token@f7brasil`. Para remover: `/plugin uninstall compress-token`.

## O que medimos

**Conversa longa: 15% mais barata, mesmas respostas.** A mesma conversa de 20 mensagens num projeto público (commander.js), três rodadas de cada lado, Claude Sonnet 5.5. Médias, com a menor e a maior rodada:

| | Claude Code padrão | Com compress-token |
|---|---|---|
| Custo | US$ 2,84 (2,82–2,88) | US$ 2,41 (2,40–2,43), **−15%** |
| Tokens de entrada | 9,61 mi (9,50–9,68) | 5,05 mi (5,05–5,07), **−47%** |
| Resumos por conversa | 1 | 2 |
| Notas certas | 17 de 18 em toda rodada | 17 de 18 em toda rodada |
| Seguiu a regra combinada no início | 18 de 18 | 18 de 18 |

O custo cai menos que a entrada porque reler do cache é barato. A economia vem de resumir em 200 mil tokens, um ajuste do próprio Claude Code que o plugin liga para você. É um tipo só de conversa, montada para ser longa: a sua vai variar, e uma que nunca passa de 200 mil tokens não economiza nada aqui.

**Tarefas curtas: nenhuma diferença.** Três tarefas reais, cinco rodadas de cada lado, as 30 certas. O custo com o plugin foi 0,6% maior, dentro da variação normal (intervalo de 95%: de −3,9% a +5,4%).

**Por que a conversa longa importa.** Cada resposta relê a conversa inteira. Em 30 dias de uso intenso, isso foi 97,7% de todos os tokens. Comprimir só a saída das ferramentas tirou 1,6% do que elas devolvem, ou 0,3% de toda a entrada. Por isso o projeto ataca primeiro o tamanho da conversa.

Dá para repetir os dois testes: o [comparativo](./bench/README.md) usa um projeto público e confere cada resposta por código.

## Onde funciona

| Ferramenta | Raio-X | Economia automática | Ferramentas MCP |
|---|---|---|---|
| Claude Code (terminal, aplicativo, VS Code, JetBrains) | Sim | Sim | Sim |
| Codex | Sim | Ainda não | Sim |
| Cline (extensão do VS Code) | Sim | Ainda não | Sim |
| Cursor, VS Code, Windsurf | Ainda não | Ainda não | Sim |

O raio-X lê o histórico local do Claude Code, do Codex e do Cline. Não envia nada, e o relatório só tem totais e nomes de ferramentas.

Roda em Windows, macOS e Linux com Node.js 18 ou mais novo. As mensagens seguem o idioma do sistema, em português ou inglês; para escolher, defina `COMPRESS_TOKEN_LANG=pt` ou `en`.

Para adicionar as ferramentas MCP aos editores encontrados no computador:

```bash
npm install -g compress-token
```

Ele guarda uma cópia antes de alterar um arquivo e não toca nos que não consegue ler. Se o seu npm bloquear scripts de instalação, rode `compress-token-setup`. Ele também configura o Codex, em `~/.codex/config.toml`; se preferir à mão: `codex mcp add compress-token -- npx -y compress-token`.

## Conversa fria

O cache do Claude Code dura de 5 minutos a 1 hora. Se você volta a uma conversa grande (110 mil tokens ou mais) depois disso, a próxima mensagem paga o histórico inteiro de novo. O plugin segura essa mensagem uma vez, antes de gastar:

- para continuar assim mesmo, envie a mensagem de novo;
- para gastar menos, abra uma conversa nova na mesma pasta e escreva `retomar`.

O resumo é montado do histórico local, sem chamar o modelo, e fica em `~/.compress-token/retomada` por um dia. Ele contém trechos da conversa. `COMPRESS_TOKEN_COLD=off` desliga.

## O resumo automático

Por padrão, em modelos de 1 milhão de tokens, o Claude Code só resume a conversa perto de 370 mil tokens. O Compress-token grava `"autoCompactWindow": 200000` no seu `settings.json`, e o resumo passa a acontecer entre 160 e 200 mil.

- Faz isso uma única vez, guarda uma cópia em `settings.json.compress-token.bak` e avisa você.
- Se você já escolheu um tamanho ou desligou o resumo, nada muda.
- Um resumo pode perder detalhes. Para voltar ao padrão, digite `/autocompact auto` ou apague a linha. Ele não liga de novo.
- Desinstalar não remove a linha.

## Privacidade e controle

- Tudo roda no seu computador. Não há conta, servidor nem coleta de dados.
- Quando uma saída longa é encurtada, o original fica em `~/.compress-token/outputs` por um dia, e o agente recebe o caminho. Ele pode conter o mesmo que seus comandos mostram, inclusive segredos.
- Código, tabelas, CSV e listas de ids não perdem nenhuma linha. Comandos que falham não são alterados.
- `COMPRESS_TOKEN_AUTO=off` desliga tudo o que é automático. Defina antes da primeira conversa para não ligar também o resumo.

## Ferramentas MCP

| Ferramenta | O que faz |
|---|---|
| `smart_read` | Lê a estrutura de um arquivo (`outline`) ou um trecho exato e numerado (`slice`). Em 215 arquivos de código com mais de 250 linhas, o outline ficou 91% menor que o arquivo |
| `compress_csv`, `compress_json`, `compress_stacktrace`, `compress_context` | Resumem um arquivo direto do disco: só o resumo entra na conversa |
| `compress_image` | Reduz uma imagem antes da leitura |
| `cache_get`, `cache_set`, `cache_report`, `cache_clear` | Reaproveitam respostas a perguntas parecidas |
| `token_savings_report` | Total economizado até agora |

A lista inteira ocupa cerca de 830 tokens nos clientes que carregam tudo.

## Como contribuir

```bash
npm install
npm test               # compila e roda os testes
npm run build:plugin   # atualiza plugin/ depois de mudar src/ ou SKILL.md; faça commit do resultado
```

Achou um número errado ou um caso em que ele gasta mais? [Abra uma issue](https://github.com/F7BRASIL/Compress-token/issues) com a saída de `npx compress-token --json`, que só tem totais e nomes de ferramentas. Para lançar uma versão, siga o [PUBLICAR.md](./PUBLICAR.md).

Licença MIT. Feito pela [F7 Brasil](https://github.com/F7BRASIL).
