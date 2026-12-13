#!/usr/bin/env node
/**
 * Gera a parte derivada de plugin/: servidor, hook e diagnóstico em arquivo único, sem node_modules, mais a skill e a versão.
 * O resultado vai para o git, porque o Claude Code instala o plugin copiando a pasta, sem rodar npm.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const at = (...p) => path.join(ROOT, ...p);

await build({
  absWorkingDir: ROOT,
  entryPoints: { server: 'src/index.ts', hook: 'src/hook-filter.ts', diagnostico: 'src/diagnostico.ts' },
  outdir: 'plugin/dist',
  outExtension: { '.js': '.cjs' },
  bundle: true,
  platform: 'node',
  target: 'node18',
  format: 'cjs',
  external: ['sharp'], // binário nativo: só compress_image usa, e ele explica como instalar
  legalComments: 'inline',
  minifySyntax: true,
  minifyWhitespace: true,
  logLevel: 'warning',
});

for (const dir of ['plugin/skills/compress-token', '.claude/skills/compress-token']) {
  fs.mkdirSync(at(dir), { recursive: true });
  fs.copyFileSync(at('SKILL.md'), at(dir, 'SKILL.md'));
}

const { version } = JSON.parse(fs.readFileSync(at('package.json'), 'utf8'));
const manifest = at('plugin/.claude-plugin/plugin.json');
const text = fs.readFileSync(manifest, 'utf8');
fs.writeFileSync(manifest, text.replace(/"version": "[^"]*"/, `"version": "${version}"`));
