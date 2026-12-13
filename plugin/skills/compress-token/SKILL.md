---
name: compress-token
description: Rules for saving tokens with the compress-token MCP server. Use when reading large files (smart_read) or working with CSVs, JSON, logs, images and questions that repeat.
---

# Compress-token

## Reading files

- For files over 100 lines, start with `smart_read` in `outline` mode and read only the section you need with `slice`, which returns the exact text with line numbers.
- Before editing, read the section with the native tool: `full` mode drops comments and is not a basis for edits.

## Terminal output

- In Claude Code, long Bash and PowerShell output already arrives compressed. Do not pass it through `compress_context`.
- If a detail is missing, the `[compress-token: ...]` note has the path of the original. Search it for just what you need.

## CSV, JSON, logs and stack traces in files

Pass `filePath` to `compress_csv`, `compress_json`, `compress_context` or `compress_stacktrace` instead of opening the
file: only the summary enters the conversation. With `text`, the content has already been paid for, and sending it again
costs more. Use that only when the smaller result will be reused, such as in a file or by another agent.

## Questions that repeat

If the question may have been answered before (FAQ, routines with no side effects), call `cache_get` before searching.
If there is no hit, answer and save it with `cache_set`, with `tags` that help the next search. Do not use the cache for
data that changes, such as prices and service status, without checking the source.

## Other tools

| Tool | When to use |
|---|---|
| `compress_image` | Shrink an image before reading it |
| `/compress-token:xray` | Suggest it to Claude Code users who ask why they spend so many tokens |
| `token_savings_report` | When the user asks for the savings report |
