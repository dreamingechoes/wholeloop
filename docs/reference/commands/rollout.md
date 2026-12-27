<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Commands](../commands.md) › **wl rollout**

# wl rollout

Read flag exposure and prepare the next rollout step.

<!-- contents: npm run docs writes them -->
## Table of contents

- [wl rollout](#wl-rollout)
- [wl rollout start](#wl-rollout-start)
- [How it ends](#how-it-ends)
<!-- end of the contents -->

## wl rollout

Say who sees the change now, whether the next step is safe, and how to take it.

```text
wl rollout <slug> [--exposure <percent>
           | --decision widen|hold|rollback|adopt|restore --note "<why>"
           | --applied [--exposure <percent>] | --sent <audience> --note "<where and when>"
           | --decline-binding --note "<why>"] [--json]
```

| Option | What it does |
| --- | --- |
| `--exposure <percent>` | The percentage that sees it now, when you read it because no command can. |
| `--decision widen\|hold\|rollback\|adopt\|restore` | What you decide. adopt takes a percentage that somebody set outside, and restore undoes it. |
| `--note "<why>"` | Why, or where and when a message was sent. |
| `--applied` | You changed the flag as wl prepared it. wl reads it to be sure. |
| `--sent <audience>` | The message for that audience is sent. It needs --note. |
| `--decline-binding` | Do not read the flag with the command that wl proposes. It needs --note. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/rollout@1`.

```text
$ wl rollout clear-dates
Rollout: flag.new-dates at 0%, widen, hold or roll back (observed).
- entry: always · met (declared by the person)
```

## wl rollout start

Follow the rollout of a change that was built without wl.

```text
wl rollout start <slug> --change <pull request|commit> | --since <date> "<what it was for>" [--json]
```

| Option | What it does |
| --- | --- |
| `--change <pull request\|commit>` | The pull request, its address, or a commit of the default branch. |
| `--since <date>` | The day when a change without a commit was done, as in 2027-01-31. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/outcome-start@1`.

## How it ends

| Code | What it means |
| --- | --- |
| 0 | It was done. |
| 2 | It was not called as it should. The message has the form that fits. |
| 3 | It could not start: something has to come first, and the message says what. |
| 4 | A fault of `wl`. |

<!-- navigation: npm run docs writes it -->

---

[← wl release](release.md) · [All the pages](../../pages.md) · [wl learn →](learn.md)
