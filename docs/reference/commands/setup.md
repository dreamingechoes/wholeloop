<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Commands](../commands.md) › **wl setup**

# wl setup

> **In short.** Gets a repository ready. It finds out what it can by itself, asks you the rest in a few questions, and
> tries once that a change could be built here.

<!-- generated: usage -->

```text
wl setup
wl setup --apply
wl setup --try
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
| To use `wl` in a project for the first time | `wl setup` |
| To know whether a build can work here, without starting one | `wl setup --try` |
| To answer from a script or from a client | `wl setup --apply` |

When nobody has set `flow`, setup asks once how much review you want. It explains the extra cost
before you choose. Answer `flow=light` or `flow=full` with `--apply`. The answer saves only
[`flow`](../settings/reviews.md#choose-a-flow), so you can still choose each setting separately.
The answer applies to new work. A change keeps the flow it began with.

When you choose several clients, you can answer just two questions about their work.
Choose who builds and who reads the change. Spend a stronger model on acceptance criteria,
correctness and security before repeated code. With one client, this shortcut stays out of the menu.

Use `build=<client>` and `review=<client>` with `--apply`. A part can also name a model as
`<client>:<model>`. Explicit choices for particular angles and QA readers still win.
The choice of a reader applies when the phase runs. The flow decides which phases are on.

## In your client

It has a skill. It asks you the same questions in the conversation, and explains each one if you ask:

| Claude Code | Codex | OpenCode |
| --- | --- | --- |
| `/wl-setup` | `$wl-setup` | `@wl-setup` |

## In a terminal

**Prepare a project.** In your terminal it asks as it goes. This is what it has found when the questions are over:

```text
$ wl setup
Ready
  Checks     test, from your settings
  Worktrees  nothing to install
  Requests   the built-in template
  Code host  GitHub, signed in

For you to choose
  client     claude           the only one on PATH
  approvals  spec-and-result  you approve the spec, and the result before the commit
  models     none             the default of claude; name one model, or <plan>,<build>

In the way
  Nothing.

Every other setting has a default that works. wl config show lists them.
Next: wl setup --try proves that a build works here. To change a choice:
…
```

**Try it.** It makes a folder as the one of a build, prepares it, runs your checks once and removes it. If this passes,
a build can start:

```text
$ wl setup --try
Tried main (9f2c41b) in a worktree of its own, now removed.
Nothing to install.
✓ test  node --test --test-reporter=spec  0.3s
A build can work here.
wl can read which tests ran: 1 test.
Next: /wl-plan <idea>
Checks: test
```

## Options

<!-- generated: options -->

### wl setup

Read the repository and ask what it does not say. It writes nothing before you accept.

```text
wl setup [--page | --json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--page` | Print what it found and its questions, without asking them here. | A script or a client shows the questions |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/setup@2`.

### wl setup --apply

Write the answers to the questions, as a client does after asking you.

```text
wl setup --apply <code> [<choice>=<value>|<choice>=none ...] [--shared] [--preview] [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--apply <code>` | The code that wl setup printed. When the repository changed since then, nothing is written. | You answer without a terminal |
| `<choice>` | The name of a question or of a proposed choice with its value, as in work=spec or check="npm test". none leaves it as it is. | One for each question that you answer |
| `--shared` | Keep them in .wholeloop/config.json, for everyone who works here. | Your team should have the same answers |
| `--preview` | Show what the answers would write, and write nothing. | You want to see what would be written first |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/setup@2`.

### wl setup --try

Prove in a separate worktree that the checks run and that wl can read their tests.

```text
wl setup --try [test-report=<file>|test-format=<lines>] [--shared] [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--try` | Run the preparation and the checks once. The worktree is removed afterwards. | You changed your checks or how a folder is prepared |
| `test-report=<file>` | The file where the checks write a report in the JUnit format. | `wl` does not understand what your tests print, and they can write a report |
| `test-format=<lines>` | How a line of the checks says that a test passed or failed. | The same, and they cannot |
| `--shared` | Keep the way to read the tests in .wholeloop/config.json, for everyone. | Everybody runs the same tests |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/setup-try@1`.

<!-- end: options -->

## How it ends

<!-- generated: codes -->

| Code | What it means | What to do |
| --- | --- | --- |
| 0 | It was done. | Go on |
| 1 | Something is missing before a change can start, or the trial did not pass. | The output says which part failed, and what to declare. Correct it and try again |
| 2 | It was not called as it should. The message has the form that fits. | Look at the form that the message shows |
| 3 | It could not start: something has to come first, and the message says what. | Do what the message says first, then run it again |
| 4 | A fault of `wl`. | [Tell us](../../../CONTRIBUTING.md), with what `wl doctor` prints |

<!-- end: codes -->

**Related:** [Getting started](../../getting-started.md) · [Prepare any stack](../../extending/project-tools.md) ·
[`wl doctor`](doctor.md)

<!-- navigation: npm run docs writes it -->

---

[← wl tour](tour.md) · [All the pages](../../pages.md) · [wl doctor →](doctor.md)
