<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Guides](../pages.md#guides) › **Turn what goes wrong into tasks**

# Turn what goes wrong into tasks

> **In short.** You connect the place that knows what goes wrong, and write a rule for what deserves a task. `wl` makes
> one task for each failure, and can correct it and look at whether it stopped.

<!-- contents: npm run docs writes them -->
## Table of contents

- [When you want it](#when-you-want-it)
- [Connect a source, and say what deserves a task](#connect-a-source-and-say-what-deserves-a-task)
- [Choose what happens next](#choose-what-happens-next)
- [Let the factory correct them](#let-the-factory-correct-them)
- [Situations that you will meet](#situations-that-you-will-meet)
- [Questions](#questions)
<!-- end of the contents -->

## When you want it

You have an error tracker that nobody opens, or a job that fails some nights. There are too many entries to read, and a
few of them matter.

A command that prints what goes wrong as a list.
[Read errors and signals](../extending/errors-and-signals.md#write-a-source-of-signals) shows how to write one for any
service.

Look at the list for some days before you let it make tasks. That is how you find the rule.

## Connect a source, and say what deserves a task

```sh
wl config bind signals.app-errors command "node bin/errors.mjs"
wl config set signals.app-errors.when "people >= 10"
wl config set signals.app-errors.ignore "labels has third-party"
```

```text
$ wl signals
app-errors, read 09:49: 1 deserves a task
  E-412  Cannot read the month of an empty date  31 times, 12 people
…
$ wl signals --explain E-412
app-errors: E-412 deserves a task: when is people >= 10, and people is 12.
```

A rule compares `count`, `people`, `firstSeen`, `lastSeen`, `id`, `title`, `location`, `url` and `labels`, with `and`,
`or`, `not` and parentheses.

## Choose what happens next

| `signals-action` | What `wl` does with one that deserves a task |
| --- | --- |
| `list` | Shows it. This is the default |
| `propose` | Prepares the task. `wl signals send app-errors E-412 --create` sends it |
| `create` | Sends it, three a day for each source at most |

The task goes to your code host or to your tracker. One failure makes one task, also when it comes back while its task
is open. Private details stay on your machine unless `signals-details` is `on`.

To leave one out:

```text
$ wl signals dismiss app-errors E-412 --reason "It comes from a test"
Left out E-412 of app-errors. No task will be made of it.
```

## Let the factory correct them

```sh
wl policy grant --points spec,result --signals app-errors=3
```

It starts at most three corrections of that source in seven days. Each one:

1. Has to show the failure first, with a test that fails without the change. When nobody can reproduce it, nothing is
   changed and you are told what is missing.
2. Ends in a draft, also when the policy goes further for other work. You read every one.
3. Is followed after its release. If the failure goes on, `wl signals` says so and starts nothing else by itself.

`queue-signals` says whether they go `after` the queue, `before` it, or only the `urgent` ones, with a rule of their own
in `signals.app-errors.urgent`.

Anybody who uses your product can write the text of an error. [What such a text can
do](../reference/turns.md#what-a-text-from-outside-can-do) is little, but read these changes with that in mind.

## Situations that you will meet

**It makes a task of something that does not matter.** Leave that one out with `wl signals dismiss`, and why. If there
are many like it, write a rule in `signals.<source>.ignore`.

**The same error comes back.** It is not a new task while the first one is open. If it comes back after its correction
was released, `wl signals` says that the correction did not work.

**It corrects the wrong thing.** That is why each one ends in a draft. Say in the pull request what the cause is, or
close it. `wl` does not try the same one again by itself.

**Nobody can reproduce it.** Then nothing is changed, and you are told what is missing. Often it is a line in the log
that nobody writes yet, and that is a good first change.

## Questions

**Can it correct errors in production while I sleep?** It can prepare the correction. You merge it.

**Does a model read every error?** No. Your rule decides, and it is a comparison of numbers and names. A model only
takes part when there is something to correct.

| When it says | Do this |
| --- | --- |
| `There is no source of signals named ….` | Bind it first. `wl signals` lists the ones that there are |
| `No source has a signal … in its last reading.` | Read them again with `wl signals` |
| `… was already started as ….` | Look at that work with `wl status` |
| `Its command changed after the grant. Review it and grant a policy again.` | Read the command, then grant it again |

**Related:** [Read errors and signals](../extending/errors-and-signals.md) · [Follow a launch](launch.md) ·
[`wl signals`](../reference/commands/signals.md)

<!-- navigation: npm run docs writes it -->

---

[← Keep the factory running](factory.md) · [All the pages](../pages.md) · [Let routines propose maintenance →](maintenance.md)
