<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Commands](../commands.md) › **wl done**

# wl done

> **In short.** Closes a piece of work here because it goes on somewhere else. What was decided stays.

<!-- generated: usage -->

```text
wl done <slug> [--note "<why>"] [--json]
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

- You decided to go ahead with a problem, and another team will build it.
- A plan will be built without `wl`.
- A goal ended, and nobody will try again.

## In your client

```text
Close unreadable-dates here. The team of invoices goes on with it.
```

## In a terminal

```text
$ wl done unreadable-dates --note "The team of invoices plans it"
Done: unreadable-dates ends with its decision to go ahead.
Next: nothing. /wl-plan --from unreadable-dates <idea> opens it again.
```

If it is because you no longer want it, use [`wl drop`](drop.md): it keeps another meaning, and also cleans its build.

## Options

<!-- generated: options -->

| Option | What it does | When you want it |
| --- | --- | --- |
| `--note "<why>"` | Who goes on with it, or why it ends here. | Somebody will ask who has it |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/done@1`.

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

**Related:** [`wl drop`](drop.md) · [Frame a problem](../../steps/frame.md)

<!-- navigation: npm run docs writes it -->

---

[← wl pr](pr.md) · [All the pages](../../pages.md) · [wl drop →](drop.md)
