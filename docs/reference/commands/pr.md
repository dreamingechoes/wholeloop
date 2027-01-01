<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Commands](../commands.md) › **wl pr**

# wl pr

> **In short.** Opens the draft pull request of a change with its evidence, reads how it is, and updates it. It never
> merges.

<!-- generated: usage -->

```text
wl pr
wl pr --status
wl pr start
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
| To propose a change that is committed | `wl pr <name>` |
| To know whether the host passed its checks, or somebody commented | `wl pr <name> --status` |
| To propose a branch that you wrote by hand | `wl pr start <branch>`, then `wl pr <name>` |

## In your client

The skill that builds offers it after the commit. Say *open the draft*. To follow it up, go back to the build:

| Claude Code | Codex | OpenCode |
| --- | --- | --- |
| `/wl-build clear-dates` | `$wl-build clear-dates` | `@wl-build clear-dates` |

## In a terminal

**Open it:**

```text
$ wl pr clear-dates
Opened a draft pull request: https://github.com/example/dates/pull/1
questions-about-dates: no baseline (waiting · person)
  the inbox of support
Next: rehearse its Success checks with wl learn clear-dates --rehearse, then tell the person the
result in your reply: rehearsed and passed, rehearsed and failed, or not rehearsed and why.
```

**See how it is:**

```text
$ wl pr clear-dates --status
https://github.com/example/dates/pull/1 at 9f2c41b07d6e58a3c1b4f0927ae6d85b3c7f1e02: OPEN, CI none.
```

**A branch that you wrote.** It runs your checks on that commit, and opens nothing until its description has a summary:

```text
$ wl pr start short-dates
Branch: short-dates, 1 commit over main, at 9f2c41b.
✓ test  node --test --test-reporter=spec  0.3s
Checks on that commit: PASS.
Not built with wl: no acceptance criteria or approval were recorded.
Description: ~/.wholeloop/projects/dates-5b0e7c91d2/work/short-dates/pr.md
Next: complete its summary, show it to the person, then run wl pr short-dates
Checks: test
```

## Options

<!-- generated: options -->

### wl pr

Push the committed change and open its pull request, as a draft.

```text
wl pr <slug> [--ready [--by policy] | --update [--section "<name>" --note "<text>"]] [--no-wait]
      [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--ready` | Take it out of draft. Without it, the pull request waits for you. | You read it, and want others to review it now |
| `--by policy` | policy, when a policy that you gave marks it ready. Without it, it is you. | Never by hand: it is how a run says that your policy marked it ready |
| `--update` | Write the description again, with what is recorded now. | The plan, the evidence or a confirmation changed since it was opened |
| `--section "<name>"` | Replace one section of the description. It needs --note. | One part of the description is wrong, and the rest is not |
| `--note "<text>"` | The new text of that section. | Always with `--section` |
| `--no-wait` | Do not wait for a preview to rehearse the success checks on it. | You have no preview, or you do not want to wait for it |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/pr@1`.

### wl pr --status

Read its checks, its reviews and its comments from the code host.

```text
wl pr <slug> --status [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--status` | Only read them. It changes nothing. | You only want to know |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/pr-status@1`.

### wl pr start

Propose a branch that somebody wrote without wl, after running its checks.

```text
wl pr start <branch> [--issue <number>] [--as <slug>] [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--issue <number>` | The issue that the branch solves. | The branch solves an issue, and the merge should close it |
| `--as <slug>` | The name of this work in wl. Without it, one from the branch. | The name of the branch says little |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/pr-start@1`.

<!-- end: options -->

## How it ends

<!-- generated: codes -->

| Code | What it means | What to do |
| --- | --- | --- |
| 0 | It was done. | Go on |
| 1 | The checks of the branch did not pass, or it needs its description. | Correct what failed, or write the summary that it asks for, and run it again |
| 2 | It was not called as it should. The message has the form that fits. | Look at the form that the message shows |
| 3 | It could not start: something has to come first, and the message says what. | Do what the message says first, then run it again |
| 4 | A fault of `wl`. | [Tell us](../../../CONTRIBUTING.md), with what `wl doctor` prints |

<!-- end: codes -->

**Related:** [Open a pull request](../../steps/pull-request.md) ·
[Templates](../../guides/rules-and-templates.md#use-your-own-templates)

<!-- navigation: npm run docs writes it -->

---

[← wl prepare](prepare.md) · [All the pages](../../pages.md) · [wl done →](done.md)
