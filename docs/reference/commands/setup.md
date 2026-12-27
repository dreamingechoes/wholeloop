<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Commands](../commands.md) › **wl setup**

# wl setup

Get this repository ready for its first change.

<!-- contents: npm run docs writes them -->
## Table of contents

- [wl setup](#wl-setup)
- [wl setup --apply](#wl-setup---apply)
- [wl setup --try](#wl-setup---try)
- [How it ends](#how-it-ends)
<!-- end of the contents -->

## wl setup

Read the repository and ask what it does not say. It writes nothing before you accept.

```text
wl setup [--page | --json]
```

| Option | What it does |
| --- | --- |
| `--page` | Print what it found and its questions, without asking them here. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/setup@1`.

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
wl setup --apply 7d1f3a approvals=spec
```

## wl setup --apply

Write the answers to the questions, as a client does after asking you.

```text
wl setup --apply <code> [<choice>=<value>|<choice>=none ...] [--shared] [--preview] [--json]
```

| Option | What it does |
| --- | --- |
| `--apply <code>` | The code that wl setup printed. When the repository changed since then, nothing is written. |
| `<choice>` | The name of a question or of a proposed choice with its value, as in work=spec or check="npm test". none leaves it as it is. |
| `--shared` | Keep them in .wholeloop/config.json, for everyone who works here. |
| `--preview` | Show what the answers would write, and write nothing. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/setup@1`.

## wl setup --try

Prove in a separate worktree that the checks run and that wl can read their tests.

```text
wl setup --try [test-report=<file>|test-format=<lines>] [--shared] [--json]
```

| Option | What it does |
| --- | --- |
| `--try` | Run the preparation and the checks once. The worktree is removed afterwards. |
| `test-report=<file>` | The file where the checks write a report in the JUnit format. |
| `test-format=<lines>` | How a line of the checks says that a test passed or failed. |
| `--shared` | Keep the way to read the tests in .wholeloop/config.json, for everyone. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/setup-try@1`.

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

## How it ends

| Code | What it means |
| --- | --- |
| 0 | It was done. |
| 1 | Something is missing before a change can start, or the trial did not pass. |
| 2 | It was not called as it should. The message has the form that fits. |
| 3 | It could not start: something has to come first, and the message says what. |
| 4 | A fault of `wl`. |

<!-- navigation: npm run docs writes it -->

---

[← wl tour](tour.md) · [All the pages](../../pages.md) · [wl doctor →](doctor.md)
