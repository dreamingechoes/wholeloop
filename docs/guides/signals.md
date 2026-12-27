# Turn what goes wrong into tasks

Have errors, alerts and complaints become tasks, and let the factory correct the ones that you allow.

## From a signal to a task

A failure gets into the queue only when somebody sees it. Connect the places where yours appear, and say once
which ones deserve a task. Each place is a [source](../extending/errors-and-signals.md#write-a-source-of-signals), and any command that
prints a list can be one:

```sh
wl config bind signals.app-errors command "node bin/errors.mjs"
wl config set signals.app-errors.when "people >= 5 or count >= 50"
wl config set signals.app-errors.ignore "labels has third-party"
wl signals
```

```text
app-errors, read 10:40: 2 deserve a task, 31 do not
  E-412  price is undefined            38 times, 12 people, since 2027-01-11
  E-415  Timeout reading the delivery  9 times, 7 people, since 2027-01-12
```

A rule compares `count` and `people` with numbers, `firstSeen` and `lastSeen` with dates, and `id`, `title`,
`location` and `url` with texts: `title has timeout`. Labels need `has`. Join comparisons with `and`, `or`, `not`
and parentheses. A field that a signal does not have decides nothing, so it never makes a task by itself.
`wl signals --explain E-412` says which rule decided, and with which values.

**What happens next is `signals-action`:**

| Value | What `wl` does with one that deserves a task |
| --- | --- |
| `list` | Shows it. This is the default |
| `propose` | Shows you the task that is ready: `wl signals send app-errors E-412`, and with `--create` it is sent |
| `create` | Sends it, up to three a day for each source, or your `signals.<name>.per-day` |

- **The task goes where your tasks are:** the code host, or the command of `tasks.track`. Without either, it stays
  in `wl signals`. Its shape is [a template](rules-and-templates.md#your-own-templates).
- **One failure makes one task,** also when the connection fails halfway. If it comes back after a day without it,
  once its correction was released, a new task names the earlier change.
- **One that already has a task is not copied.** With `create` it goes into your queue, when `tasks.move` is bound
  and the state has a name: `wl config set queue-states "queued=Ready"`.
- **Private data stays on your machine.** The details of a signal are in `wl signals show`, and reach a task only
  with `signals-details on`. `wl` warns when the project is public.
- `wl signals dismiss app-errors E-412 --reason "<why>"` leaves one out, and `--until 2027-02-01` only for a time.
- `wl signals start app-errors E-412` starts its correction as a plan, with or without a task.

The factory reads the sources that were bound when you granted the policy, every 15 minutes or at your
`signals-interval`. If a command or a rule changes, it stops reading that one until you grant a policy again.

Anybody who uses your product can write the text of a signal. `wl` quotes it in the task and never takes a
criterion, a type or an order from it. The factory leaves these tasks in the queue, and you start each one, unless
you let it start them.

## Let the factory correct what fails

Name a source and a number in the grant, and the factory goes from a failure to its draft pull request by itself:

```sh
wl policy grant --points spec,result --signals app-errors=3
```

It starts at most three corrections of that source in any seven days, and none while three of them wait for your
review. It counts the recorded work, so more lanes, a restart or a new grant do not add any. All the limits of the
policy apply as well. It starts what [your rules](#from-a-signal-to-a-task) say that deserves a task, with
or without a task in your tracker, and it needs no queue.

`queue-signals` says when: `after` the queue, which is the default, `before` it, or `urgent`, which puts before the
queue only what another rule chooses:

```sh
wl config set queue-signals urgent
wl config set signals.app-errors.urgent "people >= 50"
```

**A correction has to show the failure first.** Its plan needs a criterion with a test, and `wl` runs that test
without the change. When it passes there, nothing is committed, also with `test-sensitivity off`.

**When nobody can reproduce it, nothing is changed.** The work stops, and tells you what it tried and what is
missing. Answer with what you know, as in any [parked run](answer.md#answer-a-parked-run), or leave it. The factory starts it
again only when the signal says something else: its title, place, labels or details change, and not only its
numbers.

**After the release, `wl signals` says how it went:**

| What the source says | What `wl` does |
| --- | --- |
| Nothing about it for a day | It is stopped, and it leaves the list later |
| It goes on | It says so, and starts nothing else for it by itself |
| It stopped, and it is there again | It is a new failure, which names the earlier change |

What you dropped, or a pull request that you closed, is not started again either.

### What stops a text from outside

Anybody who uses your product can write what the factory reads here. This is what it cannot do with it:

- **It cannot change what the work may do.** The commands and files of each step come from the policy and your
  settings. The text is quoted as evidence, and a hidden order in it opens nothing.
- **It cannot reach your main branch.** A correction ends in a draft, also when the policy reaches `ready` or
  `integrated` for other work. You read every one.
- **It cannot take over the factory.** The number of the grant is the most that it starts, however many failures
  arrive.
- **It cannot use a source that you did not see.** If its command or its rules change, the factory stops reading it
  until you grant a policy again.
- **The details stay on your machine** unless `signals-details` is `on`. Without them, the model does not see them
  either.

A model can still believe something false that a text says, so read the change as you would read one from somebody
that you do not know.

<!-- navigation: npm run docs writes it -->

---

[← Keep the factory running](factory.md) · [All the pages](../README.md) · [Let routines propose maintenance →](maintenance.md)
