#!/usr/bin/env node
/** CLI: mostra para onde vão os tokens do Claude Code neste computador. */
import { homedir } from 'os';
import { join } from 'path';
import { parseArgs } from 'util';
import { buildUsageReport, formatUsageReport } from './usageReport.js';

const HELP = `Uso: compress-token-diagnostico [--dias N] [--json]

  --dias N  período analisado, em dias (padrão: 30)
  --json    resultado em JSON

Lê o histórico do Claude Code neste computador e mostra só totais. Nada é enviado.`;

async function main(): Promise<void> {
  let options;
  try {
    options = parseArgs({ options: { dias: { type: 'string', default: '30' }, json: { type: 'boolean' }, help: { type: 'boolean', short: 'h' } } }).values;
    if (!/^[1-9]\d*$/.test(options.dias ?? '')) throw new Error('--dias precisa de um número inteiro maior que zero');
  } catch (err) {
    console.error(`${(err as Error).message}\n\n${HELP}`);
    process.exitCode = 1;
    return;
  }
  if (options.help) return console.log(HELP);

  const dir = join(process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude'), 'projects');
  const report = await buildUsageReport(dir, Number(options.dias));
  if (options.json) return console.log(JSON.stringify(report, null, 2));
  console.log(report.chamadas ? formatUsageReport(report) : `Nenhuma conversa do Claude Code nos últimos ${options.dias} dias em ${dir}`);
}

void main();
