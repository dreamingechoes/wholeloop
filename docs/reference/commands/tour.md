<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Commands](../commands.md) › **wl tour**

# wl tour

> **In short.** Shows a change from its start to its end, in an invented project that is removed afterwards. It uses no
> model and no account, and takes half a minute.

<!-- generated: usage -->

```text
wl tour [--alone] [--keep] [--json]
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

- You have just installed `wl` and want to see what it does before you use it in something of yours.
- You want to show it to somebody.

## In your client

There is nothing to ask for: run it in a terminal. In a client, the model can run it with `--alone` and tell you what
happened, but you see more in your own terminal.

## In a terminal

Without options, it stops at each step until you press Enter. With `--alone` it goes on by itself:

```text
$ wl tour --alone
An invented project, in a folder of its own. A script plays the model, and another the code host.
Everything else is the real wl.

1  Spec     Titles keep repeated spaces. 2 criteria, each with its test.
            Nobody was asked. The policy of this tour approved it: policy-4c21d7.
2  Build    The model says: "Done, all tests pass."
            wl ran them: 1 of 2 criteria failed, "Several spaces become one".
            Nothing was committed.
3  Build    Corrected. wl ran them again: 2 of 2 criteria passed.
4  Review   1 problem found: "Nothing says why tabs are kept, so the next change can remove them."
            Corrected. The checks ran again, and wl committed exactly what passed: 9f2c41b.
            Nobody was asked. The policy of this tour approved it: policy-4c21d7.
5  Draft    Its text is ready, with the evidence of its 2 criteria.
6  Result   Merged and released. Seven days later, with an invented number: 3.1% of titles were
…
```

## Options

<!-- generated: options -->

| Option | What it does | When you want it |
| --- | --- | --- |
| `--alone` | Go on without waiting for you at each step. Without a terminal it is always so. | You want to read it in one go, or there is no terminal |
| `--keep` | Leave the invented project in its folder. Without it, the folder is removed. | You want to look at the files, or go on using that project |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/tour@1`.

<!-- end: options -->

## How it ends

<!-- generated: codes -->

| Code | What it means | What to do |
| --- | --- | --- |
| 0 | It was done. | Go on |
| 1 | The tour stopped before its end. | Run it again. If it stops at the same place, [tell us](../../../CONTRIBUTING.md) |
| 2 | It was not called as it should. The message has the form that fits. | Look at the form that the message shows |
| 3 | It could not start: something has to come first, and the message says what. | Do what the message says first, then run it again |
| 4 | A fault of `wl`. | [Tell us](../../../CONTRIBUTING.md), with what `wl doctor` prints |

<!-- end: codes -->

**Related:** [Getting started](../../getting-started.md) · [`wl setup`](setup.md)

<!-- navigation: npm run docs writes it -->

---

[← Commands](../commands.md) · [All the pages](../../pages.md) · [wl setup →](setup.md)
