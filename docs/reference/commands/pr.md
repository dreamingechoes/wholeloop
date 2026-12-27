<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Commands](../commands.md) › **wl pr**

# wl pr

Open or update a pull request, mark it ready, or read its feedback.

<!-- contents: npm run docs writes them -->
## Table of contents

- [wl pr](#wl-pr)
- [wl pr --status](#wl-pr---status)
- [wl pr start](#wl-pr-start)
- [How it ends](#how-it-ends)
<!-- end of the contents -->

## wl pr

Push the committed change and open its pull request, as a draft.

```text
wl pr <slug> [--ready [--by policy] | --update [--section "<name>" --note "<text>"]] [--no-wait]
      [--json]
```

| Option | What it does |
| --- | --- |
| `--ready` | Take it out of draft. Without it, the pull request waits for you. |
| `--by policy` | policy, when a policy that you gave marks it ready. Without it, it is you. |
| `--update` | Write the description again, with what is recorded now. |
| `--section "<name>"` | Replace one section of the description. It needs --note. |
| `--note "<text>"` | The new text of that section. |
| `--no-wait` | Do not wait for a preview to rehearse the success checks on it. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/pr@1`.

```text
$ wl pr clear-dates
Opened a draft pull request: https://github.com/example/dates/pull/1
questions-about-dates: no baseline (waiting · person)
  the inbox of support
Next: rehearse its Success checks with wl learn clear-dates --rehearse, then tell the person the
result in your reply: rehearsed and passed, rehearsed and failed, or not rehearsed and why.
```

## wl pr --status

Read its checks, its reviews and its comments from the code host.

```text
wl pr <slug> --status [--json]
```

| Option | What it does |
| --- | --- |
| `--status` | Only read them. It changes nothing. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/pr-status@1`.

```text
$ wl pr clear-dates --status
https://github.com/example/dates/pull/1 at 9f2c41b07d6e58a3c1b4f0927ae6d85b3c7f1e02: OPEN, CI none.
```

## wl pr start

Propose a branch that somebody wrote without wl, after running its checks.

```text
wl pr start <branch> [--issue <number>] [--as <slug>] [--json]
```

| Option | What it does |
| --- | --- |
| `--issue <number>` | The issue that the branch solves. |
| `--as <slug>` | The name of this work in wl. Without it, one from the branch. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/pr-start@1`.

## How it ends

| Code | What it means |
| --- | --- |
| 0 | It was done. |
| 1 | The checks of the branch did not pass, or it needs its description. |
| 2 | It was not called as it should. The message has the form that fits. |
| 3 | It could not start: something has to come first, and the message says what. |
| 4 | A fault of `wl`. |

<!-- navigation: npm run docs writes it -->

---

[← wl prepare](prepare.md) · [All the pages](../../pages.md) · [wl done →](done.md)
