#!/usr/bin/env node
/**
 * Instala os hooks do compress-token no settings.json do Claude Code:
 *   - PostToolUse (Bash|PowerShell|Grep|Read): comprime saídas de terminal e buscas
 *   - SessionStart: na primeira conversa, liga o resumo automático em 200 mil tokens
 *   - Stop: avisa quando a conversa fica longa
 *
 * Pode rodar de novo à vontade: troca entradas antigas do compress-token e não toca nas alheias.
 * Se o plugin estiver ativo não faz nada, porque ele já traz os hooks.
 * Pra desfazer: `npm run uninstall-hooks`.
 */
import fs from 'node:fs';
import { CLAUDE_SETTINGS, HOOK_PATH, pluginEnabled, readJson, removeOwnHooks, updateJson } from './lib.mjs';

function main() {
  if (!fs.existsSync(HOOK_PATH)) {
    console.log('[compress-token] projeto ainda não compilado; rode `npm run setup`.');
    return;
  }
  if (pluginEnabled(readJson(CLAUDE_SETTINGS))) {
    console.log('[compress-token] o plugin já está ativo no Claude Code; hooks não duplicados.');
    return;
  }
  const hooks = [{ type: 'command', command: `node "${HOOK_PATH}"` }];
  const changed = updateJson(CLAUDE_SETTINGS, (settings) => {
    removeOwnHooks(settings);
    settings.hooks ??= {};
    (settings.hooks.PostToolUse ??= []).push({ matcher: 'Bash|PowerShell|Grep|Read', hooks });
    (settings.hooks.SessionStart ??= []).push({ matcher: 'startup', hooks });
    (settings.hooks.Stop ??= []).push({ hooks });
    (settings.hooks.UserPromptSubmit ??= []).push({ hooks });
  });
  console.log(`[compress-token] hooks ${changed ? 'instalados' : 'já instalados'} em ${CLAUDE_SETTINGS}`);
}

try {
  main();
} catch (err) {
  console.error(`[compress-token] hooks não instalados; ${CLAUDE_SETTINGS} não alterado: ${err.message}`);
}
