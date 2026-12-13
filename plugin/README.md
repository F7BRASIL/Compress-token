# compress-token

Plugin da F7 Brasil para o Claude Code gastar menos tokens.

```
/plugin install compress-token --marketplace F7BRASIL/Compress-token
```

- **Resumo da conversa:** na primeira vez, liga o resumo automático do Claude Code em 200 mil tokens e avisa você. Respeita quem já escolheu um tamanho. Para desfazer: `/autocompact auto`.
- **Automático:** saídas longas de Bash e PowerShell chegam comprimidas ao Claude. Linhas repetidas são juntadas e logs longos perdem o meio, mantendo erros e avisos. Em buscas, o caminho repetido vira um cabeçalho por arquivo. Código, tabelas e listas não perdem nenhuma linha.
- **Aviso:** aos 200 mil tokens de conversa, lembra você de resumir ou abrir outra.
- **Diagnóstico:** `/compress-token:diagnostico` mostra para onde vão seus tokens e o que fazer. Lê só o histórico local.
- **Sob demanda:** ferramentas como `smart_read`, `compress_csv` e `compress_json`.

A saída original fica em `~/.compress-token/outputs`, só na sua máquina, e expira em um dia. Ela pode conter o mesmo que seus comandos mostram, inclusive segredos.

Para desligar a compressão automática, defina `COMPRESS_TOKEN_AUTO=off`. Requer Node.js 18 ou mais novo.
