<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Commands](../commands.md) › **wl policy**

# wl policy

Grant, inspect or revoke a repository policy.

<!-- contents: npm run docs writes them -->
## Table of contents

- [wl policy grant](#wl-policy-grant)
- [wl policy rehearse](#wl-policy-rehearse)
- [wl policy show](#wl-policy-show)
- [wl policy revoke](#wl-policy-revoke)
- [wl policy extend](#wl-policy-extend)
- [wl policy report](#wl-policy-report)
- [wl policy review](#wl-policy-review)
- [wl policy override](#wl-policy-override)
- [How it ends](#how-it-ends)
<!-- end of the contents -->

## wl policy grant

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
                [--follow-ups] [--iterations <n>] [--isolated] [--reserved] [--preview] [--json]
```

| Option | What it does |
| --- | --- |
| `--preset overnight\|week` | The limits to start from: overnight, for a few hours, or week. Without it, week. |
| `--until planned\|built\|draft\|ready\|integrated\|merged\|released\|exposed\|learned` | Where the work ends. Without it, draft: a draft pull request that waits for you. |
| `--integration <branch>` | The branch that gets the work, with --until integrated. Never the default one. |
| `--points <list>` | What it decides: spec, result, ready, integrate, merge, release, expose, learn. |
| `--kinds <list>` | The kinds of change that it takes, separated by commas. Without it, fix. |
| `--paths <list>` | The only paths that a change can touch. Without it, all of them. |
| `--forbid <list>` | The paths that a change can never touch. |
| `--attempts <n>` | How many attempts at the checks each build has. |
| `--max-diff <n>` | The most lines that a change can add and delete. |
| `--runs <n>` | How many pieces of work it can start in a day. |
| `--tokens <run,day>` | The most output tokens for one piece of work, and for a day, as in 24000,64000. |
| `--hours <run,day>` | The most hours for one piece of work, and for a day, as in 1,4. |
| `--expires <days>` | How many days it lasts, 30 at most. Without it, 7. |
| `--review person\|angles` | Who reviews: person, or angles, which are other models with a minimum. |
| `--check-changes` | Also go on when a change touches its own checks, if the review passes it. |
| `--questions person\|model` | Who answers the questions of a plan: person, or model, which writes its choice down. |
| `--criteria person\|proposed` | For a task without criteria: ask the person, or take the proposed ones if a review passes them. |
| `--comment` | Leave one comment in the task when it stops. |
| `--move` | Move the card of the task on your board. |
| `--maintain <routine>=<n>,...` | The routines that can start work, each with its number for seven days. |
| `--signals <source>=<n>,...` | The sources whose signals can start a correction, each with its number for seven days. |
| `--goals <goal>=<n>,...` | The goals to work at, each with its number of attempts for seven days. |
| `--merges <n>` | How many changes it can merge in a day. Without it, the same as --runs. |
| `--revert` | Merge the change that undoes a merge which broke the default branch. |
| `--expose <flag>=<percent>,...` | How far it can take each flag, as in new-search=100. |
| `--follow-ups` | Make a task of a decision to iterate or to remove. |
| `--iterations <n>` | How many times in a row it can decide to iterate. Without it, 2. |
| `--isolated` | Run each turn in the environment that you connected, and nowhere else. |
| `--reserved` | Do not start a build without checks that the builder never sees. |
| `--preview` | Show the whole grant and give nothing. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/policy@1`.

```text
$ wl policy grant --until draft --points spec,result --review angles
It ends at draft, on 2026-12-14. Points: spec, result.
Kinds: fix. Paths: all. Forbidden: none declared.
For each change: 3 attempts, 300 changed lines, 24000 output tokens and 3600s.
For each day: 4 runs, 64000 output tokens and 14400s.
Tasks that it starts: those of ada.
A review by angles counts for result: 4 angles, minimum 8.
Nobody reads a change before its draft. Merging it is yours.
A change that alters how it is checked waits for you. --check-changes lets the policy accept it.
Policy policy-4c21d7: active, expires 2026-12-14T09:00:00Z.
Endpoint: draft. Points: spec, result.
spec: delegated, Requires a checked spec preserving the tracker item’s criteria.
result: delegated, Requires passing checks and a review by angles at its minimum, or your clear
wl policy review.
Practical endpoint: draft.
Kinds: fix. Paths: all. Forbidden: none declared.
Per build: 3 attempts, 300 diff lines, 24000 output tokens and 3600s.
Today: 0/4 runs, 0/64000 output tokens and 0/14400s.
A review by angles counts for result: 4 angles, minimum 8.
Nobody reads a change before its draft. Merging it is yours.
A change that alters how it is checked waits for you. --check-changes lets the policy accept it.
The turns run on this machine with your permissions. Grant with --isolated to require an
environment.
Variables of a turn and its checks: GIT_CONFIG_GLOBAL, GIT_CONFIG_NOSYSTEM, HOME, LANG, PATH,
TMPDIR, WHOLELOOP_HOME, WHOLELOOP_LAST_READ_MS, WHOLELOOP_PROJECTS, WHOLELOOP_WORKSPACE.
Not enough to say how many items a day this is for: 0 ended, and it takes 5.
Not tried yet. See it act in an invented project with wl policy rehearse.
Tasks that it starts: those of ada.
Tracker comments: off.
```

## wl policy rehearse

Try a grant in an invented project before you give it.

```text
wl policy rehearse [<options of grant>] [--read] [--json]
```

| Option | What it does |
| --- | --- |
| `<options of grant>` | Any option of wl policy grant, written the same. |
| `--read` | Also run once your own commands that only read. Without it, wl asks. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/policy-rehearsal@1`.

## wl policy show

Show the policy of this repository and what is left of its limits.

```text
wl policy show [--json]
```

| Option | What it does |
| --- | --- |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/policy@1`.

```text
$ wl policy show
Policy policy-4c21d7: active, expires 2026-12-21T09:00:00Z.
Endpoint: draft. Points: spec, result.
spec: delegated, Requires a checked spec preserving the tracker item’s criteria.
result: delegated, Requires passing checks and a review by angles at its minimum, or your clear
wl policy review.
Practical endpoint: draft.
Kinds: fix. Paths: all. Forbidden: none declared.
Per build: 3 attempts, 300 diff lines, 24000 output tokens and 3600s.
Today: 0/4 runs, 0/64000 output tokens and 0/14400s.
A review by angles counts for result: 4 angles, minimum 8.
Nobody reads a change before its draft. Merging it is yours.
A change that alters how it is checked waits for you. --check-changes lets the policy accept it.
The turns run on this machine with your permissions. Grant with --isolated to require an
environment.
Variables of a turn and its checks: GIT_CONFIG_GLOBAL, GIT_CONFIG_NOSYSTEM, HOME, LANG, PATH,
TMPDIR, WHOLELOOP_HOME, WHOLELOOP_LAST_READ_MS, WHOLELOOP_PROJECTS, WHOLELOOP_WORKSPACE.
Not tried yet. See it act in an invented project with wl policy rehearse.
Tasks that it starts: those of ada.
Tracker comments: off.
```

## wl policy revoke

Take the policy away now. Work that is open waits for you.

```text
wl policy revoke [--json]
```

| Option | What it does |
| --- | --- |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/policy@1`.

```text
$ wl policy revoke
Policy policy-4c21d7: revoked, expires 2026-12-21T09:00:00Z.
Endpoint: draft. Points: spec, result.
spec: delegated, Requires a checked spec preserving the tracker item’s criteria.
result: delegated, Requires passing checks and a review by angles at its minimum, or your clear
wl policy review.
Practical endpoint: draft.
Kinds: fix. Paths: all. Forbidden: none declared.
Per build: 3 attempts, 300 diff lines, 24000 output tokens and 3600s.
Today: 1/4 runs, 11200/64000 output tokens and 8/14400s.
A review by angles counts for result: 4 angles, minimum 8.
Nobody reads a change before its draft. Merging it is yours.
A change that alters how it is checked waits for you. --check-changes lets the policy accept it.
The turns run on this machine with your permissions. Grant with --isolated to require an
environment.
Variables of a turn and its checks: GIT_CONFIG_GLOBAL, GIT_CONFIG_NOSYSTEM, HOME, LANG, PATH,
TMPDIR, WHOLELOOP_HOME, WHOLELOOP_LAST_READ_MS, WHOLELOOP_PROJECTS, WHOLELOOP_WORKSPACE.
Not tried yet. See it act in an invented project with wl policy rehearse.
Tasks that it starts: those of ada.
Tracker comments: off.
```

## wl policy extend

Give the active policy more time. Its limits stay as they are.

```text
wl policy extend [--expires <days>] [--json]
```

| Option | What it does |
| --- | --- |
| `--expires <days>` | How many days from now, 30 at most. Without it, 7. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/policy@1`.

```text
$ wl policy extend --expires 14
It ends at draft, on 2026-12-21. Points: spec, result.
Kinds: fix. Paths: all. Forbidden: none declared.
For each change: 3 attempts, 300 changed lines, 24000 output tokens and 3600s.
For each day: 4 runs, 64000 output tokens and 14400s.
Tasks that it starts: those of ada.
A review by angles counts for result: 4 angles, minimum 8.
Nobody reads a change before its draft. Merging it is yours.
A change that alters how it is checked waits for you. --check-changes lets the policy accept it.
Policy policy-4c21d7: active, expires 2026-12-21T09:00:00Z.
Endpoint: draft. Points: spec, result.
spec: delegated, Requires a checked spec preserving the tracker item’s criteria.
result: delegated, Requires passing checks and a review by angles at its minimum, or your clear
wl policy review.
Practical endpoint: draft.
Kinds: fix. Paths: all. Forbidden: none declared.
Per build: 3 attempts, 300 diff lines, 24000 output tokens and 3600s.
Today: 0/4 runs, 0/64000 output tokens and 0/14400s.
A review by angles counts for result: 4 angles, minimum 8.
Nobody reads a change before its draft. Merging it is yours.
A change that alters how it is checked waits for you. --check-changes lets the policy accept it.
The turns run on this machine with your permissions. Grant with --isolated to require an
environment.
Variables of a turn and its checks: GIT_CONFIG_GLOBAL, GIT_CONFIG_NOSYSTEM, HOME, LANG, PATH,
TMPDIR, WHOLELOOP_HOME, WHOLELOOP_LAST_READ_MS, WHOLELOOP_PROJECTS, WHOLELOOP_WORKSPACE.
Not tried yet. See it act in an invented project with wl policy rehearse.
Tasks that it starts: those of ada.
Tracker comments: off.
```

## wl policy report

List what the policy decided, with the evidence of each decision.

```text
wl policy report [--since <date>] [--json]
```

| Option | What it does |
| --- | --- |
| `--since <date>` | From this day, as in 2027-01-31. Without it, everything. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/policy-report@1`.

```text
$ wl policy report
invoices-show-month-as-number: spec decided by policy policy-4c21d7. Checked spec
7be1c09f7be1c09f7be1c09f7be1c09f7be1c09f7be1c09f7be1c09f7be1c09f for tracker item 31.
invoices-show-month-as-number: result decided by policy policy-4c21d7. Review by angles 10, 10, 10,
10, minimum 8. No person read the change. Passing attempt 1 for tree
9f2c41b07d6e58a3c1b4f0927ae6d85b3c7f1e02.
invoices-show-month-as-number: Seen afterwards: its pull request.
```

## wl policy review

Record that you reviewed the exact files of a build or of a pull request.

```text
wl policy review <slug> [--finding "<open finding>"] [--json]
```

| Option | What it does |
| --- | --- |
| `--finding "<open finding>"` | A problem that you found. The change goes back to its builder. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/policy-review@1`.

## wl policy override

Replace a decision of the policy with yours.

```text
wl policy override <slug> <point> --note "<why>" [--json]
```

| Option | What it does |
| --- | --- |
| `<point>` | The decision that you replace: spec, result, ready or integrate. |
| `--note "<why>"` | Why. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/policy@1`.

## How it ends

| Code | What it means |
| --- | --- |
| 0 | It was done. |
| 1 | A situation of the trial did not go as it should. |
| 2 | It was not called as it should. The message has the form that fits. |
| 3 | It could not start: something has to come first, and the message says what. |
| 4 | A fault of `wl`. |

<!-- navigation: npm run docs writes it -->

---

[← wl clean](clean.md) · [All the pages](../../pages.md) · [wl run →](run.md)
