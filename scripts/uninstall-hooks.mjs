#!/usr/bin/env node
/** Remove os hooks do compress-token do settings.json do Claude Code e mantém os outros. */
import { CLAUDE_SETTINGS, removeOwnHooks, updateJson } from './lib.mjs';

try {
  let removed = [];
  updateJson(CLAUDE_SETTINGS, (settings) => {
    removed = removeOwnHooks(settings);
  });
  console.log(removed.length ? `[compress-token] hooks removidos: ${removed.join(', ')}` : '[compress-token] nenhum hook para remover.');
} catch (err) {
  console.error(`[compress-token] ${CLAUDE_SETTINGS} não alterado: ${err.message}`);
  process.exitCode = 1;
}
