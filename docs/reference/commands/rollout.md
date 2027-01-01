<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Commands](../commands.md) › **wl rollout**

# wl rollout

> **In short.** Reads how many people have a change behind a feature flag, and records each step that you decide until
> everybody has it.

<!-- generated: usage -->

```text
wl rollout
wl rollout start
```

**Class:** [provisional](../stability.md)

<!-- end: usage -->

<!-- contents: npm run docs writes them -->
## Table of contents

- [When you use it](#when-you-use-it)
- [In your client](#in-your-client)
- [In a terminal](#in-a-terminal)
- [Options](#options)
- [How it ends](#how-it-ends)
<!-- end of the contents -->

## When you use it

| You want | Run |
| --- | --- |
| To give a change to more people, one step at a time | `/wl-rollout`, in your client |
| To know who has it now, and whether the next step is allowed | `wl rollout <name>` |
| The same for a change that `wl` did not build | `wl rollout start` |

## In your client

| Claude Code | Codex | OpenCode |
| --- | --- | --- |
| `/wl-rollout clear-dates` | `$wl-rollout clear-dates` | `@wl-rollout clear-dates` |

## In a terminal

**See where it is:**

```text
$ wl rollout clear-dates
Rollout: flag.new-dates at 0%, widen, hold or roll back (observed).
- entry: always · met (declared by the person)
```

**Decide a step.** It records your reason and says what to change in the flag:

```text
$ wl rollout clear-dates --decision widen --note "Nobody wrote to support"
Rollout: flag.new-dates at 0%, read back 25% after applying the prepared change (observed).
- entry: always · met (declared by the person)
Decision: widen · Nobody wrote to support
Prepared change: In the flag dashboard, set new-dates to 25%.
Next: run wl rollout clear-dates --applied after the person applies the change.
```

**Say that you changed it.** `wl` reads the flag to be sure:

```text
$ wl rollout clear-dates --applied
Rollout: flag.new-dates at 25% (step 1), widen, hold or roll back (observed).
Decision: widen · Nobody wrote to support
```

## Options

<!-- generated: options -->

### wl rollout

Say who sees the change now, whether the next step is safe, and how to take it.

```text
wl rollout <slug> [--exposure <percent>
           | --decision widen|hold|rollback|adopt|restore --note "<why>"
           | --applied [--exposure <percent>] | --sent <audience> --note "<where and when>"
           | --decline-binding --note "<why>"] [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--exposure <percent>` | The percentage that sees it now, when you read it because no command can. | No program can read your flag |
| `--decision widen\|hold\|rollback\|adopt\|restore` | What you decide. adopt takes a percentage that somebody set outside, and restore undoes it. | You decided what comes next |
| `--note "<why>"` | Why, or where and when a message was sent. | Always with a decision or with `--sent` |
| `--applied` | You changed the flag as wl prepared it. wl reads it to be sure. | You changed the flag |
| `--sent <audience>` | The message for that audience is sent. It needs --note. | You sent the message for those people |
| `--decline-binding` | Do not read the flag with the command that wl proposes. It needs --note. | You prefer to read the flag yourself |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/rollout@1`.

### wl rollout start

Follow the rollout of a change that was built without wl.

```text
wl rollout start <slug> --change <pull request|commit> | --since <date> "<what it was for>" [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--change <pull request\|commit>` | The pull request, its address, or a commit of the default branch. | The change has one |
| `--since <date>` | The day when a change without a commit was done, as in 2027-01-31. | It has none, such as a change in another tool |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/outcome-start@1`.

<!-- end: options -->

## How it ends

<!-- generated: codes -->

| Code | What it means | What to do |
| --- | --- | --- |
| 0 | It was done. | Go on |
| 2 | It was not called as it should. The message has the form that fits. | Look at the form that the message shows |
| 3 | It could not start: something has to come first, and the message says what. | Do what the message says first, then run it again |
| 4 | A fault of `wl`. | [Tell us](../../../CONTRIBUTING.md), with what `wl doctor` prints |

<!-- end: codes -->

**Related:** [Release a change](../../steps/release.md) ·
[Connect metrics and flags](../../extending/metrics-and-flags.md)

<!-- navigation: npm run docs writes it -->

---

[← wl release](release.md) · [All the pages](../../pages.md) · [wl learn →](learn.md)
