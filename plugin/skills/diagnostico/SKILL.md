---
name: diagnostico
description: Mostra para onde vão os tokens do Claude Code neste computador.
disable-model-invocation: true
argument-hint: "[--dias N]"
---

Rode o comando abaixo, que só lê o histórico local e mostra totais:

```
node "${CLAUDE_PLUGIN_ROOT}/dist/diagnostico.cjs" $ARGUMENTS
```

Mostre o relatório como veio, em um bloco de código. Depois diga, em até três frases, o que mais pesa e a primeira coisa a mudar.
Use só os números do relatório. Eles medem quantidade de tokens, não preço.
