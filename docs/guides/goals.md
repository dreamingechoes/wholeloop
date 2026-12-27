# Work towards a goal

Reach a number that no single change gives, with attempts that are measured.

<!-- contents: npm run docs writes them -->
- [Agree a goal](#agree-a-goal)
- [Attempts](#attempts)
- [Let the factory work towards a goal](#let-the-factory-work-towards-a-goal)
<!-- end of the contents -->

## Agree a goal

A Success check belongs to one change. A goal is a result that takes several: a page under 200 KB, a
test suite under a minute, more accounts that come back. You agree it once, with its number and its
limits, and `wl` measures how far it is.

In a client, start with `/wl-goal` in Claude Code, `$wl-goal` in Codex or `@wl-goal` in OpenCode. The
skill helps to choose a number that cannot move without the result. In a terminal:

```text
$ wl goal start lighter-home "The home page weighs less than 200 KB"
Goal: …/work/lighter-home/goal.md
Sections: Goal, Measure, Guardrails, Limits
Next: write its measure and limits with the person, then run wl goal check lighter-home
```

The measure and each guardrail are [metrics that you bind](../steps/learn.md#measuring-an-outcome), and they have the
form of a Success check:

```markdown
## Goal
The home page weighs less than 200 KB, because half of the visits come from a phone.

## Measure
- [ ] The home page is light — checked by metric "page-weight" at most 200
Read: on each commit
Smallest gain: 5

## Guardrails
- [ ] Nothing breaks — checked by metric "page-errors" at most 0

## Limits
Attempts: 5
Until: 2027-02-01
```

```text
$ wl goal check lighter-home
page-weight: 412 KB now, read 3 times between 412 and 412. The goal is at most 200.
page-errors: 0 now, and it has to stay at most 0.
A gain of less than 5 does not count. At most 5 attempts, until 2027-02-01.
Next: show it to the person. When they agree, run wl goal approve lighter-home
```

`Read` says when the number means something.

- **`on each commit`** is for what the files decide, such as a size, a duration or a coverage. `wl`
  opens the commit in a folder of its own, prepares it as it prepares a build, runs the command and
  removes the folder. It never reads the files that you have open.

  The command runs three times and the middle number counts, or as many times as `goal-readings`
  says. When the same files give numbers further apart than the smallest gain, `wl` says that the
  measure is too noisy to decide anything.
- **`after each release`** is for what people do, such as sign-ups, errors or cost. The number can come
  from a command, [a tool of your client](../steps/learn.md#reading-a-metric-through-a-client-tool) or a person:

```markdown
## Goal
More people who sign up come back, because most accounts are never used again.

## Measure
- [ ] New accounts come back — checked by metric "returning-accounts" at least 40%
Read: after each release
Smallest gain: 2

## Guardrails
- [ ] Support does not grow — checked by metric "support-requests" at most 12

## Limits
Attempts: 3
Until: 2027-03-31
```

```sh
wl config bind metric.returning-accounts tool "analytics.read_share" --args '{"scope":"production"}' --value '$.share'
wl config bind metric.support-requests person "the weekly support report"
wl goal check returning-readers --metric support-requests --value "9"
```

A command that needs the period finds it in `WHOLELOOP_CHECKPOINT_FROM` and `WHOLELOOP_CHECKPOINT_TO`. It
is as long as the first day of [`checkpoints`](../steps/learn.md#learning-at-checkpoints), or a week.

`wl` refuses a goal that has no number, whose metric nobody can read, that is met already, whose last day
is in the past or whose guardrail is already broken, and says what to do. It also names a metric that is
bound to a tool that your client does not have in its settings. `wl plan check` gives the same warning
for the metrics of a spec.

Only you agree a goal, whatever `approvals` or a policy says. From then on, its command, target and
guardrails are the ones that you saw. When the document or a binding changes, `wl goal` says what is
different, and goes on with what you agreed until you agree again.

`wl goal lighter-home` says where it is, and reads the number again when the default branch has something
new. `wl goal` lists them all, and `wl status` and `wl next` name the open ones. A goal always ends, and
keeps its last number:

| It ends | When |
| --- | --- |
| Met | The number reaches the target on the default branch, or on the integration branch [of the factory](#let-the-factory-work-towards-a-goal), with every guardrail in place |
| No more attempts | It used the ones that you agreed |
| Past its date | The last day is over |
| No progress | Two attempts in a row brought no gain, or as many as `goal-patience` says |
| By you | `wl done <slug>` when it is enough, or `wl drop <slug> "<why>"` to abandon it |

## Attempts

An attempt is a change that you plan for the goal. It starts from what the earlier ones achieved:

```sh
wl plan start compress-images --for lighter-home "Send each image in the size that it is seen"
```

`wl` prints the number now, what is left, and what the last five attempts tried, changed and moved, so
that none is repeated. The spec needs an `## Expected gain` section that says how much the number should
move, and why. A goal has one attempt at a time, so that everybody knows which one moved it.

With `Read: on each commit`, `wl check` measures the change once everything else passes. It reads the
measure and the guardrails in the checked files and in the commit that they started from, with the same
commands and on the same machine:

| Result | What happens |
| --- | --- |
| Better by the smallest gain or more, or on its target, with every guardrail in place | It goes on to its commit and its pull request, which show both numbers |
| Not better enough, or worse | It cannot be committed. The build tries again within its own limit, and then the attempt ends |
| A guardrail broke | The same, and `wl` names the guardrail first |
| The measure failed | The work stops for you. It uses no attempt, and it never counts as no gain |

An attempt that ends like this stays on its branch, and `wl pr start <branch>` proposes it if you want it
anyway. `wl goal` keeps the history:

```text
$ wl goal lighter-home
page-weight: 318 KB, from 412. The goal is at most 200. 2 of 5 attempts, until 2027-02-01.
  page-errors: 0 now, and it has to stay at most 0.
  1  compress-images  412 → 318 KB  merged
  2  lazy-comments    318 → 317 KB  not proposed: less than the smallest gain of 5
Next: /wl-goal lighter-home plans attempt 3
```

With `Read: after each release` nothing is compared before the merge. The attempt is released like any
other change, the number of its first [checkpoint](../steps/learn.md#learning-at-checkpoints) joins the history, and the
next attempt waits for it.

An attempt cannot move the number by changing how it is read. `wl` protects the files that the commands
run, the scripts of `package.json` that they start, and the document of the goal. The files that a command
only reads are what the goal is about, so an attempt can change them. `wl goal check` names both. When a
script calls another one, or a file that is only read should stay as it is, name it:

```sh
wl config set goal-files "scripts/weigh/**,fixtures/visits.json" --shared
```

An attempt that changes one of them stops for you. `wl goal lighter-home --allow <attempt>` lets it go on,
and the numbers still come from the files that you agreed.

After `no progress`, or when a later change takes back a goal that was met, you can go on with a new idea:
`wl goal lighter-home --continue "Load the comments after the first scroll"`. Every other end needs new
limits, which you agree again.

A policy can let the factory [plan and build the attempts by itself](#let-the-factory-work-towards-a-goal).

## Let the factory work towards a goal

A [goal](#agree-a-goal) is a result with its number that you agreed, such as a page under 200 KB.
Name it in the grant with a number, and the factory plans, builds and measures one attempt after another until the
goal is met or its limits end it:

```sh
wl goal approve lighter-home
wl policy grant --points spec,result --goals lighter-home=3
```

It starts at most three attempts at that goal in any seven days, counted from the recorded work, so more lanes, a
restart or a new grant do not add any. An idea that was dropped before its build counts too. The limits of the goal
and all those of the policy apply as well, and the smallest wins.

- **One attempt at a time.** Each one starts from the number that the last one left and from the history of what was
  tried, with the reason of each one that did not help.
- **Only a gain is proposed.** `wl` measures each attempt [before its commit](#attempts). One that brings none
  ends without a pull request, and that does not pause the factory. The model can also find that nothing helps. It
  says why, and the attempt ends there instead of waiting for you.
- **The queue goes first,** then goals, then maintenance. `wl config set queue-goals before` puts goals before the
  queue. The factory needs no queue to work for a goal.
- **The grant covers what you saw.** If somebody changes the document of the goal or what its metric is bound to, or
  you agree it again, the factory stops working for it until you grant a policy again.

An attempt goes as far as the policy says, because the goal is your own text. That gives two ways of working.

**You review each attempt.** This is the grant above, which ends in a draft pull request, or in one that is ready with
`--until ready`. The next attempt waits until you merge or close it:

| What you do with the pull request | What the factory does at its next pass |
| --- | --- |
| Merge it | Reads the number again on the default branch, and starts the next attempt if the goal still needs one |
| Close it | Counts it as an attempt that you did not want. The last comment of somebody who can write to the repository is its reason, and the next attempt reads it |
| Nothing yet | Waits, and goes on with the queue |

**Nobody is there.** With an integration branch, the reviews of `wl` decide instead of you, and each attempt starts
from the one before it:

```sh
wl config set review-minimum 8
wl policy grant --review angles --points spec,result,ready,integrate --until integrated --integration next --goals lighter-home=5
wl factory --watch
```

The number is read on the integration branch while it has attempts that the default branch lacks. When you come back,
the goal is met there, or its history says how far it got and why it stopped. The default branch did not change, and
[one pull request](factory.md#integrate-reviewed-work) brings everything to it.

A goal that is read `after each release` waits for each change to be released, in both ways of working. Record the
release with `wl release`, as for any other change.

**It says when it stops,** once, with the notice `goal`: met, no progress, no attempts left, past its date, changed
since the grant, or a measure that cannot be read. A measure that fails is tried again every hour. `wl policy show`
says what is left of the grant, and `wl goal lighter-home`, `wl status`, `wl view` and the factory report say what
each attempt moved:

```console
$ wl policy show
…
Goal lighter-home: 2 of 3 attempts started in seven days. page-weight: 318 KB, from 412. The goal is at most 200. 2 of 5 attempts, until 2027-02-01. The next one waits for lighter-home-2.
```

An attempt has no task in your tracker, so it has no card on a board of `tasks.move`.

<!-- navigation: npm run docs writes it -->

---

[← Split an initiative](initiatives.md) · [All the pages](../README.md) · [Send the proof of a change →](proof.md)
