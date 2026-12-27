# Release with nobody there

Take a merged change to the people who use it, step by step, and decide what its numbers already say.

## Release and widen with nobody there

Two more points take a change from its merge to the people who use it. Each one is granted by its name too:

```sh
wl policy grant --until exposed --points spec,result,ready,merge,release,expose --review angles --expose search=50
```

`release` records the merge and its notes once the code host says that its deployment ended well. If the deployment
failed, or nobody reported one, the release is yours. With `--until released` a policy ends there. Leave `merge` out, and
the policy goes on after each merge that you do.

`expose` follows the [rollout](../README.md) of the plan that you approved. `wl` needs the command that reads the flag and the
one that changes it, with `{flag}` and `{percent}` where its name and the number go:

```sh
wl config bind flag.search command "flags read search" --change "flags set {flag} --percent {percent}"
```

The grant shows both commands and keeps them. `search=50` is the most that the policy may give, so the step to 100 is
yours unless you write `search=100`. Another flag, a higher number or another command needs a new grant.

The factory reads each rollout every `expose-interval` minutes, 15 by default:

| What it reads | What it does |
| --- | --- |
| Every number of the step is met, every guardrail holds and the time of the step has passed | Reads the flag once more, takes the next step, and reads the flag again. It counts only when the flag says the new percentage |
| A number is not met yet, or the time has not passed | Waits |
| A guardrail is crossed, or a condition to go back is met | Goes back at once to the last percentage that held, takes no more work, merges nothing and tells you |
| There is no data, a number or a check needs a person, or the flag says something that nobody recorded | Stays where it is, and tells you once |

A step lasts at least `expose-wait` hours, 24 by default. When the window of its numbers in the plan is longer, it lasts
that, because a number of seven days that is read on the second day still speaks of the step before.

**When you move the flag yourself, it stays where you left it.** The last thing before each change
is a reading of the flag. When it is not where the last recorded step left it, or it cannot be read,
the policy changes nothing, tells you once and goes on with the rest of the queue.

After harm the factory also takes no more work. It takes the flag back from any place above the last
percentage that held, also when you raised it meanwhile, and it never raises it. After you hold it
or go back with `wl rollout <slug>`, only you widen it again.

Between that reading and the change of another service there is always a moment. The reading makes it shorter, and only a
condition that the service itself checks removes it. Write `{from}` in the command, and `wl` puts there the percentage
that it read, so that the command can refuse when the flag is somewhere else. It says so with
[the code 3](../extending/metrics-and-flags.md#change-a-flag-only-from-where-it-was-read), and then `wl` leaves the flag there:

```sh
wl config bind flag.search command "flags read search" --change "flags set {flag} --percent {percent} --only-from {from}"
```

After an interruption, the first thing that it does is to read the flag, so a step that was already taken is not taken
again. One that was not taken is decided again with new numbers. After it went back, only you widen it again, with
`wl rollout <slug>`. The factory takes work again with `wl factory start`.

**Messages are never sent.** `wl factory report`, the summary and `wl rollout <slug>` have the draft for each audience.

**What you can see.** Each step keeps its numbers, where they came from and the policy that decided it, in `wl rollout
<slug>`, the release notes and `wl policy report`. A repository can keep any of this with a person:

```sh
wl config set policy-person release,expose --shared
```

## Decide what its numbers already say

The last point closes the loop. Each plan says what its change is for, how that is measured and
[when](../README.md). With `learn`, `wl` decides when those numbers leave no doubt:

```sh
wl policy grant --until learned --points spec,result,ready,merge,release,learn --review angles --follow-ups
```

It is a rule, and no model has a part in it. The same numbers always give the same decision:

| What the last reading says | What is decided |
| --- | --- |
| Every measure reached its target, every line of `## Success` passed, and every guardrail held | Keep |
| A measure did not reach it or a line of `## Success` failed, and every guardrail held | Iterate |
| A guardrail is crossed | Remove |
| A number has no data or no baseline, a person gave it, a check needs a person, or there are new errors | Yours. It tells you once, and looks again each day |

Every line of `## Success` counts by its state, whatever its words say. A line with several checks has the state of its worst
one, so a good number does not hide a command that failed. The reason of the decision names the lines.

An earlier date of the plan is only a reading. An initiative and its slices are always yours to decide. With a rollout, the dates count from the step that reached everybody. Add
`expose` and `--expose <flag>=100` to the grant, and the policy takes it there too.

**The next task.** With `--follow-ups`, a decision to iterate or to remove becomes a task in the
place where your tasks are, `tasks.track` or the issues of the code host. It has the numbers, what
the change was for and the change that it follows.

It goes to your queue when `tasks.move` is bound and `queue-states` names the state `queued`, and
then the same policy takes it. The issues of a public project are public, and so are these numbers.
Without `--follow-ups`, the proposal waits for you:

```sh
wl learn <slug> --next-task            # shows the task, and creates nothing
wl learn <slug> --next-task --create   # creates what you read
```

**Its limits.** `--iterations` is how many attempts in a row it can ask for, 2 by default. After that, a change that does
not reach its target is yours. The runs, tokens and days of the grant count for every attempt.

**How to change it.** `wl learn <slug> --decision <keep|iterate|remove> --note "<why>"` replaces the decision with yours,
at any moment. The record keeps both. A task that exists already stays open, and `wl` says where it is.

<!-- navigation: npm run docs writes it -->

---

[← Merge with nobody there](merge-alone.md) · [All the pages](../README.md) · [Keep the factory running →](factory.md)
