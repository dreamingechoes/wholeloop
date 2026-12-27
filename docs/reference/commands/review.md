<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Commands](../commands.md) › **wl review**

# wl review

Review a pull request or branch, and record what it finds.

<!-- contents: npm run docs writes them -->
## Table of contents

- [wl review run](#wl-review-run)
- [wl review show](#wl-review-show)
- [wl review angles](#wl-review-angles)
- [wl review accept](#wl-review-accept)
- [wl review start](#wl-review-start)
- [wl review finding](#wl-review-finding)
- [wl review finish](#wl-review-finish)
- [How it ends](#how-it-ends)
<!-- end of the contents -->

## wl review run

Review a change with a reader for each question, each one with its score.

```text
wl review run <slug|branch|pull request> [--angles <name,name>] [--client <id>] [--model <id>]
              [--json]
```

| Option | What it does |
| --- | --- |
| `--angles <name,name>` | The questions of this review, separated by commas. Without it, review-angles. |
| `--client <id>` | The client for this time. Without it, the one of your settings. |
| `--model <id>` | The model for this time. Without it, the one of your settings. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/review-run@1`.

## wl review show

Show the last review of a change, or the one with that id.

```text
wl review show <slug|branch|pull request|id> [--json]
```

| Option | What it does |
| --- | --- |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/review-run@1`.

## wl review angles

List the questions that a review asks, or print one of them.

```text
wl review angles [<name> [--default]] [--plan] [--json]
```

| Option | What it does |
| --- | --- |
| `<name>` | Print the file of that question, to copy it and write yours. |
| `--default` | The built-in one, although the repository has another with its name. |
| `--plan` | The questions for a spec, and not for a change. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/review-angles@1`.

```text
$ wl review angles
In every review
  correctness  Does what was asked, also for inputs that no test tries, and nothing else
               comes with wl; claude with its default model
  security     Lets nobody do or see something that they should not
               comes with wl; claude with its default model
  guidelines   Follows the written rules and the habits of the repository
               comes with wl; claude with its default model
  tests        Has tests that would fail if the behaviour were wrong
               comes with wl; claude with its default model
Not chosen
  performance  Does no more work than it needs
               comes with wl; claude with its default model
  simplicity   Repeats nothing that exists and leaves nothing unused
               comes with wl; claude with its default model
Next: wl config set review-angles <name,name> chooses them. wl review angles <name> prints one to
start from.
```

## wl review accept

Take a build with what its review left open. Only you can.

```text
wl review accept <slug> --note "<why>" [--json]
```

| Option | What it does |
| --- | --- |
| `--note "<why>"` | Why you take it so. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/review-accept@1`.

## wl review start

Open a review that this same session does, with the change to read.

```text
wl review start <target> [--json]
```

| Option | What it does |
| --- | --- |
| `<target>` | A pull request, by its number or its address, or a branch. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/review@1`.

## wl review finding

Record one problem, at its line.

```text
wl review finding <id> --file <path> --line <n> --note "<finding>" [--json]
```

| Option | What it does |
| --- | --- |
| `--file <path>` | The file, from the root of the repository. |
| `--line <n>` | The line, one that the change touches. |
| `--note "<finding>"` | What goes wrong there, and when. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/review@1`.

## wl review finish

Close that review.

```text
wl review finish <id> [--post] [--json]
```

| Option | What it does |
| --- | --- |
| `--post` | Publish the review on the pull request. Only you can, from your own terminal. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/review@1`.

## How it ends

| Code | What it means |
| --- | --- |
| 0 | It was done. |
| 1 | A question did not reach its minimum, or a reader did not answer. |
| 2 | It was not called as it should. The message has the form that fits. |
| 3 | It could not start: something has to come first, and the message says what. |
| 4 | A fault of `wl`. |

<!-- navigation: npm run docs writes it -->

---

[← wl confirm](confirm.md) · [All the pages](../../pages.md) · [wl prepare →](prepare.md)
