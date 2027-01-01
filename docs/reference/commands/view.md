<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Commands](../commands.md) › **wl view**

# wl view

> **In short.** Opens a page with all your work, or writes the proof of one change in a file that somebody else can
> check.

<!-- generated: usage -->

```text
wl view
wl view --json
wl view --to
wl view <slug> --json
wl view --verify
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

| You want | Run |
| --- | --- |
| To see all your projects at once, what needs you first | `wl view` |
| To go straight to one change | `wl view <name>` |
| To send somebody the evidence of a change | `wl view <name> --to <file>` |
| To check a file that somebody sent you | `wl view --verify <file>` |

## In your client

| Claude Code | Codex | OpenCode |
| --- | --- | --- |
| `/wl-view` | `$wl-view` | `@wl-view` |

The skill opens the page in your browser. [See all your work in a page](../../guides/view.md) explains each part of it.

## In a terminal

**Write the page, without opening it.** For example, on a computer that you reach from another one:

```text
$ wl view --no-open
Nothing needs you. Read at 12:30.
Page: file://~/.local/share/wholeloop/view/index.html
```

**Write a proof.** It is one file, it needs no network and it has no links to your computer:

```text
$ wl view clear-dates --to clear-dates.html
Proof of clear-dates, commit 9f2c41b: 2 criteria, 1 of them proven, 0 reviews, approved by a person.
  Left out: what 1 check printed.
  No review of it was recorded.
  Its cost is unknown: no session was recorded with it, and no client session in this repository
  covers it.
Written: clear-dates.html
```

**Check it.** Whoever gets it can compare it with the repository:

```text
$ wl view --verify clear-dates.html
clear-dates, checked on 2026-12-07.
  ✓ Commit 9f2c41b has exactly the files that were checked.
  ✓ Those files are in main, in 9f2c41b.
  This says which files were checked. It does not say who wrote the page.
To run its checks again on that commit: wl view --verify clear-dates.html --again
```

## Options

<!-- generated: options -->

### wl view

Write a page with the work of every project and open it in your browser.

```text
wl view [<slug>] [--no-open]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `<slug>` | Open the page at that piece of work. | You know which change you want to see |
| `--no-open` | Write the page and print its address, without opening it. | There is no browser, or you only want the file |

### wl view --json

Print the same as one object. It writes no page.

```text
wl view --json
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/view@1`.

### wl view --to

Write the proof of one change in a file that you can send.

```text
wl view <slug> --to <file> [--with output [--yes]] [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `<slug>` | Open the page at that piece of work. | Always: a proof is of one change |
| `--to <file>` | The new file for the proof. | You want a file to send |
| `--with output` | output adds the end of what each check printed. It can have private data, so wl asks first. | Whoever reads it wants to see what each test printed |
| `--yes` | Do not ask. For a script, once you know what would be shown or run. | A script runs it, and you know what the output has |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/proof@1`.

### wl view <slug> --json

Print the proof of one change as an object.

```text
wl view <slug> --json [--with output]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `<slug>` | Open the page at that piece of work. | Always |
| `--json` | Print one object for a script. | A script reads it |
| `--with output` | output adds the end of what each check printed. It can have private data, so wl asks first. | A script needs what each test printed |

`--json` prints `wholeloop/proof@1`.

### wl view --verify

Say whether the proof that you received speaks of the files of this repository.

```text
wl view --verify <file> [--again [--yes]] [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--verify <file>` | The file of the proof. | Somebody sent you a proof |
| `--again` | Also run the checks of the repository at that commit, in a copy that is removed. | You want to see the checks pass in your own computer |
| `--yes` | Do not ask. For a script, once you know what would be shown or run. | A script runs it, and you trust those checks |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/proof-check@1`.

<!-- end: options -->

## How it ends

<!-- generated: codes -->

| Code | What it means | What to do |
| --- | --- | --- |
| 0 | It was done. | Go on |
| 1 | The page does not speak of the files of this repository. | Do not trust that page. Ask for another one, and for the commit that it speaks of |
| 2 | It was not called as it should. The message has the form that fits. | Look at the form that the message shows |
| 3 | It could not start: something has to come first, and the message says what. | Do what the message says first, then run it again |
| 4 | A fault of `wl`. | [Tell us](../../../CONTRIBUTING.md), with what `wl doctor` prints |

<!-- end: codes -->

**Related:** [See all your work in a page](../../guides/view.md) · [Send the proof of a change](../../guides/proof.md)

<!-- navigation: npm run docs writes it -->

---

[← wl status](status.md) · [All the pages](../../pages.md) · [wl log →](log.md)
