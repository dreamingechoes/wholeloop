<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Commands](../commands.md) › **wl review**

# wl review

> **In short.** Has a change read by somebody who did not write it, and keeps each problem with its file and its line.

<!-- generated: usage -->

```text
wl review run
wl review show
wl review angles
wl review accept
wl review start
wl review finding
wl review finish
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
| One reader, in a new session of your client | `/wl-review` |
| Several, one for each question, with a score | `wl review run` |
| To see again what the last one found | `wl review show` |
| To know which questions there are | `wl review angles` |
| To take a build although a review is not content | `wl review accept` |

## In your client

| Claude Code | Codex | OpenCode |
| --- | --- | --- |
| `/wl-review clear-dates` | `$wl-review clear-dates` | `@wl-review clear-dates` |

`start`, `finding` and `finish` are for that skill: they are how the model records what it finds. To have several
readers from a client, ask for it: *review clear-dates from several angles*.

## In a terminal

**Several readers:**

```text
$ wl review run clear-dates
Review of clear-dates, round 1 of 3 (minimum 8, set by you)
                round 1
  correctness         8
  security           10
  guidelines         10
  tests              10
1. important, correctness: dates.js:6
   A day that is empty becomes “NaN undefined NaN”
Not counted: 1 refuted. wl review show clear-dates lists them.
Passed on the files that passed the checks.
0s, 5 turns, 7.0k output tokens. Review review-4c21d7.
Reviewing clear-dates, round 1 of 3, minimum 8: 4 of 4 angles, with up to 8 turns, or 16 if they
…
```

**The questions that they can ask:**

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

**Take it as it is.** You read what is open and it does not matter, or it is for another day:

```sh
wl review accept clear-dates --note "An invoice always has a date"
```

## Options

<!-- generated: options -->

### wl review run

Review a change with a reader for each question, each one with its score.

```text
wl review run <slug|branch|pull request> [--angles <name,name>] [--client <id>] [--model <id>]
              [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--angles <name,name>` | The questions of this review, separated by commas. Without it, review-angles. | This change needs a question that you do not ask every time, such as performance |
| `--client <id>` | The client for this time. Without it, the one of your settings. | Another client does this kind of work better |
| `--model <id>` | The model for this time. Without it, the one of your settings. | This piece of work needs a better model, or a cheaper one |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/review-run@1`.

### wl review show

Show the last review of a change, or the one with that id.

```text
wl review show <slug|branch|pull request|id> [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/review-run@1`.

### wl review angles

List the questions that a review asks, or print one of them.

```text
wl review angles [<name> [--default]] [--plan] [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `<name>` | Print the file of that question, to copy it and write yours. | You want to write yours, and start from one that works |
| `--default` | The built-in one, although the repository has another with its name. | Your repository changed one, and you want to compare |
| `--plan` | The questions for a spec, and not for a change. | You review plans too |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/review-angles@1`.

### wl review accept

Take a build with what its review left open. Only you can.

```text
wl review accept <slug> --note "<why>" [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--note "<why>"` | Why you take it so. | Always: whoever reads the pull request sees it |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/review-accept@1`.

### wl review start

Open a review that this same session does, with the change to read.

```text
wl review start <target> [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `<target>` | A pull request, by its number or its address, or a branch. | Always |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/review@1`.

### wl review finding

Record one problem, at its line.

```text
wl review finding <id> --file <path> --line <n> --note "<finding>" [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--file <path>` | The file, from the root of the repository. | Always: a problem has a place |
| `--line <n>` | The line, one that the change touches. | Always |
| `--note "<finding>"` | What goes wrong there, and when. | Always |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/review@1`.

### wl review finish

Close that review.

```text
wl review finish <id> [--post] [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--post` | Publish the review on the pull request. Only you can, from your own terminal. | The author is somebody else, and should read it in the pull request |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/review@1`.

<!-- end: options -->

## How it ends

<!-- generated: codes -->

| Code | What it means | What to do |
| --- | --- | --- |
| 0 | It was done. | Go on |
| 1 | A question did not reach its minimum, or a reader did not answer. | Read what is open. Correct it, or accept it and say why |
| 2 | It was not called as it should. The message has the form that fits. | Look at the form that the message shows |
| 3 | It could not start: something has to come first, and the message says what. | Do what the message says first, then run it again |
| 4 | A fault of `wl`. | [Tell us](../../../CONTRIBUTING.md), with what `wl doctor` prints |

<!-- end: codes -->

**Related:** [Review a change](../../steps/review.md) · [Review from several angles](../../guides/angles.md) ·
[How reviews are counted](../reviews.md)

<!-- navigation: npm run docs writes it -->

---

[← wl qa](qa.md) · [All the pages](../../pages.md) · [wl prepare →](prepare.md)
