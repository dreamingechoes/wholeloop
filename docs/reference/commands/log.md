<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Commands](../commands.md) › **wl log**

# wl log

Tell what happened since you last looked, or the story of one item.

Tell what happened since you last looked, or everything about one piece of work.

```text
wl log [<slug>] [--since <date>] [--json]
```

| Option | What it does |
| --- | --- |
| `<slug>` | Only this piece of work, from its start. |
| `--since <date>` | From this day, as in 2027-01-31. Without it, from your last look. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/log@1`.

```text
$ wl log clear-dates
clear-dates

2026-12-07
  10:03  Plan started: Show dates as day, month and year
  10:03  Guide of the plan: standard
  10:17  Spec approved by the person
  10:31  Build started on feat/clear-dates
  10:31  Guide of the build: standard
  10:45  Check 1 passed
  10:52  Checked by the person, met: An invoice is easy to read — checked by the person
           I read three
  11:06  Committed 9f2c41b
  11:27  Pull request opened: https://github.com/example/dates/pull/1 · Seen on the code host
  11:34  Pull request: no checks
  11:41  Merged as 9f2c41b
  11:48  flag.new-dates read at 0%
```

## How it ends

| Code | What it means |
| --- | --- |
| 0 | It was done. |
| 2 | It was not called as it should. The message has the form that fits. |
| 3 | It could not start: something has to come first, and the message says what. |
| 4 | A fault of `wl`. |

<!-- navigation: npm run docs writes it -->

---

[← wl view](view.md) · [All the pages](../../pages.md) · [wl open →](open.md)
