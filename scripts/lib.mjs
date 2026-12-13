/** Funções comuns aos scripts de instalação. */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

export const HOME = os.homedir();
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const SERVER_PATH = path.join(ROOT, 'build', 'index.js');
export const HOOK_PATH = path.join(ROOT, 'build', 'hook-filter.js');

const CONFIG_DIR = process.env.CLAUDE_CONFIG_DIR;
export const CLAUDE_SETTINGS = path.join(CONFIG_DIR || path.join(HOME, '.claude'), 'settings.json');
/** Arquivo onde o Claude Code guarda os MCPs do usuário. Só lemos; quem grava é a CLI dele. */
export const CLAUDE_STATE = path.join(CONFIG_DIR || HOME, '.claude.json');

/** Lê um JSON. Arquivo ausente ou vazio vira {}; conteúdo ilegível (ex.: com comentários) lança erro. */
export function readJson(file) {
  if (!fs.existsSync(file)) return {};
  const raw = fs.readFileSync(file, 'utf8').replace(/^﻿/, '');
  if (!raw.trim()) return {};
  const obj = JSON.parse(raw);
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) throw new Error('o conteúdo não é um objeto JSON');
  return obj;
}

/**
 * Altera um JSON sem arriscar o que já existe: se não der para ler, lança erro e não grava nada;
 * se gravar, guarda antes uma cópia em `<arquivo>.compress-token.bak`. Devolve false quando nada mudou.
 */
export function updateJson(file, updater) {
  const obj = readJson(file);
  const before = JSON.stringify(obj);
  updater(obj);
  if (JSON.stringify(obj) === before) return false;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (fs.existsSync(file)) fs.copyFileSync(file, file + '.compress-token.bak');
  fs.writeFileSync(file, JSON.stringify(obj, null, 2) + '\n', 'utf8');
  return true;
}

export function isOwnHook(hook) {
  if (typeof hook?.command !== 'string') return false;
  return hook.command.includes(HOOK_PATH) || /compress-token[\\/]build[\\/]hook-filter\.js/i.test(hook.command);
}

/** Tira os hooks do compress-token e preserva todos os outros. Devolve os eventos alterados. */
export function removeOwnHooks(settings) {
  const removed = [];
  for (const [event, entries] of Object.entries(settings.hooks ?? {})) {
    if (!Array.isArray(entries)) continue;
    const kept = entries.flatMap((entry) => {
      if (!Array.isArray(entry?.hooks) || !entry.hooks.some(isOwnHook)) return [entry];
      const hooks = entry.hooks.filter((h) => !isOwnHook(h));
      return hooks.length ? [{ ...entry, hooks }] : [];
    });
    if (JSON.stringify(kept) === JSON.stringify(entries)) continue;
    removed.push(event);
    if (kept.length) settings.hooks[event] = kept;
    else delete settings.hooks[event];
  }
  if (settings.hooks && !Object.keys(settings.hooks).length) delete settings.hooks;
  return removed;
}

export function pluginEnabled(settings) {
  return Object.entries(settings.enabledPlugins ?? {}).some(([id, on]) => on && id.startsWith('compress-token@'));
}
