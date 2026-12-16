# compress-token

See where your AI coding tokens go, then cut the waste automatically. A Claude Code plugin by F7 Brasil.

```
/plugin install compress-token --marketplace F7BRASIL/Compress-token
```

- **Conversation summary:** the first time, it turns on Claude Code's automatic summary at 200,000 tokens and tells you. If you already chose a size, nothing changes. To undo: `/autocompact auto`.
- **Terminal and searches:** repeated lines are merged, long logs lose the middle but keep errors and warnings, and search results are grouped by file. Code, tables and lists never lose a line.
- **Cold conversations:** if you come back to a big conversation after its cache expired, it holds your message once, before any token is spent. Send it again to continue, or open a new conversation and type `resume` to carry over a summary built locally. Off: `COMPRESS_TOKEN_COLD=off`.
- **X-ray:** `/compress-token:xray` shows where your tokens go. It only reads local history.
- **On demand:** tools such as `smart_read`, `compress_csv` and `compress_json`.

The original of a shortened output stays in `~/.compress-token/outputs`, only on your machine, for one day. It may contain whatever your commands print, including secrets.

`COMPRESS_TOKEN_AUTO=off` turns off all automatic behavior. Requires Node.js 18 or newer.
