import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { ROOT, runScript, tempHome, testEnv, write } from './helpers.mjs';

const ACCENT = /[ãçõáéíóúâêô]/;
const en = { COMPRESS_TOKEN_LANG: 'en' };
const hook = (home, payload) => JSON.parse(runScript('build/hook-filter.js', testEnv(home, en), JSON.stringify(payload)).out);

test('ferramentas do servidor aparecem em inglês', async (t) => {
  const client = new Client({ name: 'teste', version: '1.0.0' });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [path.join(ROOT, 'build', 'index.js')], env: testEnv(tempHome(t), en) }));
  t.after(() => client.close());
  assert.doesNotMatch(JSON.stringify(await client.listTools()), ACCENT);
  for (const name of ['token_savings_report', 'cache_report']) {
    assert.doesNotMatch((await client.callTool({ name, arguments: {} })).content[0].text, ACCENT);
  }
});

test('compressão e avisos em inglês', (t) => {
  const home = tempHome(t);
  const at = (i) => new Date(Date.UTC(2026, 11, 12) + i * 1000).toISOString();
  const log = Array.from({ length: 2000 }, (_, i) => `${at(i)} INFO request ${i}`).join('\n') + '\nsame line here\n'.repeat(300);
  const { stdout } = hook(home, { hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: { command: 'x' }, tool_response: { stdout: log, stderr: '' } }).hookSpecificOutput.updatedToolOutput;
  assert.match(stdout, /Full original: /);
  assert.match(stdout, /lines omitted/);
  assert.match(stdout, /repeated x\d+/);
  assert.doesNotMatch(stdout, ACCENT);

  assert.match(hook(home, { hook_event_name: 'SessionStart' }).systemMessage, /200,?000 tokens|200k tokens/);
  const transcript = path.join(home, 't.jsonl');
  write(transcript, JSON.stringify({ type: 'assistant', message: { id: 'a', model: 'm', usage: { input_tokens: 230_000 } } }));
  assert.doesNotMatch(hook(home, { hook_event_name: 'Stop', session_id: 's', transcript_path: transcript }).systemMessage, ACCENT);
});
