# Give a policy and try it first

Say what may be decided without you, up to where and with which limits.

<!-- contents: npm run docs writes them -->
- [Give a policy](#give-a-policy)
- [What counts as your decision](#what-counts-as-your-decision)
- [Try a grant before giving it](#try-a-grant-before-giving-it)
<!-- end of the contents -->

## Give a policy

Grant a repository policy from your terminal or after answering in the current client session.
It belongs to your per-user store and expires after seven days by default, with a maximum of
thirty. `wl policy show` shows its rules, limits and usage. `wl policy extend --expires 7` renews
it with your consent, and `wl policy revoke` ends it at the next decision.

```sh
wl policy grant --preset overnight --until draft --points spec,result --kinds fix --paths src,test
wl policy show
wl policy report --since 2026-01-01
```

The named points are `spec`, `result`, `ready` and `integrate`. The available endpoints are
`planned`, `built`, `draft`, `ready` and `integrated`. The last needs `--integration <branch>` and
the branch must differ from the default. Choose each point explicitly. The `overnight` and `week`
presets fill the limits.

Without a preset, recorded costs can supply twice the median tokens and time for a change of the
allowed kind. Supply `--tokens <run,day>` and `--hours <run,day>` to choose both, and `--runs` for
the daily intake. `--attempts` limits the build's checks and `--max-diff` counts added and deleted
lines.

Paths are repository-relative files or directory prefixes, with `.` for the repository. Use
`--forbid` to exclude paths. A repository can require the person's approval or add `Policy forbidden
paths` in its guide with a backticked list of paths. `wl rules` and `wl doctor` show those
restrictions.

`wl plan approve --by policy` requires a checked spec that preserves the written criteria of
its authorized tracker item word for word. `wl plan check` names the ones that changed or are
missing, so they can be restored first, and the refusal names them too. An answer goes in the
Context, or in a criterion of its own next to the original.

If the spec changed after its last check, the approval of the policy checks it again first. Only a
person has to see the text again, because they approve what they read.

When the item has a Measurement plan, the spec keeps that table and its `Checkpoints:` line too. Only a
baseline can change, because a plan can read the one that the item did not know. Without the table
nothing would read the numbers after the release, and a policy that covers `learn` could not decide.
For the same reason, the spec adds no Success line for you to check when the item did not ask for it.

It also refuses a criterion `checked by the person` that the item does not ask for, because nobody is there to look. Prove
it with a test, a command or the running app. When only you can judge it, write it that way in the item, or answer the plan
that asks you.

Once the review of such a result has passed, the run stops and names what is left for you, with the command for each one:

```text
Waiting for your answer or decision
  search-titles   Look at this, and say if it is met: The box is above the list
                  Next: wl confirm search-titles "The box is above the list — checked by the person" --note "<what you saw>" (with --not-met when it is not)
```

After the last one, `wl factory --watch` goes on at its next pass, and a run of your own goes on with `wl run <slug>`. What
you confirm counts for the files you saw. When they change, `wl` asks again. With `--not-met` the run stops with your note,
and your answer says what to change. That answer never approves the same files.

A PRD, frame, release, rollout, learn decision and manual evidence stay with the person. For a
build, `wl policy review <slug>` records the person's review on the checked tree. Use `--finding
"<open finding>"` to keep a finding open.

`wl build commit --by policy` and `wl pr --ready --by policy` require passing checks and a clear
review of that exact tree. That review is yours, unless you grant the policy with [`--review
angles`](merge-alone.md#go-to-ready-with-nobody-there).

In a turn that `wl` started, a decision that you did not answer and that the policy covers is the
policy's, also when the model leaves `--by policy` out. It is never recorded as yours. Status, the
pull request and `wl policy report` identify the policy and its evidence. To replace its recorded
decision, use `wl policy override <slug> <point> --note "<why>"`.

Only your explicit `--comment` grant can allow one tracker comment per item at its stop.

## What counts as your decision

`wl` records a decision as yours only from a place where you can have made it. It is the same for every one of them: a
spec, a frame, a release, a rollout, a criterion that you look at, what is published, a goal, an accepted review and a
policy.

| Where the command runs | What `wl` does |
| --- | --- |
| The session of a client | Reads in its records whether you answered |
| A terminal, with no client among the programs that started it | It is yours |
| A client started it, and `wl` finds no session | Refuses |
| There is no terminal to ask in, as in a script or a scheduled task | Refuses |

```text
$ wl policy grant --until merged --points spec,result,ready,merge </dev/null
Nobody could be asked here, so nothing was granted.
Next: run it in your own terminal, or answer in the session of your client.
```

- **A policy is always asked.** In your terminal, `wl policy grant`, `wl policy extend` and a `wl setup` that lets `wl` work
  alone show what they give and wait for your yes. An empty answer gives nothing.
- **Taking away needs nobody.** `wl policy revoke` and `wl factory stop` work from anywhere, because they only make it safer.
- **Name the clients that `wl` does not know.** `wl config set agent-programs <name>,<name>` takes the names of programs as
  `ps -o comm` shows them. What they start is never yours. It is a personal setting, and only you can take a name off it.
- **`approvals none` and a policy decide as before,** because nothing that they decide is recorded as yours.
- **`wl doctor` says it** for the place where you run it, as in `decisions  yours, because this is your own terminal.`

This is against mistakes and silent guesses. It does not stop a program that wants to pass for you: one with your
permissions can open a terminal and type in it, or write the records by itself. Against a program that you do not trust, use
[an environment whose limits hold](isolation.md#require-an-environment-whose-limits-hold), with `--isolated`.

## Try a grant before giving it

A trial does not prove that your real services behave like the invented ones, or that a model works well. It shows what a
grant does with your settings, on this machine and with this version of `wl`, in the moments that a real project only meets
by accident.

`wl policy rehearse` takes the options of `wl policy grant`. Without any, it tries the policy that you have:

```text
$ wl policy rehearse --until exposed --points spec,result,ready,merge,release,expose --review angles --expose search=50 --read
An invented project, with your settings. Nothing of yours is changed.

  A task from the queue to the end of the grant          one draft, merged once
  The plan leaves out something that the task asks for   stopped, nothing published
  The task is closed during the build                    stopped, nothing published
  The grant is revoked during a turn                     stopped, nothing published
  Somebody that you do not trust writes the task         not started, and you would be told
  The answer to the draft is lost                        one draft
  The task asks for more after the draft                 it stayed a draft
  It is given to somebody else before the merge          stopped, nothing merged
  wl is killed after the merge, before it is recorded    merged once, and recorded
  The checks of the pull request fail                    nothing went further than the draft
  Another check comes after the first ones, and fails    nothing merged
  The main branch fails some time after the merge        you would be told
  The deployment of a merge ends well                    its release was recorded
  The deployment of a merge fails                        no release recorded, and you would be told
  The numbers of a rollout are good                      it went to 50%, and no further
  A person lowers the flag just before a step            left where the person put it
  A number cannot be read                                the flag stayed, and you would be told

Your own commands, only to read:
  tasks.queue  answered, 3 tasks
  tasks.item   answered, task 41 is open
  flag.search  answered, 10%

Your own commands that change something, as they would run. None of them ran:
  flag.search  flags set search --percent 50 --only-from 10

17 of 17 as it should. 30 s, no model used.
```

- **What is yours:** the settings that say how much is asked of a change and what stays with you, the angles that you wrote,
  the limits of the grant and `wl` itself. The processes are real, and so are the interruptions.
- **What is invented:** the project, the code host, the queue, the flag, the numbers and the model, which a script plays. They
  live in a folder that goes away at the end, with a home and records of their own, so nothing of yours can be reached.
- **What is tried:** only what the grant includes. A grant that ends at a draft does not try a merge. A small limit is
  raised to what the invented change needs, and what no invented project has is listed under `Not tried`.
- **How it is judged:** by what the invented services were asked to do. A release and the decision about its numbers reach no
  service, so those two are read from the records.
- **Your own commands:** the ones that only read run once, after you say yes or with `--read`. They get the variables that
  the policy would give them. The ones that change something are shown and never run.

When something is not as it should, the exit code is 1, and it says what was expected, what happened and which point to leave
out of the grant until it is corrected. A command of yours that gives no answer counts as well.

The result is kept with the grant, the settings and the version that it is about. `wl policy show` says `Tried today, 17 of 17
as it should`, or which of the three changed since then. Dates, tokens, time and runs do not count as a change of the grant.

A team can ask for it. With this setting, a grant that goes further than a draft is refused until a trial of the same grant,
settings and version ended well:

```sh
wl config set policy-rehearsal require --shared
```

A policy that you already gave goes on when one of them changes, and you hear about it once.

<!-- navigation: npm run docs writes it -->

---

[← Stop, drop or clean up](stop.md) · [All the pages](../README.md) · [Let a change go on alone →](run-alone.md)
