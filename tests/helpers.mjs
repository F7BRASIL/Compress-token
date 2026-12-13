import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// Os testes conferem os textos em português, seja qual for o idioma da máquina. Importe este arquivo antes de ../build.
process.env.COMPRESS_TOKEN_LANG = 'pt';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const IS_WIN = process.platform === 'win32';

/** Pasta home descartável: nenhum teste toca na configuração real da máquina. */
export function tempHome(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'compress-token-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  return home;
}

export function testEnv(home, extra = {}) {
  const env = { ...process.env, HOME: home, USERPROFILE: home, COMPRESS_TOKEN_LANG: 'pt', ...extra };
  for (const k of ['CLAUDE_CONFIG_DIR', 'COMPRESS_TOKEN_AUTO', 'CLAUDE_PLUGIN_DATA', 'CODEX_HOME']) {
    if (!(k in extra)) delete env[k];
  }
  return env;
}

/** CLI `claude` falsa: grava os argumentos recebidos em claude-calls.txt. */
export function fakeClaude(home) {
  const bin = path.join(home, 'fakebin');
  const log = path.join(home, 'claude-calls.txt');
  fs.mkdirSync(bin, { recursive: true });
  const js = path.join(bin, 'fake.mjs');
  fs.writeFileSync(js, `import fs from 'node:fs';fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify(process.argv.slice(2)) + '\\n');`);
  if (IS_WIN) fs.writeFileSync(path.join(bin, 'claude.cmd'), `@"${process.execPath}" "${js}" %*\r\n`);
  else fs.writeFileSync(path.join(bin, 'claude'), `#!/bin/sh\nexec "${process.execPath}" "${js}" "$@"\n`, { mode: 0o755 });
  return {
    pathEnv: pathWith(bin),
    calls: () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : []),
  };
}

/** PATH mínimo, sem a CLI `claude` verdadeira. */
export function pathWith(...dirs) {
  const base = IS_WIN ? [path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32')] : ['/usr/bin', '/bin'];
  const value = [...dirs, ...base].join(path.delimiter);
  return IS_WIN ? { PATH: value, Path: value } : { PATH: value };
}

export function runScript(rel, env, input) {
  const r = spawnSync(process.execPath, [path.resolve(ROOT, rel)], { env, input: input ?? '', encoding: 'utf8', timeout: 60_000 });
  return { status: r.status, out: r.stdout, err: r.stderr };
}

export function write(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}
export const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
