<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Commands](../commands.md) › **wl flow**

# wl flow

> **In short.** See who works in each phase before you spend anything. This reads the current settings
> without starting a client.

<!-- generated: usage -->

```text
wl flow [<slug>] [--json]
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

Run it before choosing [a flow](../settings/reviews.md#choose-a-flow) or after changing a minimum.
Read down the page to see how many readers can work at once, what sends work back and which setting
decides it. A phase marked off runs only if you ask for it.

The client above the table applies to all roles except the ones named beside another client.
`Max` is the number working at once. The writer goes first and the refuter checks the findings
after the angles finish. An inactive phase shows how to turn it on. When a file name would take
a row past 100 columns, its short name appears beside the file above the table.

The note below the table names each phase where a reader shares the writer's model.
Plan readers are compared with the plan writer. QA and code review are compared with the builder.
When both models are named, the comparison ignores the provider prefix and case. With a default
model, it compares the clients. The note leaves the choice with you.

Use `wl flow <slug>` for a change. It reads the flow recorded at the start, the plan minimum
fixed then and the reviews fixed when the build began. Before the build starts it shows what
the build would use now. With `--json`, the result includes the name in `slug`.

Once the build has taken a turn, the terminal shows **Recorded work** on its own.
Before then you can still see the preview. The rounds appear in the order they ran. A round
groups its readers and their questions. A return names the finding or score that sent it back.
An unknown token count stays unknown even if another reader reported usage. Earlier changes
without turns keep the settings preview. In JSON, `history` is present when there is recorded work.
It can differ from the preview after a change of settings.

## In your client

Ask for `wl flow` to see the settings of this repository. A particular change can narrow the list of
angles by difficulty or by the files it touches.

## In a terminal

```text
$ wl flow
```

With `--json`, read `phases` in order. Each entry gives the readers, the parallel limit, the rule
that sends work back and the setting with its value and source. A phase with the note includes
`sameModel: true`.

For an explicit choice, `sourceFile` identifies the settings file. A value from `flow` takes its
origin from the flow named above the phases. The readers keep their individual names and scores.

## Options

<!-- generated: options -->

| Option | What it does | When you want it |
| --- | --- | --- |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/flow@1`.

<!-- end: options -->

## How it ends

<!-- generated: codes -->

| Code | What it means | What to do |
| --- | --- | --- |
| 0 | It was done. | Go on |
| 2 | It was not called as it should. The message has the form that fits. | Look at the form that the message shows |
| 3 | It could not start: something has to come first, and the message says what. | Do what the message says first, then run it again |
| 4 | A fault of `wl`. | [Tell us](../../../CONTRIBUTING.md), with what `wl doctor` prints |

<!-- end: codes -->

**Related:** [wl config](config.md) · [wl setup](setup.md)

<!-- navigation: npm run docs writes it -->

---

[← wl config](config.md) · [All the pages](../../pages.md) · [wl guides →](guides.md)
