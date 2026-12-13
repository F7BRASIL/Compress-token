#!/usr/bin/env node
/**
 * Só configura a máquina em `npm install -g compress-token`. Em `npx`, como dependência ou dentro do
 * repositório clonado não mexe em nada; nesses casos, a configuração é por `npm run setup`.
 */
if (process.env.npm_config_global === 'true') await import('./setup.mjs');
