<div align="center">

# Compress-token

**See where your AI coding tokens go. Then stop the waste automatically.**

[![Release](https://img.shields.io/github/v/release/F7BRASIL/Compress-token?color=22c55e&label=release)](https://github.com/F7BRASIL/Compress-token/releases/latest)
[![npm](https://img.shields.io/npm/v/compress-token?color=cb3837)](https://www.npmjs.com/package/compress-token)
[![Tests](https://github.com/F7BRASIL/Compress-token/actions/workflows/test.yml/badge.svg)](https://github.com/F7BRASIL/Compress-token/actions/workflows/test.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)

English · [Português](./README.pt-BR.md)

<img src="https://raw.githubusercontent.com/F7BRASIL/Compress-token/master/docs/xray.png" alt="97.6% of my AI tokens were the same conversation, read again" width="720">

</div>

## Get your own number

```bash
npx compress-token
```

It reads the local history of Claude Code, Codex and Cline on your computer and prints where the tokens went, plus an image to share. Only totals are shown, and nothing is sent anywhere. The image above is a real result from one developer's 30 days.

## Fix it automatically

In Claude Code, run this once:

```
/plugin install compress-token --marketplace F7BRASIL/Compress-token
```

From then on it works by itself:

| When | What happens |
|---|---|
| First conversation | Turns on Claude Code's automatic summary at 200,000 tokens and tells you. [Details](#the-automatic-summary) |
| Conversation that starts heavy | If it already began with a lot of context and you have plugins unused for 30 days, a notice shows the number and points to `/plugin` |
| Long terminal output | Repeated lines are merged. Logs over 300 lines lose the middle but keep errors, warnings and stack traces |
| Searches | The path repeated on every line becomes one header per file. No match is lost |
| Long conversation | If it still grows past 200,000 tokens, you get a notice. It does not enter the agent's context |

After a few days, `npx compress-token` compares your average tokens per call before and after.

On Claude Code older than 2.1.275, use `/plugin marketplace add F7BRASIL/Compress-token` and then `/plugin install compress-token@f7brasil`. To remove it: `/plugin uninstall compress-token`.

## What we measured

**Long conversation, automatic summary on vs. off.** One pair of 20-message conversations on a public project (commander.js), Claude Sonnet 5.5. Both sides did the work: 17 of 18 notes right, 18 of 18 following the rule set at the start, and both still remembered what was agreed at the beginning after the summary.

| | Default Claude Code | With compress-token |
|---|---|---|
| Cost | US$ 2.82 | US$ 2.43 (**−14%**) |
| Input tokens | 9.66 M | 5.07 M (**−48%**) |
| Calls | 57 | 57 |
| Summaries | 1 | 2 |
| Correct notes | 17/18 | 17/18 |

Cost drops less than input because cache reads are cheap. **This is one pair, not an average** — a second pair was interrupted when the account's 5-hour quota ran out, and was discarded rather than counted. Repeat it yourself: `node bench/longa.mjs --turnos 18` (about US$ 5).

**Short tasks: no difference.** Three real tasks, five runs each way, all 30 correct. Cost with the plugin was 0.6% higher, within normal variation (95% interval: −3.9% to +5.4%).

**Fixed weight is the biggest hidden waste.** Measured on this project over 30 days: the typical conversation already started with **40k tokens** before anyone typed, and **71% of conversations never used any connector**. Of 10 enabled plugins, **9 had not been used in 30 days** — and one of them alone carries 3.6 MB of text. That is why the weight notice exists: it shows the number and points to `/plugin`.

You can repeat both tests: the [benchmark](./bench/README.md) (in Portuguese) uses a public project and checks every answer with code.

## Where it works

| Tool | X-ray | Automatic savings | MCP tools |
|---|---|---|---|
| Claude Code (terminal, desktop, VS Code, JetBrains) | Yes | Yes | Yes |
| Codex | Yes | Not yet | Yes |
| Cline (VS Code extension) | Yes | Not yet | Yes |
| Cursor, VS Code, Windsurf | Not yet | Not yet | Yes |

The X-ray reads the local history of Claude Code, Codex and Cline. It never sends anything, and the report only has totals and tool names.

Runs on Windows, macOS and Linux with Node.js 18 or newer. Messages follow your system language, in English or Portuguese; set `COMPRESS_TOKEN_LANG=en` or `pt` to choose.

To add the MCP tools to the editors found on your computer:

```bash
npm install -g compress-token
```

It backs up a file before changing it and leaves files it cannot parse untouched. If your npm blocks install scripts, run `compress-token-setup`. It also wires up Codex, in `~/.codex/config.toml`; if you prefer the manual route: `codex mcp add compress-token -- npx -y compress-token`.

## The automatic summary

By default, on 1M-token models, Claude Code only summarizes a conversation near 370,000 tokens. Compress-token writes `"autoCompactWindow": 200000` to your `settings.json`, so it happens between 160,000 and 200,000.

- It does this once, keeps a copy in `settings.json.compress-token.bak`, and tells you.
- If you already chose a size or turned summaries off, nothing changes.
- A summary can lose detail. To go back, type `/autocompact auto` or delete the line. It is not turned on again.
- Uninstalling does not remove the line.

## Privacy and control

- Everything runs on your computer. There is no account, server or telemetry.
- When a long output is shortened, the original stays in `~/.compress-token/outputs` for one day and the agent is told where it is. It may contain whatever your commands print, including secrets.
- Code, tables, CSV and id lists never lose a line. Failed commands are left alone.
- `COMPRESS_TOKEN_AUTO=off` turns off all automatic behavior. Set it before the first conversation to also skip the automatic summary.

## MCP tools

| Tool | What it does |
|---|---|
| `smart_read` | Reads a file's structure (`outline`) or an exact numbered section (`slice`). On 215 code files over 250 lines, the outline was 91% smaller than the file |
| `compress_csv`, `compress_json`, `compress_stacktrace`, `compress_context` | Summarize a file from disk, so only the summary enters the conversation |
| `compress_image` | Shrinks an image before it is read |
| `cache_get`, `cache_set`, `cache_report`, `cache_clear` | Reuse answers to similar questions |
| `token_savings_report` | Totals saved so far |

The whole list takes about 830 tokens in clients that load all of it.

## Contributing

```bash
npm install
npm test               # builds and runs the tests
npm run build:plugin   # updates plugin/ after changing src/ or SKILL.md; commit the result
```

Found a wrong number or a case where it costs more? Please [open an issue](https://github.com/F7BRASIL/Compress-token/issues) with the output of `npx compress-token --json`, which only has totals and tool names.

MIT license. Made by [F7 Brasil](https://github.com/F7BRASIL).
