<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Commands](../commands.md) › **wl lessons**

# wl lessons

Find recurring patterns across recorded runs, with their evidence.

<!-- contents: npm run docs writes them -->
## Table of contents

- [wl lessons](#wl-lessons)
- [wl lessons --retire](#wl-lessons---retire)
- [How it ends](#how-it-ends)
<!-- end of the contents -->

## wl lessons

Say what has happened in several pieces of work, and what to do about it.

```text
wl lessons [--all] [--json]
```

| Option | What it does |
| --- | --- |
| `--all` | Look at every repository, and not only at this one. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/lessons@1`.

```text
$ wl lessons
No pattern recurs in at least 2 of the 1 builds in this repository yet.
Looked for, in 1 builds and 0 decisions after release: checks failing first, criteria failing first,
builds fixing their own check, criteria wl could not verify, builds out of attempts or followed up,
a failing base, changes sent back after release.
```

## wl lessons --retire

Stop repeating the notes of a build, because what they describe is corrected.

```text
wl lessons --retire <build> --note "<why>" [--json]
```

| Option | What it does |
| --- | --- |
| `--retire <build>` | The build with those notes. |
| `--note "<why>"` | Why they no longer apply. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/lessons-retire@1`.

## How it ends

| Code | What it means |
| --- | --- |
| 0 | It was done. |
| 2 | It was not called as it should. The message has the form that fits. |
| 3 | It could not start: something has to come first, and the message says what. |
| 4 | A fault of `wl`. |

<!-- navigation: npm run docs writes it -->

---

[← wl learn](learn.md) · [All the pages](../../pages.md) · [wl clean →](clean.md)
