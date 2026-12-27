<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Guides](../pages.md#guides) › **Turn what goes wrong into tasks**

# Turn what goes wrong into tasks

You will have errors, alerts and complaints become tasks when they deserve it, and corrected if you allow it.

<!-- contents: npm run docs writes them -->
## Table of contents

- [Before you start](#before-you-start)
- [Connect a source, and say what deserves a task](#connect-a-source-and-say-what-deserves-a-task)
- [Choose what happens next](#choose-what-happens-next)
- [Let the factory correct them](#let-the-factory-correct-them)
- [What can go wrong](#what-can-go-wrong)
- [Next](#next)
<!-- end of the contents -->

## Before you start

A command that prints what goes wrong as a list. [Read errors and signals](../extending/errors-and-signals.md#write-a-source-of-signals)
shows how to write one for any service.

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

A rule compares `count`, `people`, `firstSeen`, `lastSeen`, `id`, `title`, `location`, `url` and `labels`, with `and`, `or`,
`not` and parentheses.

## Choose what happens next

| `signals-action` | What `wl` does with one that deserves a task |
| --- | --- |
| `list` | Shows it. This is the default |
| `propose` | Prepares the task. `wl signals send app-errors E-412 --create` sends it |
| `create` | Sends it, three a day for each source at most |

The task goes to your code host or to your tracker. One failure makes one task, also when it comes back while its task is
open. Private details stay on your machine unless `signals-details` is `on`.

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

`queue-signals` says whether they go `after` the queue, `before` it, or only the `urgent` ones, with a rule of their own in
`signals.app-errors.urgent`.

Anybody who uses your product can write the text of an error. [What such a text can
do](../reference/turns.md#what-a-text-from-outside-can-do) is little, but read these changes with that in mind.

## What can go wrong

| Message | What to do |
| --- | --- |
| `There is no source of signals named ….` | Bind it first. `wl signals` lists the ones that there are |
| `No source has a signal … in its last reading.` | Read them again with `wl signals` |
| `… was already started as ….` | Look at that work with `wl status` |
| `Its command changed after the grant. Review it and grant a policy again.` | Read the command, then grant it again |

## Next

- [Let routines propose maintenance](maintenance.md)

<!-- navigation: npm run docs writes it -->

---

[← Keep the factory running](factory.md) · [All the pages](../pages.md) · [Let routines propose maintenance →](maintenance.md)
