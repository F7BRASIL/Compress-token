# Teste com e sem o compress-token

Compara o Claude Code **com** e **sem** o plugin nas mesmas tarefas, medindo o que a conta cobra de verdade: custo em dólar, tokens de entrada e saída, número de chamadas e se a tarefa foi resolvida.

O ponto principal: **o resultado é conferido por código**, não por opinião. Um número de economia só vale se a tarefa continuar sendo feita certo.

## Antes de tudo: prove os corretores (não gasta cota)

```bash
node bench/rodar.mjs --conferir
```

Para cada tarefa, ele confere três coisas: sem resposta o corretor reprova, com a resposta certa ele aprova, e com uma resposta errada (por exemplo, uma correção exagerada) ele reprova de novo. Se algum corretor não fizer isso, o teste inteiro é inválido — e é melhor descobrir antes de gastar cota.

## Rodar

```bash
node bench/rodar.mjs                                  # 3 rodadas de cada tarefa, dos dois lados
node bench/rodar.mjs --vezes 1 --tarefas dados        # curto, só uma tarefa
node bench/rodar.mjs --modelo claude-sonnet-5-5 --paralelo 2
```

Usa a **sua** conta do Claude e consome cota. As configurações, plugins e conectores da máquina ficam de fora dos dois lados, para a comparação ser só do compress-token.

## As tarefas

| Tarefa | O que pede | Como é conferido |
|---|---|---|
| `corrigir` | Achar e corrigir um defeito real em `lib/command.js` do commander | Roda o código e compara `opts()` com o esperado |
| `pesquisar` | Mapear 6 códigos de erro para o método que os gera e os testes que os citam | Compara com o que está nos arquivos do projeto |
| `dados` | Ler um CSV de 20 mil linhas e um log de 6 mil e responder números | Recalcula tudo do CSV e do log |

Projeto público e fixo: [commander.js v14.0.0](https://github.com/tj/commander.js/tree/v14.0.0). Qualquer pessoa consegue repetir.

## Quando a cota acaba

O programa **para e avisa**, sem gravar resultado. Não insista: rodada bloqueada por cota (HTTP 429) vem com `is_error: true` e custo zero, e tratá-la como medição produziria "0 acertos" falso — o defeito que existia na primeira versão deste teste.

## Resultado de 13/12/2026

Claude Sonnet 5.5, cinco rodadas de cada lado, 30 execuções. Médias por execução:

| Tarefa | Lado | Acertos | Custo (US$) | Chamadas | Entrada (tokens) | Saída (tokens) |
|---|---|---|---|---|---|---|
| `corrigir` | sem | 5/5 | 0,0619 | 7,8 | 101.385 | 1.464 |
| `corrigir` | com | 5/5 | 0,0620 | 7,4 | 99.670 | 1.399 |
| `pesquisar` | sem | 5/5 | 0,0556 | 4,4 | 74.822 | 1.564 |
| `pesquisar` | com | 5/5 | 0,0561 | 4,6 | 75.573 | 1.618 |
| `dados` | sem | 5/5 | 0,0455 | 3,8 | 62.453 | 1.075 |
| `dados` | com | 5/5 | 0,0458 | 3,6 | 60.176 | 1.037 |

Custo com o plugin: +0,6%, com intervalo de 95% entre −3,9% e +5,4%. Ou seja, nenhuma diferença detectável.

São tarefas curtas, e nelas o Claude já evita saídas longas e não chegou a usar as ferramentas do servidor. Conversas longas, onde está a maior parte do gasto, têm um teste próprio, abaixo.

## Onde o dinheiro realmente está

Medido nos mesmos 30 dias do histórico local, antes de o aviso de peso existir:

| O que | Valor |
|---|---|
| Contexto já na primeira chamada | mediana **40 mil tokens** (p75: 64k) |
| Conversas que nunca usaram nenhum conector | **130 de 184 (71%)** |
| Chamadas ao `compress-token` | **15** em 16.117 chamadas de ferramenta (0,09%) |
| Plugins ligados sem uso em 30 dias | **9 de 10** |
| Maior plugin | `rea-video`, 3.655 KB de texto em 77 arquivos |

Isso é o que motivou o aviso de peso: comprimir saída de comando rende pouco perto de carregar 40 mil tokens parados em toda conversa.

**Uma coisa que eu não fiz, de propósito:** consolidar as 11 ferramentas em uma. O cálculo mostrou que isso economizaria 0,29% da entrada, e o risco de quebrar o uso não compensa.


## Conversa longa

```bash
node bench/longa.mjs --conferir     # mostra o tamanho, sem gastar cota
node bench/longa.mjs --turnos 18    # um par de conversas: cerca de US$ 5
```

Vinte mensagens na mesma conversa: combinados no início, 18 lotes de arquivos para ler e anotar, e no fim uma pergunta sobre os combinados. "Sem" é o Claude Code padrão; "com" é o plugin com resumo automático em 200 mil tokens.

| 13/12/2026, um par | Sem | Com |
|---|---|---|
| Custo (US$) | 2,82 | 2,43 (−14%) |
| Entrada (tokens) | 9.658.651 | 5.069.465 (−48%) |
| Chamadas | 57 | 57 |
| Resumos | 1 | 2 |
| Notas certas | 17/18 | 17/18 |
| Seguiu a regra combinada | 18/18 | 18/18 |
| Lembrou dos combinados no fim | sim | sim |

É um par só, com uma conversa montada para ser longa. Falta repetir para saber quanto o resultado varia.

**Rodada interrompida não é medição.** Se a cota de 5 horas acabar no meio (HTTP 429), o lado é marcado como inválido, vai para o campo `invalidados` do JSON e o programa sai com código 2. Isso já aconteceu: um segundo par foi interrompido com o lado "sem" em 14 de 18 notas, e antes da correção esse número seria lido como "o padrão do Claude Code erra mais". Ele não erra: a conversa foi cortada. Os arquivos com `-parcial` no nome não servem para comparar.


Cada execução nova grava um JSON em `bench/resultados/`, que fica só na sua máquina, com `-parcial` no nome quando foi interrompida.
