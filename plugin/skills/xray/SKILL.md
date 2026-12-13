---
name: xray
description: Shows where this computer's AI tokens go.
disable-model-invocation: true
argument-hint: "[--days N]"
---

Run the command below. It only reads local history and prints totals:

```
node "${CLAUDE_PLUGIN_ROOT}/dist/server.cjs" --days 30 $ARGUMENTS
```

Show the report as printed, in a code block. Then, in the user's language and in at most three sentences, say what weighs the most and the first thing to change.
Use only the numbers in the report. They measure token volume, not price.
