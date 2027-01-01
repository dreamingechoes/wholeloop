<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Commands](../commands.md) › **wl qa**

# wl qa

> **In short.** Ask for evidence against each acceptance criterion before review.

<!-- generated: usage -->

```text
wl qa run
wl qa show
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

For a build, start after the project checks pass. For an outside pull request, confirm that you
trust the change before allowing its code and proposed examples to run.

## In your client

Use [wl-qa](../skills/wl-qa.md) with the build slug or pull request.

## In a terminal

Run `wl qa run clear-dates` to start. Read [the table](../../steps/qa.md) before acting.

## Options

<!-- generated: options -->

### wl qa run

Ask independent readers and run their cases on clean copies.

```text
wl qa run <target> [--each] [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `<target>` | A build slug or a pull request number or URL. Show also takes a reading id. | Use a number for an outside pull request. |
| `--each` | Give each criterion a reader of its own. | It can cost more on a long request. |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/qa@1`.

### wl qa show

Show the recorded table and its evidence.

```text
wl qa show <target> [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `<target>` | A build slug or a pull request number or URL. Show also takes a reading id. | Use the same name as before. |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/qa@1`.

<!-- end: options -->

An enabled build uses the same command after its checks. The recorded mode wins over `--each`.
A demonstrated failure sends the checked change back for correction. `unproven` carries notices
into review and the pull request. `unable` leaves the round available to retry.

A criterion *checked by the person* is never met by a reader. When no reader finds it wrong, the
report and the pull request say that a person has to confirm it, and the run goes on. A
demonstrated failure of it counts as any other.

The first line of the table counts criteria with missing evidence. A failure takes precedence over
any trouble starting other cases. The report names the affected criteria before other notices
in the pull request.

## How it ends

<!-- generated: codes -->

| Code | What it means | What to do |
| --- | --- | --- |
| 0 | It was done. | Go on |
| 1 | A command demonstrated a failure of a criterion. | Correct the demonstrated failure and check again. |
| 2 | It was not called as it should. The message has the form that fits. | Look at the form that the message shows |
| 3 | It could not start: something has to come first, and the message says what. | Do what the message says first, then run it again |
| 4 | A fault of `wl`. | [Tell us](../../../CONTRIBUTING.md), with what `wl doctor` prints |

<!-- end: codes -->

**Related:** [Review](review.md).

<!-- navigation: npm run docs writes it -->

---

[← wl confirm](confirm.md) · [All the pages](../../pages.md) · [wl review →](review.md)
