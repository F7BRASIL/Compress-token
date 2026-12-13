/** Guarda a saída original de terminal para consulta, só na máquina do usuário e por um dia. */
import { mkdirSync, readdirSync, statSync, unlinkSync, writeFileSync } from 'fs';
import { randomBytes } from 'crypto';
import { homedir } from 'os';
import { join } from 'path';

const DIR = join(homedir(), '.compress-token', 'outputs');
const MAX_AGE_MS = 24 * 60 * 60 * 1000;
const OWN_FILE = /^saida-\d+-[0-9a-f]+\.txt$/;

function removeExpired(now: number): void {
  for (const name of readdirSync(DIR)) {
    if (!OWN_FILE.test(name)) continue;
    const file = join(DIR, name);
    try {
      if (now - statSync(file).mtimeMs > MAX_AGE_MS) unlinkSync(file);
    } catch {
      /* outro processo pode ter apagado antes */
    }
  }
}

/** Grava o original e devolve o caminho. Lança erro se não conseguir gravar. */
export function saveOriginal(text: string): string {
  const now = Date.now();
  mkdirSync(DIR, { recursive: true, mode: 0o700 });
  removeExpired(now);
  const file = join(DIR, `saida-${now}-${randomBytes(4).toString('hex')}.txt`);
  writeFileSync(file, text, { encoding: 'utf8', mode: 0o600 });
  return file.replaceAll('\\', '/');
}
