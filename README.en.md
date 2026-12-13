# Compress-token

**MCP server for real token savings in AI agents.**
Built by [F7 Brasil](https://github.com/f7brasil) — works natively with Claude Code, Cursor, VS Code, Cline and Windsurf.

---

## Install

### Claude Code (recommended)

```
/plugin install compress-token --marketplace F7BRASIL/Compress-token
```

The plugin includes the MCP server, automatic terminal compression and the skill. No `npm install` needed. On Claude Code older than 2.1.275, run `/plugin marketplace add F7BRASIL/Compress-token` and then `/plugin install compress-token@f7brasil`.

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

## Automatic compression in Claude Code

Bash and PowerShell output over 4,000 characters reaches the agent compressed when that saves at least 20%. Repeated lines are merged, and logs over 300 lines lose their middle but keep errors, warnings and stack traces. Code, tables, CSV and id lists are left alone.

The original output stays on your machine in `~/.compress-token/outputs` and is deleted after one day, on the next compression. It may contain whatever your commands print, including secrets. Set `COMPRESS_TOKEN_AUTO=off` to disable it.

---

## What it is

Compress-token is an MCP (Model Context Protocol) server that exposes tools for AI agents to drastically reduce token consumption when dealing with large files, long logs and lengthy conversation histories.

| Tool | Description |
|---|---|
| `smart_read` | Reads files with SHA-256 cache (no re-reads), outline mode (structure only) and slice mode (line range) |
| `compress_context` | Compresses logs, code and text — removes repetition, full-line comments and extra whitespace |
| `session_budget` | Estimates context usage and warns when automatic compaction is imminent; with `autoCompress=true` compresses proactively to avoid the ~1 min wait |
| `compress_image` | Resizes and compresses images (JPG, PNG, WebP, GIF, TIFF, AVIF) — reduces vision tokens |
| `compress_stacktrace` | Removes node_modules and third-party library frames from stack traces, keeping only user code |
| `compress_csv` | Summarizes a CSV into shape, column types, statistics and a sample — without sending the whole file |
| `compress_json` | Removes nulls, truncates long strings and limits large arrays in JSON responses |
| `token_savings_report` | Report of tokens saved in the current session and in the persistent history |

---

## Expected savings

| Content type | Typical savings |
|---|---|
| Logs with repetitions / ANSI codes | 60–80% |
| Code with comments | 20–40% |
| Long text / conversation history | little: only extra whitespace |
| Re-reading an unchanged file | 100% |
| Long session context (session_budget) | avoids ~1 min wait |
| Outline of file > 250 lines | up to 85% |
| Images (vision tokens) | 50–90% |
| Stack traces with node_modules | 60–80% |
| Large CSVs | 90–99% |
| JSONs with nulls and large arrays | 40–80% |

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
