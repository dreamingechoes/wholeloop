<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Commands](../commands.md) › **wl policy**

# wl policy

> **In short.** Says what `wl` may decide when you are not there, until where, with which limits and until which day.
> Only you can give it, and you can take it away at any moment.

<!-- generated: usage -->

```text
wl policy grant
wl policy rehearse
wl policy show
wl policy revoke
wl policy extend
wl policy report
wl policy review
wl policy override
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
| To let it work alone for some hours or days | `wl policy grant` |
| To see what it would do with that permission, before you give it | `wl policy rehearse` |
| To know what is left of its limits | `wl policy show` |
| To read what it decided | `wl policy report` |
| To stop it now | `wl policy revoke` |

## In your client

A model cannot give a policy or make it larger. It can help you to write one:

```text
I want small corrections to be done tonight, up to a draft. Write the wl policy grant for me, with --preview.
```

Then run it in your own terminal, without `--preview`.

## In a terminal

**Give it.** It shows everything that it allows, and asks. The first lines are the ones to read:

```text
$ wl policy grant --until draft --points spec,result --review angles
It ends at draft, on 2026-12-14. Points: spec, result.
Kinds: fix. Paths: all. Forbidden: none declared.
For each change: 3 attempts, 300 changed lines, 24000 output tokens and 3600s.
For each day: 4 runs, 64000 output tokens and 14400s.
Held: the attempts, the lines, the runs and the time of each turn. The tokens are looked at between
answers: one answer can pass them, and nobody knows by how much.
Tasks that it starts: those of ada.
A review by angles counts for result: 4 angles, minimum 8.
Nobody reads a change before its draft. Merging it is yours.
A change that alters how it is checked waits for you. --check-changes lets the policy accept it.
Its turns and their checks work behind walls, which wl tries before the policy counts.
Policy policy-4c21d7: active, expires 2026-12-14T09:00:00Z.
…
```

**See it before you give it.** With `--preview`, nothing is given:

```text
$ wl policy grant --until merged --points spec,result,ready,merge --review angles --merges 3 --preview
Nothing is granted yet. This is what the policy would let wl do:
It ends at merged, on 2026-12-14. Points: spec, result, ready, merge.
Kinds: fix. Paths: all. Forbidden: none declared.
For each change: 3 attempts, 300 changed lines, 24000 output tokens and 3600s.
For each day: 4 runs, 64000 output tokens and 14400s.
Held: the attempts, the lines, the runs and the time of each turn. The tokens are looked at between
answers: one answer can pass them, and nobody knows by how much.
Tasks that it starts: those of ada.
A review by angles counts for result and ready: 4 angles, minimum 8.
Nobody reads a change before it is merged.
A change that alters how it is checked waits for you. --check-changes lets the policy accept it.
Its turns and their checks work behind walls, which wl tries before the policy counts.
wl merges into main with nobody there, up to 3 changes a day.
…
```

**Read what it decided:**

```text
$ wl policy report
invoices-show-month-as-number: spec decided by policy policy-4c21d7. Checked spec
7be1c09f7be1c09f7be1c09f7be1c09f7be1c09f7be1c09f7be1c09f7be1c09f for tracker item 31.
invoices-show-month-as-number: result decided by policy policy-4c21d7. Review by angles 10, 10, 10,
10, minimum 8. No person read the change. Passing attempt 1 for tree
9f2c41b07d6e58a3c1b4f0927ae6d85b3c7f1e02.
invoices-show-month-as-number: Seen afterwards: its pull request.
```

**Give it more days, or take it away:**

```text
$ wl policy extend --expires 14
It ends at draft, on 2026-12-21. Points: spec, result.
…
```

```text
$ wl policy revoke
Policy policy-4c21d7: revoked, expires 2026-12-21T09:00:00Z.
…
```

## Options

<!-- generated: options -->

### wl policy grant

Say what wl may decide without you, until when and within which limits.

```text
wl policy grant [--preset overnight|week]
                [--until planned|built|draft|ready|integrated|merged|released|exposed|learned]
                [--integration <branch>] [--points <list>] [--kinds <list>] [--paths <list>]
                [--forbid <list>] [--attempts <n>] [--max-diff <n>] [--runs <n>]
                [--tokens <run,day>] [--hours <run,day>] [--expires <days>] [--review person|angles]
                [--check-changes] [--questions person|model] [--criteria person|proposed]
                [--comment] [--move] [--maintain <routine>=<n>,...] [--signals <source>=<n>,...]
                [--goals <goal>=<n>,...] [--merges <n>] [--revert] [--expose <flag>=<percent>,...]
                [--follow-ups] [--iterations <n>] [--isolated|--without-walls] [--reserved]
                [--preview] [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--preset overnight\|week` | The limits to start from: overnight, for a few hours, or week. Without it, week. | You do not know which limits to put |
| `--until planned\|built\|draft\|ready\|integrated\|merged\|released\|exposed\|learned` | Where the work ends. Without it, draft: a draft pull request that waits for you. After ready, it is experimental. | You want it to stop earlier or later than a draft |
| `--integration <branch>` | The branch that gets the work, with --until integrated. Never the default one. Experimental. | The work of a night goes to one branch, and you look at it whole |
| `--points <list>` | What it decides: spec, result, ready, integrate, merge, release, expose, learn. | Always: what is not in the list waits for you |
| `--kinds <list>` | The kinds of change that it takes, separated by commas. Without it, fix. | You trust it with more than corrections |
| `--paths <list>` | The only paths that a change can touch. Without it, all of them. | Only a part of the repository is ready for this |
| `--forbid <list>` | The paths that a change can never touch. | Some folders are never for a machine, such as payments |
| `--attempts <n>` | How many attempts at the checks each build has. | Your checks fail for reasons that a second look solves |
| `--max-diff <n>` | The most lines that a change can add and delete. | You want small changes, or accept larger ones |
| `--runs <n>` | How many pieces of work it can start in a day. | You want fewer or more pieces of work in a day |
| `--tokens <run,day>` | The output tokens after which no other turn starts, for one piece of work and for a day, as in 24000,64000. | You pay for the tokens, or your plan has a limit |
| `--hours <run,day>` | The most hours for one piece of work, and for a day, as in 1,4. | The computer has to be free at some hour |
| `--expires <days>` | How many days it lasts, 30 at most. Without it, 7. | You want it only for tonight, or for a month |
| `--review person\|angles` | Who reviews: person, or angles, which are other models with a minimum. | Nobody will read the change before it goes on |
| `--check-changes` | Also go on when a change touches its own checks, if the review passes it. | The work is about tests or their settings |
| `--questions person\|model` | Who answers the questions of a plan: person, or model, which writes its choice down. | You prefer a choice that is written down to a night without work |
| `--criteria person\|proposed` | For a task without criteria: ask the person, or take the proposed ones if a review passes them. | Your tasks rarely say how to check them |
| `--comment` | Leave one comment in the task when it stops. | Your team looks at the task, and not at `wl` |
| `--move` | Move the card of the task on your board. | The same, with a board |
| `--maintain <routine>=<n>,...` | The routines that can start work, each with its number for seven days. Experimental. | It can keep dependencies up to date by itself |
| `--signals <source>=<n>,...` | The sources whose signals can start a correction, each with its number for seven days. | It can start with an error that people have |
| `--goals <goal>=<n>,...` | The goals to work at, each with its number of attempts for seven days. Experimental. | It can try again until a number is good |
| `--merges <n>` | How many changes it can merge in a day. Without it, the same as --runs. Experimental. | It merges, and you want to go slowly |
| `--revert` | Merge the change that undoes a merge which broke the default branch. Experimental. | It merges, and a broken main branch cannot wait for you |
| `--expose <flag>=<percent>,...` | How far it can take each flag, as in new-search=100. Experimental. | It can give the change to more people |
| `--follow-ups` | Make a task of a decision to iterate or to remove. Experimental. | What it learns should become work |
| `--iterations <n>` | How many times in a row it can decide to iterate. Without it, 2. Experimental. | You want it to insist more, or less |
| `--isolated` | Run each turn behind walls that wl tries. It is so without it too. | A task can come from somebody that you do not know |
| `--without-walls` | Let its turns work on this computer as you, with everything that you can read. | A container cannot do the work, and you trust the tasks and the model with that |
| `--reserved` | Do not start a build without checks that the builder never sees. | You want proof that the builder could not prepare for |
| `--preview` | Show the whole grant and give nothing. | Always the first time |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/policy@1`.

### wl policy rehearse

Try a grant in an invented project before you give it.

```text
wl policy rehearse [<options of grant>] [--read] [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `<options of grant>` | Any option of wl policy grant, written the same. | Always: it tries exactly that permission |
| `--read` | Also run once your own commands that only read. Without it, wl asks. | Your queue or your metrics come from a command, and you want to see that it answers |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/policy-rehearsal@1`.

### wl policy show

Show the policy of this repository and what is left of its limits.

```text
wl policy show [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/policy@1`.

### wl policy revoke

Take the policy away now. Work that is open waits for you.

```text
wl policy revoke [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/policy@1`.

### wl policy extend

Give the active policy more time. Its limits stay as they are.

```text
wl policy extend [--expires <days>] [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--expires <days>` | How many days from now, 30 at most. Without it, 7. | It goes well, and its limits are right |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/policy@1`.

### wl policy report

List what the policy decided, with the evidence of each decision.

```text
wl policy report [--since <date>] [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--since <date>` | From this day, as in 2027-01-31. Without it, everything. | You only want last night |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/policy-report@1`.

### wl policy review

Record that you reviewed the exact files of a build or of a pull request.

```text
wl policy review <slug> [--finding "<open finding>"] [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--finding "<open finding>"` | A problem that you found. The change goes back to its builder. | You looked, and it is not right yet |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/policy-review@1`.

### wl policy override

Replace a decision of the policy with yours.

```text
wl policy override <slug> <point> --note "<why>" [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `<point>` | The decision that you replace: spec, result, ready or integrate. | Always |
| `--note "<why>"` | Why. | Always: it stays beside what the policy decided |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/policy@1`.

<!-- end: options -->

## How it ends

<!-- generated: codes -->

| Code | What it means | What to do |
| --- | --- | --- |
| 0 | It was done. | Go on |
| 1 | A situation of the trial did not go as it should. | Read the situation that failed. Give the policy after it passes, or with less |
| 2 | It was not called as it should. The message has the form that fits. | Look at the form that the message shows |
| 3 | It could not start: something has to come first, and the message says what. | Do what the message says first, then run it again |
| 4 | A fault of `wl`. | [Tell us](../../../CONTRIBUTING.md), with what `wl doctor` prints |

<!-- end: codes -->

**Related:** [Give a policy and try it first](../../guides/policy.md) · [Which decisions are yours](../decisions.md) ·
[What a turn may do](../turns.md)

<!-- navigation: npm run docs writes it -->

---

[← wl clean](clean.md) · [All the pages](../../pages.md) · [wl run →](run.md)
