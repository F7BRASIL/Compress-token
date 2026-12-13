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

## Resultados

Ficam em `bench/resultados/`, um JSON por execução, com `-parcial` no nome quando alguma rodada foi interrompida. Números só vão para o README depois de uma execução completa e com todos os acertos conferidos.
