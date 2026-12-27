<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Commands](../commands.md) › **wl view**

# wl view

See all the work of every project in a page.

<!-- contents: npm run docs writes them -->
## Table of contents

- [wl view](#wl-view)
- [wl view --json](#wl-view---json)
- [wl view --to](#wl-view---to)
- [wl view <slug> --json](#wl-view---json)
- [wl view --verify](#wl-view---verify)
- [How it ends](#how-it-ends)
<!-- end of the contents -->

## wl view

Write a page with the work of every project and open it in your browser.

```text
wl view [<slug>] [--no-open]
```

| Option | What it does |
| --- | --- |
| `<slug>` | Open the page at that piece of work. |
| `--no-open` | Write the page and print its address, without opening it. |

```text
$ wl view --no-open
Nothing needs you. Read at 12:30.
Page: file://~/.local/share/wholeloop/view/index.html
```

## wl view --json

Print the same as one object. It writes no page.

```text
wl view --json
```

| Option | What it does |
| --- | --- |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/view@1`.

## wl view --to

Write the proof of one change in a file that you can send.

```text
wl view <slug> --to <file> [--with output [--yes]] [--json]
```

| Option | What it does |
| --- | --- |
| `<slug>` | Open the page at that piece of work. |
| `--to <file>` | The new file for the proof. |
| `--with output` | output adds the end of what each check printed. It can have private data, so wl asks first. |
| `--yes` | Do not ask. For a script, once you know what would be shown or run. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/proof@1`.

```text
$ wl view clear-dates --to clear-dates.html
Proof of clear-dates, commit 9f2c41b: 2 criteria, 1 of them proven, 0 reviews, approved by a person.
  Left out: what 1 check printed.
  No review of it was recorded.
  Its cost is unknown: no session was recorded with it, and no client session in this repository
  covers it.
Written: clear-dates.html
```

## wl view <slug> --json

Print the proof of one change as an object.

```text
wl view <slug> --json [--with output]
```

| Option | What it does |
| --- | --- |
| `<slug>` | Open the page at that piece of work. |
| `--json` | Print one object for a script. |
| `--with output` | output adds the end of what each check printed. It can have private data, so wl asks first. |

`--json` prints `wholeloop/proof@1`.

## wl view --verify

Say whether the proof that you received speaks of the files of this repository.

```text
wl view --verify <file> [--again [--yes]] [--json]
```

| Option | What it does |
| --- | --- |
| `--verify <file>` | The file of the proof. |
| `--again` | Also run the checks of the repository at that commit, in a copy that is removed. |
| `--yes` | Do not ask. For a script, once you know what would be shown or run. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/proof-check@1`.

```text
$ wl view --verify clear-dates.html
clear-dates, checked on 2026-12-07.
  ✓ Commit 9f2c41b has exactly the files that were checked.
  ✓ Those files are in main, in 9f2c41b.
  This says which files were checked. It does not say who wrote the page.
To run its checks again on that commit: wl view --verify clear-dates.html --again
```

## How it ends

| Code | What it means |
| --- | --- |
| 0 | It was done. |
| 1 | The page does not speak of the files of this repository. |
| 2 | It was not called as it should. The message has the form that fits. |
| 3 | It could not start: something has to come first, and the message says what. |
| 4 | A fault of `wl`. |

<!-- navigation: npm run docs writes it -->

---

[← wl status](status.md) · [All the pages](../../pages.md) · [wl log →](log.md)
