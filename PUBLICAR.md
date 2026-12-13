# Como publicar uma nova versão

Para quem mantém o projeto. Siga a ordem: o MCP Registry só aceita uma versão que já esteja no npm.

## Antes de começar

- Conta do npm com permissão no pacote e verificação em duas etapas ativada. Sem ela, o npm recusa a publicação.
- [GitHub CLI](https://cli.github.com) (`gh`) conectado à conta F7BRASIL.
- `mcp-publisher`, baixado das [releases oficiais](https://github.com/modelcontextprotocol/registry/releases). Confira o arquivo com o `checksums.txt` da mesma release.

Rode todos os comandos na pasta do projeto. Nos exemplos, troque `1.6.0` pela nova versão.

## 1. Preparar a versão

```bash
npm version 1.6.0 --no-git-tag-version
```

Atualize também os **dois** campos `version` do `server.json`. Depois:

```bash
npm run build:plugin
npm test
```

`build:plugin` atualiza a pasta `plugin/`, que precisa ir no commit. Os testes falham se ela estiver desatualizada ou se as versões não forem iguais.

## 2. Enviar ao GitHub

```bash
git add -A
git commit -m "v1.6.0: resumo da mudança"
git push origin master
git tag v1.6.0
git push origin v1.6.0
gh release create v1.6.0 --title "v1.6.0 — resumo" --notes "O que mudou"
```

A partir do push na `master`, o plugin do Claude Code já é instalado na versão nova.

## 3. Publicar no npm

```bash
npm login
npm publish
```

Aprove no navegador quando o npm pedir. A versão pode levar alguns minutos para aparecer, mesmo depois de o comando terminar sem erro; não publique de novo. Confira com:

```bash
npm view compress-token version
```

## 4. Publicar no MCP Registry

```bash
mcp-publisher validate
mcp-publisher login github
mcp-publisher publish
mcp-publisher logout
```

O login mostra um código para digitar em <https://github.com/login/device>. Ele vence em cerca de 15 minutos. Use a conta F7BRASIL.

## 5. Conferir

- Instale em uma máquina ou pasta de usuário de teste: `npm install -g compress-token`.
- No Claude Code: `/plugin install compress-token --marketplace F7BRASIL/Compress-token`.
- Veja se a versão nova aparece no [npm](https://www.npmjs.com/package/compress-token) e no [MCP Registry](https://registry.modelcontextprotocol.io/v0/servers?search=compress-token).

## Problemas comuns

| Sintoma | O que fazer |
|---|---|
| `npm publish` dá erro 403 citando duas etapas, sem pedir aprovação | Ative as duas etapas na conta e rode `npm login`. Um token salvo no `.npmrc` sem permissão para publicar causa o mesmo erro. |
| `mcp-publisher publish` dá erro 401 | O login venceu. Rode `mcp-publisher login github` de novo. |
| O teste "arquivos gerados do plugin" falha | Rode `npm run build:plugin` e inclua `plugin/` no commit. |

## Se uma versão sair com defeito grave

Publique a correção e avise quem instalar a versão antiga:

```bash
npm deprecate compress-token@1.6.0 "Explique o problema e indique a versão corrigida."
```

## Cuidados

- Nunca coloque token, senha ou código de recuperação no repositório.
- Não rode `npm logout` na pasta do usuário: ali o `.npmrc` pessoal tem prioridade, mesmo com `--userconfig`, e o login errado pode ser encerrado.
