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

## Conversa longa

```bash
node bench/longa.mjs --conferir     # mostra o tamanho, sem gastar cota
node bench/longa.mjs --turnos 18    # um par de conversas: cerca de US$ 5
```

Vinte mensagens na mesma conversa: combinados no início, 18 lotes de arquivos para ler e anotar, e no fim uma pergunta sobre os combinados. "Sem" é o Claude Code padrão; "com" é o plugin com resumo automático em 200 mil tokens.

Resultado de 13/12/2026, Claude Sonnet 5.5, três conversas de cada lado:

| Rodada | Custo sem (US$) | Custo com (US$) | Entrada sem (tokens) | Entrada com (tokens) |
|---|---|---|---|---|
| 1 | 2,82 | 2,43 | 9.658.651 | 5.069.465 |
| 2 | 2,88 | 2,40 | 9.676.435 | 5.045.921 |
| 3 | 2,84 | 2,41 | 9.502.458 | 5.045.528 |
| **Média** | **2,84** | **2,41 (−15%)** | **9.612.515** | **5.053.638 (−47%)** |

Nas seis conversas: 57 chamadas, 17 de 18 notas certas, 18 de 18 seguindo a regra e combinados lembrados no fim. O padrão resumiu uma vez, perto de 350 a 375 mil tokens; com o plugin foram dois resumos, perto de 160 mil.

As rodadas de um mesmo lado não foram todas feitas em pares seguidos, e as seis repetem a mesma conversa, montada para ser longa. O resultado mostra que o efeito é estável nela, não que toda conversa economiza 15%.

**Rodada interrompida não é medição.** Se a cota de 5 horas acabar no meio (HTTP 429), o lado é marcado como inválido, vai para o campo `invalidados` do JSON e o programa sai com código 2. Isso já aconteceu: um segundo par foi interrompido com o lado "sem" em 14 de 18 notas, e antes da correção esse número seria lido como "o padrão do Claude Code erra mais". Ele não erra: a conversa foi cortada. Os arquivos com `-parcial` no nome não servem para comparar.


Cada execução nova grava um JSON em `bench/resultados/`, que fica só na sua máquina, com `-parcial` no nome quando foi interrompida.
