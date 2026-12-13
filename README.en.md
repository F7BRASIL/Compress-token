# Compress-token

**Fewer tokens spent on terminal output, searches and files in AI agents, with measured numbers.**
Built by [F7 Brasil](https://github.com/f7brasil) — works natively with Claude Code, Cursor, VS Code, Cline and Windsurf.

---

## Install

### Claude Code (recommended)

```
/plugin install compress-token --marketplace F7BRASIL/Compress-token
```

The plugin includes the MCP server, automatic terminal and search compression, the diagnostic command and the skill. No `npm install` needed. On Claude Code older than 2.1.275, run `/plugin marketplace add F7BRASIL/Compress-token` and then `/plugin install compress-token@f7brasil`.

### Cursor, VS Code, Cline and Windsurf

```bash
npm install -g compress-token
```

The installer registers the server in the editors it finds. Files it cannot parse are left untouched, and it backs up a file before changing it. If your npm blocks install scripts, run `compress-token-setup`.

### From a clone

```bash
npm install
npm run setup
```

Restart the editor afterwards.

---

## Diagnostic: where your tokens go

```
/compress-token:diagnostico              # in Claude Code, with the plugin
compress-token-diagnostico --dias 30     # in a terminal, with the npm package
```

Reads the Claude Code history on your computer and shows the input and output reported by the API, what each tool returns, how much automatic compression removes, and what to change to spend less. The report (in Portuguese) only has totals, and nothing is sent anywhere. `--json` returns the same numbers as JSON.

---

## Automatic compression in Claude Code

Bash and PowerShell output over 4,000 characters reaches the agent compressed when that saves at least 20%. Repeated lines are merged, and logs over 300 lines lose their middle but keep errors, warnings and stack traces. In `Grep` results and terminal searches, the path repeated on every line becomes one `▸ file` header, with no match lost. Code, tables, CSV and id lists never lose a line.

The original output stays on your machine in `~/.compress-token/outputs` and is deleted after one day, on the next compression. It may contain whatever your commands print, including secrets. Set `COMPRESS_TOKEN_AUTO=off` to disable it.

---

## What it is

Compress-token is an MCP (Model Context Protocol) server with tools that let AI agents read less: a file's structure instead of the whole file, CSV and JSON summaries, smaller images.

| Tool | Description |
|---|---|
| `smart_read` | Reads files with SHA-256 cache (no re-reads), outline mode (structure only) and slice mode (line range) |
| `compress_context` | Compresses logs, code and text — removes repetition, full-line comments and extra whitespace |
| `session_budget` | Estimates context usage and warns when automatic compaction is imminent; with `autoCompress=true` compresses proactively to avoid the ~1 min wait |
| `compress_image` | Resizes and compresses images (JPG, PNG, WebP, GIF, TIFF, AVIF) — reduces vision tokens |
| `compress_stacktrace` | Removes node_modules and third-party library frames from stack traces, keeping only user code |
| `compress_csv` | Summarizes a CSV into shape, column types, statistics and a sample |
| `compress_json` | Removes nulls, truncates long strings and limits large arrays in JSON responses |
| `token_savings_report` | Report of tokens saved in the current session and in the persistent history |

---

## Measured savings

**Automatic, with no change in how you work:** 1.6% of everything tools returned over 30 days of heavy use on one computer (76 conversations, 10,600 calls). Most of it comes from searches, which get 35% smaller when paths repeat. Repetitive logs shrink far more, but they are rare in daily work.

**With the tools, on 215 code files over 250 lines from a production system:**

| Reading with `smart_read` | Savings over the whole file |
|---|---|
| `outline` (structure only) | 91% |
| `full` (without full-line comments) | 8% |
| Re-reading an unchanged file | almost 100% |

`outline` helps when the structure or one section is enough. If the whole file is read afterwards, nothing is saved. For images the gain depends on the file. The CSV, JSON, stack trace and text tools receive content that is already in the conversation: they only pay off when the smaller result is reused, such as in a file or by another agent.

**Conversation length matters most.** In that same usage, 97.7% of tokens were the conversation being re-read from cache on every call. Starting a new conversation for each subject and turning off plugins you do not use saves more than any compression. The [diagnostic](#diagnostic-where-your-tokens-go) shows your own numbers.

Tool counts are estimates at 4 characters per token; input and output counts come from the API.

---

## Compatibility

Works on **Windows**, **macOS** and **Linux** with no changes.

Requirement: **Node.js >= 18** installed (`node --version`). `npx` comes bundled with Node.

Accumulated statistics are saved to `~/.compress-token-stats.json` (user home directory on any OS).

## Persisted data

Accumulated statistics are stored at `~/.compress-token-stats.json` (user home on any OS). That file only has token counters. Original terminal output is stored separately, as described above.

---

## License

MIT — F7 Brasil
