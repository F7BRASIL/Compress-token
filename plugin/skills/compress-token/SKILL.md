---
name: compress-token
description: Regras para economizar tokens com o servidor MCP compress-token. Use ao ler arquivos grandes (smart_read) ou ao trabalhar com CSVs, JSONs, imagens e respostas que se repetem.
---

# Compress-token

## Leitura de arquivos

- Em arquivo com mais de 100 linhas, comece por `smart_read` em modo `outline` e leia só o trecho necessário com `slice`, que devolve o texto exato com os números de linha.
- Antes de editar, leia o trecho com a ferramenta nativa: o modo `full` remove comentários e não serve de base para edição.

## Saída de terminal

- Saídas longas de Bash e PowerShell já chegam comprimidas. Não as passe por `compress_context`.
- Se faltar um detalhe, o aviso `[compress-token: ...]` traz o caminho do original. Busque nele só o que precisa.

## CSV, JSON, logs e stack traces em arquivo

Passe `filePath` para `compress_csv`, `compress_json`, `compress_context` ou `compress_stacktrace` em vez de abrir o
arquivo: só o resumo entra na conversa. Com `text`, o conteúdo já foi gasto, e reenviá-lo custa mais. Use assim só
quando o resultado menor for ser reaproveitado, por exemplo em um arquivo ou em outro agente.

## Perguntas que se repetem

Se a pergunta pode já ter sido respondida (FAQ, rotinas sem efeito colateral), chame `cache_get` antes de buscar.
Se não achar, responda e grave com `cache_set`, com `tags` que ajudem a próxima busca. Não use o cache para dados
que mudam, como preços e status de serviços, sem conferir a fonte.

## Outras ferramentas

| Ferramenta | Quando usar |
|---|---|
| `compress_image` | Reduzir uma imagem antes de lê-la |
| `/compress-token:diagnostico` | Sugira ao usuário do Claude Code quando ele perguntar por que gasta tantos tokens |
| `token_savings_report` | Quando o usuário pedir o relatório de economia |
